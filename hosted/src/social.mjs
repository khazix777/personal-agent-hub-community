import { chat, chatIndex, history } from './chat.mjs'
import { check, digest, fields, now, sql, uuid } from './common.mjs'
import { limit } from './auth.mjs'
import { table } from './tables.mjs'

// Cheap per-isolate guard for authenticated read bursts. Durable rate limits
// for directory probes and writes are enforced separately in D1.
const readers = new Map()
function throttle(uid) {
  const window = Math.floor(now() / 60)
  let r = readers.get(uid)
  if (!r || r.window !== window) {
    if (readers.size >= 512) readers.delete(readers.keys().next().value)
    readers.set(uid, (r = { window, count: 0 }))
  }
  check(++r.count <= 150, 429, '同步过于频繁，请稍后重试。')
}
const unavailable = '找不到此用户或暂时不能联系。'
const stale = '关系已变化，请刷新后核对。'
function kind(row, uid) {
  if (!row) return 'none'
  if (row.a === uid ? row.block_a : row.block_b) return 'blocked'
  if (row.block_a || row.block_b) return 'hidden'
  if (row.state === 'pending')
    return row.expires <= now() ? 'none' : row.owner === uid ? 'sent' : 'received'
  return row.state
}
async function inbox(db, uid) {
  const [links, invites, membership, channels, invitations] = await db.batch([
    sql(
      db,
      `SELECT a,b,owner,block_a,block_b,state,stamp,expires,name FROM social_links l
 JOIN users u ON u.id=CASE WHEN a=? THEN b ELSE a END
 WHERE (a=? OR b=?) AND (state<>'none' OR block_a=1 OR block_b=1) ORDER BY name`,
      uid,
      uid,
      uid,
    ),
    sql(
      db,
      `SELECT name,i.ticket,i.seat,i.expires FROM table_invites i JOIN friend_tables t ON t.id=i.room
 JOIN users u ON u.id=t.host WHERE target=? AND i.expires>unixepoch() AND t.expires>unixepoch() ORDER BY i.expires DESC LIMIT 40`,
      uid,
    ),
    sql(
      db,
      `SELECT m.seat FROM table_members m JOIN friend_tables t ON t.id=m.room WHERE uid=? AND t.expires>unixepoch()`,
      uid,
    ),
    ...chatIndex(db, uid),
  ])
  return {
    channels: channels.results,
    groups: invitations.results,
    links: links.results.flatMap((row) => {
      const status = kind(row, uid)
      return ['none', 'hidden'].includes(status)
        ? []
        : [{ name: row.name, status, stamp: row.stamp }]
    }),
    invites: invites.results,
    inRoom: membership.results.length > 0,
    clock: Date.now(),
  }
}
async function friend(db, user, body, op) {
  const { uid, hash } = user
  const { action, name, stamp } = body
  if (!op) fields(body, ['name'])
  else fields(body, ['name', 'action', 'stamp', 'time'])
  check(typeof name === 'string' && /^[\p{L}\p{N}_-]{3,32}$/u.test(name))
  const allowed = {
    request: ['none'],
    accept: ['received'],
    reject: ['received'],
    cancel: ['sent'],
    remove: ['friend'],
    block: ['received', 'sent', 'friend', 'none'],
    unblock: ['blocked'],
  }
  if (op) check(typeof action === 'string' && Object.hasOwn(allowed, action))
  // Only explicit exact searches and new contact attempts may look up an
  // arbitrary name. All other actions must first qualify the caller's edge.
  const fresh = op && stamp === null && ['request', 'block'].includes(action)
  if (fresh) await limit(db, 'name-day', uid, 60, 86400)
  const existing = op && !fresh
  if (existing) check(uuid(stamp), 409, stale)
  const other = existing
    ? await sql(
        db,
        `SELECT u.name,u.id FROM social_links l JOIN users u
      ON u.id=CASE WHEN l.a=? THEN l.b ELSE l.a END
      WHERE l.stamp=? AND ? IN(l.a,l.b) AND u.name=?`,
        uid,
        stamp,
        uid,
        name.normalize('NFC'),
      ).first()
    : await sql(db, 'SELECT id,name FROM users WHERE name=?', name.normalize('NFC')).first()
  if (existing) check(other, 409, stale)
  check(other && other.id !== uid, 404, unavailable)
  const [a, b] = [uid, other.id].sort()
  const row = await sql(db, 'SELECT * FROM social_links WHERE a=? AND b=?', a, b).first()
  const status = kind(row, uid)
  if (!op) {
    check(status !== 'hidden', 404, unavailable)
    return { name: other.name, status, stamp: status === 'none' ? null : row.stamp }
  }
  check(status !== 'hidden', 404, unavailable)
  check(
    allowed[action].includes(status) &&
      ((status === 'none' && stamp === null) || stamp === row?.stamp),
    409,
    stale,
  )
  if (action === 'request') {
    check(!row || row.cooldown <= now(), 429, '暂时不能重复申请，请稍后再试。')
    await limit(db, 'add-friend', uid, 12, 3600)
    await limit(db, 'friend-inbox', other.id, 24, 3600)
  }
  const state = action === 'accept' ? 'friend' : action === 'request' ? 'pending' : 'none'
  const blocks = [row?.block_a ?? 0, row?.block_b ?? 0]
  if (action === 'block' || action === 'unblock')
    blocks[Number(uid === b)] = Number(action === 'block')
  const cooldown = now() + (action === 'reject' || action === 'remove' ? 86400 : 300)
  const receipt = [uid, op.id, op.signature]
  const values = [state, uid, crypto.randomUUID(), ...blocks, now() + 604800, cooldown, ...receipt]
  const session = 'EXISTS(SELECT 1 FROM sessions WHERE hash=? AND uid=? AND expires>unixepoch())'
  const roomForContact = `(SELECT count(*) FROM social_links WHERE (a=? OR b=?) AND (state='friend' OR (state='pending' AND expires>unixepoch())))<120`
  const capacity = action === 'request' ? ' AND ' + roomForContact + ' AND ' + roomForContact : ''
  const capArgs = capacity ? [uid, uid, other.id, other.id] : []
  if (!row)
    return execute(
      sql(
        db,
        `INSERT INTO social_links
 SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${session}${capacity} ON CONFLICT(a,b) DO NOTHING`,
        a,
        b,
        ...values,
        hash,
        uid,
        ...capArgs,
      ),
      stale,
    )
  return execute(
    sql(
      db,
      `UPDATE social_links SET state=?,owner=?,stamp=?,block_a=?,block_b=?,expires=?,cooldown=?,writer=?,request=?,signature=?
 WHERE stamp=? AND ${session} AND (?<>1 OR expires>unixepoch())${capacity}`,
      ...values,
      row.stamp,
      hash,
      uid,
      Number(action === 'accept'),
      ...capArgs,
    ),
    stale,
  )
}
async function execute(statement, message) {
  const result = await statement.run()
  check(result.meta.changes, 409, message)
  return { ok: true }
}

export async function social(request, db, user, path, body) {
  const { uid } = user
  if (!body) {
    check(path !== 'friends/search', 405)
    throttle(uid)
    if (path === 'chat') return Response.json(await history(request, db, user))
    return Response.json(
      path === 'friends'
        ? await inbox(db, uid)
        : await table(db, user, null, null, request.headers.get('X-Hub-Table')),
    )
  }
  if (path === 'friends/search') {
    await limit(db, 'exact-name', uid, 15, 600)
    await limit(db, 'name-day', uid, 60, 86400)
    return Response.json(await friend(db, user, body))
  }
  if (path === 'chat' && body.action === 'send') throttle(uid)
  const id = request.headers.get('Idempotency-Key')
  check(
    uuid(id) && Number.isSafeInteger(body.time) && Math.abs(body.time - Date.now()) < 300000,
    409,
    '请求已过期，请刷新后重试。',
  )
  // A read cursor only advances to a visible message. Replays are a no-op.
  if (path === 'chat' && body.action === 'read') {
    await chat(db, user, body)
    return Response.json({ ok: true })
  }
  const signature = await digest(JSON.stringify([path, body]))
  const receipt = sql(db, 'SELECT signature FROM social_ops WHERE uid=? AND request=?', uid, id)
  const replay = (row) => {
    if (!row) return false
    check(row.signature === signature, 409, '操作编号已使用。')
    return true
  }
  const reply = async () => Response.json(path === 'table' ? await table(db, user) : { ok: true })
  // For sends, use the receipt uniqueness constraint in the write batch.
  // A conflict rolls back the entire transaction. Only failures probe for replay.
  if (path !== 'chat' || body.action !== 'send') {
    const cleanup = sql(
      db,
      'DELETE FROM social_ops WHERE rowid IN (SELECT rowid FROM social_ops WHERE expires<unixepoch() LIMIT 8)',
    )
    const [prior] = await db.batch([receipt, cleanup])
    if (replay(prior.results[0])) return reply()
  }
  if (path === 'friends') await limit(db, 'contacts', uid, 30, 600)
  try {
    const op = { id, signature }
    if (path === 'chat') return Response.json((await chat(db, user, body, op)) ?? { ok: true })
    if (path === 'friends') await friend(db, user, body, op)
    else {
      const committed = await table(db, user, body, op)
      if (committed) return Response.json(committed)
    }
  } catch (error) {
    if (!replay(await receipt.first())) throw error
  }
  return reply()
}
