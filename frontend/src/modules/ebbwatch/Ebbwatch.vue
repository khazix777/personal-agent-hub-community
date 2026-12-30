<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useProfile } from '../arcade/runtime'
import SaveNotice from '../arcade/SaveNotice.vue'
import Crest from './art/crest.vue'
import Lin from './art/lin.vue'
import Yan from './art/yan.vue'
import Su from './art/su.vue'
import BattleView from './BattleView.vue'
import FigureStudy from './FigureStudy.vue'
import { chronicle } from './chronicle'
import { abilities, classes, gear, heroes, names, traits, trees } from './company'
import { cleared, fresh, legalTree, parse, points } from './progress'
import { paintScene } from './scenery'
import { charts } from './terrain'
import './ebbwatch.css'

const {profile,ready,saving,notice,check} = useProfile('ebbwatch',fresh,parse)
const portraits = [Lin,Yan,Su]
const chosen = ref(0), recruit = ref(0)
const panel = ref<'chart'|'kit'|'story'>('chart')
const canvas = ref<HTMLCanvasElement>()
const root = ref<HTMLElement>()
const stage = computed(() => chronicle[chosen.value])
const tally = computed(() => cleared(profile.value))
const mask = computed(() => profile.value.talents[recruit.value])
const used = computed(() => [1,2,4,8].filter(n => mask.value & n).length)
function focusGame() {
  nextTick(() => {
    root.value?.focus({preventScroll:true})
    root.value?.scrollIntoView({block:'start'})
  })
}
watch(ready,ok => { if (ok) chosen.value = Math.min(tally.value,5) })
watch([canvas,chosen],([surface]) => {
  if (surface) paintScene(surface.getContext('2d')!,charts[chosen.value],chosen.value)
},{flush:'post'})
function open(tab:typeof panel.value) { panel.value=tab; focusGame() }
function start() {
  profile.value.orders=[]
  profile.value.chapter=chosen.value
  panel.value='chart'
  focusGame()
}
function dock() {
  profile.value.chapter=-1
  profile.value.orders=[]
  chosen.value=Math.min(tally.value,5)
  open('chart')
}
</script>

<template>
  <section class="ebb" ref="root" tabindex="-1" aria-label="潮碑守夜">
    <header class="ew-top">
      <div class="ew-mark"><Crest aria-hidden="true"/><div><h1>潮碑守夜</h1><small>EBBWATCH</small></div></div>
      <div class="ew-tools">
        <span v-if="ready" role="status" class="ew-saved">{{ saving ? '正在保存…' : '自动存档' }}</span>
        <button v-if="ready" :aria-pressed="profile.reduced" @click="profile.reduced=!profile.reduced">简化动态</button>
      </div>
    </header>
    <SaveNotice v-if="!ready" :status="notice" @check="check"/>
    <BattleView v-else-if="profile.chapter>=0" :profile="profile" :key="profile.chapter"
      @dock="dock" />
    <template v-else-if="panel==='chart'">
      <div class="ew-intro">
        <div class="ew-copy">
          <small>THE DROWNED BELLS &nbsp; ◆ &nbsp; 01 — 06</small>
          <h2>潮退之后，<br>钟为谁鸣？</h2>
          <p>旧港沉没二十年，海底却传来了报潮钟。<br>带三名守灯人回到潮碑下，寻回失踪者的姓名。</p>
          <div class="ew-row">
            <button class="ew-gold" @click="open('story')">{{ profile.medals[chosen] ? '重访' : '启程' }} · {{ stage.title }}</button>
            <button @click="open('kit')">整备队伍</button>
          </div>
        </div>
        <div class="ew-cast" aria-hidden="true">
          <div class="ew-sun"></div><Su/><Yan/><Lin/>
        </div>
      </div>
      <div class="ew-pages">
        <div class="ew-row ew-between"><h3>航海志</h3><span>已通关 {{ tally }} / 6 &nbsp; · &nbsp; 钟印 {{ profile.medals.filter(x=>x===2).length }} / 6</span></div>
        <div class="ew-levels">
          <button v-for="(entry,i) in chronicle" :key="entry.title" :disabled="i>tally" :aria-pressed="i===chosen" @click="chosen=i">
            <small>0{{ i+1 }} &nbsp; {{ i>tally ? '未至' : ['','◇','◆'][profile.medals[i]] }}</small>
            {{ entry.title }}
          </button>
        </div>
        <div class="ew-brief"><strong>{{ stage.goal }}</strong>　支线 · {{ stage.bonus }}　／　限 {{ stage.turnLimit }} 轮</div>
      </div>
    </template>
    <div v-else-if="panel==='story'" class="ew-story">
      <div class="ew-row ew-between"><button @click="open('chart')">‹ 航海志</button><small>CHAPTER &nbsp; 0{{ chosen+1 }}</small></div>
      <div class="ew-spread">
        <div>
          <h2>{{ stage.title }}</h2>
          <div v-for="(line,i) in stage.opening" :key="line" class="ew-dialogue">
            <component :is="portraits[i]" aria-hidden="true"/>
            <div><strong>{{ names[heroes[i]] }}</strong><p>{{ line }}</p></div>
          </div>
          <p v-if="profile.medals[chosen]" class="ew-memory">寻回的残页 · {{ stage.found }}</p>
        </div>
        <div>
          <canvas width="1200" height="760" ref="canvas" :aria-label="stage.title+'地形图'"/>
          <h3>{{ stage.goal }} · {{ stage.turnLimit }} 轮</h3>
          <p>支线　{{ stage.bonus }}</p>
          <p>{{ stage.tactic }}</p>
          <button class="ew-gold" @click="start">进入战场 &nbsp; ›</button>
        </div>
      </div>
    </div>
    <div v-else class="ew-story">
      <div class="ew-row ew-between"><button @click="open('chart')">‹ 航海志</button><small>COMPANY &nbsp; / &nbsp; 03</small></div>
      <div class="ew-spread ew-kit">
        <div>
          <div class="ew-row">
            <button v-for="(hero,i) in heroes" :key="hero" :aria-pressed="i===recruit" @click="recruit=i">{{ names[hero] }}</button>
          </div>
          <FigureStudy :role="heroes[recruit]" :reduced="profile.reduced"/>
          <h3>{{ classes[recruit] }} · {{ abilities[recruit] }}</h3><p>{{ traits[heroes[recruit]] }}。</p>
        </div>
        <div>
          <h3>随身装备</h3>
          <div class="ew-loadout">
            <button v-for="([item,stats],i) in gear" :key="item" :aria-pressed="profile.gear[recruit]===i"
              @click="profile.gear[recruit]=i">{{ item }}<span>{{ stats }}</span></button>
          </div>
          <h3>技艺树　{{ points(profile)-used }} 点可用</h3>
          <p>通关和完成支线各得一枚勋记，累计 1 / 3 / 5 枚各为每人增加一点。先点同列上阶，随时可退点。</p>
          <div class="ew-tree">
            <button v-for="([name,stats],i) in trees[recruit]" :key="name" :aria-pressed="!!(mask & (1<<i))"
              :disabled="!legalTree(profile,mask ^ (1<<i))" @click="profile.talents[recruit]=mask ^ (1<<i)">
              {{ mask & (1<<i) ? '◆' : '◇' }} {{ name }}<span>{{ stats }}</span></button>
          </div>
          <div class="ew-row">
            <button :disabled="!mask" @click="profile.talents[recruit]=0">重置本职</button>
            <button class="ew-gold" @click="open('story')">前往{{ stage.title }} ›</button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
