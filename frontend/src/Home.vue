<script setup lang="ts">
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
    <h1 lang="en">Personal Agent Hub</h1>
    <p>在本机浏览和使用你的个人应用。</p>
    <RouterLink class="action" to="/apps">进入应用中心 <span aria-hidden="true">→</span></RouterLink>
  </section>
  <section class="overview" aria-labelledby="overview-title">
    <h2 id="overview-title">应用概览</h2>
    <ul>
      <li v-for="app in applications" :key="app.name">
        <span>{{ app.name }}</span>
        <span class="status" :class="{ online: app.route }">{{ app.status }}</span>
      </li>
    </ul>
  </section>
  <section class="service">
    <h2>本机服务</h2>
    <span role="status" :class="['status', state]">{{ labels[state] }}</span>
    <button v-if="state === 'error'" @click="checkHealth">重试</button>
  </section>
</template>

<style scoped>
.overview { margin-top: 1.5rem; }
.overview h2 { margin-bottom: .5rem; }
.overview ul { list-style: none; margin: 0; padding: 0; }
.overview li { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .7rem 0; border-bottom: 1px solid #cbd5ca; }
</style>
