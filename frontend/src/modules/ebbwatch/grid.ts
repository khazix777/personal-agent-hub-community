import { at, column, row } from './terrain.ts'
import type { Unit } from './company.ts'

export interface Field { chapter:number, units:Unit[], round:number }
export const space = Array.from({length:72}, (_,i) => i)
export const distance = (a:number,b:number) => Math.abs(column(a)-column(b)) + Math.abs(row(a)-row(b))
export const occupied = (field: Field, pos: number) => field.units.find(u => u.hp > 0 && u.pos === pos)
export const passable = (chapter:number, p:number) => '.^:+*'.includes(at(chapter,p))
export function cost(chapter:number, from:number, to:number) {
  const tile = at(chapter,to)
  return tile === ':' || (tile === '^' && at(chapter,from) !== '^') ? 2 : 1
}

export function routes(field:Field, u:Unit, limit=u.root ? 0 : u.stride) {
  const blocked = new Set(field.units.filter(other => other.hp && other.id !== u.id).map(other => other.pos))
  const start = { cost:0, path:[u.pos] }
  const found = new Map([[u.pos,start]])
  const open = new Set([u.pos])
  while (open.size) {
    let p = -1
    for (const next of open) if (p === -1 || found.get(next)!.cost < found.get(p)!.cost) p = next
    open.delete(p)
    const route = found.get(p)!
    for (const q of [p-9,p-1,p+1,p+9]) {
      if (q < 0 || q > 71 || distance(p,q) !== 1 || !passable(field.chapter,q) || blocked.has(q)) continue
      const total = route.cost + cost(field.chapter,p,q)
      if (total > limit || total >= (found.get(q)?.cost ?? Infinity)) continue
      found.set(q,{ cost:total, path:[...route.path,q] })
      open.add(q)
    }
  }
  return found
}

// Traverse the ray between cell centres. Exact corner crossings inspect both
// adjacent squares, so a diagonal cannot squeeze past the corner of a column.
export function obstruction(chapter:number, a:number, b:number) {
  const dx = column(b)-column(a), dy = row(b)-row(a)
  const sx = Math.sign(dx), sy = Math.sign(dy)*9
  const blocked = (p:number) => at(chapter,p) === '#'
  let p = a, ix = 1, iy = 1
  while (p !== b) {
    const across = ix*Math.abs(dy), down = iy*Math.abs(dx)
    if (across === down) {
      if (blocked(p+sx)) return p+sx
      if (blocked(p+sy)) return p+sy
    }
    if (across <= down) { p += sx; ix += 2 }
    if (across >= down) { p += sy; iy += 2 }
    if (blocked(p)) return p
  }
  return -1
}
export function sight(chapter:number,a:number,b:number) {
  return obstruction(chapter,a,b)===-1
}
export function reach(field:Field, u:Unit, skill:boolean) {
  if (skill && u.role === 'lin') return 2
  if (skill && u.role === 'king') return 3
  if (skill && u.role === 'su') return 3
  return u.reach + Number(u.reach > 1 && at(field.chapter,u.pos) === '^')
}

export function zone(field:Field, u:Unit, skill:boolean) {
  const range = reach(field,u,skill)
  return space.filter(p => passable(field.chapter,p) && distance(u.pos,p) <= range &&
    (p !== u.pos || (skill && u.role === 'su')) && sight(field.chapter,u.pos,p))
}
