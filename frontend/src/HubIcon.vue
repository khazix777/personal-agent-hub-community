<script setup lang="ts">
defineProps<{ name?: string }>()
</script>
<template>
  <svg v-if="!name" class="hub-icon" aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M11.4 18.7 15 9a5.4 5.4 0 0 1 10 0l4.2 11.5-9.2 6.7" stroke="#007eac"/>
    <path d="M25.5 15 34 22a5.4 5.4 0 0 1-5 9.2l-12-2-3.2-10.8" stroke="#684acb"/>
    <path d="m22.5 28.7-11.4 2.5a5.4 5.4 0 0 1-5-9.2l9.4-7.6 10 .6" stroke="#2d60cd"/>
    <circle cx="20" cy="20.5" r="2.4" fill="#234d8f"/>
  </svg>
  <svg v-else class="hub-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path v-if="name==='home'" d="M3 11 12 3l9 8v9h-6v-6H9v6H3z"/>
    <path v-else-if="name==='news'" d="M4 4h13v16H5a2 2 0 0 1-2-2V4zm13 5h4v9q0 2-2 2h-2M7 8h6m-6 4h6m-6 4h4"/>
    <g v-else-if="name==='atlas'"><circle cx="12" cy="12" r="2"/><ellipse v-for="i in 3" :key="i" cx="12" cy="12" rx="10" ry="4" :transform="'rotate('+i*60+' 12 12)'"/></g>
    <path v-else-if="name==='apps'" d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>
    <path v-else-if="name==='ai'" d="M10 4c.7 6.2 2 7.6 8 9-6 1-7.5 3-8 8-1-5-2-7-8-8 6-1.4 7.2-3 8-9ZM19 2v6m-3-3h6"/>
    <path v-else-if="name==='key'" d="M4 12a8 8 0 0 1 16 0v2M3 8a10 10 0 0 1 18 0M6 18c1.5-2 1.5-3 1.5-6a4.5 4.5 0 0 1 9 0c0 4 1 5 2 6M12 11v2c0 3-1 6-3 8m7-1-1.5-3M12.5 22l1-2"/>
    <path v-else-if="name==='arrow'" d="M4 12h16m-6-6 6 6-6 6"/>
    <path v-else-if="name==='logout'" d="M11 4H4v16h7m-1-8h11m-4-4 4 4-4 4"/>
    <path v-else-if="name==='spark'" d="M14 2 4 14h7l-1 8L20 10h-7z"/>
    <path v-else-if="name==='aero'" d="M10 9 2 15v2l8-2v3l-3 3h10l-3-3v-3l8 2v-2l-8-6Q12-5 10 9Z"/>
    <path v-else-if="name==='frostline'" d="M2 19 10 4l6 11 2-4 4 8H2ZM7 10l3 2 2-2"/>
    <path v-else-if="name==='ebbwatch'" d="M3 18q3-3 6 0t6 0 6 0M12 3v12H4L12 3Zm3 3 5 8h-5z"/>
    <path v-else-if="name==='prism'" d="M4 8l4-5h8l4 5-8 13L4 8Zm0 0h16M8 8l4 13 4-13-4-5z"/>
    <path v-else-if="name==='tidebound'" d="M14 4a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM4 10l4-3 6 2-4 5 5 2v5M10 14 6 19H2m12-10 3 4 5-2"/>
    <path v-else-if="name==='dew'" d="M12 22v-5C5 17 3 14 3 9q7 0 9 6 1-6 9-6 0 8-9 8M12 2Q6 9 12 10Q18 9 12 2Z"/>
    <path v-else-if="name==='poker'" d="M12 2C9 6 3 9 3 14a4 4 0 0 0 7 2l-1 5h6l-1-5a4 4 0 0 0 7-2C21 9 15 6 12 2Z"/>
    <path v-else-if="name==='bridge'" d="M2 17h20M6 20V5m12 15V5M2 12l4-5q6 10 12 0l4 5M10 12v5m4-5v5"/>
    <path v-else-if="name==='japanese'" d="M3 5q4-2 9 1 5-3 9-1v14q-4-2-9 1-5-3-9-1zM12 6v14"/>
    <path v-else d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>
  </svg>
</template>
<style scoped>
.hub-icon { width:1.25em; height:1.25em; flex:none; vertical-align:middle; }
</style>
