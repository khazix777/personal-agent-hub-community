import { at } from './terrain.ts'
import { distance, reach, routes, sight, type Field } from './grid.ts'
import type { Unit } from './company.ts'

export type Hit = { value:number, detail:string, effect:'mark'|'root'|'ward'|'strike' }

export function blockReason(field:Field, u:Unit, v:Unit, skill:boolean) {
  if (!u.hp || !v.hp) return '已离场'
  if (skill && u.cool > 0) return '技能仍在冷却'
  const heal = skill && (u.role === 'su' || u.role === 'priest')
  if (heal !== ((u.id < 3) === (v.id < 3))) return heal ? '请选择友方' : '请选择敌方'
  if (distance(u.pos,v.pos) > reach(field,u,skill)) return '超出距离'
  if (!sight(field.chapter,u.pos,v.pos)) return '石柱遮挡'
  return ''
}

// The same preview is used for planning, resolving a hit and replay. Signed
// values are the actual health delta, including overheal and overkill caps.
export function forecast(field:Field, u:Unit, v:Unit, skill:boolean): Hit | undefined {
  if (blockReason(field,u,v,skill)) return
  if (skill && (u.role === 'su' || u.role === 'priest')) {
    const amount = u.role === 'priest' ? 7 : 10 + (u.talent & 1 ? 3 : 0)
    return { value:Math.min(v.max-v.hp,amount), detail:'回复 '+amount+'（不超过上限）· 防护 3', effect:'ward' }
  }
  const src = at(field.chapter,u.pos), dst = at(field.chapter,v.pos)
  const mark = skill && u.role === 'lin', root = skill && u.role === 'yan'
  const terms:[string,number][] = [
    ['攻击',u.atk],
    ['技能',skill ? (mark ? (u.talent & 4 ? 5 : 2) : root ? 2 : 4) : 0],
    ['高差',src === dst ? 0 : src === '^' ? 2 : dst === '^' ? -1 : 0],
    ['标记',v.mark ? 3 : 0],
    ['护甲',root && u.talent & 4 ? 0 : -v.armor],
    ['掩体',dst === '+' && distance(u.pos,v.pos) > 1 ? -3 : 0],
    ['防护',v.brace ? -3 : 0],
  ]
  const damage = Math.max(1, terms.reduce((sum,[,v]) => sum+v,0))
  let detail = terms.filter(([,n]) => n).map(([name,n]) => name+(n>0 ? '+' : '')+n).join(' ')
  detail += ' = '+damage
  if (mark) detail += ' · 标记'
  if (root) detail += ' · 定身'
  if (root && u.talent & 4) detail += ' · 穿甲'
  return {value:-Math.min(damage,v.hp),detail, effect:mark ? 'mark' : root ? 'root' : 'strike'}
}

export interface Plan { path:number[], target?:number, skill:boolean }

// All units and terrain are public. AI gets the current board only, with no
// campaign, player commands, random source or access to future turns.
export function decide({chapter,round,units}:Field, id:number): Plan {
  const field = {chapter,round,units}
  const actor = units[id]
  if (id < 3 || !actor?.hp) throw new Error('非法行动者')
  const legal = routes(field, actor)
  const foes = units.filter(u => u.id < 3 && u.hp)
  const ranged = actor.role === 'bolt' || actor.role === 'priest'
  const special = actor.role === 'king' && round % 2 === 0
  let best = -Infinity, answer:Plan = {path:[actor.pos],skill:false}
  function consider(plan:Plan, score:number) {
    if (score > best) { best = score; answer = plan }
  }
  for (const [pos,route] of legal) {
    const u = {...actor,pos}, tile = at(chapter,pos)
    const cover = tile === '+' ? 2 : tile === '^' ? (ranged ? 4 : 2) : 0
    const gap = Math.min(...foes.map(v => distance(pos,v.pos)))
    const site = cover - route.cost * .08 + (ranged ? Math.min(gap,3) : 0)
    for (const v of units) {
      if (v.id === id || !v.hp) continue
      const heal = actor.role === 'priest' && v.id >= 3
      const hit = forecast(field,u,v,heal || special)
      if (!hit) continue
      if (heal) {
        if (hit.value >= 4) consider({path:route.path,target:v.id,skill:true}, 130 + 2*hit.value + site)
        continue
      }
      const focus = actor.role === 'raider' ? 10*(1-v.hp/v.max) :
        actor.role === 'guard' && v.id === 0 ? 6 : ranged && v.id === 2 ? 2 : 0
      consider({path:route.path,target:v.id,skill:special},
        100 - 3*hit.value + (v.hp <= -hit.value ? 40 : 0) + focus + site)
    }
  }
  if (answer.target !== undefined) return answer
  // Advance towards an actual firing square, even when a detour increases
  // Manhattan distance. Only walk the affordable prefix of that path.
  for (const [pos,route] of routes(field,actor,144)) {
    const u = {...actor,pos}
    if (!foes.some(v => forecast(field,u,v,special))) continue
    let end = route.path.length - 1
    while (!legal.has(route.path[end])) end--
    const path = legal.get(route.path[end])!.path
    consider({path,skill:false},-route.cost)
  }
  return answer
}
