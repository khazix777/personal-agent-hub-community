<script setup lang="ts">
import { applications } from './session'

const actions: Record<string, string> = {
  bridge: '进入桥牌', poker: '进入牌桌', japanese: '进入学习馆'
}
</script>
<template>
  <h1>应用中心</h1>
  <div class="grid">
    <article v-for="app in applications" :key="app.name" :class="app.id">
      <span class="status">{{ app.status }}</span>
      <h2>{{ app.name }}</h2>
      <p>{{ app.description }}</p>
      <div>
        <RouterLink :to="app.route">{{ actions[app.id] }} <span aria-hidden="true">→</span></RouterLink>
        <RouterLink v-if="app.id === 'poker'" class="legacy-link" to="/apps/poker">原五人桌</RouterLink>
      </div>
    </article>
  </div>
</template>
<style scoped>
.legacy-link { margin-left:1rem; }
article { display:flex; flex-direction:column; align-items:flex-start; padding:1.5rem; }
article p { flex:1; }
.japanese { background:linear-gradient(150deg,#fffaf0,#ffece0); border-color:#ebc8b8; }
.japanese .status { background:#973e2d; color:white; }
</style>
