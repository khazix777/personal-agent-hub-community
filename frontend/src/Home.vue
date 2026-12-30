<script setup lang="ts">
import HubSignal from './HubSignal.vue'
import HubIcon from './HubIcon.vue'
import { applications } from './session'
import { onMounted, onUnmounted, ref } from 'vue'

const state = ref<'loading' | 'online' | 'error'>('loading')
const labels = { loading: '正在检测', online: '服务在线', error: '服务不可用' }
let active: AbortController | undefined

async function checkHealth() {
  state.value = 'loading'
  const controller = new AbortController()
  active = controller
  const timeout = window.setTimeout(() => controller.abort(), 4000)
  try {
    const response = await fetch('/api/health', { cache: 'no-store', signal: controller.signal })
    state.value = response.ok && (await response.json()).status === 'ok' ? 'online' : 'error'
  } catch {
    state.value = 'error'
  } finally {
    window.clearTimeout(timeout)
  }
}
onMounted(checkHealth)
onUnmounted(() => active?.abort())
</script>

<template>
  <section class="hero">
    <div class="intro">
      <div class="eyebrow" lang="en">WORKSPACE</div>
      <h1 lang="en">Personal <strong>Agent Hub</strong></h1>
      <p>从应用中心开始学习或对局，进度会保存在你的账号中。</p>
      <RouterLink class="hub-action" to="/apps">进入应用中心 <HubIcon name="arrow" /></RouterLink>
    </div>
    <HubSignal />
  </section>
  <section class="overview" aria-labelledby="overview-title">
    <div class="heading">
      <h2 id="overview-title">应用概览</h2>
      <div class="health">
        <span role="status" aria-label="本机服务" :class="state">{{ labels[state] }}</span>
        <button v-if="state === 'error'" @click="checkHealth">重试</button>
      </div>
    </div>
    <ul>
      <li v-for="app in applications" :key="app.id" :data-app="app.id">
        <span class="glyph"><HubIcon :name="app.id" /></span>
        <span>{{ app.name }}</span>
        <small>{{ app.status }}</small>
      </li>
    </ul>
  </section>
</template>
<style scoped>
.hero { display:grid; grid-template-columns: .93fr 1.07fr; align-items:center; border:1px solid var(--hub-border); box-shadow:var(--hub-shadow); overflow:hidden;
  background:radial-gradient(ellipse at 80% 30%,#98ccff55,transparent 55%),linear-gradient(125deg,#ffffffdf,#e5edffd9);
  padding:clamp(1.9rem,4.4vw,4rem) 0 clamp(1.9rem,4.4vw,4rem) clamp(1.9rem,4.4vw,4rem); border-radius:26px; }
.hero h1 { margin:1.4rem 0 1.15rem; font:560 clamp(3rem,5vw,4.6rem)/1.04 var(--hub-type); letter-spacing:-.055em; }
.hero strong { display:block; color:#185cae; }
@supports (background-clip:text) {
  .hero strong { background:linear-gradient(110deg,#006fac,#5949c5 84%); background-clip:text; color:transparent; }
}
.hero p { max-width:26rem; font-size:1.035rem; color:var(--hub-muted); margin:0 0 1.8rem; line-height:1.85; text-wrap:pretty; }
.heading, .health, .health [role=status], li { display:flex; align-items:center; }
.heading { justify-content:space-between; gap:1rem; margin:2.2rem 0 1.1rem; flex-wrap:wrap; }
h2 { font-size:1.25rem; margin:0; }
.health { gap:.65rem; color:var(--hub-muted); font-size:.85rem; }
.health [role=status] { gap:.48rem; background:none; }
.health [role=status]::before { content:""; width:.42rem; height:.42rem; border-radius:50%; background:currentColor; }
.health .online { color:#006d54; }
.health .error { color:#9d2939; }
.health button { color:var(--hub-text); background:#f8fbff; border:1px solid #728ead; min-height:44px; }
ul { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1.1rem; }
li { gap:1rem; border:1px solid var(--hub-border); border-radius:16px; padding:1.3rem; background:var(--hub-panel); font-weight:600; }
.glyph { display:grid; place-items:center; width:44px; height:44px; background:#d7eaff; border-radius:13px; color:#185fae; font-size:1.1rem; flex:none; }
[data-app=bridge] .glyph { color:#046b67; background:#cdf1ec; }
[data-app=spark] .glyph { color:#096652; background:#bfefdf; }
[data-app=aero] .glyph { color:#264fb3; background:#c7e0ff; }
[data-app=frostline] .glyph { color:#086584; background:#beeaff; }
[data-app=ebbwatch] .glyph { color:#165d65; background:#a2eee1; }
[data-app=prism] .glyph { color:#873c26; background:#ffda95; }
[data-app=tidebound] .glyph { color:#12646e; background:#b5f0e5; }
[data-app=dew] .glyph { color:#44701b; background:#ddf3c4; }
[data-app=japanese] .glyph { color:#6349b2; background:#e6e1ff; }
small { margin-left:auto; color:var(--hub-muted); font-weight:400; white-space:nowrap; }
@media(max-width:900px) {
  ul { gap:.65rem; }
  li { gap:.65rem; padding:.85rem; }
}
@media(max-width:780px) {
  .hero { grid-template-columns:minmax(0,1fr); padding:1.3rem 1.35rem 1.6rem; border-radius:20px; }
  .hero .hub-signal { grid-row:1; margin:-.5rem auto 0; width:min(100%, 310px); }
  .intro .eyebrow { display:none; }
  .hero h1 { font-size:clamp(1.65rem,7.9vw,2.25rem); margin:.8rem 0; }
  .hero strong { display:inline; }
  .hero p { font-size:.925rem; margin:0 auto 1.25rem; }
  .intro { text-align:center; }
  .heading { margin:1.55rem 0 .9rem; }
  h2 { font-size:1.15rem; }
  ul { grid-template-columns:minmax(0,1fr); }
  li { gap:.85rem; padding:.85rem 1rem; }
  .glyph { height:37px; width:37px; border-radius:10px; }
}
@media(forced-colors:active) { .hero strong { color:CanvasText; } }
</style>
