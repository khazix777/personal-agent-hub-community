import model from '../../backend/app/modules/poker/strategy.json' with { type: 'json' }
import { best } from './showdown.mjs'
import { decide, handRoll } from './opponents.mjs'

// A single counterfactual candidate for a frozen decision. No deck or state handle.
export function proposal(v, i, base) {
  const { board, actions, seats, price, pot } = v
  if (!board.length || !['check', 'call'].includes(base[0])) return
  const me = seats[i]
  const others = seats.filter((s, j) => i !== j && s.dealt && !s.folded)
  const cards = [...me.cards, ...board]
  const strength = best(cards)[0]
  if (strength > 2 || !others.length) return
  const street = board.length
  const draw = street < 5 && me.cards.some((c) => cards.filter((t) => t[1] === c[1]).length === 4)
  const group = draw ? 'draw' : strength === 0 ? 'high' : strength === 1 ? 'pair' : 'two'
  if (base[0] === 'call' && actions.fold && actions.call >= 10) {
    if (street === 5 && best(board).join() === best(cards).join()) return
    const pressure = actions.call * 4 >= pot + actions.call ? 'large' : 'small'
    return [`release-${street}-${group}-${pressure}`, ['fold']]
  }
  if (base[0] !== 'check' || price !== 0 || !actions.raise || others.length > 3) return
  const position = (j) => (j - v.button - 1 + seats.length) % seats.length
  if (others.some((s) => s.stack * 2 < pot || position(seats.indexOf(s)) > position(i))) return
  const size = Math.max(actions.raise.min, Math.floor((2 * pot + 2) / 5))
  if (size > actions.raise.max || size * 4 > me.stack) return
  return [`probe-${street}-${group}-${others.length === 1 ? 'one' : 'many'}`, ['raise', size]]
}
export function select(v, i, tendency = 0, policy = model) {
  const base = decide(v, i, tendency)
  try {
    if (policy?.version !== 'P1.1' || policy.enabled !== true) return base
    if (!v.events?.some((e) => e.kind === 'board')) return base
    if (base[0] === 'call' && v.seats.filter((s) => s.dealt && !s.folded).length >= 5) return base
    const alt = proposal(v, i, base)
    if (!alt) return base
    const weight = policy.weights[alt[0]]?.weight
    if (!Number.isSafeInteger(weight) || weight <= 0 || weight > 20000) return base
    const me = v.seats[i],
      probe = base[0] === 'check'
    const style = (probe ? [0, -8, 0, -15, 12] : [0, -12, 0, 12, -6])[me.profile]
    const limit = Math.min(
      96,
      45 + Math.floor(weight / 30) + style + (probe ? 1 : -1) * me.mood * 2,
    )
    return handRoll(v, i) * 100 < limit ? alt[1] : base
  } catch {
    return base
  }
}
