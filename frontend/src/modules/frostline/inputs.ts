import { clamp } from './trail.ts'
import { neutral } from './run.ts'

const keys: Record<string,string> = {
  ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',
  ArrowUp:'tuck',KeyW:'tuck',ArrowDown:'brake',KeyS:'brake',Space:'action'
}

export function controls() {
  const value = neutral()
  const keyboard = new Set<string>()
  const pointers = new Map<number,string>()
  let origin = 0, drag = 0
  function sync() {
    const active = new Set([...keyboard].map(k=>keys[k]).concat([...pointers.values()]))
    value.steer = clamp(Number(active.has('right'))-Number(active.has('left'))+drag,-1,1)
    value.tuck = active.has('tuck')
    value.brake = active.has('brake')
  }
  return {
    value,
    key(e:KeyboardEvent) {
      const cmd = keys[e.code]
      if(!cmd || e.altKey || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      if(e.type==='keydown') {
        if(!e.repeat && cmd==='action') value.action = true
        keyboard.add(e.code)
      } else keyboard.delete(e.code)
      sync()
    },
    down(e:PointerEvent,cmd='drag') {
      if (e.button!==0) return
      const el = e.currentTarget as HTMLElement
      el.setPointerCapture(e.pointerId)
      if(cmd==='drag') { origin=e.clientX; drag=0 }
      if(cmd==='action') value.action=true
      pointers.set(e.pointerId,cmd)
      sync()
    },
    move(e:PointerEvent) {
      if(pointers.get(e.pointerId)!=='drag') return
      drag=clamp((e.clientX-origin)/72,-1,1)
      sync()
    },
    up(e:PointerEvent) {
      if(pointers.get(e.pointerId)==='drag') drag=0
      pointers.delete(e.pointerId)
      sync()
    },
    reset() {
      pointers.clear()
      keyboard.clear()
      drag=0
      value.action=false
      sync()
    }
  }
}
