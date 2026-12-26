import { watch, onMounted, onUnmounted, ref, shallowRef, type Ref } from 'vue'
import { FixedClock, interpolate } from './clock.ts'
import { createRace, resetPlayer, stepRace } from './race.ts'
import { createTrack, type Track } from './track.ts'
import { onBeforeRouteLeave } from 'vue-router'
import { DT, type Input } from './physics.ts'
import type { Difficulty } from './ai.ts'

type Phase = 'menu' | 'driving' | 'paused' | 'results'
type Quality = 'low' | 'medium' | 'high'
const keyMap: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'gas', ArrowDown: 'brake',
  ShiftLeft: 'drift', ShiftRight: 'drift', ControlLeft: 'nitro', ControlRight: 'nitro',
  KeyZ: 'drift', KeyX: 'nitro'
}
export const colors = ['#ff5426', '#25b6ff', '#ffc124', '#a681ff', '#12c8a4']
export const levels = ['入门', '进阶', '高手'] as const

export function timestamp(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2, '0')).join(':')
    + '.' + String(ms % 1000).padStart(3, '0')
}

export function useGame(canvas: Ref<HTMLCanvasElement | undefined>) {
  const quality = ref<Quality>(matchMedia('(pointer:coarse)').matches ? 'low' : 'medium')
  const difficulty = ref<Difficulty>(1)
  const phase = ref<Phase>('menu')
  const help = ref(false)
  const unavailable = ref(false)
  const race = shallowRef(createRace(createTrack('race'), difficulty.value))
  const frame = ref(0)
  const countdown = ref(0)
  let previous = race.value.racers.map(r => ({ ...r.car }))
  const loading = ref(true)
  type Render = typeof import('./render.ts')
  let graphics: Render | undefined
  let renderer: ReturnType<Render['createRenderer']> | undefined
  let raf = 0
  const held = new Map<string, string>()
  const input: Input = { steer: 0, throttle: false, brake: false, drift: false, nitro: false }
  const clock = new FixedClock()

  function tick() {
    if (countdown.value) {
      countdown.value--
      return
    }
    const current = race.value
    current.racers.forEach((r, i) => Object.assign(previous[i], r.car))
    stepRace(current, input)
    if (current.racers[0].finish !== null && phase.value === 'driving') {
      phase.value = 'results'
      clearInput()
    }
  }

  function advance(now = performance.now()) {
    if (phase.value === 'driving' || (phase.value === 'results' && race.value.racers.some(r => r.finish === null))) {
      return clock.advance(now, tick)
    }
    return 1
  }

  function paint() {
    const alpha = advance()
    const current = race.value
    frame.value = current.ticks
    const cars = current.racers.map((r, i) => ({
      ...interpolate(previous[i], r.car, alpha), finished: i > 0 && r.finish !== null
    }))
    renderer?.draw(cars, phase.value === 'menu', current.elapsed)
    if (phase.value === 'driving' || (phase.value === 'results' && current.racers.some(r => r.finish === null))) {
      raf = requestAnimationFrame(paint)
    }
  }

  function invalidate() {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(paint)
  }

  async function rebuild() {
    renderer?.dispose()
    renderer = undefined
    const el = canvas.value
    if (!el) return
    try {
      if (!graphics) graphics = await import('./render.ts')
      if (!canvas.value) return
      renderer = graphics.createRenderer(el, race.value.track, quality.value)
      unavailable.value = false
      invalidate()
    } catch (error) {
      unavailable.value = true
      console.error(error)
    } finally {
      loading.value = false
    }
  }

  function prepare(mode: Track['mode']) {
    const changed = race.value.track.mode !== mode
    race.value = createRace(changed ? createTrack(mode) : race.value.track, difficulty.value)
    previous = race.value.racers.map(r => ({ ...r.car }))
    clearInput()
    frame.value = 0
    invalidate()
  }

  function start() {
    if (!renderer || unavailable.value || help.value) return
    prepare(race.value.track.mode)
    countdown.value = race.value.track.mode === 'race' ? Math.round(3 / DT) : 0
    phase.value = 'driving'
    clock.reset(performance.now())
  }

  function menu() {
    phase.value = 'menu'
    countdown.value = 0
    prepare(race.value.track.mode)
  }

  function pause() {
    if (phase.value !== 'driving') return
    advance()
    if (race.value.racers[0].finish !== null) return
    phase.value = 'paused'
    clearInput()
  }

  function resume() {
    if (!renderer || unavailable.value || help.value) return
    phase.value = 'driving'
    clock.reset(performance.now())
    invalidate()
  }

  function reset() {
    if (phase.value !== 'driving' || countdown.value) return
    advance()
    resetPlayer(race.value)
    Object.assign(previous[0], race.value.racers[0].car)
  }

  function clearInput() {
    held.clear()
    input.steer = 0
    input.throttle = input.brake = input.drift = input.nitro = false
  }

  function button(id: string, action?: string, stamp?: number) {
    if (phase.value !== 'driving') return
    const now = performance.now()
    advance(stamp && stamp <= now && now - stamp < 1000 ? stamp : now)
    if (action) held.set(id, action)
    else held.delete(id)
    const actions = new Set(held.values())
    input.steer = Number(actions.has('right')) - Number(actions.has('left'))
    input.throttle = actions.has('gas')
    input.brake = actions.has('brake')
    input.drift = actions.has('drift')
    input.nitro = actions.has('nitro')
  }

  function key(event: KeyboardEvent) {
    const { code, repeat, target } = event
    const down = event.type === 'keydown'
    if (help.value) {
      if (down && code === 'Escape') help.value = false
      return
    }
    if (!down && held.has(code)) {
      event.preventDefault()
      button(code, undefined, event.timeStamp)
      return
    }
    if (event.metaKey || event.altKey || target instanceof HTMLSelectElement) return
    if (code === 'Escape' || code === 'KeyP') {
      if (phase.value === 'driving' || phase.value === 'paused') event.preventDefault()
      if (down && !repeat) {
        if (phase.value === 'paused') resume()
        else pause()
      }
    } else if (phase.value === 'driving' && (code === 'KeyR' || keyMap[code])) {
      event.preventDefault()
      if (repeat) return
      if (code === 'KeyR') { if (down) reset() }
      else if (down) button(code, keyMap[code], event.timeStamp)
    }
  }

  function visibility() {
    if (document.hidden) pause()
    else if (phase.value === 'results') clock.reset(performance.now())
  }

  function lost(event: Event) {
    event.preventDefault()
    pause()
    unavailable.value = true
  }

  onBeforeRouteLeave(() => {
    if (phase.value === 'driving') {
      pause()
      return false
    }
  })

  // Context attributes (especially MSAA) are fixed when a canvas is first
  // bound. A new surface also avoids leaking texture-upload state across maps.
  watch(canvas, (el, _, cleanup) => {
    if (!el) return
    void rebuild()
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', rebuild)
    cleanup(() => {
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', rebuild)
    })
  }, { flush: 'post' })

  onMounted(() => {
    window.addEventListener('blur', pause)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('resize', invalidate)
    document.addEventListener('visibilitychange', visibility)
  })

  onUnmounted(() => {
    cancelAnimationFrame(raf)
    window.removeEventListener('blur', pause)
    window.removeEventListener('keydown', key)
    window.removeEventListener('keyup', key)
    window.removeEventListener('resize', invalidate)
    document.removeEventListener('visibilitychange', visibility)
    renderer?.dispose()
  })

  return {
    quality, difficulty, phase, help, unavailable, loading, race, frame, countdown,
    rebuild, prepare, start, menu, pause, resume, reset, button
  }
}
