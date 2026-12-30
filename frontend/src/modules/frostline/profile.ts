import { routes, Trail } from './trail.ts'

export interface Profile {
  sound: boolean
  high: boolean
  hard: boolean
  calm: boolean
  xp: number
  gear: [number, number, number]
  medals: [number, number, number]
  times: number[][]
  scores: number[]
}

const maxPoints = 9_999_999
const boards = routes.length * 2
const gatesPerRoute = routes.map((_, id) => new Trail(id).gates)
const prices = [100, 230, 400]
// Six entries per block: three standard courses, then their hard variants.
// Block zero remains the original race scores, including on legacy saves.
const block = {points: 1, combo: 2, styleStars: 3, gems: 4, ms: 5, huntStars: 6}
const expanded = (block.huntStars + 1) * boards
const gemLimits = [12, 15, 15]

export function fresh(): Profile {
  return {
    sound: true, high: true, hard: false, calm: false,
    xp: 0, gear: [0, 0, 0], medals: [0, 0, 0],
    times: Array.from({length: boards}, () => []),
    scores: Array(boards).fill(0)
  }
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('霜线疾降存档格式无效')
}

function integer(value: unknown, min: number, max: number): number {
  check(typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max)
  return value
}

function triple(value: unknown, max: number): [number, number, number] {
  check(Array.isArray(value) && value.length === 3)
  return [integer(value[0], 0, max), integer(value[1], 0, max), integer(value[2], 0, max)]
}

function scoreCell(value: unknown, index: number) {
  switch (Math.floor(index / boards)) {
    case block.combo: return integer(value, 0, 999)
    case block.styleStars:
    case block.huntStars: return integer(value, 0, 3)
    case block.gems: return integer(value, 0, gemLimits[index % routes.length])
    case block.ms: return value === 0 ? 0 : integer(value, 1000, 999_999)
    default: return integer(value, 0, maxPoints)
  }
}

// Validate and copy all nested arrays before the caller starts mutating a save.
export function parse(raw: unknown): Profile {
  check(raw !== null && typeof raw === 'object' && !Array.isArray(raw))
  const keys = Object.keys(fresh())
  check(Object.keys(raw).length === keys.length && keys.every(key => Object.hasOwn(raw, key)))
  const {sound, high, hard, calm, xp, gear, medals, times, scores} = raw as Record<string, unknown>
  check(typeof sound === 'boolean' && typeof high === 'boolean' &&
    typeof hard === 'boolean' && typeof calm === 'boolean')
  check(Array.isArray(scores) && (scores.length === boards || scores.length === expanded))
  check(Array.isArray(times) && times.length === boards)
  return {
    sound, high, hard, calm, xp: integer(xp, 0, maxPoints),
    gear: triple(gear, 3), medals: triple(medals, 7),
    scores: Array.from(scores, scoreCell),
    times: Array.from(times, list => {
      check(Array.isArray(list) && list.length <= 5)
      return Array.from(list, (ms, i) => integer(ms, i ? list[i - 1] : 1000, 999_999))
    })
  }
}

function boardIndex(id: number, hard: boolean) {
  if (!Number.isInteger(id) || !routes[id] || typeof hard !== 'boolean') throw new RangeError('无效的赛道')
  return id + (hard ? routes.length : 0)
}

export function challengeRecord(p: Profile, id: number, hard: boolean) {
  const index = boardIndex(id, hard)
  const get = (slot: number) => p.scores[slot * boards + index] ?? 0
  return {
    points: get(block.points), combo: get(block.combo), styleStars: get(block.styleStars),
    gems: get(block.gems), ms: get(block.ms), huntStars: get(block.huntStars)
  }
}

export function settleChallenge(p: Profile, id: number, hard: boolean, mode: 'style' | 'hunt', result: {
  win: boolean, time: number, points: number, combo: number, gems: number, stars: number
}): {xp: number, medals: number, best: boolean} {
  const index = boardIndex(id, hard)
  const {win, time, points, combo, gems, stars} = result
  if ((mode !== 'style' && mode !== 'hunt') || typeof win !== 'boolean' ||
      !Number.isFinite(time) || time < 0) throw new RangeError('无效的挑战成绩')
  if (!win) return {xp: 0, medals: 0, best: false}
  const ms = integer(Math.round(time * 1000), 1000, 999_999)
  integer(points, 0, maxPoints)
  integer(combo, 0, 999)
  integer(gems, 0, gemLimits[id])
  integer(stars, 0, 3)

  const old = challengeRecord(p, id, hard)
  const previousStars = mode === 'style' ? old.styleStars : old.huntStars
  // Delay expansion until a valid finish. No write on load or abandonment.
  if (p.scores.length === boards) p.scores.push(...Array(expanded - boards).fill(0))
  const put = (slot: number, value: number) => { p.scores[slot * boards + index] = value }
  let best: boolean
  if (mode === 'style') {
    best = points > old.points
    put(block.points, Math.max(old.points, points))
    put(block.combo, Math.max(old.combo, combo))
    put(block.styleStars, Math.max(old.styleStars, stars))
  } else {
    best = gems > old.gems || (gems === old.gems && (!old.ms || ms < old.ms))
    if (best) {
      put(block.gems, gems)
      put(block.ms, ms)
    }
    put(block.huntStars, Math.max(old.huntStars, stars))
  }
  const xp = Math.min(maxPoints - p.xp, 35 + 20 * stars)
  p.xp += xp
  // Stored stars are a count; the result screen expects newly earned bits.
  const medals = stars > previousStars ? (1 << stars) - (1 << previousStars) : 0
  return {xp, medals, best}
}

export function unlocked(p: Profile, id: number): boolean {
  if (id === 0) return true
  if (id === 1) return !!(p.medals[0] & 2)
  return id === 2 && !!(p.medals[1] & 2) && !!((p.medals[0] | p.medals[1]) & 4)
}

export function settle(p: Profile, id: number, hard: boolean, result: {
  win: boolean, time: number, score: number, gates: number, flips: number
}): { xp: number, medals: number, best: boolean } {
  const {win, time, score, gates, flips} = result
  if (!Number.isInteger(id) || !routes[id] || ![time, score, gates, flips].every(Number.isFinite) ||
      time < 0 || score < 0 || gates < 0 || flips < 0) throw new RangeError('无效的比赛成绩')
  const passed = Math.min(Math.floor(gates), gatesPerRoute[id])
  let medals = 0
  let best = false
  if (win) {
    const index = id + (hard ? routes.length : 0)
    const board = p.times[index]
    const ms = Math.round(time * 1000)
    if (ms < 1000 || ms > 999_999) throw new RangeError('完赛用时超出范围')
    best = !board.length || ms < board[0]
    board.push(ms)
    board.sort((a, b) => a - b)
    if (board.length > 5) board.pop()
    p.scores[index] = Math.max(p.scores[index], Math.min(maxPoints, Math.round(score)))
    let earned = 1
    if (passed * 100 >= gatesPerRoute[id] * 65) earned |= 2
    if (flips >= 2 && ms <= (routes[id].par + 15)*1000) earned |= 4
    medals = earned & ~p.medals[id]
    p.medals[id] |= earned
  }
  const reward = win ? 100 + 25 * id + passed * 3 + (hard ? 60 : 0) : passed
  const xp = Math.min(maxPoints - p.xp, reward)
  p.xp += xp
  return {xp, medals, best}
}

export function cost(p: Profile, i: number): number {
  return prices[p.gear[i]] ?? 0
}

export function upgrade(p: Profile, i: number): boolean {
  const price = cost(p, i)
  if (!price || p.xp < price) return false
  p.xp -= price
  p.gear[i]++
  return true
}

// A collector can progress through both new events without learning flips.
// The classic mountain locks still use the original race medals.
export function challengeUnlocked(p:Profile,id:number) {
  if(unlocked(p,id)) return true
  if(id!==1 && id!==2) return false
  return [false,true].some(hard=>{
    const record=challengeRecord(p,id-1,hard)
    return Math.max(record.styleStars,record.huntStars)>=id
  })
}
