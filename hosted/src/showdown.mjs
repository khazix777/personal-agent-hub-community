// Compare the best five directly, without building the 21 five-card subsets.
export const ranks = '23456789TJQKA'
export const rank = (c) => ranks.indexOf(c[0]) + 2
const labels = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
function straight(values) {
  let n = 0
  for (let r = 14; r >= 1; r--) {
    n = values.includes(r === 1 ? 14 : r) ? n + 1 : 0
    if (n === 5) return r + 4
  }
}
export function best(cards) {
  const flush = ['♣', '♦', '♥', '♠']
    .map((s) => cards.filter((c) => c[1] === s))
    .find((cs) => cs.length >= 5)
  const suited = flush?.map(rank).sort((a, b) => b - a)
  const royal = suited && straight(suited)
  if (royal) return [8, royal]
  const values = cards.map(rank),
    unique = [...new Set(values)].sort((a, b) => b - a)
  const group = (n) => unique.filter((r) => values.filter((v) => v === r).length >= n)
  const kick = (n, ...exclude) => unique.filter((v) => !exclude.includes(v)).slice(0, n)
  const [quad] = group(4),
    [trip] = group(3),
    pairs = group(2)
  if (quad) return [7, quad, ...kick(1, quad)]
  if (trip && pairs.length > 1) return [6, trip, pairs.find((r) => r !== trip)]
  if (suited) return [5, ...suited.slice(0, 5)]
  const high = straight(unique)
  if (high) return [4, high]
  if (trip) return [3, trip, ...kick(2, trip)]
  const top = pairs.slice(0, 2)
  return [top.length, ...top, ...kick(5 - 2 * top.length, ...top)]
}
export function distribute(paid, live, strength, button) {
  const results = [],
    pots = []
  let prev = 0
  for (const level of [...new Set(paid)].filter(Boolean).sort((a, b) => a - b)) {
    const contributors = paid.flatMap((p, i) => (p >= level ? [i] : []))
    const amount = (level - prev) * contributors.length
    prev = level
    if (contributors.length === 1) {
      results.push({ kind: '未跟注退款', amount, awards: { [contributors[0]]: amount } })
      continue
    }
    const seats = live.length === 1 ? live : contributors.filter((i) => live.includes(i))
    if (pots.at(-1)?.seats.join() === seats.join()) pots.at(-1).amount += amount
    else pots.push({ seats, amount })
  }
  pots.forEach(({ seats, amount }, j) => {
    const key = (i) => strength[i].reduce((a, n) => a * 16 + n + 1, 0) * 16 ** (6 - strength[i].length)
    const top = Math.max(...seats.map(key))
    const pos = (i) => (i - button + paid.length - 1) % paid.length
    const winners = seats.filter((i) => key(i) === top).sort((a, b) => pos(a) - pos(b))
    const n = winners.length
    const awards = Object.fromEntries(
      winners.map((i, k) => [i, Math.floor(amount / n) + Number(k < amount % n)]),
    )
    results.push({
      kind: j ? '边池 ' + j : '主池',
      amount,
      awards,
      reason: live.length === 1 ? '其余座位弃牌' : labels[strength[winners[0]][0]],
    })
  })
  return results
}
