import { ref, computed, shallowRef, watch } from 'vue'
import { session, useApi } from './session'

export type Contact = {
  name: string
  stamp: string | null
  status: 'none' | 'friend' | 'sent' | 'received' | 'blocked'
}
export type Invite = { ticket: string; name: string; expires: number; seat: number }
export type Channel = {
  channel: string
  title: string
  admin: number
  recent: number | null
  unread: number
}
type GroupInvite = { ticket: string; name: string; title: string }
type Directory = {
  channels: Channel[]
  groups: GroupInvite[]
  links: Contact[]
  invites: Invite[]
  inRoom: boolean
  clock: number
}
export const path = '/apps/poker/friends'
export const inbox = shallowRef<Directory>()
export const friends = computed(() => inbox.value?.links.filter((l) => l.status === 'friend') ?? [])
export const notifications = computed(
  () =>
    (inbox.value?.links.filter((l) => l.status === 'received').length ?? 0) +
    (inbox.value?.invites.length ?? 0),
)
export const chats = computed(() => inbox.value?.channels ?? [])
export const unread = computed(() =>
  chats.value.reduce((n, x) => n + x.unread, inbox.value?.groups.length ?? 0),
)
export const tableTurn = ref(false)
export const openChat = (channel: string) =>
  window.dispatchEvent(new CustomEvent('chat-open', { detail: channel }))
let offset = 0,
  revision = 0
export const serverTime = () => Date.now() + offset
watch(
  () => session.value?.sessionTag,
  () => {
    tableTurn.value = false
    revision++
    inbox.value = undefined
    offset = 0
  },
  { flush: 'sync' },
)

export function useSocial() {
  const api = useApi(),
    tag = session.value?.sessionTag
  async function send<T>(
    endpoint: string,
    data?: object,
    cursor?: string,
    chat?: { channel: string; before?: string; manage?: boolean; snapshot?: string },
  ) {
    const out = await api('/api/' + endpoint, {
      ...(data
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              endpoint === 'friends/search' ? data : { ...data, time: serverTime() },
            ),
          }
        : chat
          ? {
              headers: {
                'X-Hub-Chat': chat.channel,
                ...(chat.manage ? { 'X-Hub-Manage': '1' } : {}),
                ...(chat.snapshot ? { 'X-Hub-Snapshot': chat.snapshot } : {}),
                ...(chat.before ? { 'X-Hub-Before': chat.before } : {}),
              },
            }
          : cursor
            ? { headers: { 'X-Hub-Table': cursor } }
            : {}),
      signal: AbortSignal.timeout(10000),
    })
    const body = await out.json()
    if (session.value?.sessionTag !== tag) throw Error('登录已变更')
    if (!out.ok)
      throw Object.assign(Error(body.detail || '同步失败，请重试'), { status: out.status })
    if (body.clock) offset = body.clock - Date.now()
    return body as T
  }
  async function sync() {
    const n = ++revision
    const res = await send<Directory>('friends')
    if (revision === n) inbox.value = res
  }
  return { send, sync }
}
export const failure = (e: unknown) =>
  e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
    ? e.message
    : '连接中断，请重新同步后核对。'
