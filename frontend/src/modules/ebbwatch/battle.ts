import { at, label } from './terrain.ts'
import { chronicle } from './chronicle.ts'
import { deployment, heroes, names, recruit, type Loadout, type Unit } from './company.ts'
import { routes, occupied, type Field } from './grid.ts'
import { decide, forecast } from './combat.ts'
import type { Motion } from './view.ts'

export interface Battle extends Field {
  pending: number
  held: number
  seals: number[]
  events: string[]
  result: 'playing' | 'won' | 'lost'
}
// Presentation snapshots are never saved. One command may settle an entire
// enemy phase before the first animation starts.
export interface Frame {
  units:Unit[], motion:Motion, round:number, held:number, seals:number[], eventCount:number
}
export function begin(chapter:number, kit:Loadout): Battle {
  const {start,foes} = deployment[chapter]
  return {
    chapter, round:1, pending:-1, held:0, seals:[], result:'playing', events:[],
    units:[...heroes.map((role,i) => recruit(i,role,start[i],chapter,kit)),
      ...foes.map(([role,p],i) => recruit(i+3,role,p,chapter))],
  }
}
export function bonus(b:Battle) {
  const alive = b.units.slice(0,3).every(u => u.hp)
  return [b.seals.includes(40), b.round <= 4, alive,
    !b.units.some(u => u.role === 'priest' && u.hp), b.round <= 6,
    alive && b.seals.includes(4)][b.chapter]
}
function finish(b:Battle) {
  if (!b.units.some(u => u.id<3 && u.hp) || (b.chapter === 3 && !b.units[2].hp)) {
    b.result = 'lost'
    return
  }
  const enemies = b.units.filter(u => u.hp && u.id >= 3)
  if ([
    !enemies.length, b.seals.length === 2, b.held >= 3, b.units[2].done && b.units[2].pos === 43,
    b.seals.length === 2 && !enemies.some(u => u.role === 'guard'), !enemies.some(u => u.role === 'king'),
  ][b.chapter]) b.result = 'won'
}
function log(b:Battle, line:string) { b.events.push('第'+b.round+'轮 · '+line) }
function frame(b:Battle, frames:Frame[]|undefined, motion:Motion) {
  frames?.push({units:b.units.map(u => ({...u})), motion,
    round:b.round, held:b.held, seals:b.seals.slice(), eventCount:b.events.length})
}
function walk(b:Battle,u:Unit,path:number[],frames?:Frame[]) {
  if (path.length === 1) return
  frame(b,frames,{id:u.id,path,target:-1,value:0,skill:false})
  u.pos = path[path.length-1]
  log(b,names[u.role]+' → '+label(u.pos))
}
function act(b:Battle,u:Unit,v:Unit|undefined,skill:boolean,frames?:Frame[]) {
  if (v) {
    const hit = forecast(b,u,v,skill)
    if (!hit) throw new Error('无法命中')
    frame(b,frames,{id:u.id,path:[u.pos],target:v.id,value:hit.value,skill})
    v.hp += hit.value
    if (hit.effect === 'ward') v.brace = true
    if (hit.effect === 'mark') v.mark = true
    if (hit.effect === 'root') v.root = true
    if (u.id < 3 && skill && !(u.role === 'su' && (u.talent & 4))) u.cool = 2
    log(b,names[u.role]+' → '+names[v.role]+' '+(hit.value >= 0 ? '+' : '')+hit.value+
      (v.hp ? '' : ' · 倒下')+'（'+hit.detail+'）')
  } else {
    const value = u.role === 'lin' && u.talent & 8 ? Math.min(5,u.max-u.hp) : 0
    frame(b,frames,{id:u.id,path:[u.pos],target:u.id,value,skill:false})
    u.brace = true
    u.hp += value
    log(b,names[u.role]+' 防守'+(value ? ' +'+value : ''))
  }
  u.done = true
  if (u.id < 3 && at(b.chapter,u.pos)==='*' && !b.seals.includes(u.pos)) {
    b.seals.push(u.pos)
    log(b,'点亮钟印 '+label(u.pos))
  }
  finish(b)
}

function night(b:Battle,frames?:Frame[]) {
  for (const u of b.units) if (u.id >= 3) u.brace = false
  for (const u of b.units) {
    if (u.id < 3 || !u.hp) continue
    const plan = decide(b,u.id)
    walk(b,u,plan.path,frames)
    act(b,u,plan.target === undefined ? undefined : b.units[plan.target],plan.skill,frames)
    if (b.result !== 'playing') return
  }
  if (b.chapter === 2 && (occupied(b,31)?.id ?? 3) < 3) {
    log(b,'守住钟座 '+ ++b.held+'/3')
    finish(b)
    if (b.result !== 'playing') return
  }
  if (b.round >= chronicle[b.chapter].turnLimit) { b.result = 'lost'; return }
  b.round++
  for (const u of b.units) {
    u.done = u.root = u.mark = false
    if (u.id < 3) u.brace = false
    if (u.cool) u.cool--
  }
  if (b.chapter === 2 && b.round === 3) {
    for (const bank of [[63,64,65],[71,70,69]]) {
      const pos = bank.find(p => !occupied(b,p))
      if (pos !== undefined) {
        b.units.push(recruit(b.units.length,'raider',pos,b.chapter))
        log(b,'黑帆增援在 '+label(pos)+' 上岸')
      }
    }
  }
}

// Compact player intent only. The enemy phase follows the last actor in the
// same transaction. No half-resolved enemy turns can be loaded from a save.
export const order = (actor:number,kind:'move'|'attack'|'skill'|'brace',target=0) =>
  actor*10000 + {move:1000,attack:2000,skill:3000,brace:4000}[kind] + target

export function execute(b:Battle, code:number, frames?:Frame[]) {
  const id = Math.floor(code/10000), kind = Math.floor(code%10000/1000), target = code%1000
  const u = b.units[id]
  if (!Number.isInteger(code) || id < 0 || id > 2 || !u?.hp || u.done || b.result !== 'playing' ||
      (b.pending !== -1 && id !== b.pending)) throw new Error('行动顺序错误')
  if (kind === 1) {
    const route = routes(b,u).get(target)
    if (b.pending !== -1 || !route || !route.cost) throw new Error('此路不通')
    walk(b,u,route.path,frames)
    b.pending = id
    return
  }
  if (kind === 4 && !target) act(b,u,undefined,false,frames)
  else if ((kind === 2 || kind === 3) && b.units[target]) act(b,u,b.units[target],kind===3,frames)
  else throw new Error('指令错误')
  b.pending = -1
  if (b.result === 'playing' && b.units.slice(0,3).every(v => v.done || !v.hp)) night(b,frames)
}
