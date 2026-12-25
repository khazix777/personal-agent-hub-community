import { computed, onMounted, ref, shallowRef } from 'vue'
import { useApi } from '../../session'

export interface RecordBase {
  sessions?: number
  last?: string
  due?: string
  stage?: number
}
interface State<T, P> {
  today: string
  rev: number
  items: T[]
  progress: Record<string, P>
}

export function useCourse<T extends { id: string }, P extends RecordBase>(name: 'japanese') {
  const api = useApi()
  const state = shallowRef<State<T, P>>()
  const busy = ref(false)
  const error = ref('')
  const items = computed(() => state.value?.items ?? [])
  const record = (item: T) => state.value?.progress[item.id] ?? ({} as P)
  const learned = computed(() => items.value.filter(i => record(i).last))
  const done = computed(() => learned.value.filter(i => record(i).last === state.value?.today).length)
  const due = computed(() => learned.value.filter(i => (record(i).due ?? '') <= (state.value?.today ?? ''))
    .sort((a, b) => record(a).due!.localeCompare(record(b).due!)))

  async function request<R>(path: string, body?: object): Promise<R | undefined> {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      const response = await api('/api/' + name + '/' + path, {
        signal: AbortSignal.timeout(12000),
        ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      })
      const data = await response.json()
      if (!response.ok) {
        error.value = data.detail || '请求失败，请重试。'
        return
      }
      return data
    } catch {
      error.value = '未能确认学习记录，请检查本机服务并刷新核对。'
    } finally {
      busy.value = false
    }
  }

  async function load() {
    const data = await request<State<T, P>>('state')
    if (data) state.value = data
  }
  async function save<R = object>(path: string, item: T, body: object) {
    if (!state.value) return
    const data = await request<R & { record: P, rev: number, today: string }>(path,
      { id: item.id, rev: state.value.rev, ...body })
    if (!data) return
    state.value = { ...state.value, rev: data.rev, today: data.today,
      progress: { ...state.value.progress, [item.id]: data.record } }
    return data
  }
  onMounted(load)
  return { state, busy, error, items, record, learned, done, due, load, save }
}
