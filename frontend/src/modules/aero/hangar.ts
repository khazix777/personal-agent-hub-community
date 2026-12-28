export const waves = 4
export const routes = [
  { name:'朝汐云海', boss:'潮鲸', style:'空港编队 · 扇形潮汐', waveTime:32, color:'#5cffff',
    hint:'横移躲开扇弹，潮汐回落时再回到旗舰正下方。', armor:3600,
    order:['wedge','bank','dive','guard','bank','wedge'] },
  { name:'赤砂风眼', boss:'砂蝎', style:'交叉俯冲 · 双重光束', waveTime:35, color:'#ffbc6e',
    hint:'红线会锁定当前位置，等标线出现再移出光柱。', armor:4500,
    order:['dive','wedge','cross','guard','dive','prism'] },
  { name:'永夜星环', boss:'月蚀', style:'重装封锁 · 旋转星涡', waveTime:38, color:'#d7a0ff',
    hint:'沿弹环的缝隙移动，星涡转向时用脉冲解围。', armor:5400,
    order:['guard','bank','prism','wedge','guard','cross'] },
  { name:'翡翠裂谷', boss:'荆冠', style:'蓄力突进 · 荆棘弹墙', waveTime:41, color:'#8dffd4',
    hint:'避开俯冲箭线，横向弹墙的宽缺口可供穿越。', armor:6400,
    order:['lance','bank','wedge','lance','cross','guard'] },
  { name:'极光冰港', boss:'霜棱', style:'棱镜阵列 · 极光封锁', waveTime:44, color:'#94e5ff',
    hint:'诱导棱镜锁定边线，留出场地躲避交错的光束。', armor:7450,
    order:['prism','dive','guard','prism','wedge','lance'] },
  { name:'熔星锻炉', boss:'炽冕', style:'重甲护航 · 焰轮迸发', waveTime:47, color:'#ffac83',
    hint:'快慢两圈焰轮会先后抵达，别急着回到原位。', armor:8500,
    order:['cross','guard','lance','bank','guard','dive'] },
  { name:'天穹尽头', boss:'织夜者', style:'混编拦截 · 星幕交织', waveTime:50, color:'#fba7ff',
    hint:'星幕交替铺开。沿缺口穿行，留脉冲应对光束。', armor:9600,
    order:['cross','prism','guard','lance','bank','cross','wedge'] },
] as const

export const parts = [
  { id: 'hull', title: '装甲', perk: '耐久 +14 · 护盾 +4' },
  { id: 'gun', title: '主炮', perk: '基础火力 +16%' },
  { id: 'wing', title: '僚机', perk: '僚机伤害 +20%' },
  { id: 'rocket', title: '导弹', perk: '爆炸伤害 +22%' },
] as const
export type Part = typeof parts[number]['id']
export const frames = ['绯羽', '苍刃']
export const cannons = ['扇形散射', '聚束激光']

export function freshProfile() {
  return {
    credits: 25, best: routes.map(() => 0), frame: 0, cannon: 0,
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
