import { check, digest, fields, sql, uuid } from './common.mjs'
import { bridge, bridgeView } from './bridge.mjs'
import { observe, practice, remaining } from './poker.mjs'
import { openRooms, command, roomView } from './rooms.mjs'
import { course, study } from './japanese.mjs'
const conflict = '存档已更新，请刷新后核对。'
const invalid = '无此入口'
function route(path, post, query) {
  const room = /^poker\/rooms(?:\/(pine|lake|hill)(?:\/(review|actions|tick))?)?$/.exec(path)
  const allowed = post
    ? /^(poker\/actions|bridge\/(next|ai|bid|play)|japanese\/(quiz|study|favorite))$/
    : /^(poker\/(table|review)|bridge\/(state|history\/[1-9]\d{0,8})|japanese\/state)$/
  check(room ? post === ['tick', 'actions'].includes(room[2]) : allowed.test(path), 404, invalid)
  const review = path.endsWith('/review'),
    watch = room?.[1] && (!room[2] || room[2] === 'tick') && query === '?watch=true'
  check(review ? /^\?version=\d{1,12}$/.test(query) : !query || watch)
  return {
    app: room ? 'rooms' : path.split('/')[0],
    op: path.split('/').at(-1),
    key: room?.[1],
    watch,
    review,
  }
}

export async function games(request, db, user, path, body, query) {
  const { uid, hash } = user
  const { app, op, key, watch, review } = route(path, !!body, query)
  if (path.startsWith('bridge/history/')) {
    const board = await sql(
      db,
      'SELECT state FROM boards WHERE uid=? AND board=?',
      uid,
      Number(op),
    ).first()
    check(board, 404, '找不到已结算的牌副')
    const game = JSON.parse(board.state)
    check(game.phase === 'done', 404, invalid)
    return Response.json(bridgeView({ game }, 0))
  }
  const load = () => sql(db, 'SELECT state,version FROM saves WHERE uid=? AND app=?', uid, app).first()
  let row = await load()
  if (!row) {
    await sql(
      db,
      'INSERT OR IGNORE INTO saves(uid,app,state,version) VALUES(?,?,?,0)',
      uid,
      app,
      app === 'rooms' ? JSON.stringify(openRooms()) : '{}',
    ).run()
    row = await load()
  }
  let { version } = row
  const state = JSON.parse(row.state)
  function view() {
    if (app === 'bridge') return bridgeView(state, version)
    if (app === 'japanese') return course(state, version)
    if (app === 'rooms') return roomView(state, key, version, watch)
    return { version, hand: state.hand ? observe(state.hand, 0) : null }
  }
  if (review) {
    check(Number(query.slice(9)) === version, 409, conflict)
    return Response.json({ version, cards: remaining(key ? state[key].hand : state.hand) })
  }
  if (!body) return Response.json(view())
  const poker = app === 'rooms' || app === 'poker'
  const id = poker ? body.id : request.headers.get('Idempotency-Key')
  check(uuid(id))
  if (poker) {
    fields(body, ['id', 'version', 'action', 'amount'])
    check(
      (op === 'tick') === (body.action === 'tick') &&
        (body.amount === undefined || body.action === 'raise'),
    )
  }
  const signature = await digest(JSON.stringify([path, query, body]))
  const receipt = () => sql(db, 'SELECT * FROM receipts WHERE uid=? AND request=?', uid, id).first()
  function replay(old) {
    check(old?.digest === signature && old.version === version, 409, conflict)
    return Response.json(old.result ? JSON.parse(old.result) : view())
  }
  const existing = await receipt()
  if (existing) return replay(existing)
  if ((poker ? body.version : body.rev) !== version) {
    if (op === 'tick') return Response.json(view())
    check(false, 409, conflict)
  }
  let result = null,
    turns
  if (app === 'poker') turns = practice(state, body)
  if (app === 'rooms' && !command(state, key, body)) return Response.json(view())
  if (app === 'bridge') bridge(state, op, body)
  if (app === 'japanese') result = study(state, op, body, version + 1)

  // SQLite commits the CAS, receipt and finished-board archive in the same statement.
  const applied = await sql(
    db,
    `UPDATE saves SET version=version+1,state=?,request=?,digest=?,result=?
    WHERE uid=? AND app=? AND version=? AND NOT EXISTS(SELECT 1 FROM receipts WHERE uid=? AND request=?)
    AND EXISTS(SELECT 1 FROM sessions WHERE hash=? AND uid=? AND expires>unixepoch())`,
    JSON.stringify(state),
    id,
    signature,
    result ? JSON.stringify(result) : null,
    uid,
    app,
    version,
    uid,
    id,
    hash,
    uid,
  ).run()
  if (!applied.meta.changes) {
    const old = await receipt()
    check(old && old.digest === signature, 409, conflict)
    row = await load()
    version = row.version
    Object.assign(state, JSON.parse(row.state))
    return replay(old)
  }
  version++
  const output = result ?? view()
  if (turns?.length && request.headers.get('X-Hub-Poker-Turns') === '1') output.turns = turns
  return Response.json(output, { headers: app === 'poker' ? { 'X-Hub-Poker-Applied': '1' } : {} })
}
