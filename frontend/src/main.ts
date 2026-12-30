import { createApp, defineAsyncComponent, h } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Home from './Home.vue'
import Catalog from './Catalog.vue'
import { denied } from './session'
import './style.css'

const Poker = () => import('./modules/poker/Poker.vue')
const Bridge = defineAsyncComponent(() => import('./modules/bridge/Bridge.vue'))
const Japanese = defineAsyncComponent(() => import('./modules/japanese/Japanese.vue'))
const Spark = defineAsyncComponent(() => import('./modules/spark/Spark.vue'))
const Aero = defineAsyncComponent(() => import('./modules/aero/Aero.vue'))
const Dew = defineAsyncComponent(() => import('./modules/dew/Dew.vue'))
const Frostline = defineAsyncComponent(() => import('./modules/frostline/Frostline.vue'))
const Ebbwatch = defineAsyncComponent(() => import('./modules/ebbwatch/Ebbwatch.vue'))
const Prism = defineAsyncComponent(() => import('./modules/prism/Prism.vue'))
const Tidebound = defineAsyncComponent(() => import('./modules/tidebound/Tidebound.vue'))
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home, meta: { shared: true } },
    { path: '/settings/ai', component: () => import('./modules/ai/Settings.vue'), meta: { shared: true } },
    { path: '/apps', component: Catalog, meta: { shared: true } },
    { path: '/apps/news', component: () => import('./modules/bulletin/News.vue'), meta: { permission: 'news' } },
    { path: '/apps/atlas', component: () => import('./AtlasFrame.vue'), meta: { permission: 'atlas' } },
    { path: '/apps/spark', component: { render: () => h(Spark) }, meta: { permission: 'spark' } },
    { path: '/apps/aero', component: { render: () => h(Aero) }, meta: { permission: 'aero' } },
    { path: '/apps/dew', component: { render: () => h(Dew) }, meta: { permission: 'dew' } },
    { path: '/apps/frostline', component: { render: () => h(Frostline) }, meta: { permission: 'frostline' } },
    { path: '/apps/ebbwatch', component: { render: () => h(Ebbwatch) }, meta: { permission: 'ebbwatch' } },
    { path: '/apps/prism', component: { render: () => h(Prism) }, meta: { permission: 'prism' } },
    { path: '/apps/tidebound', component: { render: () => h(Tidebound) }, meta: { permission: 'tidebound' } },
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
