export type Button = 'lp' | 'lk' | 'hp' | 'hk' | 'roll' | 'throw'
export type Motion = '236' | '214' | '623' | '236236'
export type Axis = -1 | 0 | 1
export interface Direction { x: Axis; y: Axis }
export interface Pad extends Direction { button?: Button; trail?: Direction[] }
export interface Reading { dir: number; motion?: Motion }
export interface Entry extends Reading { frame: number; button?: Button }
export type Action = Button | 'up' | 'down' | 'left' | 'right'

// All windows count actual game ticks at 60 Hz. Facing changes never mirror
// older directional samples. The display history is separate from recognition.
export class Reader {
  private frame = 0
  private face = 0
  private last = 5
  private trail: {dir: number; frame: number}[] = []
  private log: Entry[] = []
  private consumed = -1

  get history(): readonly Entry[] { return this.log }

  reset() {
    this.frame = this.face = 0
    this.last = 5
    this.consumed = -1
    this.trail.length = this.log.length = 0
  }

  read(pad: Pad, face: number): Reading {
    const frame = ++this.frame
    const sign = face < 0 ? -1 : 1
    let turned = !!this.face && this.face !== sign
    if (turned) this.trail.length = 0
    this.face = sign
    for (const d of pad.trail ?? []) {
      const dir=5 + sign * d.x - 3 * d.y
      if (this.track(dir,turned)) this.record({frame,dir})
      turned=false
    }
    const dir = 5 + sign * pad.x - 3 * pad.y
    const changed = this.track(dir,turned)
    const button = pad.button
    let motion: Motion | undefined
    if (button === 'roll' || button === 'throw') {
      this.trail.length = 0
    } else if (button) {
      // A fresh 236 can reuse a confirmed 236 only as the first half of a
      // super. Retapping any button on the same direction never repeats it.
      if (this.matches('236236',30) || this.matches('2363236',30)) motion = '236236'
      else if (this.matches('623',18) || this.matches('6323',18)) motion = '623'
      else if (this.matches('236',18)) motion = '236'
      else if (this.matches('214',18)) motion = '214'
      if (motion) {
        this.consumed = frame
        if (motion === '236') this.trail = this.trail.slice(-3)
        else this.trail.length = 0
      }
    }
    const reading: Reading = motion ? {dir,motion} : {dir}
    if (changed || button) this.record({frame,...reading,button})
    return reading
  }

  private record(entry:Entry) {
    this.log.push(entry)
    if (this.log.length>16) this.log.shift()
  }

  private track(dir:number,turned:boolean) {
    const changed=dir!==this.last
    // A side switch mirrors the old direction without a physical edge.
    const previous=turned ? this.last + (1 - (this.last - 1)%3)*2 : this.last
    if (dir!==5 && dir!==previous) {
      this.trail.push({dir,frame:this.frame})
      if (this.trail.length>7) this.trail.shift()
    }
    this.last=dir
    return changed
  }

  private matches(path: string, window: number) {
    const start = this.trail.length - path.length
    if (start < 0 || this.frame - this.trail[start].frame >= window) return false
    const fresh = path.length > 4 ? this.trail.length - 3 : start
    if (this.trail[fresh].frame <= this.consumed) return false
    for (let i=0;i<path.length;i++) {
      if (this.trail[start+i].dir !== path.charCodeAt(i)-48) return false
    }
    return true
  }
}

type Token = string | number
type Bindings = Record<Action,string>
const defaults: Bindings = {
  up:'KeyW',left:'KeyA',down:'KeyS',right:'KeyD',
  lp:'KeyJ',lk:'KeyK',hp:'KeyU',hk:'KeyI',roll:'Space',throw:'KeyO',
}
const arrows: Partial<Record<string,Action>> = {
  ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
}
export const actions = Object.keys(defaults) as Action[]
export const labels: Record<Action,string> = {
  up:'跳跃',down:'下蹲',left:'向左',right:'向右',
  lp:'轻拳',lk:'轻脚',hp:'重拳',hk:'重脚',roll:'闪避',throw:'投技',
}
const vectors: Partial<Record<Action,Direction>> = {
  left:{x:-1,y:0},right:{x:1,y:0},up:{x:0,y:-1},down:{x:0,y:1},
}
const storageKey = 'prism.wind.keymap.v1'
const assignable = (code:string) => /^(Key[A-OQ-Z]|Digit[0-9]|Space)$/.test(code)
function load():Bindings {
  try {
    const raw=JSON.parse(localStorage.getItem(storageKey)||'null')
    if (raw && actions.every(a=>typeof raw[a]==='string' && assignable(raw[a]))
        && new Set(actions.map(a=>raw[a])).size === actions.length) {
      return Object.fromEntries(actions.map(a=>[a,raw[a]])) as Bindings
    }
  } catch { /* Keyboard settings also work without persistent storage. */ }
  return {...defaults}
}

// Keyboard and every finger have independent lifetimes. Preserve the direction
// at button-down, including diagonals traversed between two physics ticks.
export class Controls {
  private keys=load()
  private held=new Map<Token,Action | Direction>()
  private vector:Direction={x:0,y:0}
  private path:Direction[]=[]
  private edges:Pad[]=[]
  private wasNeutral=true
  persistent=true

  binding(action:Action) {
    const key=this.keys[action]
    return key==='Space'?'空格':key.replace(/^(Key|Digit)/,'')
  }

  action(code:string):Action | undefined {
    return arrows[code] ?? actions.find(a=>this.keys[a]===code)
  }

  bind(action:Action,code:string) {
    if (!assignable(code)) return false
    const other=this.action(code)
    if (other) this.keys[other]=this.keys[action]
    this.keys[action]=code
    this.save()
    return true
  }

  restore() {
    this.keys={...defaults}
    this.save()
  }

  private save() {
    this.clear()
    try { localStorage.setItem(storageKey,JSON.stringify(this.keys)); this.persistent=true }
    catch { this.persistent=false }
  }

  press(token:Token,action:Action) {
    if (this.held.has(token)) return
    this.held.set(token,action)
    if (vectors[action]) this.update()
    else if (this.edges.length<4) this.edges.push(this.packet(action as Button))
  }

  point(token:Token,x:Axis,y:Axis) {
    this.held.set(token,{x,y})
    this.update()
  }

  release(token:Token) {
    if (this.held.delete(token)) this.update()
  }

  down(action:Action) {
    const v=vectors[action]
    if (v) return v.x ? this.vector.x===v.x : this.vector.y===v.y
    for (const source of this.held.values()) if (source===action) return true
    return false
  }

  direction():Direction {
    return {...this.vector}
  }

  private update() {
    let up=false,down=false,left=false,right=false
    for (const value of this.held.values()) {
      const v=typeof value==='string'?vectors[value]:value
      if (!v) continue
      if (v.x>0) right=true
      if (v.x<0) left=true
      if (v.y>0) down=true
      if (v.y<0) up=true
    }
    const x=(Number(right)-Number(left)) as Axis
    const y=(Number(down)-Number(up)) as Axis
    if (this.vector.x===x && this.vector.y===y) return
    this.vector={x,y}
    this.path.push(this.vector)
    if (this.path.length>12) this.path.shift()
  }

  private packet(button?:Button):Pad {
    let v=this.vector
    // A direction tapped and released before a tick still moves for one frame.
    // Opposing held directions, by contrast, cancel on the current tick.
    if (!v.x && !v.y && this.wasNeutral && this.path.length>1 && !button && !this.held.size) {
      this.path.pop()
      v=this.path.at(-1)!
    }
    this.wasNeutral=!v.x&&!v.y
    const result:Pad={...v}
    if (button) result.button=button
    if (this.path.length>1) result.trail=this.path.slice(0,-1)
    this.path.length=0
    return result
  }

  read():Pad { return this.edges.shift() ?? this.packet() }

  clear() {
    this.held.clear()
    this.vector={x:0,y:0}
    this.path.length=this.edges.length=0
    this.wasNeutral=true
  }
}

// Normalized displacement from the center of the touch stick. Each of the
// eight zones spans 45 degrees, independent of the display's pixel density.
export function octant(x:number,y:number):Direction {
  if (x*x+y*y < .04) return {x:0,y:0}
  return {
    x:Math.abs(x)<Math.abs(y)*(Math.SQRT2-1) ? 0 : Math.sign(x) as Axis,
    y:Math.abs(y)<Math.abs(x)*(Math.SQRT2-1) ? 0 : Math.sign(y) as Axis,
  }
}
