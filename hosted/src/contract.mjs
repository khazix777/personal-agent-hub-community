import model from '../../backend/app/modules/bridge/strategy.json' with { type: 'json' }
const rank = (c) => '23456789TJQKA'.indexOf(c[0])
const high = (cards) => cards.reduce((a, b) => (rank(b) > rank(a) ? b : a))
const low = (cards) => cards.reduce((a, b) => (rank(b) < rank(a) ? b : a))
export function alternative(v, legal, base) {
  if (v.phase === 'auction') {
    // Compare continuing a natural auction with passing. Preserve NT invitations.
    const bids = v.auction.filter(([, b]) => /^[1-7]/.test(b))
    if (!/^[1-7]/.test(base) || !bids.length || bids.some(([, b]) => b.endsWith('NT'))) return
    const points = v.hand.reduce((n, c) => n + Math.max(0, rank(c) - 8), 0)
    const partnership = bids.some(([i]) => i % 2 === v.seat % 2)
    const suit = base.endsWith('NT') ? 'nt' : partnership ? 'suit' : 'over'
    const band = points <= 9 ? 'weak' : points <= 13 ? 'mid' : 'strong'
    return ['bid', `bid-${suit}-${base[0]}-${band}`, 'P']
  }
  if (legal.length < 2) return
  const { turn, contract, current } = v
  const trump = contract.strain,
    role = turn % 2 === contract.declarer % 2 ? 'declare' : 'defend'
  if (!current.length) {
    // In a suit contract, test leading a small trump to draw opposing trumps.
    const trumps = legal.filter((c) => c[1] === trump)
    if (role === 'declare' && trumps.length && base[1] !== trump) {
      const ours = [...v.hand, ...v.dummy_hand].filter((c) => c[1] === trump).length
      const seen = v.tricks.flatMap((t) => t.cards).filter(([, c]) => c[1] === trump).length
      if (ours + seen < 13)
        return [role, role + '-trump-' + (ours >= 7 ? 'long' : 'short'), low(trumps)]
    }
    const suit = legal.filter((c) => c[1] === base[1])
    if (suit.length < 2 || base[1] === trump) return
    const top = high(suit)
    const kind = v.tricks.length === 0 ? 'opening' : 'lead'
    return [
      role,
      `${role}-${kind}-${base === top ? 'low' : 'high'}-${rank(top) >= 11 ? 'honor' : 'spot'}`,
      base === top ? low(suit) : top,
    ]
  }
  if (current.length >= 3 || legal[0][1] !== current[0][1][1]) return
  const value = (c) => rank(c) + (c[1] === trump ? 30 : c[1] === current[0][1][1] ? 15 : 0)
  const [seat, winning] = current.reduce((a, b) => (value(b[1]) > value(a[1]) ? b : a))
  const top = high(legal)
  if (value(top) <= value(winning)) return
  const kind = value(base) > value(winning) ? 'duck' : 'cover'
  const card = kind === 'duck' ? low(legal) : top
  if (card === base) return
  const side = seat % 2 === turn % 2 ? 'ally' : 'other'
  return [
    role,
    `${role}-${current.length}-${kind}-${side}-${rank(top) >= 11 ? 'honor' : 'spot'}`,
    card,
  ]
}
export function adjustBridge(v, legal, base, policy = model) {
  if (v.level !== 'club') return base
  try {
    if (policy.version !== 'B1') return base
    const alt = alternative(v, legal, base)
    if (!alt) return base
    const [role, key, action] = alt
    const w = policy.weights[key]?.weight
    return policy.enabled[role] === true &&
      Number.isSafeInteger(w) &&
      w > 0 &&
      w <= 20000 &&
      legal.includes(action)
      ? action
      : base
  } catch {
    return base
  }
}
