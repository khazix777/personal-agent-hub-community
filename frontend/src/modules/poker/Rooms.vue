<script setup lang="ts">
import { useApi } from '../../session'
import { onMounted, onUnmounted, ref } from 'vue'
import WalletSummary from './WalletSummary.vue'
import type { Room } from './table'
const requestApi = useApi()
const rooms = ref<Room[]>([])
const unavailable = ref(false)
let timer: number
let stopped = false
async function refresh() {
  try {
    const r = await requestApi('/api/poker/rooms', {cache:'no-store', signal:AbortSignal.timeout(4000)})
    if (!r.ok) throw new Error()
    const list = await r.json()
    if (!stopped) { rooms.value = list; unavailable.value = false }
  } catch { unavailable.value = true }
  finally { if (!stopped) timer = window.setTimeout(refresh, 1500) }
}
onMounted(refresh)
onUnmounted(() => { stopped = true; clearTimeout(timer) })
</script>
<template>
  <section class="room-list">
    <h2>本地牌室</h2>
    <WalletSummary v-if="rooms.length" :wallet="rooms[0].wallet" />
    <p v-if="unavailable">牌室服务暂不可用，正在重连。</p>
    <div class="grid">
      <article v-for="r in rooms" :key="r.key">
        <h3>{{ r.title }}</h3>
        <p>{{ r.capacity }} 座 · 本手 {{ r.players }} 人 · 可入座 {{ r.vacant }}<br>第 {{ r.number }} 手 · {{ r.street }}</p>
        <RouterLink :to="'/apps/poker/rooms/'+r.key">{{ r.member === 'away' ? '前往入座' : r.member === 'waiting' ? '查看候座' : '返回我的牌桌' }}</RouterLink>
        <RouterLink :to="'/apps/poker/rooms/'+r.key+'?watch=1'">旁观</RouterLink>
      </article>
    </div>
    <RouterLink to="/apps/poker">原五人桌 · 独立练习存档</RouterLink>
  </section>
</template>
<style scoped>
.room-list { margin:1.6rem 0; }
.room-list h3 { margin:0 0 .5rem; }
.room-list .grid { margin:.6rem 0 1rem; }
.room-list article { background:#eef3ec; }
.room-list article a + a { margin-left:1rem; }
</style>
