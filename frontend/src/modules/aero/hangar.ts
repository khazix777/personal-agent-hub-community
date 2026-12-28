export const routes = [
  { name: '朝汐云海', boss: '潮鲸', style: '空港编队 · 扇形潮汐', waveTime: 16, color: '#5cffff' },
  { name: '赤砂风眼', boss: '砂蝎', style: '交叉俯冲 · 灼热光束', waveTime: 19, color: '#ffbc6e' },
  { name: '永夜星环', boss: '月蚀', style: '重装封锁 · 旋转星涡', waveTime: 22, color: '#d7a0ff' },
] as const

export const parts = [
  { id: 'hull', title: '装甲', perk: '机体耐久 +20' },
  { id: 'gun', title: '主炮', perk: '火力系数 +16%' },
  { id: 'wing', title: '僚机', perk: '火力系数 +30%' },
  { id: 'rocket', title: '导弹', perk: '爆炸系数 +35%' },
] as const
export type Part = typeof parts[number]['id']
export const frames = ['绯羽', '苍刃']
export const cannons = ['扇形散射', '聚束激光']

export function freshProfile() {
  return {
    credits: 25, best: [0, 0, 0], frame: 0, cannon: 0,
    hull: 1, gun: 1, wing: 1, rocket: 1, hard: false, sound: true, high: true,
  }
}
export type Profile = ReturnType<typeof freshProfile>

const natural = (n: unknown, max = 99999999) =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max

export function parseProfile(raw: unknown): Profile {
  const p = freshProfile()
  if (!raw || typeof raw !== 'object') return p
  const record = raw as Record<string, unknown>
  if (natural(record.credits)) p.credits = Number(record.credits)
  const best = record.best
  if (Array.isArray(best)) {
    for (let i = 0; i < routes.length && unlocked(p, i); i++) {
      if (natural(best[i])) p.best[i] = Number(best[i])
    }
  }
  for (const { id } of parts) {
    if (natural(record[id], 5)) p[id] = Math.max(1, Number(record[id]))
  }
  p.frame = p.best[0] > 0 && record.frame === 1 ? 1 : 0
  p.cannon = record.cannon === 1 ? 1 : 0
  for (const key of ['hard', 'sound', 'high'] as const) {
    if (typeof record[key] === 'boolean') p[key] = record[key]
  }
  return p
}

export function unlocked(p: Profile, route: number) {
  return route >= 0 && route < routes.length && (route === 0 || p.best[route - 1] > 0)
}

export function cost(level: number) {
  return [25, 70, 140, 240][level - 1] ?? Infinity
}
export function upgrade(p: Profile, part: Part) {
  const price = cost(p[part])
  if (p.credits < price) return false
  p.credits -= price
  p[part]++
  return true
}

export function settle(p: Profile, route: number, earned: number, victoryScore: number) {
  p.credits = Math.min(99999999, p.credits + earned)
  p.best[route] = Math.min(99999999, Math.max(victoryScore, p.best[route]))
}
