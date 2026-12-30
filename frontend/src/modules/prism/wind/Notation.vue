<script setup lang="ts">
defineProps<{text:string}>()
const arrows='→↘↓↙←↖↑↗'
</script>

<template>
  <!-- Keep the actual text for copying and screen readers. Diagonal arrows
       are absent from some mobile and Linux system fonts. -->
  <span class="wind-notation">
    <template v-for="(char,index) in text" :key="index">
      <span v-if="arrows.includes(char)" class="wn-arrow">
        <span>{{ char }}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20">
          <path :transform="'rotate('+(arrows.indexOf(char)*45)+' 10 10)'"
            d="M2.5 10H17.5 M11 3.5L17.5 10 11 16.5" fill="none" stroke="currentColor"
            stroke-width="2.35" stroke-linejoin="round" stroke-linecap="round"/>
        </svg>
      </span>
      <template v-else>{{ char }}</template>
    </template>
  </span>
</template>

<style scoped>
.wind-notation {display:inline-flex;align-items:center;white-space:nowrap;vertical-align:middle}
.wn-arrow {position:relative;display:inline-block;width:.94em;height:1em;flex:none}
.wn-arrow>span {position:absolute;inset:0;opacity:0;overflow:hidden}
.wn-arrow>svg {position:absolute;inset:0;width:100%;height:100%}
</style>
