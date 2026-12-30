import { nextTick, onMounted, ref, watch, type Ref } from 'vue'

type Game = 'spark' | 'aero' | 'dew' | 'frostline' | 'ebbwatch' | 'prism' | 'tidebound'
export interface SaveNoticeState {
  kind: 'loading' | 'unreadable' | 'unconfirmed' | 'checking'
  message: string
}

class InvalidSave extends Error {}
class Conflict extends Error {}

function integer(value: unknown, max: number) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
}

// Guest saves always contain the complete current profile. Reject a missing,
// unknown or normalized field instead of silently replacing it with a default.
function validate<T extends object>(game: Game, raw: unknown, fresh: () => T, parse: (value: unknown) => T) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InvalidSave()
  const keys = Object.keys(fresh()).sort()
  if (JSON.stringify(Object.keys(raw).sort()) !== JSON.stringify(keys)) throw new InvalidSave()
  if (game === 'dew') {
    // Dew's parser checks unlocks and array length, but assumes valid scalars.
    const p = raw as Record<string, unknown>
    if (!integer(p.amber, 999999) || !integer(p.rank, 5) || !integer(p.cleared, 25) ||
        typeof p.sound !== 'boolean' || !Array.isArray(p.stars) || !p.stars.every(n => integer(n, 3)) ||
        !Array.isArray(p.deck) || p.deck.length > 6 || !p.deck.every(n => integer(n, 15))) throw new InvalidSave()
  }
  try {
    const profile = parse(raw)
    if (JSON.stringify(profile, keys) === JSON.stringify(raw, keys)) return profile
  } catch { /* corrupt or incompatible */ }
  throw new InvalidSave()
}

export function openSave<T extends object>(
  storage: Pick<Storage, 'getItem' | 'setItem'>, game: Game, fresh: () => T, parse: (value: unknown) => T
) {
  const key = 'hub-guest:' + game
  let previous = storage.getItem(key)
  let revision = 0
  let initial = fresh()
  if (previous !== null) {
    try {
      if (previous.length > 8192) throw new InvalidSave()
      const saved = JSON.parse(previous)
      if (saved.version !== 1 || saved.game !== game || Object.keys(saved).length !== 4 ||
          !Number.isSafeInteger(saved.revision) || saved.revision < 1) throw new InvalidSave()
      initial = validate(game, saved.profile, fresh, parse)
      revision = saved.revision
    } catch { throw new InvalidSave() }
  }

  function save(value: T) {
    const profile = validate(game, value, fresh, parse)
    if (!Number.isSafeInteger(revision + 1)) throw new InvalidSave()
    const next = JSON.stringify({ version: 1, game, revision: revision + 1, profile })
    // Compare the entire last snapshot, including disappearance of a saved game.
    // localStorage has no cross-tab atomic compare-and-swap.
    if (storage.getItem(key) !== previous) throw new Conflict()
    storage.setItem(key, next)
    previous = next
    revision++
  }
  return { initial, save }
}

export function useProfile<T extends object>(game: Game, fresh: () => T, parse: (value: unknown) => T) {
  const profile = ref(fresh()) as Ref<T>
  const ready = ref(false)
  const saving = ref(false)
  const notice = ref<SaveNoticeState>({ kind: 'loading', message: '' })
  let save: ((value: T) => void) | undefined

  function persist() {
    if (!save) return
    saving.value = true
    try {
      save(profile.value)
      ready.value = true
    } catch (error) {
      ready.value = false
      notice.value = {
        kind: 'unconfirmed',
        message: error instanceof Conflict ? '另一页面已更改存档。本页未覆盖它，请刷新读取最新进度。'
          : error instanceof InvalidSave ? '进度格式异常，原存档已保留。请刷新后重试。'
          : '请检查浏览器存储权限和剩余空间，点「核对存档」重试保存。'
      }
    } finally {
      saving.value = false
    }
  }

  async function check() {
    if (ready.value) return
    if (save) return persist()
    try {
      const opened = openSave(window.localStorage, game, fresh, parse)
      profile.value = opened.initial
      await nextTick() // Restoring a profile must not create a new revision.
      save = opened.save
      ready.value = true
    } catch (error) {
      notice.value = {
        kind: 'unreadable',
        message: error instanceof InvalidSave ? '本地存档损坏或版本不兼容，已保留原数据。'
          : '浏览器未允许本地存储。请检查本站的存储权限后重新读取。'
      }
    }
  }

  watch(profile, () => { if (ready.value) persist() }, { deep: true })
  onMounted(check)
  return { profile, ready, saving, notice, check }
}
