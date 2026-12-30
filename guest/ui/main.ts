import { createApp } from 'vue'
import { createRouter, createWebHashHistory, RouterView } from 'vue-router'
import './home.css'
import App from './App.vue'
import Spark from './modules/spark/Spark.vue'
import Aero from './modules/aero/Aero.vue'
import Dew from './modules/dew/Dew.vue'

import Frostline from './modules/frostline/Frostline.vue'
import Ebbwatch from './modules/ebbwatch/Ebbwatch.vue'
import Prism from './modules/prism/Prism.vue'
import Tidebound from './modules/tidebound/Tidebound.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: App, name: 'home', children: [
      { path: 'spark', component: Spark, name: 'spark' },
      { path: 'aero', component: Aero, name: 'aero' },
      { path: 'dew', component: Dew, name: 'dew' },
      { path: 'frostline', component: Frostline, name: 'frostline' },
      { path: 'ebbwatch', component: Ebbwatch, name: 'ebbwatch' },
      { path: 'prism', component: Prism, name: 'prism' },
      { path: 'tidebound', component: Tidebound, name: 'tidebound' },
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

createApp(RouterView).use(router).mount('#app')
