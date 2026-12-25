<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { usePlanApi, type Plan } from './plan'
import Local from './Local.vue'
import Connection from './Connection.vue'

const api = usePlanApi()
const plan = shallowRef<Plan>()
const error = ref('')
const managing = ref(false)
const refreshing = ref(false)
let revision = 0

async function refresh() {
  const current = ++revision
  refreshing.value = true
  try {
    const snapshot = await api<Plan>('state')
    if (current === revision) {
      plan.value = snapshot
      error.value = ''
    }
  } catch (e) {
    if (current === revision) error.value = (e as Error).message
  } finally {
    if (current === revision) refreshing.value = false
  }
}

function visibility() {
  if (!document.hidden && !managing.value) void refresh()
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  void refresh()
})
onUnmounted(() => {
  revision++
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<template>
  <section class="ai-settings">
    <div class="ai-heading">
      <h1>AI 模型设置</h1>
      <button :disabled="managing || refreshing" @click="refresh">刷新状态</button>
    </div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-else-if="!plan" role="status">正在读取本机连接…</p>
    <Local v-if="plan" :paused="plan.paused" :disabled="!!error || refreshing || managing" />
    <Connection v-if="plan" :plan="plan" :disabled="!!error || refreshing"
      :refresh="refresh" @managing="managing = $event" />
  </section>
</template>

<style scoped>
.ai-settings { max-width:760px; margin-inline:auto; }
.ai-heading { display:flex; justify-content:space-between; align-items:center; margin-bottom:1.2rem; }
.ai-heading h1 { margin:0; font-size:clamp(1.8rem,4vw,2.6rem); }
.ai-settings .ac-plan { background:white; border:1px solid #dce4de; border-radius:16px; padding:clamp(1rem,3vw,1.6rem); }
</style>
