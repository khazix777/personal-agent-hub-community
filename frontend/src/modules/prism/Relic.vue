<script setup lang="ts">
import { shapes,hues } from './relics'
defineProps<{gear:number}>()
</script>

<template>
  <svg viewBox="0 0 96 96" stroke-linejoin="round" stroke-width="1.5" aria-hidden="true">
    <path :d="shapes[gear][0]" stroke="#f1ddae" fill="#1b3146"/>
    <path :d="shapes[gear][1]" :fill="hues[gear]" :stroke="hues[gear]"/>
    <path :d="shapes[gear][2]" fill="#cb8551" stroke="#ffe4a0"/>
    <path :d="shapes[gear][3]" fill="#fff" stroke="#fff3c8"/>
  </svg>
</template>
