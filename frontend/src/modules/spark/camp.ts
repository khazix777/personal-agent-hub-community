export const regions = [
  { name: '落日高架', boss: '锈甲领主', seconds: 168, danger: '避开冲撞与放射弹，追逐金色宝箱。' },
  { name: '夜光菌林', boss: '孢子女王', seconds: 198, danger: '毒菌绽放前离开红圈，优先清理射手。' },
  { name: '永冻电站', boss: '霜角巨灵', seconds: 228, danger: '横向冰裂即将爆发，留一条退路。' },
  { name: '赤砂熔井', boss: '熔心魔龙', seconds: 258, danger: '连环落火会追踪脚印，保持移动。' },
]

export const powers = [
  ['电矢', '锁定单体，射速快，优先瞄准首领'],
  ['霜矛', '穿透成排的敌人，命中后减速'],
  ['连雷', '在相邻敌人之间跳跃，优先打击近敌'],
  ['震环', '震退并伤害周围的全部敌人'],
  ['过载', '所有武器伤害增加 20%'],
  ['充能', '所有武器冷却缩短，射击更频繁'],
  ['再生', '提高生命上限 20，并回复 65 生命'],
  ['引力', '掉落物吸取范围增加 40'],
]
export const gear = ['电矢', '霜矛', '连雷', '震环', '护甲']
export const suits = [
  { name: '青芽', fur: '#72f1cb', shade: '#1da9a0', scarf: '#ff675c' },
  { name: '绯焰', fur: '#ffa57d', shade: '#da4f5c', scarf: '#562879' },
  { name: '星河', fur: '#bda6ff', shade: '#7461cf', scarf: '#7ff1ff' },
  { name: '金辉', fur: '#fff2ae', shade: '#e69a34', scarf: '#23787d' },
]
export const modes = ['休闲', '标准', '风暴']
export const strategies = ['均衡成长', '范围清场', '首领猎手', '手动选择']
export const strategyTips = [
  '自动选卡，兼顾火力与生存',
  '自动选卡，优先震环与连雷',
  '自动选卡，优先电矢与增伤',
  '按 1 / 2 / 3 或点选，不限时，战斗继续',
]
export const maxForge = 5

export function freshProfile() {
  return {
    coins: 40, cleared: 0, skin: 0, starter: 0, forge: [0, 0, 0, 0, 0],
    best: [0, 0, 0, 0], auto: true, mode: 0, strategy: 0, sound: true, high: true,
  }
}
export type Profile = ReturnType<typeof freshProfile>

export function parseProfile(input: unknown): Profile {
  const p = freshProfile()
  if (!input || typeof input !== 'object') return p
  const raw = input as Record<string, unknown>
  const valid = (v: unknown, max: number, fallback = 0) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : fallback
  p.cleared = valid(raw.cleared, regions.length)
  p.coins = valid(raw.coins, 9999999, p.coins)
  p.skin = valid(raw.skin, Math.min(suits.length - 1, p.cleared + 1))
  p.starter = valid(raw.starter, 3)
  p.mode = valid(raw.mode, 2)
  p.strategy = valid(raw.strategy, strategies.length - 1)
  for (const key of ['forge', 'best'] as const) {
    const list = raw[key]
    if (Array.isArray(list)) p[key] = p[key].map((_, i) => valid(list[i], key === 'forge' ? maxForge : 9999999))
  }
  for (const key of ['auto', 'sound', 'high'] as const) {
    const v = raw[key]
    if (typeof v === 'boolean') p[key] = v
  }
  return p
}

export const cost = (level: number) => 35 + level * 40

export function upgrade(p: Profile, i: number) {
  const level = p.forge[i]
  if (level < maxForge && p.coins >= cost(level)) {
    p.coins -= cost(level)
    p.forge[i]++
    return true
  }
  return false
}

export function settle(p: Profile, level: number, win: boolean, coins: number, kills: number) {
  if (win) p.cleared = Math.max(p.cleared, level + 1)
  p.coins = Math.min(9999999, p.coins + coins)
  p.best[level] = Math.max(p.best[level], kills)
}
