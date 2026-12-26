import { createApp, defineAsyncComponent, h } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Home from './Home.vue'
import Catalog from './Catalog.vue'
import { denied } from './session'
import './style.css'

const Poker = () => import('./modules/poker/Poker.vue')
const Kart = defineAsyncComponent(() => import('./modules/kart/Kart.vue'))
const Bridge = defineAsyncComponent(() => import('./modules/bridge/Bridge.vue'))
const Japanese = defineAsyncComponent(() => import('./modules/japanese/Japanese.vue'))
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home, meta: { shared: true } },
    { path: '/settings/ai', component: () => import('./modules/ai/Settings.vue'), meta: { shared: true } },
    { path: '/apps', component: Catalog, meta: { shared: true } },
    { path: '/apps/kart', component: { render: () => h(Kart) }, meta: { permission: 'kart' } },
    { path: '/apps/japanese', component: { render: () => h(Japanese) }, meta: { permission: 'japanese' } },
    { path: '/apps/bridge', component: { render: () => h(Bridge) }, meta: { permission: 'bridge' } },
    { path: '/apps/poker/rooms', component: () => import('./modules/poker/Rooms.vue'), meta: { permission: 'poker' } },
    { path: '/apps/poker/rooms/:key', component: Poker, meta: { permission: 'poker' },
      props: route => ({ roomId: String(route.params.key), watchOnly: route.query.watch === '1' }) },
    { path: '/apps/poker', component: Poker, meta: { permission: 'poker' } },
    { path: '/:pathMatch(.*)*', component: { render: () => null }, meta: { unavailable: true } }
  ]
})
router.afterEach(() => { denied.value = false })
createApp(App).use(router).mount('#app')
