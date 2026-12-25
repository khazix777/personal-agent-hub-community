<script setup lang="ts">
defineProps<{ goal: number, done: number, due: number, learned: number, total: number, unit: string }>()
defineEmits<{ review: [] }>()
</script>
<template>
  <section class="daily-goal tile">
    <div class="goal-row">
      <div class="dial" :style="{ '--percent': Math.min(100, done / goal * 100) + '%' }">
        <span>{{ done }}<small> / {{ goal }}</small></span>
      </div>
      <div><strong>{{ done >= goal ? '今日目标达成' : '今日目标' }}</strong>
        <div class="muted">每天 {{ goal }} {{ unit }} · 重练只算一次</div></div>
    </div>
    <div class="goal-row">
      <div><div class="muted">累计已学</div><b>{{ learned }}</b> / {{ total }}</div>
      <button :disabled="!due" @click="$emit('review')">到期复习 {{ due }} <span aria-hidden="true">→</span></button>
    </div>
  </section>
</template>
<style scoped>
.daily-goal { display:grid; align-content:center; gap:1.25rem; }
.goal-row { display:flex; align-items:center; gap:1rem; }
.goal-row + .goal-row { padding-top:1rem; border-top:1px solid var(--line); justify-content:space-between; }
.dial { flex:none; display:grid; place-items:center; width:5rem; height:5rem; border-radius:50%; background:conic-gradient(var(--accent) var(--percent),var(--wash) 0); }
.dial span { display:flex; align-items:baseline; justify-content:center; align-content:center; flex-wrap:wrap; white-space:pre; font: bold 1.4rem Georgia,serif; border-radius:50%; width:4.1rem; height:4.1rem; background:#fff; }
small { font: .85rem "Segoe UI",sans-serif; color:var(--muted); }
b { font: bold 1.5rem Georgia,serif; }
</style>
