<script setup lang="ts">
import { computed } from 'vue'
import type { CardPhase } from './tableMotion'
import { face } from './cards'
const props = defineProps<{ card?: string; compact?: boolean; phase?: CardPhase }>()
const label = computed(() => props.card && (!props.phase || props.phase === 'turn-front') ? face(props.card) : '')
</script>
<template>
  <span role="img" :aria-hidden="phase === 'waiting' || undefined" :aria-label="label || '牌背'"
        :class="['card-face', { crimson: /[♥♦]/.test(label), compact, covered: !label, waiting: phase === 'waiting' }]">
    <template v-if="label"><span class="rank" aria-hidden="true">{{ label.slice(0, -1) }}</span><span class="suit" aria-hidden="true">{{ label.slice(-1) }}</span></template>
  </span>
</template>
<style scoped>
.card-face { display:inline-flex; flex-direction:column; align-items:center; justify-content:center; flex:none; width:var(--card-w, 47px); height:var(--card-h, 64px); background:linear-gradient(125deg,#fffdf6,#e9e3d6); color:#182023; border:1px solid #faf6dc; border-radius:5px; box-shadow:0 3px 5px #06161060; font:700 var(--rank, 24px)/1 Georgia,serif; font-variant-numeric:lining-nums; }
.suit { font-size:.88em; }
.crimson { color:#a6293a; }
.compact { width:auto; height:auto; flex-direction:row; gap:0; font:inherit; padding:0 .22em; border-radius:3px; box-shadow:none; }
.card-face.covered { border:2px solid #dfcfaa; background:repeating-linear-gradient(45deg,#5b3641 0 2px,#a36b67 2px 3px); }
.card-face.waiting { visibility:hidden; }
.compact.covered { min-width:1em; min-height:1em; }
</style>
