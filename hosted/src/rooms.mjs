import { check, now } from './common.mjs'
import { act, deal, observe, streets } from './poker.mjs'
import { select as decide } from './policy.mjs'
const rooms = { pine: ['松间', 7, 6], lake: ['听潮', 8, 6], hill: ['山岚', 8, 7] }
export function openRooms() {
  const state = { chips: 5000 }
  for (const [key, [, size, bots]] of Object.entries(rooms)) {
    const stacks = Array.from({ length: size }, (_, i) => (i && i <= bots ? 500 : 0))
    state[key] = {
      hand: deal(stacks),
      member: 'away',
      reserved: 0,
      memory: Array(size).fill(0),
      incoming: size > bots + 1 ? size - 1 : null,
      due: now() + 1,
    }
  }
  return state
}
const occupied = (state) =>
  Object.keys(rooms)
    .map((key) => state[key])
    .find((r) => r.member !== 'away')
export function roomView(state, key, version, watch) {
  const member = occupied(state),
    available = state.chips,
    reserved = member?.reserved ?? 0
  const stack = ['active', 'leaving'].includes(member?.member) ? member.hand.seats[0].stack : 0
  const wallet = { available, reserved, stack, total: available + reserved + stack }
  function info(k) {
    const { hand: h, incoming, member } = state[k]
    const n = h.seats.slice(1).filter((s) => s.cards.length).length + Number(member !== 'away')
    return {
      key: k,
      title: rooms[k][0],
      capacity: h.seats.length,
      players: h.seats.filter((s) => s.cards.length).length,
      vacant: h.seats.length - n - Number(incoming !== null && !h.seats[incoming].cards.length),
      wallet,
      member,
      number: h.number,
      street: h.done ? '已结算' : streets[h.street],
      incoming,
      version,
    }
  }
  if (!key) return Object.keys(rooms).map(info)
  const room = info(key),
    seated = !watch && ['active', 'leaving'].includes(room.member)
  return { version, room, hand: observe(state[key].hand, seated ? 0 : -1) }
}
function next(room, rebuy = false) {
  const h = room.hand,
    replacements = []
  const stacks = h.seats.map((s) => s.stack)
  if (room.member === 'away') stacks[0] = 0
  if (rebuy) stacks[0] = 500
  if (room.member === 'waiting') {
    stacks[0] = room.reserved
    room.reserved = 0
    room.member = 'active'
  }
  for (let i = 1; i < stacks.length; i++) {
    if (!stacks[i] || room.incoming === i) {
      stacks[i] = 500
      replacements.push(i)
      room.memory[i] = 0
    }
  }
  room.hand = deal(stacks, h, replacements)
  const n = room.hand.number
  room.incoming = n % 4 === 0 ? 1 + ((n / 4) % (stacks.length - 1)) : null
}
function move(room, action, amount) {
  const h = room.hand,
    actor = h.actor
  act(h, actor, action, amount)
  h.seats.forEach((s, i) => {
    if (i && i !== actor && !s.folded)
      room.memory[i] = room.memory[i] * 0.88 + (action === 'raise' ? 0.06 : -0.03) * 0.12
  })
}
export function command(state, key, { action, amount }) {
  const r = state[key],
    { hand: h, member } = r
  if (action === 'tick') {
    if (now() < r.due || h.actor === 0 || (h.done && member === 'active')) return false
    if (h.done) next(r)
    else move(r, ...decide(observe(h, h.actor), h.actor, r.memory[h.actor]))
  } else if (action === 'buy_in' && member === 'away') {
    check(!occupied(state), 409, '请先从另一间房离席')
    check(state.chips >= 500)
    state.chips -= 500
    r.member = 'waiting'
    r.reserved = 500
  } else if (action === 'leave' && ['waiting', 'active'].includes(member)) {
    if (member === 'waiting') {
      state.chips += r.reserved
      r.reserved = 0
      r.member = 'away'
    } else r.member = 'leaving'
  } else if (['rebuy500', 'next'].includes(action) && member === 'active' && h.done) {
    const rebuy = !h.seats[0].stack
    check((action === 'rebuy500') === rebuy)
    if (rebuy) {
      check(state.chips >= 500)
      state.chips -= 500
    }
    next(r, rebuy)
  } else {
    check(['active', 'leaving'].includes(member) && h.actor === 0)
    move(r, action, amount)
  }
  if (r.member === 'leaving' && r.hand.done) {
    state.chips += r.hand.seats[0].stack
    r.member = 'away'
  }
  r.due = now() + 1
  return true
}
