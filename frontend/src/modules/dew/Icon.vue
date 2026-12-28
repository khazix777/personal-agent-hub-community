<script setup lang="ts">
defineProps<{ name: string }>()
const paths: Record<string, string> = {
  arrow:'M4 12h16m-6-6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
  book:'M3 5q5-2 9 1 4-3 9-1v15q-5-2-9 0-4-2-9 0ZM12 6v14',
  sound:'M3 9h4l6-5v16l-6-5H3ZM16 8q4 4 0 8m3-11q6 7 0 14',
  mute:'M3 9h4l6-5v16l-6-5H3Zm13 0 6 6m-6 0 6-6',
  seed:'M12 21v-9Q13 3 22 3q0 10-10 9ZM12 16Q11 7 2 8q0 9 10 8ZM6 21h12',
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M7 12a5 5 0 1 1 10 0 5 5 0 1 1-10 0',
  night:'M19 16A9 9 0 0 1 9 3a9 9 0 1 0 10 13ZM17 3v6m-3-3h6',
  tide:'M2 7q2-3 5 0t5 0t5 0t5 0M2 12q2-3 5 0t5 0t5 0t5 0M2 17q2-3 5 0t5 0t5 0t5 0',
  storm:'M3 8h11q5 0 4-4-1-3-4-1M4 12h15q4 0 3 4M2 16h10q4 0 3 4-1 2-4 1',
  snow:'M12 2v20M4 7l16 10M4 17 20 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4m10 14-1-4 4-1M4 14l4 1-1 4M17 5l-1 4 4 1',
  lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
  check:'M4 12l5 5L20 6', pause:'M6 4h4v16H6Zm8 0h4v16h-4Z',
  spade:'m9 11 9-9 4 4-9 9m3-11 4 4M3 13l5-3 6 6-3 5-9 1Z',
  cup:'M6 3h12v6a6 6 0 1 1-12 0Zm0 2H2q0 8 5 7m11-7h4q0 8-5 7m-5 3v6m-4 0h8',
  drop:'M12 2c-2 4-7 8-7 12a7 7 0 1 0 14 0c0-4-5-8-7-12ZM9 14q0 3 3 3',
  amber:'M3 14L8 4l9-1 5 9-8 10-8-2ZM8 4l2 8 12 0M10 12l4 10M3 14l7-2',
  heart:'M12 21C-7 8 6-2 12 7c6-9 19 1 0 14Z',
}
</script>
<template>
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path :d="paths[name]"/>
  </svg>
</template>
