import { createApp } from 'vue'
import { createRouter, createWebHashHistory, RouterView } from 'vue-router'
import './home.css'
import App from './App.vue'
import Spark from './modules/spark/Spark.vue'
import Aero from './modules/aero/Aero.vue'
import Dew from './modules/dew/Dew.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: App, name: 'home', children: [
      { path: 'spark', component: Spark, name: 'spark' },
      { path: 'aero', component: Aero, name: 'aero' },
      { path: 'dew', component: Dew, name: 'dew' },
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

createApp(RouterView).use(router).mount('#app')
