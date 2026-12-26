// Mirrors the public bridge engine. Only observation objects are passed to the policy.
import { adjustBridge } from './contract.mjs'
import { check, fields, shuffle } from './common.mjs'

const ranks = '23456789TJQKA',
  suits = [...'CDHS']
const deck = suits.flatMap((s) => [...ranks].map((r) => r + s))
const bids = Array.from({ length: 7 }, (_, i) => [...suits, 'NT'].map((s) => i + 1 + s)).flat()
const vulnerability = '- NS EW B NS EW B - EW B - NS B - NS EW'.split(' ')
const rank = (c) => ranks.indexOf(c[0])
const maxBy = (list, key) => list.reduce((best, x) => (key(x) > key(best) ? x : best))
const minBy = (list, key) => maxBy(list, (x) => -key(x))
const ofSuit = (hand, suit) => hand.filter((c) => c[1] === suit)
const controller = (g) =>
  g.phase === 'play' && g.turn === g.contract.dummy ? g.contract.declarer : g.turn

function deal(number, level, human_seat, mix = shuffle) {
  const cards = mix([...deck]),
    dealer = (number - 1) % 4
  const hands = Array.from({ length: 4 }, (_, i) =>
    cards.filter((_, j) => j % 4 === i).sort((a, b) => deck.indexOf(b) - deck.indexOf(a)),
  )
  return {
    number,
    level,
    human_seat,
    dealer,
    turn: dealer,
    phase: 'auction',
    vul: vulnerability[(number - 1) % 16],
    hands,
    auction: [],
    contract: null,
    multiplier: 1,
    tricks: [],
    current: [],
    won: [0, 0],
    score_ns: null,
  }
}

function calls(g) {
  if (g.phase !== 'auction') return []
  const c = g.contract,
    legal = ['P']
  if (c) {
    const same = c.bidder % 2 === g.turn % 2
    if (g.multiplier === 1 && !same) legal.push('X')
    if (g.multiplier === 2 && same) legal.push('XX')
  }
  return legal.concat(bids.slice(bids.indexOf(c?.bid) + 1))
}
function call(g, bid) {
  check(calls(g).includes(bid))
  const seat = g.turn
  g.auction.push([seat, bid])
  if (bids.includes(bid)) {
    g.contract = { bid, bidder: seat }
    g.multiplier = 1
  } else if (bid !== 'P') g.multiplier = bid === 'X' ? 2 : 4
  const c = g.contract
  if (!c && g.auction.length === 4) Object.assign(g, { phase: 'done', turn: null, score_ns: 0 })
  else if (c && g.auction.length >= 4 && g.auction.slice(-3).every(([, b]) => b === 'P')) {
    const strain = c.bid.slice(1)
    const [declarer] = g.auction.find(
      ([i, b]) => bids.includes(b) && i % 2 === c.bidder % 2 && b.slice(1) === strain,
    )
    Object.assign(c, { strain, declarer, dummy: (declarer + 2) % 4, target: 6 + Number(c.bid[0]) })
    Object.assign(g, { phase: 'play', turn: (declarer + 1) % 4 })
  } else g.turn = (seat + 1) % 4
}

function cards(g) {
  if (g.phase !== 'play') return []
  const hand = g.hands[g.turn],
    follow = ofSuit(hand, g.current[0]?.[1][1])
  return follow.length ? follow : hand
}
function winner(entries, trump) {
  return maxBy(
    entries,
    ([, c]) => (c[1] === trump ? 30 : c[1] === entries[0][1][1] ? 15 : 0) + rank(c),
  )[0]
}
export function score(level, strain, m, vulnerable, won) {
  const delta = won - 6 - level
  if (delta < 0) {
    const n = -delta
    if (m === 1) return -n * (vulnerable ? 100 : 50)
    const penalty = vulnerable
      ? 200 + 300 * (n - 1)
      : 100 + 200 * Math.min(n - 1, 2) + 300 * Math.max(n - 3, 0)
    return (-penalty * m) / 2
  }
  const unit = 'CD'.includes(strain) ? 20 : 30
  const points = (unit * level + (strain === 'NT' ? 10 : 0)) * m
  const bonus = points >= 100 ? (vulnerable ? 500 : 300) : 50
  const slam = level === 6 ? (vulnerable ? 750 : 500) : level === 7 ? (vulnerable ? 1500 : 1000) : 0
  const over = m === 1 ? unit : ((vulnerable ? 200 : 100) * m) / 2
  return points + bonus + slam + (m === 1 ? 0 : 25 * m) + over * delta
}
function play(g, card) {
  check(cards(g).includes(card))
  const seat = g.turn,
    hand = g.hands[seat]
  hand.splice(hand.indexOf(card), 1)
  g.current.push([seat, card])
  if (g.current.length !== 4) {
    g.turn = (seat + 1) % 4
    return
  }
  const c = g.contract,
    w = winner(g.current, c.strain)
  g.won[w % 2]++
  g.tricks.push({ cards: g.current, winner: w })
  g.current = []
  g.turn = w
  if (g.tricks.length === 13) {
    const side = c.declarer % 2
    const raw = score(
      Number(c.bid[0]),
      c.strain,
      g.multiplier,
      ['B', side ? 'EW' : 'NS'].includes(g.vul),
      g.won[side],
    )
    Object.assign(g, { phase: 'done', turn: null, score_ns: side ? -raw : raw })
  }
}

function observe(g, seat) {
  const { turn, phase, level, vul, auction, contract, multiplier, current, tricks } = g
  const dummy = current.length || tricks.length ? contract.dummy : null
  return {
    turn,
    phase,
    level,
    vul,
    auction,
    contract,
    multiplier,
    current,
    tricks,
    seat,
    hand: g.hands[seat],
    dummy,
    dummy_hand: dummy === null ? [] : g.hands[dummy],
  }
}
export function bridgeView({ game: g, history = [] }, rev) {
  if (!g) return { phase: 'ready', rev, seat: 2, level: 'club' }
  const seat = g.human_seat,
    human = controller(g) === seat
  const view = {
    ...observe(g, seat),
    rev,
    history,
    human,
    number: g.number,
    dealer: g.dealer,
    won: g.won,
    score_ns: g.score_ns,
    counts: g.hands.map((h) => h.length),
    legal_calls: human ? calls(g) : [],
    legal_cards: human ? cards(g) : [],
  }
  if (g.phase === 'done')
    view.review = g.hands.map((hand, i) =>
      g.tricks.flatMap((t) => t.cards.filter(([s]) => s === i).map(([, c]) => c)).concat(hand),
    )
  return view
}
export function bridge(state, op, arg) {
  fields(arg, op === 'next' ? ['rev', 'value', 'seat'] : ['rev', 'value'])
  const g = state.game
  if (op === 'next') {
    const seat = arg.seat === undefined ? (g?.human_seat ?? 2) : arg.seat
    check(
      (!g || g.phase === 'done') &&
        ['club', 'casual'].includes(arg.value) &&
        Number.isInteger(seat) &&
        seat >= 0 &&
        seat < 4,
    )
    state.game = deal((g?.number ?? 0) + 1, arg.value, seat)
    return
  }
  check(g && g.phase !== 'done')
  const actor = controller(g),
    auto = op === 'ai'
  check(
    (actor !== g.human_seat) === auto &&
      (auto
        ? arg.value === undefined || arg.value === ''
        : op === (g.phase === 'auction' ? 'bid' : 'play')),
  )
  const auction = g.phase === 'auction'
  let decision = arg.value
  if (auto) {
    const view = observe(g, actor)
    const legal = auction ? calls(g) : cards(g)
    const base = auction ? chooseBid(view, legal) : chooseCard(view, legal)
    decision = adjustBridge(view, legal, base)
  }
  if (auction) call(g, decision)
  else play(g, decision)
  if (g.phase === 'done') {
    const { number, contract, score_ns, multiplier, won } = g
    state.history = [
      { number, contract, score_ns, multiplier, won, seat: g.human_seat },
      ...(state.history ?? []),
    ].slice(0, 12)
  }
}

function chooseBid(v, legal) {
  const { hand, seat, auction } = v
  const p = hand.reduce((n, c) => n + Math.max(0, rank(c) - 8), 0)
  const ls = Object.fromEntries(suits.map((s) => [s, ofSuit(hand, s).length]))
  const longest = maxBy(suits, (s) => ls[s] * 10 + suits.indexOf(s))
  const major = ls.S >= ls.H ? 'S' : 'H'
  const balanced = ['2344', '3334', '2335'].includes(
    Object.values(ls)
      .sort((a, b) => a - b)
      .join(''),
  )
  const shift = v.level === 'club' ? [0, -1, 0, 1][seat] : 0
  const actual = auction.filter(([, b]) => bids.includes(b))
  const by = (test) => actual.filter(([i]) => test(i)).map(([, b]) => b)
  const my = by((i) => i === seat),
    partner = by((i) => i === (seat + 2) % 4),
    their = by((i) => i % 2 !== seat % 2)
  const available = (...choices) => choices.find((b) => legal.includes(b)) ?? 'P'
  if (!actual.length) {
    if (p < 12 + shift) return 'P'
    if (balanced && p >= 15 && p <= 17) return available('1NT')
    if (balanced && p >= 20 && p <= 21) return available('2NT')
    return available('1' + (ls[major] >= 5 ? major : ls.D > ls.C || ls.D === 4 ? 'D' : 'C'))
  }
  if (!my.length && !partner.length) {
    const last = their.at(-1),
      s = last.slice(1)
    if (
      legal.includes('1NT') &&
      p >= 15 &&
      p <= 18 &&
      balanced &&
      ofSuit(hand, s).some((c) => 'AK'.includes(c[0]))
    )
      return '1NT'
    if (ls[longest] >= 5 && p >= 10 + shift)
      return available('1' + longest, ls[longest] >= 6 && p >= 12 ? '2' + longest : 'P')
    return v.level === 'club' && Number(last[0]) >= 4 && p >= 14 && ls[s] >= 4 ? available('X') : 'P'
  }
  if (!partner.length)
    return my.length === 1 && p >= 16 && ls[longest] >= 6
      ? available('2' + longest, p >= 18 ? '3' + longest : 'P')
      : 'P'
  const pb = partner.at(-1),
    s = pb.slice(1)
  if (my.length >= 2 || Number(pb[0]) >= 4) return 'P'
  if (s === 'NT') {
    if (
      my[0] === '1NT' &&
      balanced &&
      p === 17 &&
      /^P*1NTP2NTP$/.test(auction.map(([, b]) => b).join(''))
    )
      return available('3NT')
    if (!my.length && p + (pb === '2NT' ? 20 : 15) >= 25)
      return available(ls[major] >= 6 ? '4' + major : '3NT')
    return !my.length && pb === '1NT' && p >= 8 ? available('2NT') : 'P'
  }
  const total = p + (partner.length === 1 ? 12 : 14),
    isMajor = 'HS'.includes(s)
  if (ls[s] >= (isMajor ? 3 : 5)) {
    if (total >= (isMajor ? 25 : 29)) return available((isMajor ? '4' : '5') + s)
    if (!my.length && p >= 6 + shift) return available((p >= 10 ? '3' : '2') + s)
  }
  if (!my.length && p >= 6 + shift) {
    if (ls[major] >= 4) {
      const response = available('1' + major, p >= 11 && ls[major] >= 5 ? '2' + major : 'P')
      if (response !== 'P') return response
    }
    return available(balanced && total >= 25 ? '3NT' : '1NT')
  }
  return my.length === 1 && !their.length && balanced && total >= 25 ? available('3NT') : 'P'
}

function chooseCard(v, legal) {
  if (legal.length === 1) return legal[0]
  const {
    turn,
    current,
    tricks,
    level,
    contract: { strain: trump, declarer },
  } = v
  if (current.length) {
    const winning = legal.filter((c) => winner([...current, [turn, c]], trump) === turn)
    const cost = (c) => rank(c) + 15 * (c[1] === trump)
    if (winner(current, trump) % 2 !== turn % 2 && winning.length) {
      if (
        current.length === 1 &&
        level === 'club' &&
        !ofSuit(winning, trump).length &&
        rank(current[0][1]) < rank('T') &&
        winning.length !== legal.length
      )
        return minBy(legal, rank)
      if (current.length === 2 && level === 'club') {
        const highs = ofSuit(winning, current[0][1][1]).filter((c) => rank(c) >= rank('J'))
        if (highs.length) {
          let top = maxBy(highs, rank)
          while (highs.includes(ranks[rank(top) - 1] + top[1])) top = ranks[rank(top) - 1] + top[1]
          return top
        }
      }
      return minBy(winning, cost)
    }
    return minBy(legal, cost)
  }
  const known = new Set([
    ...v.hand,
    ...(v.seat === declarer ? v.dummy_hand : []),
    ...tricks.flatMap((t) => t.cards.map(([, c]) => c)),
  ])
  const remaining = (s) => [...ranks].filter((r) => !known.has(r + s))
  const groups = suits
    .map((s) => ofSuit(legal, s).sort((a, b) => rank(b) - rank(a)))
    .filter((cs) => cs.length)
  const high = (c) => !remaining(c[1]).some((r) => rank(r) > rank(c))
  const cash = groups.map((cs) => cs[0]).filter(high)
  const trumps = ofSuit(cash, trump)
  if (turn % 2 === declarer % 2 && trumps.length && remaining(trump).length) return trumps[0]
  if (cash.length) return maxBy(cash, (c) => 15 * (c[1] !== trump) + rank(c))
  if (turn % 2 !== declarer % 2 && level === 'club') {
    const partner = (turn + 2) % 4
    const prior = tricks
      .filter((t) => t.cards[0][0] === partner)
      .map((t) => t.cards[0][1][1])
      .reverse()
    const voids = tricks
      .filter((t) => t.cards.some(([i, c]) => i === partner && c[1] !== t.cards[0][1][1]))
      .map((t) => t.cards[0][1][1])
    for (const s of [
      ...(trump !== 'NT' && remaining(trump).length ? suits.filter((s) => voids.includes(s)) : []),
      ...prior,
    ]) {
      const group = groups.find((cs) => cs[0][1] === s)
      if (group && s !== trump) return group.at(-1)
    }
  }
  const cs = maxBy(groups, (cs) => 300 * (cs[0][1] !== trump) + 15 * cs.length + rank(cs[0]))
  return cs.length > 1 && rank(cs[0]) >= rank('J') && rank(cs[0]) - rank(cs[1]) === 1
    ? cs[0]
    : cs[Math.min(3, cs.length - 1)]
}

// Offline experiments use the same transitions and frozen policies as the table.
export { deal, controller, observe, calls, cards, call, play, chooseBid, chooseCard }
