import { check, fields, sql, uuid, bytes } from './common.mjs'
import { limit } from './auth.mjs'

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
      `SELECT a.channel,a.title,a.admin,
  (SELECT count(*) FROM (SELECT 1 FROM chat_messages m
    WHERE m.channel=a.channel AND m.seq>a.seen AND m.author<>a.uid AND ${visible} LIMIT 100)) AS unread,
  (SELECT sent FROM chat_messages m WHERE m.channel=a.channel AND ${visible} ORDER BY seq DESC LIMIT 1) AS recent
  FROM chat_access a WHERE a.uid=? ORDER BY unread>0 DESC,recent DESC,a.title`,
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
export async function history(request, db, { uid }) {
  const c = request.headers.get('X-Hub-Chat'),
    before = request.headers.get('X-Hub-Before')
  check(valid(c) && (before === null || uuid(before)))
  // Keep messages on the ordered (channel,seq) index. Joining the whole
  // access view here forces a temporary sort of all prior messages.
  const queries = [
    sql(db, `SELECT title,admin FROM chat_access a WHERE ${filter}`, uid, c),
    sql(
      db,
      `SELECT m.id,m.body,m.sent,u.name,m.author=? AS mine,
 m.author<>? AND m.seq>(SELECT seen FROM chat_roster WHERE uid=? AND channel=?) AS unread
 FROM chat_messages m JOIN users u ON u.id=m.author
 WHERE m.channel=? AND m.seq>(SELECT floor FROM chat_access a WHERE ${filter})
 AND ${notHidden('?')} ${before ? 'AND m.seq<(SELECT seq FROM chat_messages WHERE id=? AND channel=?)' : ''}
 ORDER BY m.seq DESC LIMIT 21`,
      uid,
      uid,
      uid,
      c,
      c,
      uid,
      c,
      uid,
      uid,
      ...(before ? [before, c] : []),
    ),
  ]
  if (c.startsWith('g.')) {
    queries.push(
      sql(
        db,
        `SELECT u.name,r.uid=a.uid AS self,r.uid=g.owner AS owner FROM chat_access a
   JOIN chat_roster r ON r.channel=a.channel JOIN users u ON u.id=r.uid JOIN chat_groups g ON g.channel=r.channel
   WHERE ${filter} ORDER BY owner DESC,u.name`,
        uid,
        c,
      ),
    )
    queries.push(
      sql(
        db,
        `SELECT i.ticket,u.name FROM chat_invites i JOIN users u ON i.target=u.id
   WHERE i.channel=? AND ${owner} AND i.expires>unixepoch()`,
        c,
        c,
        uid,
      ),
    )
  }
  const [meta, items, members, pending] = await db.batch(queries)
  check(meta.results.length === 1, 403, denied)
  return {
    ...meta.results[0],
    clock: Date.now(),
    items: items.results.slice(0, 20).reverse(),
    more: items.results.length > 20,
    members: members?.results ?? [],
    pending: pending?.results ?? [],
  }
}

export async function chat(db, { uid, hash }, b, op) {
  const { action, channel: c, ticket } = b
  const keys = (...more) => fields(b, ['time', 'action', ...more])
  const session = 'EXISTS(SELECT 1 FROM sessions WHERE hash=? AND uid=? AND expires>unixepoch())'
  const auth = [hash, uid]
  // Put authorization in the mutation. D1 batch runs both statements in one
  // transaction. A duplicate receipt rolls the mutation back, including triggers.
  async function commit(query, args, reason = denied, code = 403) {
    const [write, receipt] = await db.batch([
      sql(db, query + ' AND ' + session, ...args, ...auth),
      sql(
        db,
        'INSERT INTO social_ops SELECT ?,?,?,unixepoch()+900 WHERE changes()=1',
        uid,
        op.id,
        op.signature,
      ),
    ])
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
    const quota = `coalesce((SELECT total FROM chat_days WHERE day=unixepoch()/86400),0)<600
    AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE author=? AND sent>unixepoch()-60 LIMIT 1 OFFSET 19)
    AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE author=? AND sent>=unixepoch()/86400*86400 LIMIT 1 OFFSET 239)`
    return commit(
      `INSERT INTO chat_messages(id,channel,author,body,sent)
    SELECT ?,channel,uid,?,unixepoch() FROM chat_access a WHERE ${filter} AND ${quota}`,
      [crypto.randomUUID(), text, uid, c, uid, uid],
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
