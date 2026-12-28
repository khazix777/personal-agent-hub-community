import { computed, ref, shallowRef } from 'vue'
import type { HubApplication } from './registry'

interface Session {
  username: string
  role: 'admin' | 'user'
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

const changes = new BroadcastChannel('hub-session')
let generation = 0
let pendingRestore = false

function setSession(user?: Session, notice = '') {
  generation++
  session.value = user
  message.value = notice
  denied.value = false
  state.value = 'ready'
}

export async function restore(reset = false) {
  if (busy.value) {
    if (reset) pendingRestore = true
    return
  }
  if (reset) {
    session.value = undefined
    state.value = 'checking'
  }
  const attempt = ++generation
  try {
    const response = await fetch('/api/auth/session', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (attempt !== generation) return
    if (response.status === 401) {
      if (state.value !== 'ready' || session.value) setSession(undefined, session.value ? '登录已失效，请重新登录。' : '')
      return
    }
    if (response.status === 403) {
      setSession(undefined, '请从本机页面访问。')
      return
    }
    if (!response.ok) throw new Error()
    const user: Session = await response.json()
    if (attempt === generation) {
      if (user.sessionTag !== session.value?.sessionTag) setSession(user)
      else session.value = user
    }
  } catch {
    if (attempt === generation && !session.value) state.value = 'offline'
  }
}

export async function authenticate(action: 'login' | 'register' | 'logout', credentials?: { username: string, password: string }) {
  if (busy.value) return false
  generation++
  busy.value = true
  message.value = ''
  try {
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (session.value) headers.set('X-Hub-Session', session.value.sessionTag)
    const response = await fetch('/api/auth/' + action, {
      method: 'POST', headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
      body: JSON.stringify(credentials)
    })
    if (action === 'logout' && (response.ok || response.status === 401)) {
      setSession()
    } else if (response.ok) {
      setSession(await response.json())
    } else {
      const error = await response.json().catch(() => ({}))
      message.value = typeof error.detail === 'string' ? error.detail : '请求失败，请稍后重试。'
      return false
    }
    changes.postMessage('changed')
    return true
  } catch {
    message.value = action === 'logout' ? '无法确认已退出，请重试。' : '本机服务无响应，请稍后重试。'
    return false
  } finally {
    busy.value = false
    if (pendingRestore) {
      pendingRestore = false
      void restore(true)
    }
  }
}

// Bind requests to the session that mounted the component. The tag only detects
// stale tabs. The server authenticates the HttpOnly cookie on each request.
export function useApi() {
  const tag = session.value?.sessionTag
  return async (path: string, options: RequestInit = {}) => {
    if (!tag || session.value?.sessionTag !== tag) throw new Error('请重新登录。')
    const headers = new Headers(options.headers)
    headers.set('X-Hub-Session', tag)
    const response = await fetch(path, { ...options, headers, cache: 'no-store' })
    if (session.value?.sessionTag !== tag) throw new Error('请重新登录。')
    if (response.status === 401 && !busy.value) setSession(undefined, '登录已失效，请重新登录。')
    if (response.status === 403 && /^\/api\/(poker|bridge|japanese|arcade)\//.test(path)) denied.value = true
    return response
  }
}

changes.onmessage = () => void restore(true)
window.addEventListener('pageshow', event => { if (event.persisted) void restore(true) })
document.addEventListener('visibilitychange', () => { if (!document.hidden) void restore() })
window.setInterval(() => { if (!document.hidden && session.value) void restore() }, 60000)
