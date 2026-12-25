import { computed, ref, shallowRef } from 'vue'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { challenge } from './protection'
import type { HubApplication } from './registry'

interface Session {
  username: string
  role: 'user' | 'admin'
  permissions: string[]
  applications: HubApplication[]
  sessionTag: string
}
export const session = shallowRef<Session>()
export const applications = computed(() => session.value?.applications ?? [])
export const can = (permission: string) => session.value?.permissions.includes(permission) === true
export const state = ref<'checking' | 'ready' | 'offline'>('checking')
export const message = ref('')
export const busy = ref(false)
export const denied = ref(false)
const changes = new BroadcastChannel('hub-online')
let generation = 0
let pending = false
function set(user?: Session, notice = '') {
  generation++
  session.value = user
  state.value = 'ready'
  message.value = notice
  denied.value = false
}
export async function restore(clear = false) {
  if (busy.value) {
    pending ||= clear
    return
  }
  if (clear) {
    session.value = undefined
    state.value = 'checking'
  }
  const n = ++generation
  try {
    const res = await fetch('/api/auth/session', {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (n !== generation) return
    if (res.status === 401) {
      set(undefined, session.value ? '登录已过期，请重新登录。' : '')
      return
    }
    if (!res.ok) throw Error()
    const user: Session = await res.json()
    if (n === generation && session.value?.sessionTag !== user.sessionTag) set(user)
  } catch {
    if (n === generation) {
      if (session.value) message.value = '暂时无法确认登录状态，请联网后刷新核对。'
      else state.value = 'offline'
    }
  }
}
async function post(op: string, body: object) {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (session.value) headers.set('X-Hub-Session', session.value.sessionTag)
  return fetch('/api/auth/' + op, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
}
export async function authenticate(
  op: 'register' | 'login' | 'logout',
  data?: { username: string; claim?: string },
) {
  if (busy.value) return false
  generation++
  busy.value = true
  message.value = ''
  try {
    if (op === 'logout') {
      const response = await post('logout', {})
      if (!response.ok && response.status !== 401) throw Error()
      set()
    } else {
      let options = await post('begin', data ?? {})
      let optionsJSON = await options.json()
      if (options.status === 428 && data && !data.claim) {
        let token
        try {
          token = await challenge(optionsJSON.sitekey)
        } catch {
          message.value = '注册保护未完成，请刷新页面重试。'
          return false
        }
        options = await post('begin', { ...data, turnstile: token })
        optionsJSON = await options.json()
      }
      if (!options.ok) {
        message.value = optionsJSON.detail
        return false
      }
      const proof =
        op === 'login'
          ? await startAuthentication({ optionsJSON })
          : await startRegistration({ optionsJSON })
      const response = await post('finish', { proof })
      const result = await response.json()
      if (!response.ok) {
        message.value = result.detail
        return false
      }
      set(result)
    }
    changes.postMessage('changed')
    return true
  } catch {
    message.value =
      op === 'logout'
        ? '无法确认退出，请重试。'
        : '验证未完成。请检查网络和设备通行密钥，已注册过可直接登录。'
    return false
  } finally {
    busy.value = false
    if (pending) {
      pending = false
      void restore(true)
    }
  }
}

export function useApi() {
  const tag = session.value?.sessionTag
  return async (path: string, options: RequestInit = {}) => {
    const validate = () => {
      if (!tag || session.value?.sessionTag !== tag) throw Error('请重新登录。')
    }
    validate()
    const headers = new Headers(options.headers)
    headers.set('X-Hub-Session', tag!)
    const retry =
      options.method === 'POST' &&
      !path.startsWith('/api/ai/') &&
      !path.startsWith('/api/community/')
    if (retry) headers.set('Idempotency-Key', crypto.randomUUID())
    const send = () => {
      validate()
      return fetch(path, { ...options, headers, cache: 'no-store', redirect: 'error' })
    }
    const response = await send().catch((e) => {
      if (!retry || options.signal?.aborted) throw e
      return send()
    })
    validate()
    if (response.status === 401 && !busy.value) set(undefined, '登录已过期，请重新登录。')
    if (response.status === 503 || response.status === 429)
      message.value =
        (
          await response
            .clone()
            .json()
            .catch(() => ({}))
        ).detail || '免费额度或服务暂不可用，请稍后刷新。'
    else if (response.ok) message.value = ''
    return response
  }
}
changes.onmessage = () => void restore(true)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) void restore(true)
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void restore()
})
