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

export interface SaveNoticeState {
  kind: 'loading' | 'unreadable' | 'unconfirmed' | 'checking'
  message: string
}

// Compare the exact wire values. Parsers can fill missing fields in old saves,
// so comparing their output would mistakenly accept a partial write.
function snapshot(value: unknown) {
  return JSON.stringify(value, (_, v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v
    return Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]]))
  })
}

// Bind to the mounting session. Ebbwatch also saves bounded turn orders
// for replay. No live physics, animation or input stream is persisted.
export function useProfile<T extends object>(
  game: 'spark' | 'aero' | 'dew' | 'frostline' | 'ebbwatch' | 'prism' | 'tidebound', fresh: () => T, parse: (raw: unknown) => T
) {
  const api = useApi()
  const url = '/api/arcade/' + game
  const profile = ref(fresh()) as Ref<T>
  const ready = ref(false)
  const saving = ref(false)
  const notice = ref<SaveNoticeState>({ kind: 'loading', message: '' })
  let revision = 0
  let pending: Promise<void> | undefined
  let dirty = false
  let uncertain: { revision: number, data: string, conflict: boolean } | undefined

  async function flush() {
    saving.value = true
    try {
      // Serialize writes, including changes queued while awaiting an earlier ACK.
      while (dirty) {
        dirty = false
        const data = snapshot(profile.value)
        const expected = revision + 1
        let conflict = false
        try {
          const response = await api(url, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ revision, profile: JSON.parse(data) }),
            keepalive: true, signal: AbortSignal.timeout(5000)
          })
          conflict = response.status === 409
          if (response.status !== 200 || (await response.json()).revision !== expected) throw new Error()
          revision = expected
        } catch {
          // A dropped response does not say whether the transaction committed.
          // Never drain queued mutations or repeat the PUT after losing the ACK.
          uncertain = { revision: expected, data, conflict }
          ready.value = false
          notice.value = {
            kind: 'unconfirmed',
            message: conflict ? '另一页面已更新存档，或存档版本不兼容。请核对后刷新。'
              : '本页的变化可能尚未写入。请先核对，离开或刷新可能丢失本次进度。'
          }
          return
        }
      }
    } finally {
      saving.value = false
      pending = undefined
    }
  }

  watch(profile, () => {
    if (!ready.value) return
    dirty = true
    pending ??= flush()
  }, { deep: true })
  onBeforeRouteLeave(async () => { await pending })

  async function read() {
    const response = await api(url, { signal: AbortSignal.timeout(5000) })
    if (response.status === 409) throw new Error('incompatible')
    if (response.status !== 200) throw new Error()
    const saved = await response.json()
    if (!Number.isSafeInteger(saved.revision) || saved.revision < 0 ||
        (saved.revision === 0 ? saved.profile !== null :
          !saved.profile || typeof saved.profile !== 'object' || Array.isArray(saved.profile))) {
      throw new Error('incompatible')
    }
    return saved
  }

  async function check() {
    if (ready.value || notice.value.kind === 'checking') return
    const attempt = uncertain
    notice.value = { kind: attempt ? 'checking' : 'loading', message: '' }
    try {
      const saved = await read()
      if (attempt) {
        // A confirmed rejection never becomes a successful write, even when
        // the other tab independently made exactly the same purchase.
        if (attempt.conflict || saved.revision !== attempt.revision ||
            snapshot(saved.profile) !== attempt.data || snapshot(profile.value) !== attempt.data) {
          notice.value = {
            kind: 'unconfirmed',
            message: saved.revision < attempt.revision
              ? '暂未查到此次保存。可以稍后再核对，刷新将载入上次存档。'
              : '存档与本页的变化未能核对一致。请刷新载入最新进度，本页不会覆盖它。'
          }
          return
        }
        uncertain = undefined
        dirty = false
      } else if (saved.profile) {
        profile.value = parse(saved.profile)
        // Do not enqueue a write for the load itself.
        await nextTick()
      }
      revision = saved.revision
      ready.value = true
    } catch (error) {
      notice.value = {
        kind: attempt ? 'unconfirmed' : 'unreadable',
        message: error instanceof Error && error.message === 'incompatible'
          ? '存档格式不兼容，原数据已保留。'
          : attempt ? '暂时无法核对。请检查连接，稍后再试。' : '请检查连接，稍后重新读取。'
      }
    }
  }
  onMounted(check)
  return { profile, ready, saving, notice, check }
}
