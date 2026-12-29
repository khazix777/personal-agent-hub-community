<script setup lang="ts">
const paths = {
  pause: 'M8 5v14m8-14v14',
  play: 'M7 4l12 8-12 8z',
  layer: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  dock: 'M3 4h18v16H3zM15 4v16M7 9l3 3-3 3',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  contract: 'M10 4v6H4m10-6v6h6m0 4h-6v6M4 14h6v6',
  float: 'M9 7V4h12v10h-3M3 9h13v11H3zM3 12h13',
  nodes: 'M4 7l8-5 8 5v10l-8 5-8-5ZM4 7l8 5 8-5m-8 5v10',
  route: 'M5 9a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm14 12a3 3 0 1 1 0-6 3 3 0 1 1 0 6ZM8 6h8a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h8',
  grip: 'M9 5v.2M15 5v.2M9 12v.2M15 12v.2M9 19v.2M15 19v.2',
  file: 'M3 6h7l2 2h9v12H3ZM3 7V4h7l2 2h7v2',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  fit: 'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M8 8h8v8H8z',
  focus: 'M2 12h5m10 0h5M12 2v5m0 10v5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M11 12h2',
  hide: 'm3 3 18 18M10 5q7-1 12 7l-3 4M5 7l-3 5q6 9 14 6m-7-8a3 3 0 0 0 5 5',
  search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6',
  close: 'm5 5 14 14M5 19 19 5',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  scan: 'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M2 12h20',
  ai: 'm10 4 2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5zM19 2v6m-3-3h6',
  next: 'm9 5 7 7-7 7',
  arrow: 'M3 12h18m-6-6 6 6-6 6',
  open: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16'
}
defineProps<{ name: keyof typeof paths }>()
</script>
<template>
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"
       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name]"/></svg>
</template>
