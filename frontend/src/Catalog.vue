<script setup lang="ts">
import HubCover from './HubCover.vue'
import HubIcon from './HubIcon.vue'
import { applications } from './session'

const actions: Record<string, string> = {
  bridge: '进入桥牌', poker: '进入牌桌', japanese: '进入学习馆',
  spark: '进入荒野', aero: '进入机库', dew: '进入露庭',
  frostline: '前往雪场', ebbwatch: '翻开航海志', prism: '进入星炉', tidebound: '开始跑酷',
  news: '阅读新闻', atlas: '打开星图'
}
</script>
<template>
  <section class="catalog" aria-labelledby="catalog-title">
    <div class="eyebrow" lang="en">APPLICATIONS</div>
    <h1 id="catalog-title">应用中心</h1>
    <div class="shelf">
      <article v-for="app in applications" :key="app.id" :data-app="app.id">
        <HubCover :app="app.id" />
        <div class="summary">
          <div class="title">
            <h2>{{ app.name }}</h2>
            <span>{{ app.status }}</span>
          </div>
          <p>{{ app.description }}</p>
          <div class="launch">
            <RouterLink :to="app.route">{{ actions[app.id] }} <HubIcon name="arrow" /></RouterLink>
            <RouterLink v-if="app.id === 'poker'" class="legacy-link" to="/apps/poker">原五人桌</RouterLink>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
<style scoped>
.catalog h1 { font-size:clamp(2rem,4vw,3rem); letter-spacing:0; margin:.68rem 0 2.25rem; }
.shelf { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1.4rem; }
article { --tone:#185da7; --ink:#acdfff; display:flex; flex-direction:column; min-width:0; background:var(--hub-panel);
  border:1px solid var(--hub-border); box-shadow:var(--hub-shadow); border-radius:20px; overflow:hidden; padding:0; }
article[data-app=bridge] { --tone:#096762; --ink:#8ce5d9; --tint:#19535a; }
article[data-app=spark] { --tone:#0c6d5b; --ink:#9ee6c5; --tint:#275647; }
article[data-app=aero] { --tone:#264fb3; --ink:#b4dfff; --tint:#263b6f; }
article[data-app=news] { --tone:#156586; --ink:#a6edff; --tint:#174760; }
article[data-app=atlas] { --tone:#324bc4; --ink:#80efff; --tint:#152453; }
article[data-app=frostline] { --tone:#086584; --ink:#beeaff; --tint:#1c5572; }
article[data-app=ebbwatch] { --tone:#165d65; --ink:#a2eee1; --tint:#16494d; }
article[data-app=prism] { --tone:#873c26; --ink:#ffda95; --tint:#753724; }
article[data-app=tidebound] { --tone:#12646e; --ink:#b5f0e5; --tint:#154651; }
article[data-app=dew] { --tone:#44701b; --ink:#ddf3c4; --tint:#355a3c; }
article[data-app=japanese] { --tone:#6146a6; --ink:#d0c4ff; --tint:#494177; }
article:focus-within { border-color:var(--tone); }
.summary { display:flex; flex-direction:column; flex:1; padding:clamp(1rem,1.85vw,1.6rem); }
.title, .launch { display:flex; align-items:center; gap:.65rem; justify-content:space-between; flex-wrap:wrap; }
h2 { margin:0; font-size:1.3rem; line-height:1.45; text-wrap:balance; }
.title span { font-size:.8rem; padding:.17rem .56rem; border-radius:.48rem; background:color-mix(in srgb,var(--tone) 10%,white); color:var(--tone); }
p { font-size:.94rem; line-height:1.85; color:var(--hub-muted); flex:1; margin:1rem 0 1.5rem; }
.launch:has(a) { border-top:1px solid var(--hub-border); padding-top:.8rem; }
.launch a { min-height:44px; display:inline-flex; align-items:center; gap:.55rem; color:var(--tone); font-weight:600; text-decoration:none; }
.launch .legacy-link { font-size:.9rem; color:var(--hub-secondary); font-weight:400; }
.launch a:hover { text-decoration:underline; }
@media(max-width:960px) {
  .shelf { gap:1rem; grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr)); }
}
@media(max-width:600px) {
  .catalog h1 { margin-bottom:1.3rem; }
  .summary { padding:1.2rem 1.25rem .9rem; }
  p { margin:.65rem 0 1rem; }
  article > svg { height:clamp(130px,46vw,190px); }
  .launch:has(a) { padding-top:.4rem; }
}
</style>
