import { clamp } from './trail.ts'
import { neutral } from './run.ts'

const keys: Record<string,string> = {
  ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',
  ArrowUp:'tuck',KeyW:'tuck',ArrowDown:'brake',KeyS:'brake',Space:'action',
  KeyQ:'spinLeft',KeyE:'spinRight',KeyZ:'grab',KeyX:'cross'
}

export function controls() {
  const value = neutral()
  const keyboard = new Set<string>()
  const pointers = new Map<number,string>()
  let origin = 0, drag = 0, queued = 0
  let owner: number | undefined
  function sync() {
    let left=false, right=false, tuck=false, brake=false
    delete value.pose
    function add(cmd:string) {
      if(cmd==='grab' || cmd==='cross') value.pose=cmd
      if(cmd==='left') left=true
      if(cmd==='right') right=true
      if(cmd==='tuck') tuck=true
      if(cmd==='brake') brake=true
    }
    for(const key of keyboard) add(keys[key])
    for(const cmd of pointers.values()) add(cmd)
    value.steer = clamp(Number(right)-Number(left)+drag,-1,1)
    value.tuck = tuck
    value.brake = brake
  }
  // A jump and a flip may both arrive between two draws. Keep their order
  // without auto-repeating a held button or carrying taps to another run.
  function pulse(cmd:string) {
    if(cmd==='spinLeft' || cmd==='spinRight') value.spin=cmd==='spinLeft'?-1:1
    if(cmd!=='action') return
    queued=Math.min(2,queued+1)
    value.action=true
  }
  return {
    value,
    consume() {
      if(value.spin) delete value.spin
      if(queued>0) value.action=--queued>0
    },
    key(e:KeyboardEvent) {
      const cmd = keys[e.code]
      if(!cmd) return
      if(e.type==='keydown') {
        if(e.altKey || e.ctrlKey || e.metaKey) return
        e.preventDefault()
        if(e.repeat || keyboard.has(e.code)) return
        pulse(cmd)
        keyboard.add(e.code)
      } else if(!keyboard.delete(e.code)) return
      sync()
    },
    down(e:PointerEvent,cmd='drag') {
      if (e.button!==0 || (cmd==='drag' && owner!==undefined)) return
      const el = e.currentTarget as HTMLElement
      el.setPointerCapture(e.pointerId)
      if(cmd==='drag') { owner=e.pointerId; origin=e.clientX; drag=0 }
      pulse(cmd)
      pointers.set(e.pointerId,cmd)
      sync()
    },
    move(e:PointerEvent) {
      if(owner!==e.pointerId) return
      drag=clamp((e.clientX-origin)/72,-1,1)
      sync()
    },
    up(e:PointerEvent) {
      if(!pointers.delete(e.pointerId)) return
      if(e.pointerId===owner) { owner=undefined; drag=0 }
      sync()
    },
    reset() {
      pointers.clear()
      keyboard.clear()
      owner=undefined
      drag=queued=0
      delete value.spin
      value.action=false
      sync()
    }
  }
}
