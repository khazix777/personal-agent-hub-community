export const regions = [
  { name: '落日高架', boss: '锈甲领主', seconds: 168,
    story: '小雷兽霆芽捡到一台收音机。断断续续的歌声，来自高架另一端。',
    danger: '侧身闪过锈甲冲锋，抢回接收器。' },
  { name: '夜光菌林', boss: '孢子女王', seconds: 198,
    story: '“我是灯塔的阿离。”她让霆芽循着荧光，找一株能为电池续命的菌伞。',
    danger: '穿过孢子花阵，带走发光菌伞。' },
  { name: '永冻电站', boss: '霜角巨灵', seconds: 228,
    story: '天线又响了。冰下还有一条电缆连着灯塔，只是电闸被冻住了。',
    danger: '横跨冰裂前离开预警带，重启电闸。' },
  { name: '赤砂熔井', boss: '熔心魔龙', seconds: 258,
    story: '“我们还差一艘船！”霆芽在熔井里嗅到了造船用的火种。',
    danger: '避开成对的落火，取回熔心火种。' },
  { name: '齿轮船坞', boss: '双钳督造者', seconds: 216,
    story: '半艘小船卡在滑道上。工厂的守卫一遍遍执行最后一道封港令。',
    danger: '脱离双钳的夹击线，解开船坞闸锁。' },
  { name: '极昼冰海', boss: '冰镜鲸', seconds: 228,
    story: '船下的影子比整座岛还大。鲸背的镜片正把灯塔的光折向海底。',
    danger: '穿过环形声浪，校准冰镜航标。' },
  { name: '星砂钟塔', boss: '逆时金翎', seconds: 243,
    story: '钟楼困在灾变前的最后一秒。阿离终于听见了霆芽的回答。',
    danger: '记住转动的指针，敲响停摆的钟。' },
  { name: '裂隙天穹', boss: '噬星之眼', seconds: 258,
    story: '灯塔就在裂隙背后。阿离数到三，和霆芽从两边同时点亮天空。',
    danger: '冲出裂隙交叉线，送最后一道闪电回家。' },
]

export const packChance = [.008, .004, .0015]
export const packHeal = 18
export const drainRate = (rank: number) => rank ? (4 + rank) / 100 : 0
export const drainLimit = (rank: number) => rank ? 1.25 + .35 * rank : 0

export const powers = [
  ['电矢', '锁定单体，射速快，优先瞄准首领'],
  ['霜矛', '穿透成排的敌人，命中后减速'],
  ['连雷', '在相邻敌人之间跳跃，优先打击近敌'],
  ['震环', '震退并伤害周围的全部敌人'],
  ['过载', '所有武器伤害增加 20%'],
  ['充能', '所有武器冷却缩短，射击更频繁'],
  ['吸血', '有效伤害吸血 5% 起，每级 +1%，首领按 1/4 计'],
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
  '按 J / K / L 或 1 / 2 / 3，也可点选',
]
export const maxForge = 5

export function freshProfile() {
  return {
    coins: 40, cleared: 0, skin: 0, starter: 0, forge: [0, 0, 0, 0, 0],
    best: regions.map(() => 0), auto: true, mode: 0, strategy: 0, sound: true, high: true,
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
