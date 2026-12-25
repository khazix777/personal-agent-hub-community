import { check, digest, random, sql, limit } from './common.mjs'

const owner = 'khazix777'
const reserved = '此名称保留给站点所有者，需要本人在数据库中确认一次性认领。'
const collision = '该保留名称已有账号。请使用原通行密钥登录，或联系维护者核实冲突。不会自动升级。'
const paused = '目前暂停新用户注册，请稍后再试。已注册用户仍可登录。'
const full = '注册人数已达上限，请稍后再试。每日名额在日本时间 09:00 重置。'
const unavailable = '暂时无法核验注册保护，请稍后再试。'
const capacity = `(SELECT COUNT(*) FROM users WHERE registered>=unixepoch()/86400*86400)<20
  AND (SELECT COUNT(*) FROM users WHERE registered>unixepoch()-600)<6`
const uniqueName = 'NOT EXISTS(SELECT 1 FROM users WHERE name=? COLLATE NOCASE OR name_key=?)'

export async function verifyWidget(secret, token, hostname, send = fetch) {
  check(typeof token === 'string' && token.length > 0 && token.length <= 2048)
  let response
  try {
    const res = await send('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({ secret, response: token }),
    })
    if (res.ok) response = await res.json()
  } catch {}
  check(response, 503, unavailable)
  check(
    response.success === true && response.hostname === hostname && response.action === 'signup',
    403,
    '注册保护未通过或已过期，请重试。',
  )
}

export async function enrollment(env, body, ip, hostname) {
  const db = env.DB
  check(typeof body.username === 'string')
  let name = body.username.trim().normalize('NFKC')
  check(/^[\p{L}\p{N}_-]{3,32}$/u.test(name), 422, '用户名应为 3–32 位文字、数字、下划线或短横线。')
  const key = name.toLowerCase()
  const isOwner = key === owner
  if (isOwner) name = owner
  await limit(db, 'signup-ip', ip, 10, 600)
  await limit(db, 'signup-day', ip, 30, 86400)
  if (!isOwner) {
    check(!('claim' in body))
    await limit(db, 'signup-all', 'site', 40, 600)
    await limit(db, 'signup-daily', 'site', 240, 86400)
    await limit(db, 'signup-name', key, 5, 600)
  }
  const cfg = await sql(
    db,
    `SELECT paused,sitekey,${capacity} AS capacity,${uniqueName} AS available
    FROM registration WHERE id=1`,
    name,
    key,
  ).first()
  check(cfg, 503, unavailable)
  check(cfg.available, 409, isOwner ? collision : '用户名已被使用。')
  if (isOwner) {
    check(
      !('turnstile' in body) && typeof body.claim === 'string' && /^[\w-]{43}$/.test(body.claim),
      403,
      reserved,
    )
    const hash = await digest(body.claim)
    check(
      await sql(
        db,
        'SELECT 1 FROM registration WHERE id=1 AND claim_hash=? AND expires>unixepoch()',
        hash,
      ).first(),
      403,
      reserved,
    )
    // Legacy names used NFC. Catch compatibility forms (e.g. full-width) before bootstrap.
    const legacy = await db.prepare('SELECT name FROM users WHERE name_key IS NULL').all()
    check(
      !legacy.results.some((row) => row.name.normalize('NFKC').toLowerCase() === owner),
      409,
      collision,
    )
    return { name, hash }
  }
  check(!cfg.paused, 403, paused)
  check(cfg.capacity, 429, full)
  if (cfg.sitekey || env.TURNSTILE_SECRET) {
    check(env.TURNSTILE_SECRET && /^[\w-]{10,100}$/.test(cfg.sitekey || ''), 503, unavailable)
    if (!('turnstile' in body)) return { sitekey: cfg.sitekey }
    await verifyWidget(env.TURNSTILE_SECRET, body.turnstile, hostname)
  } else check(!('turnstile' in body))
  return { name, hash: null }
}

// Account, one-use owner proof, quota checks and session are committed in the same D1 batch.
// The legacy NOT NULL invited_by column is kept for foreign-key safe upgrades. New values
// are independent random nonces. A challenge only carries a claim digest for the owner.
export function enroll(db, row, uid, cred, pub) {
  const isOwner = row.name === owner
  const key = row.name.toLowerCase()
  check(isOwner === !!row.invite && isOwner === (key === owner), 403, reserved)
  const condition = isOwner
    ? "claim_hash=? AND expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM users WHERE role='admin')"
    : 'paused=0 AND ' + capacity
  return sql(
    db,
    `INSERT INTO users(id,name,credential,pub,counter,invited_by,role,registered,name_key)
    SELECT ?,?,?,?,?,?,?,unixepoch(),? FROM registration WHERE id=1 AND ${uniqueName}
    AND ${condition} ON CONFLICT DO NOTHING`,
    uid,
    row.name,
    cred.id,
    pub,
    cred.counter,
    random(),
    isOwner ? 'admin' : 'user',
    key,
    row.name,
    key,
    ...(isOwner ? [row.invite] : []),
  )
}
