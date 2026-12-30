import { begin, execute, type Battle } from './battle.ts'
import type { Loadout } from './company.ts'

export interface Profile extends Loadout {
  version:1
  medals:number[]
  chapter:number
  orders:number[]
  reduced:boolean
}
export function fresh():Profile {
  return {version:1, medals:[0,0,0,0,0,0], gear:[0,1,0], talents:[0,0,0],
    chapter:-1,orders:[],reduced:false}
}
export const cleared = (p:Profile) => p.medals.filter(Boolean).length
export const points = (p:Profile) => Math.min(3, Math.floor((p.medals.reduce((a,b) => a+b,0)+1)/2))
export function legalTree(p:Profile, bits:number) {
  return (!(bits & 4) || !!(bits & 1)) && (!(bits & 8) || !!(bits & 2)) &&
    [1,2,4,8].filter(n => n & bits).length <= points(p)
}
export function replay(p:Profile):Battle {
  const b = begin(p.chapter,p)
  for (const command of p.orders) execute(b,command)
  return b
}
export function parse(raw:unknown):Profile {
  const p = raw as Profile
  function numbers(list:unknown, len:number, max:number) {
    return Array.isArray(list) && list.length === len &&
      list.every(n => Number.isInteger(n) && n >= 0 && n <= max)
  }
  if (!p || Object.keys(p).sort().join() !== Object.keys(fresh()).sort().join() ||
    p.version !== 1 || !numbers(p.medals,6,2) || !numbers(p.gear,3,2) || !numbers(p.talents,3,15) ||
    typeof p.reduced !== 'boolean' || !Array.isArray(p.orders) || p.orders.length > 144 ||
    !numbers(p.orders,p.orders.length,29999) || !Number.isInteger(p.chapter) ||
    p.chapter < -1 || p.chapter > Math.min(cleared(p),5) || p.medals.slice(cleared(p)).some(Boolean) ||
    p.talents.some(t => !legalTree(p,t)) || (p.chapter < 0 && p.orders.length)) throw new Error('incompatible')
  try {
    if (p.chapter >= 0) replay(p)
  } catch { throw new Error('incompatible') }
  return p
}
