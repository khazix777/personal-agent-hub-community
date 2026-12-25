<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Login from './Login.vue'
import HubIcon from './HubIcon.vue'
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
    <header class="hub-header">
      <nav aria-label="主导航">
        <RouterLink class="brand" to="/" lang="en" aria-label="Personal Agent Hub">
          <HubIcon /> <span>Agent Hub</span>
        </RouterLink>
        <div class="destinations">
          <RouterLink to="/"><HubIcon name="home" />首页</RouterLink>
          <RouterLink to="/apps"><HubIcon name="apps" />应用中心</RouterLink>
          <RouterLink to="/settings/ai"><HubIcon name="ai" />AI 模型设置</RouterLink>
        </div>
        <div class="account">
          <div class="avatar" aria-hidden="true">{{ Array.from(session.username)[0] }}</div>
          <div class="identity">
            <strong :title="session.username">{{ session.username }}</strong>
            <span>{{ session.role === 'admin' ? '管理员' : '普通用户' }}</span>
          </div>
          <button :disabled="busy" @click="logout" aria-label="退出登录" title="退出登录"><HubIcon name="logout" /></button>
        </div>
      </nav>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
    </header>
    <main :key="session.sessionTag" :class="{ workspace: route.path === '/' || route.path === '/apps' || route.path === '/settings/ai' }">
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
header.hub-header { background:#f4f9fff5; border-bottom:1px solid var(--hub-border); }
nav { max-width:1296px; margin:auto; display:flex; gap:clamp(1.6rem,5vw,5rem); align-items:center; padding:.85rem clamp(1.1rem,4vw,3rem); }
.hub-header a { display:inline-flex; align-items:center; gap:.55rem; text-decoration:none; min-height:44px; color:var(--hub-muted); }
.hub-header a.brand { font-size:1.25rem; font-weight:680; color:var(--hub-text); letter-spacing:-.03em; white-space:nowrap; }
.brand .hub-icon { height:2.2rem; width:2.2rem; }
.destinations { display:flex; gap:.4rem; }
.destinations a { border-radius:10px; padding:.45rem 1rem; font-size:.925rem; }
.destinations a.router-link-exact-active { color:#134f9c; background:#d5eaff; }
.destinations a:hover, .account button:hover { color:var(--hub-text); background:#e0eeff; }
.account { display:flex; align-items:center; gap:.68rem; min-width:0; margin-left:auto; }
.avatar { display:grid; place-items:center; width:2.12rem; height:2.12rem; flex:none; color:#254679;
  border:1px solid #aac3e6; border-radius:50%; background:linear-gradient(120deg,#bfe8ff,#d8d8ff); font-weight:600; }
.identity { display:grid; min-width:0; line-height:1.45; }
.identity strong { max-width:min(15vw,13rem); text-overflow:ellipsis; overflow:hidden; white-space:nowrap; font-size:.9rem; }
.identity span { font-size:.75rem; color:var(--hub-muted); }
.account button { display:grid; place-items:center; color:var(--hub-muted); background:none; border:none; min-height:44px; min-width:44px; padding:0; }
header p { margin:0; padding:.5rem 1rem; text-align:center; }
@media (max-width:920px) {
  nav { gap:1.25rem; }
  .destinations a { padding:.4rem .68rem; }
}
@media (max-width:780px) {
  nav { gap:.4rem; padding:.45rem 1rem .5rem; flex-wrap:wrap; }
  .destinations { order:1; width:100%; justify-content:space-between; gap:.15rem; }
  .destinations a { font-size:.875rem; gap:.35rem; padding:.4rem .55rem; }
  .account { gap:.45rem; }
  .identity strong { max-width:24vw; }
  .account button { margin-right:-.5rem; }
  .hub-header a.brand { font-size:1.125rem; gap:.3rem; }
  .brand .hub-icon { height:2rem; width:2rem; }
}
@media (max-width:370px) {
  .avatar, .destinations .hub-icon { display:none; }
}
</style>
