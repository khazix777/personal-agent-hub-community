<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { usePlanApi, type Plan } from './plan'
import ModelPanel from './ModelPanel.vue'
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
  <ModelPanel title="AI 模型设置" caption="本机连接">
    <template #action>
      <button :disabled="managing || refreshing" @click="refresh">刷新状态</button>
    </template>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-else-if="!plan" role="status">正在读取本机连接…</p>
    <Local v-if="plan" :paused="plan.paused" :disabled="!!error || refreshing || managing" />
    <Connection v-if="plan" :plan="plan" :disabled="!!error || refreshing"
      :refresh="refresh" @managing="managing = $event" />
  </ModelPanel>
</template>
