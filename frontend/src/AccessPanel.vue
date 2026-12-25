<script setup lang="ts">
import HubSignal from './HubSignal.vue'
import HubIcon from './HubIcon.vue'
defineProps<{ registering: boolean }>()
</script>
<template>
  <main class="auth" :class="{ registering }">
    <div class="identity">
      <HubSignal />
      <div class="wordmark" lang="en">Personal <strong>Agent Hub</strong></div>
      <p>个人应用与 AI 工作空间</p>
    </div>
    <section class="auth-panel">
      <div class="auth-brand"><HubIcon /> <span>本机账号</span></div>
      <slot />
    </section>
  </main>
</template>
<style scoped>
.auth { width:min(1100px,100% - 80px); min-height:100dvh; padding:3rem 0; display:grid; grid-template-columns:minmax(0,1.4fr) minmax(360px,1fr); gap:clamp(2rem,5vw,5rem); align-items:center; align-content:center; }
.identity { text-align:center; min-width:0; padding-bottom:1.4rem; }
.identity p { color:var(--hub-muted); margin:.75rem 0 0; font-size:1rem; letter-spacing:.16em; }
.wordmark { font:540 clamp(1.85rem,3.9vw,3.45rem)/1.12 var(--hub-type); letter-spacing:-.055em; margin-top:.5rem; }
.wordmark strong { font-weight:700; }
.auth-panel { position:relative; min-width:0; padding:clamp(2rem,3.6vw,3.1rem); border-radius:26px;
  background:linear-gradient(135deg,#18263cde,#101928ee 58%,#121d31e8) padding-box,linear-gradient(135deg,#536983,#243248 48%,#3c4460) border-box;
  border:1px solid transparent; box-shadow:0 26px 100px #01050f61; }
.auth-brand { display:flex; align-items:center; gap:.65rem; color:var(--hub-secondary); font-size:.9rem; letter-spacing:.08em; margin-bottom:2.1rem; }
.auth-brand .hub-icon { width:2.25rem; height:2.25rem; }
.auth-panel :deep(h1) { margin:0 0 .85rem; font-size:2rem; letter-spacing:.015em; }
.auth-panel :deep(p:not(.error)) { margin-bottom:1.6rem; color:var(--hub-muted); line-height:1.85; font-size:.95rem; }
.auth-panel :deep(label), .auth-panel :deep(small) { display:block; font-size:.9rem; }
.auth-panel :deep(label) { margin:.95rem 0 .4rem; font-weight:600; }
.auth-panel :deep(small) { color:var(--hub-muted); margin-top:.4rem; font-size:.82rem; }
.auth-panel :deep(input), .auth-panel :deep(.submit) { width:100%; min-height:50px; border-radius:11px; padding:.62rem .9rem; font:inherit; }
.auth-panel :deep(input) { color-scheme:dark; background:#081120c9; border:1px solid #738aab; color:var(--hub-text); }
.auth-panel :deep(input:focus) { border-color:var(--hub-accent); }
.auth-panel :deep(.submit) { display:flex; align-items:center; justify-content:center; gap:.6rem; background:var(--hub-fill); margin-top:1.7rem; color:#071a32; border:0; font-weight:700; }
.auth-panel :deep(.submit:enabled:hover) { filter:brightness(1.08); }
.auth-panel :deep(.error) { color:#ffcbc6; background:#502431; padding:.6rem .85rem; border-radius:8px; margin:.9rem 0 0; font-size:.9rem; }
.auth-panel :deep(.switch) { margin-top:1rem; text-align:center; font-size:.925rem; color:var(--hub-muted); }
.auth-panel :deep(.switch button) { min-height:44px; padding:0 .45rem; background:none; color:var(--hub-accent); border:0; font-weight:600; text-underline-offset:.26em; }
.auth-panel :deep(.switch button:hover) { text-decoration:underline; }
.auth-panel :deep(button:disabled) { cursor:wait; opacity:.7; }
@media (max-width:800px) {
  .auth { width:min(440px,100% - 36px); grid-template-columns:minmax(0,1fr); padding:1.35rem 0; gap:1.65rem; }
  .identity { padding:0; }
  .identity .hub-signal { width:min(100%,38dvh); margin:0 auto; }
  .wordmark { font-size:clamp(1.75rem,7.9vw,2.35rem); }
  .identity p { font-size:.82rem; margin-top:.38rem; }
  .auth-panel { padding:1.7rem 1.45rem 1.1rem; border-radius:21px; }
  .auth-brand { margin-bottom:1.35rem; }
  .auth-brand .hub-icon { width:1.85rem; height:1.85rem; }
  .auth-panel :deep(h1) { font-size:1.65rem; }
  .auth-panel :deep(p:not(.error)) { font-size:.9rem; margin-bottom:1.1rem; }
  .auth-panel :deep(.submit) { margin-top:1.3rem; }
  .auth-panel :deep(.switch) { margin-top:.75rem; }
  .registering .hub-signal { width:8.9rem; }
  .registering .identity p { display:none; }
}
@media (max-width:800px) and (max-height:720px) {
  .identity .hub-signal { width:9.5rem; }
  .registering .hub-signal { display:none; }
}
</style>
