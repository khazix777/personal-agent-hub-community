<script setup lang="ts">
import { useApi } from '../../session'
import { onMounted, onUnmounted, ref } from 'vue'
import HubIcon from '../../HubIcon.vue'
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
    <h2><HubIcon name="poker" />本地牌室</h2>
    <p class="model-note"><strong>P1.1 · 翻牌后行动价值模型</strong>
      3.2 万手配对模拟，较原策略每百手多赢 7.52 个大盲（含 27 杂色奖励）。</p>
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
h2 { display:flex; gap:.55rem; align-items:center; font-size:clamp(1.65rem,3vw,2.3rem); }
.model-note { color:var(--hub-muted); font-size:.92rem; line-height:1.65; }
.model-note strong { display:inline-block; color:var(--hub-accent); margin-right:.5rem; }
h2 .hub-icon { color:#12716f; width:1em; }
.wallet, article {
  border:1px solid #b2cde1; border-radius:var(--hub-radius); box-shadow:var(--hub-shadow);
  padding:clamp(1.1rem,2.5vw,1.8rem);
}
.room-list .wallet {
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:0; text-align:center;
  background:linear-gradient(110deg,#eff9ffdf,#cce9f8f0 52%,#bcf0e5db); padding-inline:.5rem;
}
.wallet :deep(div + div) { border-left:1px solid #a6c9dc; }
.wallet :deep(dt) { color:var(--hub-muted); }
.wallet :deep(dd) { font-size:clamp(1.15rem,2.1vw,1.65rem); }
.grid { margin:1.3rem 0 1rem; }
article { background:linear-gradient(135deg,#ffffffed,#edf8ffdf); }
h3 { margin:0 0 .6rem; font-size:1.3rem; }
article p { color:var(--hub-muted); margin-bottom:1.15rem; }
a { display:inline-flex; align-items:center; min-height:44px; font-weight:600; color:var(--hub-accent); }
article a { padding:0 1.2rem; border-radius:11px; color:white; background:linear-gradient(115deg,#087573,#195799); text-decoration:none; }
article a + a { margin-left:.5rem; color:var(--hub-accent); background:transparent; }
a:hover { text-decoration:underline; }
@media(max-width:600px) {
  .grid { gap:.8rem; margin-top:1rem; }
  .wallet :deep(dt) { font-size:.78rem; }
  article { display:grid; grid-template-columns:1fr auto; align-items:center; gap:.3rem; }
  h3, article p { margin:0; }
  article p { font-size:.91rem; grid-area:2/1; }
  article a { justify-content:center; padding:0 .85rem; }
  article a + a { margin:0; }
}
@media(max-width:355px) {
  article { display:block; }
  article p { margin:.5rem 0; }
}
</style>
