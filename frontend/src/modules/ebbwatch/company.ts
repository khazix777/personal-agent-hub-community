import type { Piece } from './view.ts'

export const heroes = ['lin', 'yan', 'su'] as const
export type Enemy = 'raider' | 'bolt' | 'guard' | 'priest' | 'king'
export type Role = typeof heroes[number] | Enemy
export const names = {
  lin: '阮临', yan: '晏青', su: '素汐', raider: '剽掠者', bolt: '黑帆弩手',
  guard: '铁卫', priest: '诵潮师', king: '沉钟王',
}
export const classes = ['持盾人', '观潮弓', '司灯医']
export const gear = [
  ['龙骨胫甲', '生命 +5'],
  ['逐浪靴', '移动 +1'],
  ['鲸齿坠', '攻击 +1'],
]
export const trees = [
  [['破锋', '攻击 +1'], ['护岸', '护甲 +1'], ['锻枪', '碎甲枪伤害 +3'], ['屹立', '防守时回复 5']],
  [['锋羽', '攻击 +1'], ['轻身', '移动 +1'], ['裂甲', '缚潮箭无视护甲'], ['远眺', '射程 +1']],
  [['回春', '治疗 +3'], ['执灯', '生命 +6'], ['长明', '治疗无冷却'], ['灼焰', '攻击 +2']],
]
export const abilities = ['碎甲枪', '缚潮箭', '还灯']
export const traits: Record<Role, string> = {
  lin: '对两格内敌人造成额外伤害，标记至本轮结束，后续攻击 +3',
  yan: '伤害 +2，命中后目标本轮无法移动，仍可出手',
  su: '为三格内的队友或自己回复生命，并提供 3 点防护',
  raider: '追击负伤者，四格机动',
  bolt: '据守高地，远射后排',
  guard: '甲厚，优先压制前排',
  priest: '优先医治受伤同伴，否则发射焰弹',
  king: '偶数轮震潮，射程 3、伤害 +4',
}
export interface Unit extends Piece {
  role: Role
  atk: number
  armor: number
  reach: number
  stride: number
  talent: number
  cool: number
}
export interface Loadout { gear: number[], talents: number[] }

export const deployment: {start:number[], foes:[Enemy,number][]}[] = [
  { start: [48,38,57], foes: [['raider', 41], ['bolt', 25], ['raider', 14]] },
  { start: [28,10,47], foes: [['guard', 31], ['bolt', 16], ['raider', 43], ['raider', 52]] },
  { start: [40,48,50], foes: [['raider', 20], ['guard', 25], ['bolt', 1], ['bolt', 16]] },
  { start: [37,45,55], foes: [['guard', 30], ['priest', 24], ['bolt', 35], ['raider', 60], ['raider', 12]] },
  { start: [58,57,59], foes: [['guard', 10], ['guard', 16], ['bolt', 27], ['bolt', 35], ['priest', 13], ['raider', 31]] },
  { start: [58,66,68], foes: [['king', 4], ['guard', 22], ['bolt', 28], ['bolt', 34], ['priest', 13], ['raider', 20], ['raider', 24]] },
]
// Vitality, power, armour, range, movement.
const stats: Record<Role, number[]> = {
  lin: [30,7,2,1,4], yan: [19,6,0,4,4], su: [21,5,1,3,4],
  raider: [12,5,0,1,4], bolt: [11,5,0,4,3], guard: [20,6,2,1,3],
  priest: [14,5,0,3,3], king: [46,9,2,2,3],
}
export function recruit(id:number, role:Role, pos:number, chapter:number, loadout?:Loadout): Unit {
  let [max, atk, armor, reach, stride] = stats[role]
  const talent = loadout?.talents[id] ?? 0
  if (loadout) {
    max += chapter * 2
    if (loadout.gear[id] === 0) max += 5
    if (loadout.gear[id] === 1) stride++
    if (loadout.gear[id] === 2) atk++
    if (role !== 'su' && talent & 1) atk++
    if (role === 'lin' && talent & 2) armor++
    if (role === 'yan' && talent & 2) stride++
    if (role === 'yan' && talent & 8) reach++
    if (role === 'su' && talent & 2) max += 6
    if (role === 'su' && talent & 8) atk += 2
  } else {
    max += chapter
    atk += Math.floor(chapter / 2)
  }
  return { id, role, pos, max, hp:max, atk, armor, reach, stride, talent, cool:0,
    done:false, brace:false, mark:false, root:false }
}
