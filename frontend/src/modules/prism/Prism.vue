<script setup lang="ts">
import { useRouter, useRoute } from 'vue-router'
import { defineAsyncComponent, computed, onMounted, onUnmounted, ref, shallowRef, watch, nextTick } from 'vue'
import SaveNotice from '../arcade/SaveNotice.vue'
import { useProfile } from '../arcade/runtime'
import { SoundBank } from '../arcade/sound'
import Duel from './Duel.vue'
import Workshop from './Workshop.vue'
import { type Battle, roster, SKILLS } from './battle'
import { counter, elements, names, perk, roles, roman, special, titles, combo } from './guide'
import { fresh, parse, RECIPES, settle } from './progress'
import { sheets } from './render'
import { Atlas, lineup } from './atlas'
import portraits from './portraits.webp'
import { hues } from './relics'
import Relic from './Relic.vue'
import crest from './crest.svg'
import './prism.css'

const router=useRouter()
const route=useRoute()
const arcade=computed(()=>route.hash!=='#forge')
const Crosswind=defineAsyncComponent(()=>import('./wind/Crosswind.vue'))
const {profile:p, saving, notice, ready, check}=useProfile('prism',fresh,parse)
const images=shallowRef<HTMLImageElement[]>([])
const imageError=ref(false)
const loading=ref(false)
const atlas=new Atlas(async kind=>{
  const image=new Image()
  image.decoding='async'
  image.src=sheets[kind]
  await image.decode()
  return image
})
let generation=0
const sound=new SoundBank()
const view=ref<'lobby'|'forge'|'guide'|'duel'|'result'>('lobby')
const fight=ref(0)
const lesson=ref(false)
const stage=ref(1)
const mode=computed(()=>Number(p.value.squad))
const maxStage=computed(()=>Math.min(999,p.value.cleared[mode.value]+1))
const cycle=computed(()=>Math.floor((stage.value-1)/9))
const opponents=computed(()=>roster(stage.value,p.value.squad))
const level=computed(()=>p.value.ranks[p.value.gear]||0)
const summary=shallowRef<{b:Battle,loot:ReturnType<typeof settle>}>()
const focusArea=ref<HTMLElement>()
const current=computed(()=>p.value.kind)
const reducedSystem=window.matchMedia('(prefers-reduced-motion: reduce)')
const reduce=ref(reducedSystem.matches)
const labels=['焰核','冰核','雷核']
const tactics=['近身吸血','精防反震','闪避急速','联动爆发','减速护盾','蓄能追击']
const closeup=ref(false)
const face=(n:number)=>({backgroundPosition:n*25+'% 0'})
const glyph=(n:number)=>({backgroundImage:'url('+portraits+')',backgroundPosition:n*50+'% 0'})
const pad=(n:number)=>String(n).padStart(2,'0')
function jump(n:number) {stage.value=Math.max(1,Math.min(n,maxStage.value))}
watch([ready,mode],([ok])=>{if(ok && view.value==='lobby') jump(maxStage.value)})
watch(view,async()=>{
  await nextTick()
  focusArea.value?.scrollTo({top:0})
  if(view.value!=='duel') focusArea.value?.querySelector<HTMLElement>('[data-focus]')?.focus({preventScroll:true})
})
function choose(i:number) {
  if(i===p.value.partner) p.value.partner=p.value.kind
  p.value.kind=i
}
async function start(training=false,target=stage.value) {
  if(!ready.value || loading.value) return
  const kinds=lineup(training?1:target,p.value.kind,p.value.partner,p.value.squad)
  if(!kinds.every(kind=>images.value[kind])){
    if(!await prepare(kinds)) return
  }
  stage.value=target
  lesson.value=training
  if(p.value.sound){sound.unlock();sound.play('power')}
  view.value='duel'
  fight.value++
}
function finished(b:Battle){
  if(lesson.value||view.value!=='duel') return
  summary.value={b,loot:settle(p.value,b.stage,b.result==='win')}
  view.value='result'
}
function lobby(){
  generation++
  loading.value=false
  if(view.value==='result') jump(maxStage.value)
  view.value='lobby'
}
function next(){
  void start(false,Math.min(stage.value+1,maxStage.value))
}
function toggleSound(){
  p.value.sound=!p.value.sound
  if(p.value.sound){sound.unlock();sound.play('loot')}
  else sound.close()
}
function forgeSound(){
  if(p.value.sound){sound.unlock();sound.play('power')}
}
async function prepare(kinds:number[]){
  const token=++generation
  imageError.value=false
  loading.value=true
  try {
    const result=await atlas.prepare(kinds)
    if(token!==generation)return false
    images.value=result
    return true
  } catch {
    if(token===generation){
      imageError.value=true
      if(view.value==='duel' || view.value==='result')lobby()
    }
    return false
  } finally {
    if(token===generation)loading.value=false
  }
}
function load(){
  if(!arcade.value && ready.value)void prepare(lineup(stage.value,p.value.kind,p.value.partner,p.value.squad))
}
watch([ready,arcade,current,mode,stage,()=>p.value.partner,view],()=>{
  if(view.value==='lobby')load()
}, {immediate:true})
function back(e:KeyboardEvent){
  if(e.code==='Escape' && ['forge','guide'].includes(view.value)) lobby()
}
function reducedChange(){reduce.value=reducedSystem.matches}
onMounted(()=>{
  window.addEventListener('keydown',back)
  reducedSystem.addEventListener('change',reducedChange)
})
onUnmounted(()=>{
  generation++
  window.removeEventListener('keydown',back)
  reducedSystem.removeEventListener('change',reducedChange)
  sound.close()
})
</script>

<template>
  <Crosswind v-if="ready && arcade" :reduced="reduce||p.reduced" :audio="p.sound"
    @legacy="router.replace({hash:'#forge'})" />
  <section v-else ref="focusArea" class="prism" :class="{reduced:reduce||p.reduced,engaged:view==='duel'}" aria-label="星炉对决">
    <div v-if="!ready" class="pf-notice"><SaveNotice :status="notice" @check="check"/><RouterLink to="/">返回首页</RouterLink></div>
    <Duel v-else-if="view==='duel'" :key="fight" :p="p" :stage="stage" :lesson="lesson"
      :images="images" :reduce="reduce||p.reduced" @leave="lobby" @restart="start(lesson)" @trained="start()" @finish="finished"/>
    <div v-else class="pf-shell">
      <header class="pf-top pf-row">
        <div class="pf-brand"><img :src="crest" alt=""><div><h1>星炉对决</h1><small>PRISM FOUNDRY</small></div></div>
        <button v-if="view==='lobby'" :disabled="saving" @click="router.replace({hash:''})">街机格斗</button>
        <span class="save-state" role="status">{{ saving?'保存中…':'自动存档' }}</span>
        <button :aria-pressed="p.sound" @click="toggleSound">音效{{ p.sound?'开':'关' }}</button>
        <button :aria-pressed="p.reduced||reduce" :disabled="reduce" @click="p.reduced=!p.reduced">减少动态</button>
        <RouterLink to="/">返回首页</RouterLink>
      </header>

      <div v-if="view==='lobby'" class="hangar">
        <div class="lineup">
          <div class="hero-art">
            <div class="pf-sigil"></div>
            <div :key="current+'-'+closeup" :class="closeup?'pf-close face':'portrait'"
              :style="closeup?face(current):glyph(current)"></div>
            <button class="pf-zoom" :aria-pressed="closeup" @click="closeup=!closeup">{{ closeup?'查看全身':'面部特写' }}</button>
            <div class="pf-intro">
              <small>VANGUARD　/　0{{ current+1 }}</small>
              <h2>{{ names[current] }}</h2>
              <span :style="{color:hues[current]}">{{ elements[current] }}相　·　{{ roles[current] }}</span>
            </div>
            <div class="pf-scroll">
              <b>{{ SKILLS[current] }}</b>
              <span>{{ special[current] }}</span>
            </div>
          </div>
          <div class="pf-heroes">
            <button v-for="(role,i) in roles" :key="i" :aria-pressed="current===i" @click="choose(i)">
              <i class="face" :style="face(i)" aria-hidden="true"></i>
              <span><b>{{ names[i] }}</b><small>{{ role }} · {{ elements[i] }}</small></span>
            </button>
          </div>
          <div class="pf-row pf-record">
            <span>胜场 <b>{{ p.wins }}</b></span><span>连胜 <b>{{ p.streak }}</b></span><span>最高连胜 <b>{{ p.best }}</b></span>
            <button data-focus @click="view='guide'">操作指南</button>
          </div>
        </div>

        <div class="pf-loadout">
          <div class="pf-modes">
            <button :aria-pressed="!p.squad" @click="p.squad=false">1v1　决斗</button>
            <button :aria-pressed="p.squad" @click="p.squad=true">2v2　接力</button>
          </div>
          <div class="pf-row partners" v-if="p.squad">
            <span>后备伙伴</span>
            <template v-for="(_,i) in roles" :key="i">
              <button v-if="i!==current" :aria-pressed="i===p.partner" @click="p.partner=i">{{ names[i] }}</button>
            </template>
          </div>
          <div class="pf-row pf-label"><b>符核</b><span>{{ combo(current,p.core) }}</span></div>
          <div class="pf-cores">
            <button v-for="(name,i) in labels" :key="i" :style="{'--gem':hues[i]}" :aria-pressed="i===p.core" @click="p.core=i">
              <i></i>{{ name }}
            </button>
          </div>
          <button class="gear-slot pf-row" @click="view='forge'">
            <Relic v-if="level" :gear="p.gear"/><span v-else class="pf-plus">＋</span>
            <span><b>{{ level?RECIPES[p.gear].name+' '+roman[level]:'合成首件星器' }}</b>
              <small>{{ level?tactics[p.gear]+' · 生命与伤害 +'+(level*7)+'%':'从六种配方中选择 · 星尘 '+p.dust }}</small></span>
            <strong>熔炉 ›</strong>
          </button>
          <div class="pf-row pf-label"><b>蚀日天阙</b><span>第 {{ cycle+1 }} 轮　·　{{ p.cleared[mode] }} 关已过</span></div>
          <div class="pf-path">
            <button v-for="n in 9" :key="n" :aria-label="'选择第 '+(cycle*9+n)+' 关'" :aria-pressed="stage===cycle*9+n"
              :class="{boss:n%3===0}" :disabled="cycle*9+n>maxStage" @click="jump(cycle*9+n)">{{ n }}</button>
          </div>
          <div class="pf-row encounter">
            <button v-if="cycle>0" @click="jump(cycle*9)" aria-label="上一轮">‹</button>
            <b>{{ titles[(stage-1)%9] }}　/　{{ opponents.map(i=>names[i]).join(' + ') }}</b>
            <button v-if="cycle*9+9<maxStage" @click="jump(cycle*9+10)" aria-label="下一轮">›</button>
          </div>
          <p>{{ counter[opponents[0]] }}</p>
          <div v-if="imageError" class="pf-row" role="alert">角色资源加载失败<button @click="load">重新加载</button></div>
          <div v-else class="pf-row pf-start">
            <button :disabled="loading || !images.length" @click="start(true)">演武教学</button>
            <button class="pf-gold" :disabled="loading || !images.length" @click="start()">{{ !loading && images.length?'挑战第 '+pad(stage)+' 关　›':'加载武装…' }}</button>
          </div>
        </div>
      </div>

      <Workshop v-else-if="view==='forge'" data-focus tabindex="-1" :p="p" @close="lobby" @forged="forgeSound"/>
      <section v-else-if="view==='guide'" class="pf-modal manual" data-focus tabindex="-1">
        <small>FIELD MANUAL　/　对决入门</small>
        <h2>先看预警，再出手</h2>
        <p><b>A / D　移动</b>　蓝线表示普攻射程，变绿后按住 J 连击。也可以直接按住屏幕下方的指令。</p>
        <p><b>K　职业技</b>　破防重击，赤翎突进、潮卫震退、弧弦远射。<b>L　符核</b>　用选定元素远攻。两者在射程内才会释放。</p>
        <p><b>I　格挡</b>　抵挡普攻和符核，刚举盾时精准格挡会反震。金色架势条耗尽会眩晕。对手会针对你的防御习惯调整出招。</p>
        <p><b>空格　闪避</b>　配合方向键可向前冲刺，默认后撤。遇到破防预警时，等倒计时接近零再闪避。</p>
        <p><b>U　换人</b>　接力模式中，伙伴继承星器与符核，倒地后自动换人。P 或 Esc 暂停。90 秒后按队伍剩余生命比例决胜，平局判负。</p>
        <h3>五秒内衔接元素</h3>
        <p>焰冰熔裂追加爆发伤害，焰雷过载持续灼烧，冰雷冻结短暂眩晕。同元素可以共鸣增伤。格挡能阻止符核挂印。</p>
        <p v-if="level">{{ RECIPES[p.gear].name }} · {{ perk(p.gear,level) }}</p>
        <p>第五关起，连续抢攻容易被反震。停顿或穿插格挡可以打乱对方的判断。每三关迎战一位半血蚀变的神王，九关后进入难度更高的下一轮。装配和战果自动保存，中途离开会从本场开头重试。</p>
        <div class="pf-row"><button @click="lobby">返回备战</button><button class="pf-gold" :disabled="loading || !images.length" @click="start(true)">进入演武教学</button></div>
      </section>

      <section v-else-if="summary" class="pf-modal compact outcome" data-focus tabindex="-1" aria-live="polite">
        <small>ROUND　{{ pad(stage) }}　/　{{ summary.b.time.toFixed(1) }} 秒</small>
        <h2>{{ summary.b.result==='win'?(stage%9?'挑战成功':'天阙通关'):'挑战失利' }}</h2>
        <p>{{ summary.b.result==='win'?(summary.loot.first?'首通奖励':'重赛奖励'):counter[opponents[0]] }}</p>
        <div class="pf-row pf-loot">
          <b>星尘 +{{ summary.loot.dust }}</b>
          <template v-for="(n,i) in summary.loot.shards" :key="i"><strong v-if="n" :style="{color:hues[i]}">{{ elements[i] }} +{{ n }}</strong></template>
        </div>
        <div class="pf-statistics">
          <span v-for="(n,i) in [summary.b.stats.damage,summary.b.stats.taken,summary.b.stats.combos,summary.b.stats.parries,summary.b.stats.dodges,summary.b.stats.swaps]" :key="i">
            {{ ['造成伤害','承受伤害','元素联动','精准格挡','成功闪避','换人'][i] }}<b>{{ Math.round(n) }}</b>
          </span>
        </div>
        <div class="pf-row">
          <button @click="lobby">返回备战</button>
          <button :disabled="loading" @click="start()">重新挑战</button>
          <button v-if="summary.b.result==='win' && stage<999" class="pf-gold" :disabled="loading" @click="next">{{ loading?'加载武装…':stage%9?'下一关':'下一轮' }}　›</button>
        </div>
      </section>
    </div>
  </section>
</template>
