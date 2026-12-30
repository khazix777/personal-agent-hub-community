<script setup lang="ts">
import crest from './crest.svg'
import forge from './forge.svg'
</script>

<template>
  <g>
    <image :href="forge" width="340" height="165" preserveAspectRatio="xMidYMid slice"/>
    <path d="M0 0h340v165H0z" fill="#04162a" opacity=".32"/>
    <image :href="crest" x="92" y="4" width="156" height="156"/>
  </g>
</template>
