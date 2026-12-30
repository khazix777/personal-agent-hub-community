<script setup lang="ts">
import Lin from './art/lin.vue'
import Yan from './art/yan.vue'
import Su from './art/su.vue'
</script>

<template>
  <g>
    <rect width="340" height="165" fill="#122d3e" />
    <circle cx="170" cy="82" r="132" stroke="#33616c" stroke-width="32" />
    <circle cx="170" cy="82" r="126" stroke="#ddb777" stroke-width=".7" />
    <circle cx="170" cy="82" r="96" fill="#da9958" stroke="#ffdf91" stroke-width="3" />
    <path d="M0 104 40 62 54 66 100 36 179 99 219 44 291 90 340 45V165H0Z" fill="#255360" />
    <path d="M0 126 88 84 130 94 230 120 276 74 340 129V165H0Z" fill="#1b3d52" />
    <Yan width="126" height="158" x="16" y="27" />
    <Su width="126" height="158" transform="translate(324 27) scale(-1 1)" />
    <Lin width="150" height="188" x="91" y="3" />
    <path d="M0 121Q66 147 110 147L170 158 227 147Q300 142 340 122V165H0Z" fill="#0c2234" stroke="#e6c683" />
    <path d="M3 118Q48 132 84 137M337 118Q295 133 251 138" stroke="#e6c683" />
  </g>
</template>
