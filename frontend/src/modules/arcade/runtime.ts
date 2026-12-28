import { nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useApi } from '../../session'
import { ArcadeClock } from './clock'
import { SoundBank, type Effect } from './sound'

interface Game {
  running(): boolean
  step(dt: number): void
  draw(): void
  pause(): void
  sound(): boolean
}

export function useArcade(game: Game) {
  const fps = ref(0)
  const clock = new ArcadeClock()
  const audio = new SoundBank()
  let raf: number | null = null
  let frames = 0
  let since: number | undefined

  function render(now: number) {
    clock.advance(now, game.step, game.running)
    game.draw()
    if (since === undefined) since = now
    else frames++
    if (now - since >= 750) {
      fps.value = Math.round(frames * 1000 / (now - since))
      since = now
      frames = 0
    }
    raf = requestAnimationFrame(render)
  }

  function stop() {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
    clock.reset()
    frames = 0
    since = undefined
  }
  function pause() {
    game.pause()
  }
  // Vue stops this watcher (and runs its cleanup) when the route unmounts.
  // Menus, level-up choices and pauses need no animation loop.
  watch(game.running, (playing, _, onCleanup) => {
    if (playing) {
      raf = requestAnimationFrame(render)
      onCleanup(stop)
    }
  }, { flush: 'post' })
  function visibility() {
    if (document.hidden) pause()
  }
  onMounted(() => {
    window.addEventListener('blur', pause)
    window.addEventListener('pagehide', pause)
    document.addEventListener('visibilitychange', visibility)
  })
  onUnmounted(() => {
    window.removeEventListener('blur', pause)
    window.removeEventListener('pagehide', pause)
    document.removeEventListener('visibilitychange', visibility)
    audio.close()
  })
  watch(game.sound, enabled => { if (!enabled) audio.close() })
  return {
    fps,
    unlock() { if (game.sound()) audio.unlock() },
    sfx(name: Effect) { if (game.sound()) audio.play(name) }
  }
}

// Bind to the mounting session. Only settings, loadouts and completed results
// change the profile. The combat state never crosses the local API boundary.
export function useProfile<T extends object>(
  game: 'spark' | 'aero', fresh: () => T, parse: (raw: unknown) => T
) {
  const api = useApi()
  const url = '/api/arcade/' + game
  const profile = ref(fresh()) as Ref<T>
  const ready = ref(false)
  const notice = ref('正在读取本机存档…')
  let revision = 0
  let pending: Promise<void> | undefined
  let dirty = false

  async function flush() {
    try {
      // Batch mutations from one action, serialize requests, and include any
      // newer edits made while the previous revision was in flight.
      while (dirty) {
        dirty = false
        const response = await api(url, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, profile: profile.value }),
          keepalive: true, signal: AbortSignal.timeout(5000)
        })
        if (response.status === 409) {
          ready.value = false
          notice.value = '另一页面已更新存档，请刷新后继续。'
          return
        }
        if (!response.ok) throw new Error()
        revision = (await response.json()).revision
      }
      notice.value = ''
    } catch {
      notice.value = '未确认保存，请检查本机服务并刷新。'
      ready.value = false
    } finally {
      pending = undefined
    }
  }
  watch(profile, () => {
    if (!ready.value) return
    dirty = true
    pending ??= flush()
  }, { deep: true })
  onBeforeRouteLeave(async () => { await pending })

  onMounted(async () => {
    try {
      const response = await api(url, { signal: AbortSignal.timeout(5000) })
      if (response.status === 409) {
        notice.value = '存档格式不兼容，原数据已保留。'
        return
      }
      if (!response.ok) throw new Error()
      const saved = await response.json()
      revision = saved.revision
      if (saved.profile) profile.value = parse(saved.profile)
      // Do not enqueue a write for the load itself.
      await nextTick()
      notice.value = ''
      ready.value = true
    } catch {
      notice.value = '无法读取存档，请检查本机服务并刷新。'
    }
  })
  return { profile, ready, notice }
}
