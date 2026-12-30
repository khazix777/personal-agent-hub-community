// Only completed runs, permanent unlocks and preferences leave this module.
const limit = 9_999_999_999
const counters = ['coins', 'best', 'distance', 'runs', 'total', 'turns', 'collected'] as const
export const skinCosts = [0, 30, 120] as const
const prices = [20, 45, 90]

export function fresh() {
  return {
    coins: 0, best: 0, distance: 0, runs: 0, total: 0, turns: 0, collected: 0,
    skin: 0, owned: 1, levels: [0, 0, 0], sound: true,
    reduced: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    quality: 0, target: 120
  }
}
export type Profile = ReturnType<typeof fresh>

const valid = (n: number, max = limit) => Number.isSafeInteger(n) && n >= 0 && n <= max

export function parse(raw: unknown): Profile {
  const p = raw as Profile
  if (!p || typeof p !== 'object' || Array.isArray(p) ||
      Object.keys(p).length !== counters.length + 7 || !counters.every(k => valid(p[k])) ||
      p.distance > p.total || !valid(p.skin, 2) || ![1, 3, 5, 7].includes(p.owned) ||
      !(p.owned & (1 << p.skin)) || !Array.isArray(p.levels) || p.levels.length !== 3 ||
      ![0, 1, 2].every(i => valid(p.levels[i], 3)) ||
      typeof p.sound !== 'boolean' || typeof p.reduced !== 'boolean' ||
      !valid(p.quality, 2) || ![60, 120].includes(p.target)) {
    throw new Error('incompatible')
  }
  return { ...p, levels: [...p.levels] }
}

export function missions(p: Profile) {
  return [
    { label: '单次跑过 100 米', value: p.distance, goal: 100, reward: 20 },
    { label: '累计拾取 25 枚金币', value: p.collected, goal: 25, reward: 15 },
    { label: '累计完成 10 次转弯', value: p.turns, goal: 10, reward: 25 },
    { label: '单次跑过 500 米', value: p.distance, goal: 500, reward: 35 },
    { label: '累计跑过 3000 米', value: p.total, goal: 3000, reward: 50 },
    { label: '单次跑过 1500 米', value: p.distance, goal: 1500, reward: 80 }
  ]
}

type Result = { distance: number, coins: number, turns: number, score: number }

export function settle(p: Profile, result: Result): number {
  const { distance, coins, turns, score } = result
  if (!Number.isFinite(distance) || distance < 0 || !valid(coins) || !valid(turns) || !valid(score)) {
    throw new RangeError('成绩无效')
  }
  const previous = missions(p)
  const metres = Math.min(limit, Math.floor(distance))
  p.runs = Math.min(limit, p.runs + 1)
  p.total = Math.min(limit, p.total + metres)
  p.turns = Math.min(limit, p.turns + turns)
  p.collected = Math.min(limit, p.collected + coins)
  p.best = Math.max(p.best, score)
  p.distance = Math.max(p.distance, metres)
  // Monotone counters encode prior claims, independent of later spending.
  const reward = missions(p).reduce((sum, m, i) =>
    previous[i].value < m.goal && m.value >= m.goal ? sum + m.reward : sum, 0)
  const bonus = Math.min(reward, Math.max(0, limit - p.coins - coins))
  p.coins = Math.min(limit, p.coins + coins + bonus)
  return bonus
}

export function upgradeCost(level: number) {
  return valid(level, prices.length - 1) ? prices[level] : Infinity
}

export function upgrade(p: Profile, index: number) {
  if (!valid(index, 2)) return false
  const cost = upgradeCost(p.levels[index])
  if (p.coins < cost) return false
  p.coins -= cost
  p.levels[index]++
  return true
}

export function equip(p: Profile, index: number) {
  if (!valid(index, skinCosts.length - 1)) return false
  const bit = 1 << index
  const cost = (p.owned & bit) ? 0 : skinCosts[index]
  if (p.coins < cost) return false
  p.coins -= cost
  p.owned |= bit
  p.skin = index
  return true
}
