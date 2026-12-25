<script setup lang="ts">
import HubIcon from '../../HubIcon.vue'
import HubSignal from '../../HubSignal.vue'

defineProps<{ title: string; caption: string }>()
</script>
<template>
  <section class="ai-settings" aria-labelledby="ai-title">
    <div class="ai-heading">
      <div class="model-name">
        <div class="caption"><HubIcon name="ai" />{{ caption }}</div>
        <h1 id="ai-title">{{ title }}</h1>
        <slot name="action" />
      </div>
      <HubSignal />
    </div>
    <slot />
  </section>
</template>
<style scoped>
.ai-settings { display:grid; grid-template-columns:minmax(0,1fr); gap:1.1rem; overflow-wrap:anywhere; }
.ai-heading, .ai-settings :deep(.model-card) {
  border:1px solid var(--hub-border); border-radius:var(--hub-radius); box-shadow:var(--hub-shadow);
  padding:clamp(1.25rem,3.2vw,2rem); background:var(--hub-panel);
}
.ai-heading {
  display:flex; align-items:center; justify-content:space-between; position:relative; overflow:hidden;
  background:linear-gradient(110deg,#f3fbff 4%,#cbeaff 55%,#d7d9ff);
  padding-block:1.6rem; min-height:10.5rem;
}
.model-name { width:68%; z-index:1; }
.caption { display:flex; gap:.5rem; align-items:center; color:var(--hub-accent); font-weight:600; font-size:.9rem; }
h1 { color:var(--hub-text); font-size:clamp(1.65rem,4vw,2.5rem); margin:.6rem 0 0; letter-spacing:-.02em; }
.ai-heading .hub-signal { position:absolute; width:36%; right:1.5%; }
.ai-heading :deep(button) { margin-top:.9rem; }
.ai-settings :deep(.model-card) {
  color:var(--hub-secondary); font-size:.95rem; line-height:1.75;
}
.ai-settings :deep(:is(h2,label,summary)) { color:var(--hub-text); font-weight:650; }
.ai-settings :deep(a) { color:var(--hub-accent); }
.ai-settings :deep(:is(select,textarea,button)) {
  font:inherit; color:var(--hub-text); font-size:1rem; line-height:1.5; font-weight:400; min-height:44px;
  background:var(--hub-field); border:1px solid var(--hub-line); padding:.65rem .8rem; border-radius:11px;
}
.ai-settings :deep(:is(select,textarea)) { display:block; width:100%; min-width:0; }
.ai-settings :deep(textarea) { resize:vertical; }
.ai-settings :deep(textarea::placeholder) { color:#526c8a; opacity:1; }
.ai-settings :deep(:is(select,textarea):focus) { background:white; border-color:var(--hub-accent); }
.ai-settings :deep(button) { color:var(--hub-accent); font-weight:600; font-size:.93rem; cursor:pointer; background:white; }
.ai-settings :deep(button:enabled:hover) { background:#ddecff; }
.ai-settings :deep(button.primary:enabled) { color:white; border-color:transparent; background:var(--hub-fill); }
.ai-settings :deep(button.primary:enabled:hover) { filter:brightness(.94); }
.ai-settings :deep(:is(button,select,textarea):disabled) {
  color:#526681; background:#e1eaf7; border-color:#c3d3e8; cursor:default; opacity:1;
}
.ai-settings :deep([role=alert]), .ai-settings :deep([role=status]), .ai-settings :deep(.answer) {
  background:#e6f1ff; color:#214f85; border-radius:12px; padding:.85rem 1rem; margin:0;
}
.ai-settings :deep([role=alert]) { background:#ffeaee; color:#8b2437; }
.ai-settings :deep(.answer) { white-space:pre-wrap; background:#e9eeff; color:var(--hub-text); }
@media(max-width:600px) {
  .ai-settings { gap:.85rem; }
  .ai-heading, .ai-settings :deep(.model-card) { border-radius:18px; padding:1.1rem; }
  .ai-heading { min-height:8rem; }
  .caption { font-size:.8rem; gap:.35rem; }
  .ai-heading .hub-signal { width:44%; right:-5%; }
  .model-name { width:70%; }
}
</style>
