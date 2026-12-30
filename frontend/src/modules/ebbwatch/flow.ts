import type { Frame } from './battle.ts'
import type { Unit } from './company.ts'
import { forecast } from './combat.ts'
import type { Field, routes } from './grid.ts'

export const impact = .65
export function duration(frame:Frame) {
  const {id,path,target,skill}=frame.motion
  const n=path.length-1
  if (n) return id<3 ? 90+250*n : 80+185*n
  if (target===id && !skill) return id<3 ? 460 : 320
  return id<3 ? 640 : 510
}

// A command is already settled. This clock only presents the immutable events,
// carrying the fractional remainder across both movement and combat boundaries.
export class Playback {
  queue:Frame[]=[]
  elapsed=0
  get current() { return this.queue[0] as Frame|undefined }
  get progress() { return this.current ? this.elapsed/duration(this.current) : 0 }
  start(frames:Frame[]) {
    this.queue=frames.slice()
    this.elapsed=0
  }
  advance(ms:number) {
    this.elapsed+=Math.max(0,ms)
    while(this.current && this.elapsed>=duration(this.current)) {
      this.elapsed-=duration(this.current)
      this.queue.shift()
    }
    if (!this.current) this.elapsed=0
  }
}

export function landing(field:Field,actor:Unit,pos:number,skill:boolean) {
  const placed={...actor,pos}
  const options=[]
  for (const other of field.units) {
    const v=other.id===actor.id ? placed : other
    const hit=forecast(field,placed,v,skill)
    if (hit) options.push({unit:v,hit})
  }
  return {placed,options}
}

// Offer one firing square, without resolving movement or consuming the turn.
// Compare signed effects from the same public forecast the battle uses.
export function approach(field:Field,u:Unit,v:Unit,skill:boolean,allowed:ReturnType<typeof routes>) {
  let best:{pos:number,cost:number,value:number}|undefined
  for(const [pos,{cost}] of allowed) {
    if (pos===u.pos || v.id===u.id) continue
    const hit=forecast(field,{...u,pos},v,skill)
    if (!hit)continue
    const value=Math.abs(hit.value)
    if (!best || value>best.value || (value===best.value && cost<best.cost)) best={pos,cost,value}
  }
  return best
}

export function reveal(offset:number,viewport:number,low:number,high:number) {
  if (low<offset) return Math.max(0,low)
  if (high>offset+viewport) return Math.max(0,high-viewport)
  return offset
}
