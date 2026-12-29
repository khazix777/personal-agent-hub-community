<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// An opaque frame has no access to the shell's DOM, origin, storage or services.
// No messaging bridge. Destroy the browsing context even on a bfcache transition.
const frame = ref<HTMLIFrameElement>()
function dispose() { frame.value?.remove() }
onMounted(() => window.addEventListener('pagehide', dispose))
onBeforeUnmount(() => window.removeEventListener('pagehide', dispose))
</script>

<template>
  <iframe ref="frame" class="atlas-frame" title="Code Atlas 隔离工作区" sandbox="allow-scripts"
    referrerpolicy="no-referrer" src="/api/atlas/workspace" />
</template>

<style>
main:has(> .atlas-frame) { width:100%; padding:0; }
.atlas-frame { display:block; width:100%; height:calc(100dvh - 74px); min-height:540px; border:0; background:#061832; }
@media (max-width:960px) { .atlas-frame { height:calc(100dvh - 108px); } }
</style>
