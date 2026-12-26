import { check, shuffle } from './common.mjs'
import { ranks, best, distribute } from './showdown.mjs'
import { select as decide } from './policy.mjs'

export const streets = ['翻牌前', '翻牌', '转牌', '河牌']
const names = ['你', '松跟', '稳健', '紧手', '进取', '晚舟', '潮生', '远山']
const newcomers = ['', '青禾', '岚舟', '云栖', '南星', '照野', '听雨', '知秋']
const name = (s, i) => (!s.generation ? names[i] : newcomers[i] + (s.generation > 1 ? s.generation : ''))
const order = (seats, after, n) =>
  [...seats].sort((a, b) => ((a - after - 1 + n) % n) - ((b - after - 1 + n) % n))
const mood = (s, delta) => (s.mood = Math.min(3, Math.max(-3, s.mood + delta)))
const live = (h) => h.seats.flatMap((s, i) => (s.folded ? [] : [i]))
function pay(h, i, amount, action) {
  const seat = h.seats[i]
  seat.stack -= amount
  seat.street += amount
  seat.paid += amount
  h.events.push({ kind: 'chips', seat: i, amount, total: seat.street, street: h.street, action })
}

export function deal(stacks = [500, 500, 500, 500, 500], prev, replacements = [], mix = shuffle) {
  const n = stacks.length,
    playing = stacks.flatMap((v, i) => (v ? [i] : []))
  let button = order(playing, prev?.button ?? -1, n)[0]
  if (playing.length === 2 && prev) button = order(playing, prev.big, n)[1]
  const turn = order(playing, button, n)
  const small = playing.length === 2 ? button : turn[0],
    big = order(playing, small, n)[0]
  const deck = mix([...ranks].flatMap((r) => [...'♣♦♥♠'].map((s) => r + s)))
  const arrivals = []
  const seats = stacks.map((stack, i) => {
    const old = prev?.seats[i]
    const seat = {
      stack,
      folded: !stack,
      street: 0,
      paid: 0,
      cards: [],
      acted_at: null,
      generation: old?.generation ?? 0,
      mood: 0,
    }
    if (old && ((!old.stack && stack) || replacements.includes(i))) {
      if (i) {
        if (old.cards.length)
          arrivals.push(name(old, i) + ' · 离桌' + (old.stack ? '，带走 ' + old.stack + ' 筹码' : ''))
        seat.generation++
      }
      arrivals.push(name(seat, i) + ' · 买入 ' + stack + ' 虚拟筹码')
    } else if (old) seat.mood = old.mood - Math.sign(old.mood)
    return seat
  })
  const h = {
    number: (prev?.number ?? 0) + 1,
    button,
    small,
    big,
    arrivals,
    seats,
    deck,
    events: [],
    log: [],
    pots: [],
    board: [],
    price: 10,
    increment: 10,
    street: 0,
    actor: null,
    done: false,
  }
  for (const i of [...turn, ...turn]) {
    seats[i].cards.push(deck.pop())
    h.events.push({ kind: 'hole', seat: i })
  }
  for (const [i, blind, label] of [
    [small, 5, '小盲'],
    [big, 10, '大盲'],
  ]) {
    const amount = Math.min(blind, seats[i].stack)
    pay(h, i, amount, label)
    h.log.push(name(seats[i], i) + ' · ' + label + ' ' + amount)
  }
  advance(h, big)
  return h
}

function legal(h, i) {
  const s = h.seats[i]
  if (h.done || h.actor !== i || !s.stack || s.folded) return {}
  const owed = Math.max(0, h.price - s.street),
    total = s.stack + s.street
  const actions = owed ? { fold: true, call: Math.min(s.stack, owed) } : { check: true, fold: true }
  if (
    total > h.price &&
    (s.acted_at === null || h.price - s.acted_at >= h.increment) &&
    h.seats.some((t, j) => j !== i && !t.folded && t.stack)
  ) {
    actions.raise = { min: Math.min(total, h.price + h.increment), max: total }
  }
  return actions
}

export function act(h, i, kind, amount) {
  return perform(h, i, kind, amount, true)
}

// Offline paired evaluation only. The live routes always use act().
export function actWithoutGift(h, i, kind, amount) {
  return perform(h, i, kind, amount, false)
}

function perform(h, i, kind, amount, bonus) {
  const allowed = legal(h, i)
  check(
    typeof kind === 'string' &&
      Object.hasOwn(allowed, kind) &&
      (kind === 'raise' || amount === undefined),
  )
  const s = h.seats[i]
  let text
  if (kind === 'raise') {
    check(Number.isSafeInteger(amount) && amount >= allowed.raise.min && amount <= allowed.raise.max)
    const label = h.price ? '加注至' : '下注至',
      added = amount - s.street
    pay(h, i, added, label)
    h.increment = Math.max(h.increment, amount - h.price)
    h.price = amount
    text = label + ' ' + amount + '（新增 +' + added + '）'
  } else if (kind === 'fold') {
    s.folded = true
    text = '弃牌'
  } else if (kind === 'call') {
    pay(h, i, allowed.call, '跟注')
    text = '跟注 ' + allowed.call
  } else text = '过牌'
  if (i && ['call', 'fold'].includes(kind) && allowed.call >= 20) mood(s, -1)
  s.acted_at = h.price
  h.log.push(name(s, i) + ' · ' + text + (s.stack ? '' : '（全下）'))
  advance(h, i, bonus)
}

function settle(h, playing, bonus) {
  const strength = h.seats.map((s, i) =>
    playing.length > 1 && playing.includes(i) ? best([...s.cards, ...h.board]) : [],
  )
  h.pots = distribute(
    h.seats.map((s) => s.paid),
    playing,
    strength,
    h.button,
  )
  h.seats.forEach((seat, i) => {
    const total = h.pots.reduce((n, p) => n + (p.awards[i] ?? 0), 0)
    seat.stack += total
    if (i) mood(seat, 2 * Math.sign(total - seat.paid))
  })
  h.done = true
  h.actor = null
  if (!bonus) return
  const winners = Object.keys(h.pots.find((p) => p.kind === '主池')?.awards ?? {})
  if (winners.length !== 1) return
  const winner = Number(winners[0]),
    [a, b] = h.seats[winner].cards
  if (!['27', '72'].includes(a[0] + b[0]) || a[1] === b[1]) return
  const gift = (h.gift = { winner, rate: 88, total: 0, payments: [] })
  h.seats.forEach((s, i) => {
    if (i !== winner && s.cards.length) {
      const amount = Math.min(s.stack, 88)
      s.stack -= amount
      gift.total += amount
      gift.payments.push({ seat: i, amount })
    }
  })
  h.seats[winner].stack += gift.total
}

function advance(h, after, bonus = true) {
  while (true) {
    const playing = live(h),
      ready = playing.filter((i) => h.seats[i].stack > 0)
    if (ready.length === 1)
      h.price = Math.max(0, ...playing.filter((i) => i !== ready[0]).map((i) => h.seats[i].street))
    const pending = ready.filter(
      (i) => h.seats[i].street < h.price || (ready.length > 1 && h.seats[i].acted_at === null),
    )
    if (playing.length > 1 && pending.length) {
      h.actor = order(pending, after, h.seats.length)[0]
      return
    }
    if (playing.length === 1 || h.street === 3) return settle(h, playing, bonus)
    h.street++
    h.deck.pop()
    for (let n = h.street === 1 ? 3 : 1; n; n--) {
      h.events.push({ kind: 'board', index: h.board.length })
      h.board.push(h.deck.pop())
    }
    h.price = 0
    h.increment = 10
    for (const seat of h.seats) {
      seat.street = 0
      seat.acted_at = null
    }
    h.log.push(streets[h.street] + ' · ' + h.board.join(' '))
    after = h.button
  }
}

export function observe(h, viewer) {
  const { number, board, actor, button, small, big, done, price, pots, log, events, arrivals } = h
  const seats = h.seats.map((s, i) => ({
    name: name(s, i),
    stack: s.stack,
    street: s.street,
    paid: s.paid,
    folded: s.folded,
    dealt: !!s.cards.length,
    cards: i === viewer || (done && !s.folded) ? s.cards : [],
    ...(i === viewer && i > 0 ? { profile: 1 + ((i - 1 + s.generation) % 4), mood: s.mood } : {}),
  }))
  const view = {
    number,
    board,
    seats,
    actor,
    button,
    small,
    big,
    done,
    price,
    pots,
    log,
    events,
    arrivals,
    street: streets[h.street],
    actions: legal(h, viewer),
    pot: done ? 0 : seats.reduce((n, s) => n + s.paid, 0),
    ended: done && !seats[0].stack,
  }
  if (done && h.gift) view.gift = h.gift
  if (done && live(h).length === 1) view.practiceWinner = live(h)[0]
  return view
}
export function remaining(h) {
  check(h?.done && live(h).length === 1 && [3, 4].includes(h.board.length))
  return Array.from({ length: 5 - h.board.length }, (_, i) => h.deck.at(-2 * (i + 1)))
}
export function practice(state, { action, amount }) {
  const h = state.hand
  if (action === 'create' && (!h || (h.done && !h.seats[0].stack))) state.hand = deal()
  else if (h && ['next', 'rebuy'].includes(action)) {
    check(h.done && (action === 'rebuy') === !h.seats[0].stack)
    state.hand = deal(
      h.seats.map((s) => s.stack || 500),
      h,
    )
  } else {
    check(h)
    act(h, 0, action, amount)
  }
  const hand = state.hand,
    turns = []
  while (hand.actor !== null && hand.actor !== 0) {
    const i = hand.actor
    const view = observe(hand, 0)
    turns.push({ ...view, board: [...view.board], log: [...view.log], events: [...view.events] })
    act(hand, i, ...decide(observe(hand, i), i))
  }
  return turns
}

// Shared tables use the same seat policy as practice.
export { decide as chooseOpponent }
