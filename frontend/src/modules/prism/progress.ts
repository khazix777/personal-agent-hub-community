// Both storage adapters use the same payload. Keep the ranges and loadout rules in sync.
export interface Profile {
  kind: number
  partner: number
  squad: boolean
  core: number
  gear: number
  ranks: number[]
  shards: number[]
  dust: number
  cleared: number[]
  wins: number
  losses: number
  streak: number
  best: number
  sound: boolean
  reduced: boolean
}

export const RECIPES: { name: string, pair: [number, number] }[] = [
  { name: '饮焰', pair: [0, 0] },
  { name: '逆潮', pair: [1, 1] },
  { name: '追霆', pair: [2, 2] },
  { name: '双生', pair: [0, 1] },
  { name: '霜极', pair: [1, 2] },
  { name: '灼羽', pair: [2, 0] },
]
export const PRICE = 6
const fees = [12, 20, 32]
const LAST_STAGE = 999
const MAX_SHARDS = 999
const MAX_DUST = 9_999
const MAX_SCORE = 999_999

export function fresh(): Profile {
  return {
    kind: 0, partner: 1, squad: false, core: 1, gear: -1,
    ranks: [0, 0, 0, 0, 0, 0], shards: [2, 2, 2], dust: fees[0],
    cleared: [0, 0], wins: 0, losses: 0, streak: 0, best: 0,
    sound: false, reduced: false,
  }
}

function integer(v: unknown, max: number, min = 0): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
}

function vector(v: unknown, size: number, max: number): v is number[] {
  if (!Array.isArray(v) || v.length !== size || Reflect.ownKeys(v).length !== size + 1) return false
  // Array.every would silently accept holes.
  for (let i = 0; i < size; i++) if (!Object.hasOwn(v, i) || !integer(v[i], max)) return false
  return true
}

const fields = Object.keys(fresh())

/** Reject damaged or newer saves before any mutation. The caller can preserve the original. */
export function parse(raw: unknown): Profile {
  const error = '星炉存档格式无效，原存档已保留'
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || Reflect.ownKeys(raw).length !== fields.length || Object.keys(raw).length !== fields.length
    || fields.some(k => !Object.hasOwn(raw, k))) throw new Error(error)

  const p = raw as Profile
  if (!integer(p.kind, 2) || !integer(p.partner, 2) || p.kind === p.partner
    || !integer(p.core, 2) || !integer(p.gear, 5, -1)
    || !vector(p.ranks, 6, 3) || (p.gear !== -1 && !p.ranks[p.gear])
    || !vector(p.shards, 3, MAX_SHARDS) || !integer(p.dust, MAX_DUST)
    || !vector(p.cleared, 2, LAST_STAGE)
    || ![p.wins, p.losses, p.streak, p.best].every(v => integer(v, MAX_SCORE))
    || typeof p.sound !== 'boolean' || typeof p.reduced !== 'boolean' || typeof p.squad !== 'boolean') {
    throw new Error(error)
  }

  return { ...p, ranks: [...p.ranks], shards: [...p.shards], cleared: [...p.cleared] }
}

export function cost(p: Profile, gear: number) {
  if (!integer(gear, RECIPES.length - 1)) throw new RangeError('未知星器')
  const rank = p.ranks[gear]
  const shards = [0, 0, 0]
  if (rank < fees.length) {
    for (const element of RECIPES[gear].pair) shards[element] += rank + 1
  }
  return { shards, dust: fees[rank] ?? 0 }
}

export function craft(p: Profile, gear: number): boolean {
  if (!integer(gear, RECIPES.length - 1) || p.ranks[gear] >= fees.length) return false
  const { shards, dust } = cost(p, gear)
  if (p.dust < dust || shards.some((n, i) => p.shards[i] < n)) return false
  p.dust -= dust
  shards.forEach((n, i) => { p.shards[i] -= n })
  p.ranks[gear]++
  p.gear = gear
  return true
}

export function equip(p: Profile, gear: number): boolean {
  if (!integer(gear, RECIPES.length - 1, -1) || (gear !== -1 && !p.ranks[gear])) return false
  p.gear = gear
  return true
}

export function exchange(p: Profile, element: number): boolean {
  if (!integer(element, 2) || p.dust < PRICE || p.shards[element] >= MAX_SHARDS) return false
  p.dust -= PRICE
  p.shards[element]++
  return true
}

/** Core choice steers the drop. A replay never consumes the first-clear reward of either mode. */
export function settle(p: Profile, stage: number, win: boolean) {
  const mode = p.squad ? 1 : 0
  if (!integer(stage, LAST_STAGE, 1) || stage > p.cleared[mode] + 1 || typeof win !== 'boolean') {
    throw new RangeError('无效的星炉挑战')
  }

  const first = win && stage > p.cleared[mode]
  const shards = [0, 0, 0]
  let dust = 0
  if (win) {
    p.wins = Math.min(MAX_SCORE, p.wins + 1)
    p.streak = Math.min(MAX_SCORE, p.streak + 1)
    p.best = Math.max(p.best, p.streak)
    p.cleared[mode] = Math.max(p.cleared[mode], stage)
    dust = (first ? 12 : 7) + mode + (stage % 3 === 0 ? 4 : 0)
    if (first) shards.fill(1)
    shards[p.core]++
  } else {
    // Three initial consolation points, then at most one more per victory.
    if (p.dust < fees[0] && p.losses < Math.min(MAX_SCORE, p.wins + 3)) dust = 1
    p.losses = Math.min(MAX_SCORE, p.losses + 1)
    p.streak = 0
  }

  // Report only the amount actually credited, including at the storage limits.
  dust = Math.min(dust, MAX_DUST - p.dust)
  p.dust += dust
  shards.forEach((n, i) => {
    shards[i] = Math.min(n, MAX_SHARDS - p.shards[i])
    p.shards[i] += shards[i]
  })
  return { dust, shards, first }
}
