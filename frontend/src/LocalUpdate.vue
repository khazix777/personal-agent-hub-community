<script setup lang="ts">
import { useApi } from './session'
import { nextTick, onMounted, onUnmounted, ref } from 'vue'

interface Status {
  mode: 'current' | 'ready' | 'manual' | 'offline'
  current?: string
  candidate?: string
  ticket?: string
  playing?: boolean
  message?: string
}
const requestApi = useApi()
const loaded = document.querySelector<HTMLMetaElement>('meta[name="hub-ui"]')?.content || '未知'
const status = ref<Status>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const applying = ref(false)
const message = ref('')
const playing = ref(false)
let csrf = ''
let handEvent = 0
const receiptKey = 'hub-expected-ui'

async function api(path: string, body?: object) {
  const response = await requestApi('/api/updates/' + path, {
    method: path === 'session' ? 'GET' : 'POST',
    headers: { 'X-Hub-Client': 'local-ui', 'X-Hub-Check': 'manual', 'X-Hub-CSRF': csrf, 'Content-Type': 'application/json' },
    cache: 'no-store', signal: AbortSignal.timeout(60000), body: body && JSON.stringify(body)
  })
  if (!response.ok) {
    if (response.status === 404) throw new Error('请使用新版 dev-api.cmd 启动本机更新功能。')
    const detail = await response.json().catch(() => ({}))
    throw new Error(typeof detail.detail === 'string' ? detail.detail : '更新服务暂不可用。')
  }
  return response.json()
}
async function show() {
  await nextTick()
  if (dialog.value && !dialog.value.open) dialog.value.showModal()
}
async function check() {
  void show()
  if (busy.value) return
  busy.value = true
  message.value = ''
  const generation = handEvent
  try {
    csrf = (await api('session')).csrf
    const result: Status = await api('check')
    status.value = result
    if (generation === handEvent) playing.value = !!result.playing
  } catch (e) {
    status.value = undefined
    message.value = e instanceof Error ? e.message : '更新检查失败。'
  } finally { busy.value = false }
}
async function apply() {
  const value = status.value
  if (busy.value || playing.value || !value?.ticket || !value.candidate) return
  busy.value = true
  message.value = ''
  applying.value = true
  try {
    const result = await api('apply', { ticket: value.ticket })
    if (result.current !== value.candidate) throw new Error('请重新检查本机版本。')
    sessionStorage.setItem(receiptKey, result.current)
    window.location.reload()
  } catch (e) {
    message.value = e instanceof Error ? e.message : '更新结果未知，请重新检查。'
    status.value = undefined
    applying.value = false
    busy.value = false
  }
}
function later() {
  if (applying.value) return
  dialog.value?.close()
}
function handChanged(event: Event) {
  handEvent++
  playing.value = !!(event as CustomEvent<boolean>).detail
}
const expected = sessionStorage.getItem(receiptKey)
const receipt = expected && (expected.startsWith(loaded.split('/')[0])
  ? '新版界面已载入' : '页面版本尚未确认，请刷新并核对版本')
onMounted(() => {
  sessionStorage.removeItem(receiptKey)
  window.addEventListener('hub-hand', handChanged)
})
onUnmounted(() => { window.removeEventListener('hub-hand', handChanged) })
</script>
<template>
  <footer class="update-bar">
    <span>已载入界面 <code>{{ loaded }}</code></span>
    <button @click="check()">检查更新</button><span v-if="receipt">{{ receipt }}</span>
    <span v-if="playing && status?.mode === 'ready'">有新版本，本手结算后可更新</span>
  </footer>
  <dialog ref="dialog" class="update-dialog" aria-labelledby="update-title" @cancel.prevent="later">
    <h2 id="update-title">{{ status?.candidate && status.candidate !== status.current ? '有新版本' : '本机更新' }}</h2>
    <p>已载入界面 <code>{{ loaded }}</code></p>
    <p v-if="status?.current">本地提交 <code>{{ status.current.slice(0, 10) }}</code></p>
    <p v-if="status?.candidate">远端提交 <code>{{ status.candidate.slice(0, 10) }}</code></p>
    <p v-if="busy" role="status">正在核对版本…</p>
    <p v-if="message" role="alert">{{ message }}</p>
    <p v-else-if="status?.mode === 'ready'">{{ playing ? '请先完成当前手牌。' : '确认后将更新本地前端并刷新页面。' }}</p>
    <p v-else-if="status?.mode === 'manual'">需要手动更新。{{ status.message || '此版本超出前端自动更新范围或分支无法快进。' }} 请按 Windows 指南操作。</p>
    <p v-else-if="status?.mode === 'offline'">暂时无法检查更新，可继续本地游戏。</p>
    <p v-else-if="status?.mode === 'current'">已是最新版本。</p>
    <button v-if="status?.mode === 'ready'" :disabled="busy || playing" @click="apply">更新</button>
    <button v-if="message || status?.mode === 'offline'" :disabled="busy" @click="check()">重新检查</button>
    <button :disabled="applying" @click="later">稍后</button>
  </dialog>
</template>
<style scoped>
.update-bar { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:.6rem; margin:1rem; font-size:.8rem; }
.update-bar button { padding:.2rem .5rem; color:#244738; }
.update-dialog { width:min(90vw,420px); padding:1.5rem; border:1px solid #829588; border-radius:12px; color:#193b31; background:#fffdf3; }
.update-dialog::backdrop { background:#0e1a18aa; }
.update-dialog button { margin-right:.5rem; }
</style>
