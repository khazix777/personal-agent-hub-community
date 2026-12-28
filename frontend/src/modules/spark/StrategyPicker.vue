<script setup lang="ts">
import { strategies, strategyTips } from './camp'
defineProps<{ active: number }>()
defineEmits<{ change: [value: number] }>()
</script>

<template>
  <div class="plan" role="group" aria-label="强化策略">
    <div class="label">升级方式 <span aria-live="polite">{{ strategyTips[active] }}</span></div>
    <button v-for="(name, i) in strategies" :key="name" :aria-pressed="i === active"
      @click="$emit('change', i)">{{ name }}</button>
  </div>
</template>

<style scoped>
.plan {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px; margin:10px 0 12px}
.label {grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;font-size:14px}
.label span {font-size:12px;color:#486067;font-weight:500}
.plan button {min-height:40px;border-radius:10px;border:2px solid #173744;color:#173744;
  background:#fffdf3;font:700 14px var(--hub-type);padding:4px 0;touch-action:manipulation}
.plan button[aria-pressed=true] {background:#16685f;color:#fffbdc}
.plan button:hover {box-shadow:0 2px 0 #173744}
.plan button:focus-visible {outline:3px solid #ff744d;outline-offset:2px}
@media (max-height:806px) {
  .plan {margin:7px 0 9px}
}
@media (max-width:420px) {
  .plan button,.label {font-size:12px}
  .label span {font-size:11px}
}
@media (max-width:355px) {
  .label {display:block}
  .label span {display:block}
}
</style>
