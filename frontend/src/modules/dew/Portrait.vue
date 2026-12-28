<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { sprite } from './sprites'
const props = defineProps<{ kind: 'plant' | 'beast', id: number }>()
const canvas = ref<HTMLCanvasElement>()
watchEffect(() => {
  const c = canvas.value?.getContext('2d')
  if (!c) return
  c.clearRect(0, 0, 180, 180)
  sprite(c, props.kind, props.id, 90, 90, 176)
}, { flush: 'post' })
</script>
<template>
  <canvas class="portrait" ref="canvas" width="180" height="180" aria-hidden="true"/>
</template>
