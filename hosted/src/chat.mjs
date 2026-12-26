import { check, fields, sql, uuid, bytes, digest, now } from './common.mjs'
import { limit, limitStatement } from './auth.mjs'

const denied = '会话不可用，或你已不在其中。'
const notHidden = (viewer) => `m.sent>unixepoch()-604800 AND NOT EXISTS(
 SELECT 1 FROM social_links b WHERE b.a=min(${viewer},m.author) AND b.b=max(${viewer},m.author)
 AND (b.block_a=1 OR b.block_b=1))`
const visible = 'm.seq>a.floor AND ' + notHidden('a.uid')
const filter = `a.uid=? AND a.channel=?`
const owner = 'EXISTS(SELECT 1 FROM chat_groups WHERE channel=? AND owner=?)'
const friend = `l.state='friend' AND l.block_a=0 AND l.block_b=0`
const space = "(SELECT count(*) FROM chat_roster WHERE uid=? AND channel GLOB 'g.*')<8"
const floor = 'coalesce((SELECT max(seq) FROM chat_messages),0)'
const valid = (c) => typeof c === 'string' && /^[dgt]\./.test(c) && uuid(c.slice(2))

function clean(raw, max) {
  check(
    typeof raw === 'string' &&
      raw.isWellFormed() &&
      !/[\x00-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(raw),
  )
  const text = raw.trim().normalize('NFC')
  check(
    text &&
      [...text].length <= max &&
      bytes(text).length <= 1200 &&
      (max === 400 || !text.includes('\n')),
    422,
    '文本为空或过长。',
  )
  return text
}

// Included in the existing authenticated notification batch. Never return message previews.
export function chatIndex(db, uid) {
  return [
    sql(
      db,
      `WITH summary AS MATERIALIZED (SELECT a.channel,a.title,a.admin,
  (SELECT count(*) FROM (SELECT 1 FROM chat_messages m
    WHERE m.channel=a.channel AND m.seq>max(a.seen,a.floor) AND m.author<>a.uid
    AND m.sent>unixepoch()-604800 AND m.author NOT IN (
      SELECT b FROM social_links WHERE a=? AND (block_a=1 OR block_b=1)
      UNION ALL SELECT a FROM social_links WHERE b=? AND (block_a=1 OR block_b=1)
    ) ORDER BY seq DESC LIMIT 100)) AS unread,
  (SELECT sent FROM chat_messages m WHERE m.channel=a.channel AND ${visible} ORDER BY seq DESC LIMIT 1) AS recent
  FROM chat_access a WHERE a.uid=?) SELECT * FROM summary ORDER BY unread>0 DESC,recent DESC,title`,
      uid,
      uid,
      uid,
    ),
    sql(
      db,
      `SELECT i.ticket,g.title,u.name FROM chat_invites i JOIN chat_groups g ON g.channel=i.channel
 JOIN users u ON u.id=g.owner JOIN social_links l ON l.stamp=i.stamp AND ${friend}
 WHERE i.target=? AND i.expires>unixepoch() ORDER BY i.expires DESC LIMIT 24`,
      uid,
    ),
  ]
}
// The snapshot is a comparison hint, never evidence of access. Derive a new
// fingerprint on each poll from *current* membership, both block directions,
// the newest visible message and the signed-in user's page boundary.
// Do not send raw block state or the database sequence to a client.
export async function history(request, db, { uid }) {
  const c = request.headers.get('X-Hub-Chat'),
    before = request.headers.get('X-Hub-Before'),
    manage = request.headers.get('X-Hub-Manage'),
    snapshot = request.headers.get('X-Hub-Snapshot')
  check(valid(c) && (before === null || uuid(before)))
  if (manage !== null) {
    check(manage === '1' && c.startsWith('g.') && before === null && snapshot === null)
    const [meta, members, pending] = await db.batch([
      sql(db, `SELECT title,admin FROM chat_access a WHERE ${filter}`, uid, c),
      sql(
        db,
        `SELECT u.name,r.uid=a.uid AS self,r.uid=g.owner AS owner FROM chat_access a
   JOIN chat_roster r ON r.channel=a.channel JOIN users u ON u.id=r.uid JOIN chat_groups g ON g.channel=r.channel
   WHERE ${filter} ORDER BY owner DESC,u.name`,
        uid,
        c,
      ),
      sql(
        db,
        `SELECT i.ticket,u.name FROM chat_invites i JOIN users u ON i.target=u.id
   WHERE i.channel=? AND ${owner} AND i.expires>unixepoch()`,
        c,
        c,
        uid,
      ),
    ])
    check(meta.results.length === 1, 403, denied)
    return {
      ...meta.results[0],
      clock: Date.now(),
      members: members.results,
      pending: pending.results,
    }
  }
  const bound = before ? 'AND m.seq<(SELECT seq FROM chat_messages WHERE id=? AND channel=?)' : ''
  const args = before ? [before, c] : []
  const where = `m.channel=? AND m.seq>(SELECT floor FROM chat_access a WHERE ${filter})
 AND ${notHidden('?')} ${bound} ORDER BY m.seq DESC`
  const scope = [c, uid, c, uid, uid, ...args]
  const meta = `SELECT title,admin,floor,
  (SELECT group_concat(stamp) FROM social_links WHERE a=a1.uid AND (block_a=1 OR block_b=1)) AS lhs,
  (SELECT group_concat(stamp) FROM social_links WHERE b=a1.uid AND (block_a=1 OR block_b=1)) AS rhs,
  ${c.startsWith('g.') ? '(SELECT count(*) FROM chat_roster WHERE channel=a1.channel)' : '0'} AS size`
  const access = ' FROM chat_access a1 WHERE a1.uid=? AND a1.channel=?'
  const token = async (row, latest, until) =>
    until +
    '.' +
    (await digest(
      JSON.stringify([
        uid,
        c,
        before,
        row.title,
        row.admin,
        row.floor,
        row.lhs,
        row.rhs,
        row.size,
        latest,
        until,
      ]),
    ))
  if (snapshot !== null) {
    check(/^\d{10}\.[\w-]{43}$/.test(snapshot))
    const until = Number(snapshot.slice(0, 10))
    if (until > now()) {
      const row = await sql(
        db,
        meta +
          `, (SELECT m.id FROM chat_messages m WHERE m.channel=a1.channel AND m.seq>a1.floor
      AND ${notHidden('a1.uid')} ${bound} ORDER BY m.seq DESC LIMIT 1) AS latest` +
          access,
        ...args,
        uid,
        c,
      ).first()
      check(row, 403, denied)
      if (snapshot === (await token(row, row.latest, until)))
        return { same: true, clock: Date.now() }
    }
  }
  // Re-read authorization and content in the same transaction, even after a
  // mismatched fingerprint. Only this branch ever returns message text.
  const [info, items] = await db.batch([
    sql(db, meta + access, uid, c),
    sql(
      db,
      `SELECT m.id,m.body,m.sent,u.name,m.author=? AS mine,
 m.author<>? AND m.seq>(SELECT seen FROM chat_roster WHERE uid=? AND channel=?) AS unread
 FROM chat_messages m JOIN users u ON u.id=m.author WHERE ${where} LIMIT 21`,
      uid,
      uid,
      uid,
      c,
      ...scope,
    ),
  ])
  const row = info.results[0]
  check(row, 403, denied)
  const until = Math.min(now(), ...items.results.map((x) => x.sent)) + 604800
  return {
    title: row.title,
    admin: row.admin,
    size: row.size,
    clock: Date.now(),
    snapshot: await token(row, items.results[0]?.id ?? null, until),
    items: items.results.slice(0, 20).reverse(),
    more: items.results.length > 20,
  }
}

export async function chat(db, { uid, hash }, b, op) {
  const { action, channel: c, ticket } = b
  const keys = (...more) => fields(b, ['time', 'action', ...more])
  const session = 'EXISTS(SELECT 1 FROM sessions WHERE hash=? AND uid=? AND expires>unixepoch())'
  const auth = [hash, uid]
  // Put authorization in the mutation. D1 batch runs all statements in one
  // transaction. A duplicate receipt rolls the mutation back, including triggers.
  async function commit(query, args, reason = denied, code = 403) {
    const statements = [
      sql(db, query + ' AND ' + session, ...args, ...auth),
      sql(
        db,
        'INSERT INTO social_ops SELECT ?,?,?,unixepoch()+900 WHERE changes()=1',
        uid,
        op.id,
        op.signature,
      ),
    ]
    if (action === 'send') {
      // changes() gates the insert on the immediately preceding quota update.
      // A replay is a no-op but still consumes the general write budget.
      statements.unshift(await limitStatement(db, 'write', uid, 120, 60))
    }
    const results = await db.batch(statements)
    if (action === 'send') check(results.shift().results.length, 429, '请求频繁，请稍后再试。')
    const [write, receipt] = results
    if (
      !write.meta.changes &&
      action === 'send' &&
      (await sql(
        db,
        `SELECT 1 FROM chat_access a WHERE ${filter} AND ${session}`,
        uid,
        c,
        ...auth,
      ).first())
    )
      check(false, 429, '发送过快或今日聊天额度已用完，请稍后再试。')
    check(write.meta.changes && receipt.meta.changes, code, reason)
  }
  const room = (...extra) => {
    keys('channel', ...extra)
    check(valid(c))
  }
  const group = (...extra) => {
    room(...extra)
    check(c.startsWith('g.'))
  }
  if (action === 'send') {
    room('text')
    const text = clean(b.text, 400)
    // Counts and authorization are part of the same conditional insert.
    // The covering index bounds each probe, even for a busy channel.
    const quota = `changes()=1 AND NOT EXISTS (SELECT 1 FROM social_ops WHERE uid=? AND request=?)
    AND coalesce((SELECT total FROM chat_days WHERE day=unixepoch()/86400),0)<600
    AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE author=? AND sent>unixepoch()-60 LIMIT 1 OFFSET 19)
    AND coalesce((SELECT total FROM chat_sender_day WHERE author=? AND day=unixepoch()/86400),0)<240`
    return commit(
      `INSERT INTO chat_messages(id,channel,author,body,sent)
    SELECT ?,?,?,?,unixepoch() WHERE ${quota} AND EXISTS(SELECT 1 FROM chat_access a WHERE ${filter})`,
      [crypto.randomUUID(), c, uid, text, uid, op.id, uid, uid, uid, c],
    )
  }
  if (action === 'read' || action === 'report') {
    room('message')
    check(uuid(b.message))
    const selection = `FROM chat_access a JOIN chat_messages m ON m.channel=a.channel
     WHERE ${filter} AND m.id=? AND m.author<>a.uid AND ${visible}`
    if (action === 'report') {
      await limit(db, 'chat-report', uid, 5, 86400)
      return commit(
        `INSERT OR IGNORE INTO chat_reports SELECT m.id,a.uid,unixepoch() ${selection}`,
        [uid, c, b.message],
        '该消息不可用或已经举报。',
        409,
      )
    }
    await limit(db, 'chat-receive', uid, 40, 60)
    // Acknowledgements are monotone. Avoid writing a separate idempotency
    // record for every reader of every group message.
    const result = await sql(
      db,
      `UPDATE chat_roster SET seen=(SELECT seq FROM chat_messages WHERE id=?)
    WHERE uid=? AND channel=? AND EXISTS(SELECT 1 ${selection} AND m.seq>a.seen) AND ${session}`,
      b.message,
      uid,
      c,
      uid,
      c,
      b.message,
      ...auth,
    ).run()
    if (!result.meta.changes)
      check(
        await sql(
          db,
          `SELECT 1 ${selection} AND m.seq<=a.seen AND ${session}`,
          uid,
          c,
          b.message,
          ...auth,
        ).first(),
        403,
        denied,
      )
    return
  }
  await limit(db, 'chat-management', uid, 30, 600)
  if (action === 'create') {
    keys('title')
    const title = clean(b.title, 24)
    await limit(db, 'chat-create', uid, 4, 86400)
    const channel = 'g.' + crypto.randomUUID()
    await commit(
      `INSERT INTO chat_groups SELECT ?,?,? WHERE ${space}`,
      [channel, uid, title, uid],
      '每人最多加入 8 个群。',
      409,
    )
    return { channel }
  }
  if (action === 'invite') {
    group('stamp')
    check(uuid(b.stamp))
    const edge = await sql(
      db,
      `SELECT CASE WHEN a=? THEN b ELSE a END AS target FROM social_links l
    WHERE stamp=? AND ? IN (a,b) AND ${friend} AND ${owner}`,
      uid,
      b.stamp,
      uid,
      c,
      uid,
    ).first()
    check(edge, 403, denied)
    const peer = edge.target
    await limit(db, 'chat-invite', uid, 20, 86400)
    await limit(db, 'chat-pair', uid + '|' + peer, 3, 86400)
    await limit(db, 'chat-target', peer, 24, 86400)
    await sql(db, 'DELETE FROM chat_invites WHERE channel=? AND expires<=unixepoch()', c).run()
    return commit(
      `INSERT OR IGNORE INTO chat_invites SELECT ?,?,?,?,unixepoch()+86400
    WHERE ${owner} AND EXISTS(SELECT 1 FROM social_links l WHERE stamp=? AND ${friend})
    AND NOT EXISTS(SELECT 1 FROM chat_roster WHERE uid=? AND channel=?)
    AND (SELECT count(*) FROM chat_roster WHERE channel=?)+(SELECT count(*) FROM chat_invites WHERE channel=?)<12`,
      [crypto.randomUUID(), c, peer, b.stamp, c, uid, b.stamp, peer, c, c, c],
      '邀请已发送、好友关系已变或群已满。',
      409,
    )
  }
  if (action === 'accept' || action === 'decline' || action === 'cancel') {
    keys('ticket')
    check(uuid(ticket))
    if (action === 'cancel')
      return commit(
        `DELETE FROM chat_invites WHERE ticket=? AND channel IN(SELECT channel FROM chat_groups WHERE owner=?)`,
        [ticket, uid],
      )
    if (action === 'decline')
      return commit('DELETE FROM chat_invites WHERE ticket=? AND target=?', [ticket, uid])
    return commit(
      `INSERT INTO chat_roster(uid,channel,floor)
    SELECT i.target,i.channel,${floor} FROM chat_invites i JOIN social_links l ON l.stamp=i.stamp AND ${friend}
    WHERE i.ticket=? AND i.target=? AND i.expires>unixepoch() AND ${space}
    AND (SELECT count(*) FROM chat_roster r WHERE r.channel=i.channel)<12`,
      [ticket, uid, uid],
      '邀请无效或加入的群已达上限。',
    )
  }
  if (action === 'rename') {
    group('title')
    return commit('UPDATE chat_groups SET title=? WHERE channel=? AND owner=?', [
      clean(b.title, 24),
      c,
      uid,
    ])
  }
  if (action === 'kick') {
    group('name')
    check(typeof b.name === 'string' && b.name.length <= 64)
    return commit(
      `DELETE FROM chat_roster WHERE channel=? AND uid=(SELECT id FROM users WHERE name=?) AND uid<>? AND ${owner}`,
      [c, b.name, uid, c, uid],
    )
  }
  if (action === 'leave') {
    group()
    return commit(`DELETE FROM chat_roster WHERE uid=? AND channel=? AND NOT ${owner}`, [
      uid,
      c,
      c,
      uid,
    ])
  }
  if (action === 'close') {
    group()
    return commit('DELETE FROM chat_groups WHERE channel=? AND owner=?', [c, uid])
  }
  check(false)
}
