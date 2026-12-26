// Same observation boundary, hand mix and policy weights as the offline table.
import { blake2s } from '@noble/hashes/blake2.js'
import { bytes } from './common.mjs'
import { rank, best } from './showdown.mjs'
const count = (xs, x) => xs.filter((v) => v === x).length
const unique = (xs) => [...new Set(xs)]
function windows(cards) {
  const values = cards.map(rank)
  if (values.includes(14)) values.push(1)
  return Array.from({ length: 10 }, (_, i) =>
    [1, 2, 3, 4, 5].map((n) => i + n).filter((r) => !values.includes(r)),
  )
}
function postflop(cards, board) {
  const combined = [...cards, ...board],
    strength = best(combined),
    [category, top] = strength
  const shared = board.map(rank),
    hole = cards.map(rank),
    suits = board.map((c) => c[1])
  const suited = Math.max(...suits.map((s) => count(suits, s)))
  const visible = windows(board)
  const dangerous = suited >= 3 || visible.some((w) => w.length <= 1)
  let made
  if (board.length === 5 && strength.join() === best(board).join()) made = 0.15
  else if (category === 5 && suited >= 4) {
    const suit = suits.find((s) => count(suits, s) === suited)
    made = 0.53 + Math.max(...cards.filter((c) => c[1] === suit).map(rank)) * 0.031
  } else if (category >= 3)
    made = category === 3 && count(shared, top) === 3 ? 0.35 : 0.85 + 0.023 * category
  else if (category === 2) {
    const n = strength.slice(1, 3).filter((r) => count(shared, r) >= 2).length
    made = 0.84 - 0.2 * n - 0.08 * (n && Math.max(...shared) > top)
  } else if (category === 1 && count(shared, top) < 2) {
    const over = unique(shared.filter((r) => r > top)).length
    const kicker = hole[0] === hole[1] ? hole[0] : hole.find((r) => r !== top)
    made = 0.66 - 0.11 * Math.min(over, 3) + 0.008 * (kicker - 7)
  } else made = 0.12 + 0.065 * (Math.max(...hole) >= 13)
  if (dangerous && category < 6) made -= 0.07
  if (board.length === 5) return [made, 0, dangerous]
  const outs = unique(
    windows(combined).flatMap((w, i) =>
      w.length === 1 && w.join() !== visible[i].join() ? w : [],
    ),
  ).length
  const draw = cards.some(
    (c) =>
      count(
        combined.map((t) => t[1]),
        c[1],
      ) === 4,
  )
  return [made, Math.min(15, 4 * outs + (draw ? 9 - outs : 0)), dangerous]
}
function preflop(high, low, suited) {
  if (high === low) return 0.47 + high * 0.033
  return (
    0.07 +
    high * 0.024 +
    low * 0.015 +
    0.07 * suited +
    0.09 * (low >= 10) +
    0.055 * (high === 14) +
    0.045 * (high - low <= 2) +
    0.025 * (suited && high === 14 && low <= 5)
  )
}
function round(v) {
  return v % 1 === 0.5 ? 2 * Math.round((v - 0.5) / 2) : Math.round(v)
}
export function handRoll(view, seat) {
  const cards = view.seats[seat].cards,
    board = view.board
  const key = [view.number, seat, ...[...cards].sort(), ...board].join('|')
  const [a, b] = blake2s(bytes(key), { dkLen: 2 })
  return (256 * a + b) / 65536
}
export function decide(view, seat, tendency = 0) {
  const { actions, board, seats, price, events, button } = view,
    player = seats[seat]
  const cards = player.cards
  const roll = () => handRoll(view, seat)
  const others = seats.flatMap((s, i) => (i !== seat && s.dealt && !s.folded ? [i] : []))
  const position = (i) => (i - button - 1 + seats.length) % seats.length
  const behind = others.filter((i) => seats[i].stack && position(i) > position(seat)).length
  const style = player.profile,
    mood = player.mood * 0.012
  const aggression = [0, -0.025, 0, -0.035, 0.05][style] + mood
  const looseness =
    Math.min(0.06, Math.max(-0.06, tendency)) + [0, 0.045, 0, -0.035, 0.02][style] + mood
  const crowd = others.length - 1,
    cost = actions.call ?? 0,
    cap = player.paid + cost
  const pot = cost ? seats.reduce((n, s) => n + Math.min(s.paid, cap), 0) : view.pot
  const odds = cost / Math.max(1, pot + cost),
    commitment = cost / Math.max(1, player.stack)
  const wagers = (street) =>
    events.filter(
      (e) => e.kind === 'chips' && e.street === street && ['下注至', '加注至'].includes(e.action),
    )
  let attack, defend, fraction
  if (board.length === 5 && best(board).join() === '8,14') return [cost ? 'call' : 'check']
  if (board.length) {
    const [made, outs, wet] = postflop(cards, board)
    const value = made + aggression - 0.035 * crowd - 0.015 * behind
    const street = board.length - 2,
      prev = wagers(street - 1),
      bets = cost ? wagers(street) : []
    const checked =
      street > 1 && events.some((e) => e.kind === 'board' && e.index === 0) && !prev.length
    const top = Math.max(...board.map(rank))
    const pair = cards.map(rank).includes(top) && count(board.map(rank), top) === 1
    const thin = !price && pair && made >= 0.53 && made < 0.76 && !wet && (checked || !behind)
    const responsive = !crowd && Math.min(seats[others[0]].stack, player.stack) >= pot * 0.6
    const semi =
      responsive &&
      !behind &&
      outs >= 8 &&
      aggression >= 0 &&
      (!price ||
        (bets.length === 1 && odds <= 0.2 && commitment <= 0.12 && roll() < 0.16 + aggression))
    const blocker = cards.some((c) => 'AK'.includes(c[0]))
    const bluff =
      responsive &&
      !wet &&
      !price &&
      !behind &&
      made < 0.3 &&
      (prev.at(-1)?.seat === seat || (checked && blocker)) &&
      roll() < 0.2 + aggression
    attack = value >= (price ? 0.78 : 0.57) + 0.09 * commitment || semi || bluff || thin
    let read = 0
    if (bets.length && made >= 0.32 && made < 0.78) {
      const bettor = bets.at(-1).seat
      if (bets.length > 1 || prev.at(-1)?.seat === bettor) read = -0.1
      else if (checked && !crowd && bettor === button) read = 0.09
    }
    const affordable = Math.max(0, 1 - odds / 0.28) * Math.max(0, 1 - commitment / 0.15)
    const peel = (made >= 0.32 || outs >= 4) && read >= 0 && bets.length <= 1 ? 0.1 * affordable : 0
    defend =
      made >= 0.94 ||
      made * 0.66 + outs / (50 - board.length) + looseness + read + peel >=
        odds + 0.04 + 0.025 * crowd + 0.12 * commitment
    fraction =
      (thin && made < 0.68) || bluff
        ? 0.32 + (board.length === 4 ? 0.05 : 0) + aggression
        : 0.45 + 0.35 * made + 0.12 * wet + aggression
  } else {
    const [high, low] = cards.map(rank).sort((a, b) => b - a),
      suited = cards[0][1] === cards[1][1]
    const quality = preflop(high, low, suited),
      raised = price > 10,
      bets = wagers(0)
    const limpers = events.some((e) => e.kind === 'chips' && e.street === 0 && e.action === '跟注')
    const isolation = !raised && limpers && behind <= 1 ? 0.045 : 0,
      reraise = bets.length >= 2 ? 0.075 : 0
    attack =
      quality + isolation + aggression >=
      0.64 +
        0.018 * behind +
        0.012 * crowd +
        reraise +
        0.13 * raised +
        0.13 * commitment +
        0.05 * (price >= 80)
    const playable = high === low || low >= 10 || (suited && (high === 14 || high - low <= 2))
    let entry = 0
    if (playable && cost && bets.length <= 1 && price <= 40) {
      const depth = Math.max(0, 1 - commitment / 0.15)
      if (!raised) entry = depth * (0.08 + 0.03 * (behind <= 2 || cost < 10))
      else if (odds <= 0.3) entry = depth * (0.06 + 0.03 * (behind <= 2))
    }
    let pressure = 0.028 * crowd + 0.015 * behind + 0.52 * odds + 0.19 * raised
    const potential = playable || high >= 13 || low >= 6 || (suited && high >= 9)
    if (
      cost &&
      crowd &&
      potential &&
      bets.length <= 1 &&
      commitment < 0.15 &&
      price < 60 &&
      others.every((i) => seats[i].stack)
    ) {
      const light =
        0.008 * crowd + 0.01 * behind + 0.17 * odds + 0.035 * (price / 10 - 1) + 0.1 * roll() - 0.03
      pressure += Math.min(1, (6 - price / 10) / 2, (0.15 - commitment) / 0.08) * (light - pressure)
    }
    defend =
      quality >= 0.92 ||
      quality + looseness + entry >= 0.32 + pressure + reraise + 0.16 * commitment
    fraction = 0.72 + 0.3 * quality + aggression
  }
  if (attack && actions.raise) {
    const target = price + Math.max(10, round((pot + cost) * fraction))
    return ['raise', Math.min(actions.raise.max, Math.max(actions.raise.min, target))]
  }
  return [actions.check ? 'check' : defend ? 'call' : 'fold']
}
