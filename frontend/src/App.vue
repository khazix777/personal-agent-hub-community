<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Login from './Login.vue'
import { authenticate, busy, can, denied, message, restore, session } from './session'

const LocalUpdate = defineAsyncComponent(() => import('./LocalUpdate.vue'))
const router = useRouter()
const route = useRoute()
const allowed = computed(() => {
  if (denied.value || !route.matched.length || route.meta.unavailable) return false
  if (route.meta.shared === true) return true
  if (typeof route.meta.permission === 'string') return can(route.meta.permission)
  return false
})

async function logout() {
  if (await authenticate('logout')) await router.replace('/')
}
onMounted(() => restore())
</script>

<template>
  <Login v-if="!session" />
  <template v-else>
    <header>
      <nav aria-label="主导航">
        <RouterLink class="brand" to="/" lang="en" aria-label="Personal Agent Hub"><span>Personal Agent&nbsp;</span>Hub</RouterLink>
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/apps">应用中心</RouterLink>
        <RouterLink to="/settings/ai">AI 模型设置</RouterLink>
        <div class="account">
          <strong :title="session.username">{{ session.username }}</strong>
          <span>{{ session.role === 'admin' ? '管理员' : '普通用户' }}</span>
          <button :disabled="busy" @click="logout">退出登录</button>
        </div>
      </nav>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
    </header>
    <main :key="session.sessionTag">
      <RouterView v-if="allowed" :key="$route.fullPath" />
      <section v-else class="detail">
        <h1>无权访问</h1>
        <p>此页面不可用，请从应用中心选择应用。</p>
        <RouterLink to="/apps">返回应用中心</RouterLink>
      </section>
    </main>
    <LocalUpdate v-if="can('updates')" :key="'updates-' + session.sessionTag" />
  </template>
</template>

<style scoped>
.account { display:flex; gap:.6rem; align-items:center; white-space:nowrap; font-size:.9rem; }
.account strong { min-width:0; max-width:min(25vw, 14rem); text-overflow:ellipsis; overflow:hidden; }
.account span { opacity:.8; }
.account button { background:transparent; min-height:40px; }
header p { margin:0; padding:.5rem 1rem; text-align:center; }
@media (max-width:740px) {
  nav { gap:0 1rem; padding-block:.35rem; }
  .brand { font-size:clamp(1rem,4.8vw,1.25rem); }
  .account { width:100%; }
  .account button { margin-left:auto; }
  .account strong { max-width:45vw; }
}
@media (max-width:480px) {
  .brand span { display:none; }
  nav { column-gap:.75rem; }
}
</style>
