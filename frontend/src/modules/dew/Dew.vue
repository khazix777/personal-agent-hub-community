<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SaveNotice from '../arcade/SaveNotice.vue'
import { useProfile } from '../arcade/runtime'
import { beasts, chapters, levels, plants } from './catalog'
import { banner } from './render'
import { boost, campaign, chapterSize, code, fresh, parse, prices, reward } from './progress'
import Icon from './Icon.vue'
import Panel from './Panel.vue'
import Portrait from './Portrait.vue'
import Garden from './Garden.vue'
import './dew.css'

const { profile, ready, saving, notice, check } = useProfile('dew', fresh, parse)
const sheet = ref<'deck' | 'book' | 'upgrade' | null>(null)
const playing = ref(false)
const index = ref(0)
const level = computed(() => levels[index.value])
const chapter = computed(() => level.value.chapter)
const icons = ['sun', 'night', 'tide', 'storm', 'snow']
const stages = computed(() => levels.map((_,i)=>i).filter(i=>levels[i].chapter===chapter.value && i<campaign))
const cover = ref<HTMLCanvasElement>()
const kind = ref<'plant'|'beast'>('plant')
const bookId = ref(0)
const available = computed(() => plants.filter(p=>p.unlock<=profile.value.cleared))
const price = computed(() => prices[profile.value.rank])
const deck = ref<number[]>([])
const auto = ref(true)
const tooltip = ref('')
const outcome = ref({ amber:0, newSeed:-1 })
const stats = computed(() => profile.value.stars.slice(0,campaign).reduce((a,b)=>a+b,0))

watch(ready, loaded => {
  if (playing.value) return
  if (loaded) index.value = Math.min(profile.value.cleared, campaign-1)
  else { playing.value = false; sheet.value = null }
})
watch([cover,chapter], ([canvas,n]) => {
  if (canvas) banner(canvas,n)
}, {flush:'post'})

function selectChapter(i:number) {
  index.value = i===chapters.length ? campaign
    : Math.max(i*chapterSize,Math.min(profile.value.cleared,(i+1)*chapterSize-1))
}
function upgrade() {
  const p = profile.value
  if (!price.value || price.value>p.amber) return
  p.amber -= price.value
  p.rank++
}
function inspect(type:'plant'|'beast', id:number) {
  kind.value = type
  bookId.value = id
}
function recommend() {
  auto.value = true
  deck.value = [...level.value.recommended]
  tooltip.value = ''
}
function prepare(i:number) {
  if (!levels[i] || i > profile.value.cleared) return
  playing.value = false
  index.value = i
  recommend()
  if (profile.value.deck.length) {
    deck.value = [...profile.value.deck]
    auto.value = false
  }
  sheet.value = 'deck'
}
function toggle(id:number) {
  tooltip.value = plants[id].desc
  if (deck.value.includes(id)) deck.value = deck.value.filter(n=>n!==id)
  else if (deck.value.length < 6) deck.value.push(id)
  else { tooltip.value = '已选满 6 种，先点选中的种子腾出位置。'; return }
  auto.value = false
}
const canStart = computed(() => deck.value.some(i=>plants[i].damage>0))
function start() {
  if (!canStart.value) return
  const saved = auto.value ? [] : [...deck.value]
  if (profile.value.deck.join() !== saved.join()) profile.value.deck = saved
  outcome.value = { amber:0, newSeed:-1 }
  sheet.value = null
  playing.value = true
}
function back(won:boolean) {
  if (won && index.value<campaign-1) index.value++
  playing.value = false
}
</script>
<template>
  <section class="dew" aria-label="露庭守望">
    <SaveNotice v-if="!ready && !playing" :status="notice" @check="check"/>
    <Garden v-else-if="playing" :index="index" :deck="deck" :rank="profile.rank"
      :outcome="outcome" :locked="!ready" :saving="saving" v-model:sound="profile.sound"
      @win="hearts => outcome = reward(profile,index,hearts)" @back="back" @prepare="prepare">
      <SaveNotice :status="notice" @check="check"/>
    </Garden>
    <template v-else>
      <header class="top line">
        <h1><Icon name="seed"/>露庭守望</h1>
        <div class="actions">
          <button aria-label="升级温室" class="coin" @click="sheet='upgrade'">
            <Icon name="amber"/>{{ profile.amber }}<b>＋</b>
          </button>
          <button @click="sheet='book'"><Icon name="book"/>图鉴</button>
          <button aria-label="音效" class="round" :aria-pressed="profile.sound" @click="profile.sound=!profile.sound">
            <Icon :name="profile.sound?'sound':'mute'"/>
          </button>
        </div>
      </header>

      <div class="journey">
        <div class="vista">
          <canvas ref="cover" aria-hidden="true" width="1800" height="600"/>
          <div class="caption">
            <div class="kicker"><Icon :name="index===campaign?'cup':icons[chapter]"/>
              {{ index===campaign ? '特别挑战' : '第 '+(chapter+1)+' 章' }}</div>
            <h2>{{ index===campaign ? level.name : chapters[chapter].name }}</h2>
            <p>{{ index===campaign ? level.desc : chapters[chapter].desc }}</p>
            <button class="primary" aria-label="出战准备" :disabled="index>profile.cleared" @click="prepare(index)">
              <template v-if="index<=profile.cleared">出战准备 <span>{{ code(index) }}</span><Icon name="arrow"/></template>
              <template v-else><Icon name="lock"/>通关 {{ code(index-1) }} 后开放</template>
            </button>
          </div>
        </div>
        <div class="tabs">
          <button v-for="(item,i) in chapters" :key="item.name" :aria-pressed="chapter===i && index!==campaign"
            @click="selectChapter(i)">
            <Icon :name="icons[i]"/><span>{{ item.name }}</span>
          </button>
          <button :aria-pressed="index===campaign" @click="selectChapter(chapters.length)"><Icon name="cup"/><span>极限挑战</span></button>
        </div>
      </div>
      <div class="line heading">
        <h2>{{ index===campaign?'挑战记录':'关卡选择' }}</h2>
        <span>{{ profile.cleared }} / {{ campaign }} 关　<b>★</b> {{ stats }} / {{ campaign*3 }}</span>
      </div>
      <div class="levels">
        <button v-for="i in index===campaign?[campaign]:stages" :key="i" :aria-pressed="i===index"
          :class="{locked:i>profile.cleared}" @click="index=i">
          <div class="line"><b>{{ code(i) }}</b>
            <Icon v-if="i>profile.cleared" name="lock"/>
            <span v-else-if="profile.stars[i]" class="stars">{{ '★'.repeat(profile.stars[i]) }}</span>
            <small v-else>待挑战</small>
          </div>
          <div class="row">
            <Portrait kind="beast" :id="levels[i].boss ?? levels[i].foes.at(-1) ?? 0"/>
            <strong>{{ levels[i].name }}</strong>
          </div>
        </button>
      </div>
      <div class="brief">
        <span>{{ level.waves.length }} 波</span>{{ level.desc }}
      </div>

      <Panel v-if="sheet==='upgrade'" title="露水温室" closable class="upgrade" @close="sheet=null">
        <Portrait kind="plant" :id="0"/>
        <h3>温室等级 {{ profile.rank }} / {{ prices.length }}</h3>
        <p>每级为所有关卡增加 {{ boost }} 点初始露水。当前加成 +{{ profile.rank*boost }}。</p>
        <p>普通关首胜可得 35 琥珀，首领关 60。再次获胜可得 10。</p>
        <button class="primary" :disabled="!price || profile.amber<price" @click="upgrade">
          <template v-if="price">升级温室 <Icon name="amber"/>{{ profile.amber }} / {{ price }}</template>
          <template v-else>温室已满级</template>
        </button>
      </Panel>

      <Panel v-if="sheet==='book'" title="花园图鉴" closable class="book" @close="sheet=null">
        <div class="switch">
          <button :aria-pressed="kind==='plant'" @click="inspect('plant',0)">植物 {{ available.length }} / {{ plants.length }}</button>
          <button :aria-pressed="kind==='beast'" @click="inspect('beast',0)">变异兽 {{ beasts.length }}</button>
        </div>
        <div class="entry">
          <Portrait :kind="kind" :id="bookId"/>
          <div v-if="kind==='plant'">
            <h3>{{ plants[bookId].name }} · {{ plants[bookId].role }}</h3>
            <small v-if="plants[bookId].unlock>profile.cleared">通关 {{ code(plants[bookId].unlock-1) }} 后解锁</small>
            <p>{{ plants[bookId].desc }}</p>
            <small>露水 {{ plants[bookId].cost }}　冷却 {{ plants[bookId].cd }} 秒　生命 {{ plants[bookId].hp }}</small>
          </div>
          <div v-else>
            <h3>{{ beasts[bookId].name }}</h3>
            <p>{{ beasts[bookId].desc }}</p>
            <small>基础生命 {{ beasts[bookId].hp }}　护甲 {{ beasts[bookId].armor }}　攻击 {{ beasts[bookId].damage }}</small>
          </div>
        </div>
        <div class="collection">
          <button v-for="(item,i) in kind==='plant'?plants:beasts" :key="i" :aria-pressed="bookId===i"
              @click="inspect(kind,i)">
            <Portrait :kind="kind" :id="i"/>
            <span>{{ item.name }}</span>
            <Icon v-if="kind==='plant' && plants[i].unlock>profile.cleared" name="lock"/>
          </button>
        </div>
      </Panel>

      <Panel v-if="sheet==='deck'" :title="code(index)+'　'+level.name" closable class="choose" @close="sheet=null">
        <div class="opponents">
          <div>
            <strong>{{ level.waves.length }} 波 · 末波 {{ level.waves.at(-1)!.spawns.length }} 只 · 初始露水 {{ level.energy+boost*profile.rank }}</strong>
            <p>{{ level.desc }}</p>
          </div>
          <div class="row">
            <button v-for="id in level.foes" :key="id" :aria-label="beasts[id].name"
              @click="tooltip=beasts[id].name+' · '+beasts[id].desc" :title="beasts[id].desc">
              <Portrait kind="beast" :id="id"/>
            </button>
          </div>
        </div>
        <div class="line">
          <h3>选择种子　{{ deck.length }} / 6</h3>
          <button @click="recommend" :aria-pressed="auto">推荐卡组</button>
        </div>
        <div class="collection">
          <button v-for="(p,i) in available" :key="p.name" :aria-label="p.name"
            :aria-pressed="deck.includes(i)" :title="p.desc" @click="toggle(i)">
            <b v-if="deck.includes(i)">{{ deck.indexOf(i)+1 }}</b>
            <Portrait kind="plant" :id="i"/>
            <strong>{{ p.name }}</strong>
            <small>{{ p.role }} · {{ p.cost }}</small>
          </button>
        </div>
        <p class="hint" role="status">{{ !canStart ? '至少选择一种能主动攻击的植物。' :
          tooltip || (index===0?'点种子，再点田格。种下后要重新选种，没种成可以直接重试。':chapters[chapter].desc) }}</p>
        <div class="line confirm">
          <small>{{ auto?'自动适配每关':'记住本次选择' }}</small>
          <button class="primary" :disabled="!canStart" @click="start">开始守望 <Icon name="arrow"/></button>
        </div>
      </Panel>
    </template>
  </section>
</template>
