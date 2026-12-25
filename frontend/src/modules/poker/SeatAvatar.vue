<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ seat: number; name: string }>()
const colors = ['#ada1be','#dbac70','#a7bdc4','#beb39b','#d6a6a0']
const originals = ['你', '松跟', '稳健', '紧手', '进取']
const newcomer = computed(() => props.name && props.name !== originals[props.seat])
const accent = computed(() => {
  const hue = Array.from(props.name).reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 360, 0)
  return `hsl(${hue} 48% 52%)`
})
</script>
<template>
  <svg class="portrait" viewBox="0 0 80 80" role="img" :aria-label="name + '的头像'">
    <circle cx="40" cy="40" r="40" :fill="newcomer ? accent : colors[seat]"/>
    <path d="M0 62 65 0h15v23L20 80H0z" fill="#fff" opacity=".13"/>
    <g stroke="#37342f" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
      <!-- Five original animal portraits, each with its own silhouette and markings. -->
      <g v-if="seat === 0">
        <path d="m17 38-4-25 20 12q8-4 15 0l18-14-2 28q4 16-13 23l-12 6-18-11q-8-7-4-19Z" fill="#ce7849"/>
        <path d="m18 19 3 12 7-5zm42-2-9 9 9 3Z" fill="#674738"/>
        <path d="m14 41 14 2 11 8 11-9 15-4q-3 20-25 29-23-11-26-26Z" fill="#ffe9c7"/>
        <path d="m22 39 8 2m18-2 8-3" fill="none" stroke-width="3"/>
        <path d="m35 51 9-1-4 6z" fill="#343331"/>
        <path d="m24 63 16 5 14-8 9 20H15z" fill="#335c55"/>
        <path d="m30 64 9 11 9-12" fill="#e8bd79"/>
      </g>
      <g v-else-if="seat === 1">
        <path d="M17 38Q6 12 22 15q8 2 10 9 9-3 17 0 11-15 18-7 6 7-2 22l3 7q-13 18-29 19Q19 61 12 48Z" fill="#838c87"/>
        <path d="M16 43q12-13 22 0l2 6 4-8q8-11 21-2l-2 9-15 6-8 7-10-7-15-6Z" fill="#353d40"/>
        <path d="m25 43 5 1m19-2 5-2" stroke="#fff2cc" stroke-width="3"/>
        <path d="m28 54 11-7 14 5-12 12z" fill="#e9dfca"/><path d="m35 51 9-1-5 6z" fill="#303534"/>
        <path d="m22 62 16 6 17-7 9 19H15z" fill="#966137"/>
      </g>
      <g v-else-if="seat === 2">
        <path d="m15 18 15 7q10-5 20-1l15-9-2 22q5 20-7 31H25q-15-12-11-29Z" fill="#786f61"/>
        <path d="M17 39q2-15 22-7 16-12 24 2 7 16-12 25l-11 7-12-7q-15-5-11-20Z" fill="#f1d9a7"/>
        <circle cx="29" cy="41" r="8" fill="#bca774"/><circle cx="51" cy="39" r="8" fill="#bca774"/>
        <circle cx="30" cy="41" r="3"/><circle cx="50" cy="39" r="3"/>
        <path d="m36 48 8-1-4 8Z" fill="#bd793a"/><path d="m25 67 15 6 16-7 7 14H17Z" fill="#445968"/>
      </g>
      <g v-else-if="seat === 3">
        <circle cx="20" cy="26" r="11" fill="#343c3d"/><circle cx="59" cy="23" r="11" fill="#343c3d"/>
        <path d="M14 41q0-20 24-22 25-3 29 20 4 20-23 27-27 0-30-16Z" fill="#f5ecd7"/>
        <ellipse cx="27" cy="40" rx="8" ry="10" transform="rotate(28 27 40)" fill="#404645"/>
        <ellipse cx="52" cy="37" rx="8" ry="10" transform="rotate(-23 52 37)" fill="#404645"/>
        <circle cx="29" cy="39" r="2" fill="#f6edcf"/><circle cx="50" cy="36" r="2" fill="#f6edcf"/>
        <path d="m35 49 10-1-5 6Z" fill="#333"/><path d="m35 56 5 1 5-3" fill="none"/>
        <path d="m20 62 20 6 17-8 9 20H14Z" fill="#737357"/>
      </g>
      <g v-else>
        <path d="M23 37Q4 4 15 3q12 0 21 25l7-1Q44 0 54 2q11 6 1 30 12 8 9 20-4 12-23 15-22 0-27-17-1-8 9-13Z" fill="#e2c8b3"/>
        <path d="m19 10 10 17m22-17-3 15" fill="none" stroke="#c68f87" stroke-width="4"/>
        <path d="m22 42 9-3m15-2 8 1" stroke-width="3"/><circle cx="29" cy="44" r="2"/><circle cx="48" cy="41" r="2"/>
        <path d="m35 50 8-1-4 5Z" fill="#9d7064"/><path d="m25 54-13 3m38-6 14-2" fill="none"/>
        <path d="m22 63 17 6 17-8 10 19H15Z" fill="#854d53"/>
      </g>
      <g v-if="newcomer">
        <path d="M13 26q-1-18 18-21 17-4 27 8l5 7-25 6z" :fill="accent"/>
        <path d="M12 25q15-7 43-8l13 4q-20 7-54 8z" fill="#384443"/>
        <path d="m36 10 2 3 4 1-3 2-1 4-2-3-4-1 3-2z" fill="#ffe3a1"/>
      </g>
    </g>
  </svg>
</template>
