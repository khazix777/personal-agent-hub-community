import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { decodeAttestationObject, isoBase64URL } from '@simplewebauthn/server/helpers'
import { check, fields, sql, digest, random, now, encode } from './common.mjs'

const applications = [
  [
    'poker',
    '德州扑克',
    '好友牌桌、单机牌室与五人练习桌。虚拟筹码不能充值或兑换。',
    '/apps/poker/rooms',
    '可玩',
  ],
  ['bridge', '合约桥牌', '选择座位，与电脑搭档完成叫牌、打牌和逐墩复盘。', '/apps/bridge', '可玩'],
  ['japanese', '日语学习馆', '练习日常和技术日语，翻卡、测验和复习错题。', '/apps/japanese', '可学习'],
  [
    'spark',
    '霆芽荒野',
    '带着小雷兽穿越末日荒野，连杀爆发、锻造装备，迎击八地首领。',
    '/apps/spark',
    '可玩',
  ],
  [
    'aero',
    '星隼航线',
    '驾驶星隼冲破弹幕，搭配主炮、僚机与导弹，在七条航线迎战旗舰。',
    '/apps/aero',
    '可玩',
  ],
  [
    'dew',
    '露庭守望',
    '培育花草伙伴，收集露滴。在五座花园布置防线，迎战变异兽与五位首领。',
    '/apps/dew',
    '可玩',
  ],
  ['frostline', '霜线疾降', '穿越三条雪道，掠过旗门、腾空翻转，挑战个人最佳用时。', '/apps/frostline', '可玩'],
  ['ebbwatch', '潮碑守夜', '率领三位守灯人远航，在六章海岛战棋中利用地形与队友配合。', '/apps/ebbwatch', '可玩'],
  ['prism', '星炉对决', '长风擂台支持单挑、三人接力与训练，也可切换合成竞技。', '/apps/prism', '可玩'],
  ['tidebound', '潮痕', '在海岛遗迹间奔跑，转弯、跳跃和滑铲，摆脱身后的追逐。', '/apps/tidebound', '可玩'],
  ['news', 'AI 新闻角', '查看采集状态。启用后可按日期和分类查找官方 AI 新闻原题。', '/apps/news', '可查看'],
  ['atlas', 'Code Atlas', '在隔离的浏览器页面查看代码关系、风险和差异。只导入获准公开的报告。', '/apps/atlas', '可分析'],
].map(([id, name, description, route, status]) => ({ id, name, description, route, status }))
const profile = (username, sessionTag, expiresAt) => ({
  expiresAt,
  username,
  sessionTag,
  role: 'user',
  applications,
  permissions: applications.map((a) => a.id),
})
const unauthorized = '验证未通过或已过期，请重新登录。'
const cookie = (name, value, age) =>
  '__Host-' + name + '=' + value + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age
async function key(request, name) {
  const raw = request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((p) => p.startsWith('__Host-' + name + '='))
    ?.split('=')[1]
  check(raw?.length === 43, 401, unauthorized)
  return digest(raw)
}

export async function identify(request, db, tagRequired = true, game = null) {
  const hash = await key(request, 'hub')
  // The single-player routes can load a snapshot with the session. Neither
  // the account nor the save key comes from a request body or query string.
  const lookup = game
    ? sql(
        db,
        `SELECT s.uid,name,tag,expires,a.version,a.state,a.request,a.digest,a.result
         FROM sessions s JOIN users ON s.uid=users.id
         LEFT JOIN saves a ON a.uid=s.uid AND a.app=?
         WHERE s.hash=? AND expires>unixepoch()`,
        game,
        hash,
      )
    : sql(
        db,
        'SELECT uid,name,tag,expires FROM sessions JOIN users ON uid=users.id WHERE hash=? AND expires>unixepoch()',
        hash,
      )
  const row = await lookup.first()
  check(row, 401, unauthorized)
  if (tagRequired) check(row.tag === request.headers.get('X-Hub-Session'), 401, unauthorized)
  return { ...row, hash }
}

export async function limitStatement(db, scope, id, max, window) {
  const end = (Math.floor(now() / window) + 1) * window
  const bucket = await digest([scope, id, end].join('|'))
  return sql(
    db,
    `INSERT INTO attempts VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET n=n+1 WHERE n<? RETURNING n`,
    bucket,
    end,
    max,
  )
}
export async function limit(db, scope, id, max, window) {
  const hit = await (await limitStatement(db, scope, id, max, window)).first()
  check(hit, 429, '请求频繁，请稍后再试。')
}

async function begin(request, db, body, rpID) {
  fields(body, ['username', 'invite'])
  let options,
    name = null,
    invite = null
  if ('username' in body || 'invite' in body) {
    check(typeof body.username === 'string' && /^[\p{L}\p{N}_-]{3,32}$/u.test(body.username))
    name = body.username.normalize('NFC')
    check(
      typeof body.invite === 'string' && /^[\w-]{43}$/.test(body.invite),
      403,
      '邀请码无效或已用完。',
    )
    const hash = await digest(body.invite)
    const match = await sql(
      db,
      `SELECT 0 AS shared FROM invitations WHERE hash=? AND expires>unixepoch()
       UNION ALL SELECT 1 FROM shared_invitations
       WHERE hash=? AND expires>unixepoch() AND remaining>0 AND revoked=0 LIMIT 1`,
      hash,
      hash,
    ).first()
    await limit(db, 'signup', hash, match?.shared ? 30 : 5, 600)
    check(match, 403, '邀请码无效、已过期或已用完。')
    if (match.shared) await limit(db, 'shared-day', hash, 80, 86400)
    await limit(db, 'signup-site', 'all', 100, 600)
    await limit(db, 'signup-site-day', 'all', 300, 86400)
    // Bind the challenge to its original invitation type. Never accept it from the client.
    invite = match.shared ? 'shared:' + hash : hash
    check(!(await sql(db, 'SELECT 1 FROM users WHERE name=?', name).first()), 409, '用户名已被使用。')
    options = await generateRegistrationOptions({
      rpName: 'Personal Agent Hub',
      rpID,
      userName: name,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
  } else options = await generateAuthenticationOptions({ rpID, userVerification: 'required' })
  const token = random()
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires<=unixepoch()'),
    db.prepare('DELETE FROM attempts WHERE expires<=unixepoch()'),
    db.prepare('DELETE FROM sessions WHERE expires<=unixepoch()'),
    sql(
      db,
      'INSERT INTO challenges VALUES(?,?,?,?,unixepoch()+180)',
      await digest(token),
      options.challenge,
      name,
      invite,
    ),
  ])
  return Response.json(options, { headers: { 'Set-Cookie': cookie('proof', token, 180) } })
}

async function finish(request, db, body, origin, rpID) {
  fields(body, ['proof'])
  const row = await sql(
    db,
    'DELETE FROM challenges WHERE hash=? AND expires>unixepoch() RETURNING *',
    await key(request, 'proof'),
  ).first()
  const proof = body.proof
  check(row && typeof proof?.id === 'string' && proof.id.length <= 1400, 401, unauthorized)
  const validation = {
    expectedOrigin: origin,
    expectedRPID: rpID,
    expectedChallenge: row.challenge,
    response: proof,
    requireUserVerification: true,
  }
  const token = random(),
    tag = random(),
    hash = await digest(token)
  let uid, name, write
  if (row.name) {
    let info
    try {
      // Do not resolve third-party attestation trust roots or permit embedded attestations.
      const obj = decodeAttestationObject(isoBase64URL.toBuffer(proof.response.attestationObject))
      if (obj.get('fmt') === 'none')
        info = (await verifyRegistrationResponse(validation)).registrationInfo
    } catch {}
    check(info?.userVerified && info.credential.id === proof.id, 401, unauthorized)
    const cred = info.credential
    uid = crypto.randomUUID()
    name = row.name
    // Read the current slot at commit time. A unique-name or credential conflict
    // inserts nothing, skips the AFTER trigger and cannot create a session.
    const shared = row.invite.startsWith('shared:')
    const source = shared
      ? "hash||':'||remaining FROM shared_invitations WHERE revoked=0 AND remaining>0 AND"
      : 'hash FROM invitations WHERE'
    write = sql(
      db,
      `INSERT INTO users SELECT ?,?,?,?,?,${source} hash=? AND expires>unixepoch()
       ON CONFLICT DO NOTHING`,
      uid,
      name,
      cred.id,
      encode(cred.publicKey),
      cred.counter,
      shared ? row.invite.slice(7) : row.invite,
    )
  } else {
    await limit(db, 'account', proof.id, 12, 600)
    const user = await sql(db, 'SELECT * FROM users WHERE credential=?', proof.id).first()
    check(user, 401, unauthorized)
    let info
    try {
      const answer = await verifyAuthenticationResponse({
        ...validation,
        credential: {
          id: user.credential,
          publicKey: isoBase64URL.toBuffer(user.pub),
          counter: user.counter,
        },
      })
      if (answer.verified) info = answer.authenticationInfo
    } catch {}
    check(info?.userVerified, 401, unauthorized)
    uid = user.id
    name = user.name
    write = sql(
      db,
      'UPDATE users SET counter=? WHERE id=? AND counter=?',
      info.newCounter,
      uid,
      user.counter,
    )
  }
  const ttl = 7 * 86400
  const expiresAt = now() + ttl
  const result = await db.batch([
    write,
    sql(
      db,
      `INSERT INTO sessions
    SELECT ?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM users WHERE id=?)`,
      hash,
      uid,
      tag,
      expiresAt,
      uid,
    ),
  ])
  check(
    result[1].meta.changes === 1,
    409,
    row.name ? '注册未完成，请核对用户名和邀请码或使用已有通行密钥登录。' : '验证已变更，请重新登录。',
  )
  const headers = new Headers()
  headers.append('Set-Cookie', cookie('hub', token, ttl))
  headers.append('Set-Cookie', cookie('proof', '', 0))
  return Response.json(profile(name, tag, expiresAt), { headers })
}

export async function auth(request, env, path, body) {
  const db = env.DB,
    rpID = new URL(env.ORIGIN).hostname
  if (path === 'session' && !body) {
    const user = await identify(request, db, false)
    return Response.json(profile(user.name, user.tag, user.expires))
  }
  if (path === 'logout' && body) {
    fields(body, [])
    const user = await identify(request, db)
    await sql(db, 'DELETE FROM sessions WHERE hash=?', user.hash).run()
    return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie('hub', '', 0) } })
  }
  check(body && ['begin', 'finish'].includes(path), 404, '无此入口')
  await limit(db, 'ip', request.headers.get('CF-Connecting-IP') || 'local', 40, 600)
  return path === 'begin' ? begin(request, db, body, rpID) : finish(request, db, body, env.ORIGIN, rpID)
}
