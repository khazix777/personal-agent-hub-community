<script setup lang="ts">
import Frostline from '../frostline/Plate.vue'
import Ebbwatch from '../ebbwatch/Cover.vue'
import Prism from '../prism/Cover.vue'
import tide from '../tidebound/cover.svg'
defineProps<{ app: string }>()
</script>

<template>
  <Frostline class="ski-preview" v-if="app === 'frostline'" width="340" height="165" />
  <Ebbwatch v-else-if="app === 'ebbwatch'" />
  <Prism v-else-if="app === 'prism'" />
  <image v-else-if="app === 'tidebound'" :href="tide" width="340" height="165" preserveAspectRatio="xMidYMid slice" />
</template>

<style scoped>
/* The cropped thumbnail already has a visible title alongside the art. */
.ski-preview > :deep(g[transform="translate(92 78) skewX(-14)"]) { display: none; }
</style>
