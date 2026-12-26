import { check, fields, sql, uuid, now } from './common.mjs'
import { limit } from './auth.mjs'
import { deal, act, observe, chooseOpponent } from './poker.mjs'

const conflict = '牌桌已变化，请同步后再操作。'
const denied = '当前不能执行此操作。'
const invitation = '邀请已失效或席位已变化。'
const seated = (s) => Boolean(s?.uid || s?.ai)
const session = 'EXISTS(SELECT 1 FROM sessions WHERE hash=? AND uid=? AND expires>unixepoch())'
const available = 'NOT EXISTS(SELECT 1 FROM table_members WHERE uid=?)'
const alive = 't.expires>unixepoch()'
const ttl = 43200
const lease = 90
const styles = ['', '松跟', '稳健', '谨慎', '进取']
const lock = (t) => Boolean(t.game.hand && !t.game.hand.done)

async function load(db, uid, ticket, known) {
  // A cursor is only a transfer hint. Always authorize via the caller's current
  // membership. Invitations can expire or be revoked without a room version bump.
  const projection = known
    ? `t.id,t.host,t.version,t.seen,t.seats,
       CASE WHEN ?=t.id||'.'||t.version AND instr(t.seats,'"ticket":')=0
       THEN NULL ELSE t.game END AS game`
    : 't.*'
  const query = ticket
    ? `SELECT t.* FROM table_invites i JOIN friend_tables t ON i.room=t.id WHERE i.target=? AND i.ticket=? AND i.expires>unixepoch() AND ${alive}`
    : `SELECT ${projection} FROM table_members m JOIN friend_tables t ON m.room=t.id WHERE m.uid=? AND ${alive}`
  const t = await sql(
    db,
    query,
    ...(known ? [known] : []),
    uid,
    ...(ticket ? [ticket] : []),
  ).first()
  if (!t || t.game === null) return t
  t.game = JSON.parse(t.game)
  t.seats = JSON.parse(t.seats)
  // Deleted links, blocks and expired tickets free the seat even without an open browser.
  if (t.seats.some((s) => s?.ticket)) {
    const { results } = await sql(
      db,
      'SELECT ticket FROM table_invites WHERE room=? AND expires>unixepoch()',
      t.id,
    ).all()
    const live = new Set(results.map((r) => r.ticket))
    t.seats = t.seats.map((s) => (s?.ticket && !live.has(s.ticket) ? null : s))
  }
  return t
}
function view(t, uid) {
  const clock = Date.now()
  if (!t) return { clock, room: null }
  const status = {
    clock,
    room: t.id,
    version: t.version,
    claim: uid !== t.host && t.seen + lease <= now(),
    seen: uid === t.host ? t.seen : null,
  }
  if (t.game === null) return { ...status, unchanged: true }
  const me = t.seats.findIndex((s) => s?.uid === uid),
    host = t.host === uid
  check(me !== -1, 403, denied)
  const { hand: h, bank, due, last } = t.game
  const active = lock(t)
  // Never serialize the stored object, private IDs, event stream, deck or other hands.
  const mine = h && t.game.dealt[me] === uid
  const publicHand = h && observe(h, mine ? me : -1)
  const showdown = h?.done && h.seats.filter((s) => !s.folded).length > 1
  const seats = t.seats.map((s, i) => {
    const p = h?.seats[i],
      playing = p?.cards.length
    const own = mine && i === me
    const name = s?.uid
      ? s.name
      : s?.ai
        ? 'AI · ' + styles[s.ai]
        : s?.left
          ? '已离席'
          : s?.target
            ? host
              ? s.name
              : '已邀请'
            : ''
    return {
      name,
      seat: i,
      ai: s?.ai ?? 0,
      host: !!s?.uid && s.uid === t.host,
      state: s?.uid
        ? !h || t.game.dealt[i] === s.uid
          ? 'player'
          : 'waiting'
        : s?.ai
          ? 'bot'
          : s?.left
            ? 'left'
            : s?.target
              ? 'pending'
              : 'empty',
      stack: active && playing ? p.stack : bank[i],
      paid: p?.paid ?? 0,
      bet: p?.street ?? 0,
      cards: own || (showdown && !p.folded) ? p.cards : [],
      folded: !!(playing && p.folded),
      dealt: !!playing,
      last: last[i] ?? '',
    }
  })
  return {
    ...status,
    me,
    host,
    seats,
    due,
    phase: active ? 'play' : h ? 'done' : 'lobby',
    hand: h
      ? {
          number: h.number,
          street: publicHand.street,
          actor: h.actor,
          button: h.button,
          small: h.small,
          big: h.big,
          pot: publicHand.pot,
          board: h.board,
          actions: mine ? publicHand.actions : {},
          pots: h.pots,
          gift: h.gift ?? null,
        }
      : null,
  }
}
function checkFunds(t) {
  const { hand, bank } = t.game
  const total = bank.reduce((sum, amount, i) => {
    const p = hand?.seats[i]
    const value = lock(t) && p?.cards.length ? p.stack + p.paid : amount
    check(Number.isSafeInteger(value) && value >= 0, 503, '牌桌余额异常，已停止操作。')
    return sum + value
  }, 0)
  check(total === 500 * t.seats.length, 503, '牌桌余额异常，已停止操作。')
}
function schedule(t) {
  const g = t.game,
    h = g.hand
  if (h.done) {
    h.seats.forEach((p, i) => {
      if (p.cards.length) g.bank[i] = p.stack
      if (t.seats[i]?.left) t.seats[i] = null
    })
    g.due = null
  } else g.due = Date.now() + (t.seats[h.actor]?.uid ? 45000 : 1500)
}
function start(t) {
  const g = t.game
  // A pending reservation is never a participant. Fill only the shortfall.
  t.seats = t.seats.map((s) => (s?.ticket ? null : s))
  const count = () => t.seats.filter((s, i) => seated(s) && g.bank[i] > 0).length
  for (let i = 0; i < t.seats.length && count() < 4; i++)
    if (!t.seats[i] && g.bank[i]) t.seats[i] = { ai: 1 + (i % 4) }
  check(
    count() >= 2 && t.seats.some((s, i) => s?.uid && g.bank[i]),
    409,
    '剩余可用席位不足，请离开后重建牌桌。',
  )
  const stacks = g.bank.map((n, i) => (seated(t.seats[i]) ? n : 0))
  g.hand = deal(stacks, g.hand ?? undefined)
  g.dealt = t.seats.map((s, i) => (stacks[i] ? (s?.uid ?? null) : null))
  g.last = []
  schedule(t)
}
function move(t, action, amount, forced = false) {
  const g = t.game,
    h = g.hand,
    i = h.actor
  act(h, i, action, amount)
  g.last[i] =
    (forced ? '超时 · ' : '') +
    { check: '过牌', fold: '弃牌', call: '跟注', raise: '加至 ' + amount }[action]
  h.seats.forEach((p, j) => {
    if (i !== j && t.seats[j]?.ai && !p.folded)
      g.memory[j] = g.memory[j] * 0.88 + (action === 'raise' ? 0.06 : -0.03) * 0.12
  })
  schedule(t)
}
function tick(t) {
  const g = t.game,
    h = g.hand
  check(lock(t) && Date.now() >= g.due, 409, conflict)
  const i = h.actor,
    s = t.seats[i],
    v = observe(h, i)
  if (s?.ai) {
    Object.assign(v.seats[i], { profile: s.ai, mood: h.seats[i].mood })
    const [method, amount] = chooseOpponent(v, i, g.memory[i])
    move(t, method, amount)
  } else {
    move(t, v.actions.check ? 'check' : 'fold', undefined, !!s?.uid)
  }
}
function migrateHost(t, next) {
  t.host = next
  t.seats = t.seats.map((s) => (s?.ticket ? null : s))
  t.seen = now()
}
function depart(t, i) {
  const uid = t.seats[i].uid
  t.seats[i] = lock(t) && t.game.hand.seats[i].cards.length ? { left: true } : null
  if (t.host === uid) migrateHost(t, t.seats.find((s) => s?.uid)?.uid ?? null)
  if (lock(t) && t.game.hand.actor === i) t.game.due = Date.now() + 1500
  if (!t.host) {
    t.seats.fill(null)
    t.game = { closed: true }
  }
}

export async function table(db, user, b, op, known) {
  const { uid, hash, name } = user
  if (!b) {
    if (known !== null && known !== undefined)
      check(
        known.length <= 53 && uuid(known.slice(0, 36)) && /^\.[1-9]\d*$/.test(known.slice(36)),
      )
    return view(await load(db, uid, null, known), uid)
  }
  const { action, seat, version, room, ticket } = b
  const receipt = [uid, op.id, op.signature]
  const joining = action === 'accept' || action === 'decline'
  if (joining || action === 'create') {
    await limit(db, 'table-entry', uid, 24, 3600)
    await sql(
      db,
      'DELETE FROM friend_tables WHERE id IN (SELECT id FROM friend_tables WHERE expires<=unixepoch() ORDER BY expires LIMIT 12)',
    ).run()
    await sql(
      db,
      'DELETE FROM friend_tables WHERE id=(SELECT room FROM table_members WHERE uid=?) AND expires<=unixepoch()',
      uid,
    ).run()
  }
  if (action === 'create') {
    fields(b, ['time', 'action', 'capacity'])
    const n = b.capacity
    check(Number.isInteger(n) && n >= 4 && n <= 8)
    await limit(db, 'table-create', uid, 10, 3600)
    const seats = Array(n).fill(null)
    seats[0] = { uid, name }
    const game = {
      bank: Array(n).fill(500),
      memory: Array(n).fill(0),
      last: [],
      hand: null,
      due: null,
    }
    const result = await sql(
      db,
      `INSERT INTO friend_tables SELECT ?,1,?,unixepoch(),unixepoch()+?, ?,?,?,?,?
  WHERE ${session} AND ${available}`,
      crypto.randomUUID(),
      uid,
      ttl,
      JSON.stringify(seats),
      JSON.stringify(game),
      ...receipt,
      hash,
      uid,
      uid,
    ).run()
    check(result.meta.changes, 409, '已有牌桌，请先返回或离席。')
    return
  }
  if (joining) {
    fields(b, ['time', 'action', 'ticket'])
    check(uuid(ticket))
  } else check(uuid(room) && Number.isSafeInteger(version))
  const t = await load(db, uid, joining ? ticket : null)
  check(t, 403, joining ? invitation : denied)
  const owner = uid === t.host,
    i = t.seats.findIndex((s) => s?.uid === uid)
  const allowed = (...extra) => fields(b, ['time', 'action', 'version', 'room', ...extra])
  let guard = '',
    args = []
  const oldHost = t.host
  if (joining) {
    const index = t.seats.findIndex((s) => s?.ticket === ticket && s.target === uid)
    check(index >= 0, 409, invitation)
    guard =
      ' AND EXISTS(SELECT 1 FROM table_invites WHERE ticket=? AND target=? AND room=? AND expires>unixepoch())'
    args = [ticket, uid, t.id]
    if (action === 'accept') {
      guard +=
        ' AND ' +
        available +
        ` AND NOT EXISTS(SELECT 1 FROM table_members m JOIN social_links l
     ON l.a=min(m.uid,?) AND l.b=max(m.uid,?) WHERE m.room=? AND (l.block_a=1 OR l.block_b=1))`
      args.push(uid, uid, uid, t.id)
      t.seats[index] = { uid, name }
    } else t.seats[index] = null
  } else {
    check(room === t.id && i >= 0, 403, denied)
    if (action === 'pulse') {
      allowed()
      check(owner, 403, denied)
      await sql(
        db,
        `UPDATE friend_tables SET seen=unixepoch() WHERE id=? AND host=? AND seen<=unixepoch()-30 AND ${session}`,
        room,
        uid,
        hash,
        uid,
      ).run()
      return
    }
    if (action === 'tick' && version !== t.version) return view(t, uid)
    check(version === t.version, 409, conflict)
    if (['invite', 'clear', 'bot'].includes(action)) {
      allowed('seat', ...(action === 'invite' ? ['name'] : action === 'bot' ? ['style'] : []))
      check(owner, 403, denied)
      check(Number.isInteger(seat) && seat >= 0 && seat < t.seats.length)
      const prev = t.seats[seat]
      check(
        !prev?.uid && !prev?.left && (!lock(t) || !t.game.hand.seats[seat].cards.length),
        409,
        '本手已占用该座位。',
      )
      if (action === 'clear') {
        check(prev?.ticket || prev?.ai)
        t.seats[seat] = null
      } else if (action === 'bot') {
        check(!prev?.ticket, 409, '请先撤回邀请。')
        check(Number.isInteger(b.style) && b.style >= 1 && b.style <= 4 && t.game.bank[seat] > 0)
        t.seats[seat] = { ai: b.style }
      } else {
        check(!prev && typeof b.name === 'string' && b.name.length <= 64 && t.game.bank[seat] > 0)
        const target = await sql(
          db,
          `SELECT u.id,u.name,l.stamp FROM users u JOIN social_links l
         ON l.a=min(?,u.id) AND l.b=max(?,u.id) WHERE u.name=? AND l.state='friend'`,
          uid,
          uid,
          b.name,
        ).first()
        check(
          target && !t.seats.some((s) => s?.uid === target.id || s?.target === target.id),
          409,
          '只能邀请尚未入席的好友。',
        )
        await limit(db, 'room-invite', uid, 30, 3600)
        await limit(db, 'target-invite', target.id, 20, 3600)
        await limit(db, 'pair-invite', uid + '|' + target.id, 3, 600)
        t.seats[seat] = {
          target: target.id,
          name: target.name,
          ticket: crypto.randomUUID(),
          expires: now() + 600,
          stamp: target.stamp,
        }
        guard = " AND EXISTS(SELECT 1 FROM social_links WHERE stamp=? AND state='friend')"
        args = [target.stamp]
      }
      t.game.memory[seat] = 0
    } else {
      allowed(...(action === 'raise' ? ['amount'] : []))
      if (action === 'start') {
        check(owner, 403, denied)
        check(!lock(t), 409, conflict)
        start(t)
      } else if (action === 'leave') depart(t, i)
      else if (action === 'claim') {
        check(!owner && t.seen + lease <= now(), 403, denied)
        guard = ' AND seen<=unixepoch()-?'
        args = [lease]
        migrateHost(t, uid)
      } else if (action === 'tick') tick(t)
      else {
        check(['check', 'fold', 'call', 'raise'].includes(action))
        check(lock(t) && t.game.hand.actor === i && t.game.dealt[i] === uid, 403, denied)
        check(Date.now() < t.game.due, 409, '行动时间已到，请同步牌桌。')
        move(t, action, b.amount)
      }
    }
  }
  if (t.host) checkFunds(t)
  // The CAS, live session, membership projection and idempotency receipt share one transaction.
  const result = await sql(
    db,
    `UPDATE friend_tables SET version=version+1,host=?,
 seen=CASE WHEN host<>? OR host=? THEN unixepoch() ELSE seen END,
 expires=?,seats=?,game=?,writer=?,request=?,signature=?
 WHERE id=? AND version=? AND host=? AND expires>unixepoch() AND ${session}${guard} RETURNING version,seen`,
    t.host,
    t.host,
    uid,
    t.host ? now() + ttl : 0,
    JSON.stringify(t.seats),
    JSON.stringify(t.game),
    ...receipt,
    t.id,
    t.version,
    oldHost,
    hash,
    uid,
    ...args,
  ).first()
  check(result, 409, joining ? '邀请已变化或已有牌桌，请刷新后核对。' : conflict)
  // Return only the committing viewer's projection, never a shared response cache.
  // Membership and pending invitation changes still need a fresh membership read.
  if (
    ['tick', 'check', 'call', 'fold', 'raise', 'start'].includes(action) &&
    !t.seats.some((s) => s?.ticket)
  ) {
    t.version = result.version
    t.seen = result.seen
    return view(t, uid)
  }
}
