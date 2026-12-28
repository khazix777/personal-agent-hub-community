<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { useArcade, useProfile } from '../arcade/runtime'
import { cost, freshProfile, gear, maxForge, modes, parseProfile, powers, regions, settle, strategies, suits, upgrade } from './camp'
import StrategyPicker from './StrategyPicker.vue'
import { comboGoal, height, width, Wilds } from './world'
import { arena, type Pointer } from './paint'
import { cub } from './art'
import CampSky from './CampSky.vue'

const { profile: p, ready, notice } = useProfile('spark', freshProfile, parseProfile)
const region = ref(0)
const stage = computed(() => regions[region.value])
const state = ref<'menu' | 'playing' | 'paused' | 'won' | 'lost'>('menu')
const work = ref(false)
const canvas = ref<HTMLCanvasElement>()
const w = shallowRef<Wilds>()
const portraits = suits.map((_, i) => cub(i).toDataURL())
const keys = new Set<string>()
let paint: ReturnType<typeof arena> | undefined
let pointer: Pointer | undefined
let pulse = false
let hudTime = 0

const { fps, unlock, sfx } = useArcade({
  running: () => ready.value && state.value === 'playing',
  sound: () => p.value.sound,
  pause, step,
  draw() {
    if (ready.value && state.value === 'playing' && w.value) paint?.(w.value, p.value.high, pointer)
  },
})

const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
function step(dt: number) {
  const game = w.value!
  let x = key('ArrowRight', 'KeyD') - key('ArrowLeft', 'KeyA')
  let y = key('ArrowDown', 'KeyS') - key('ArrowUp', 'KeyW')
  if (pointer) {
    const from = pointer.touch ? pointer.start : game.hero
    const scale = pointer.touch ? 48 : 23
    x = (pointer.x - from.x) / scale
    y = (pointer.y - from.y) / scale
  }
  game.step(dt, { x, y }, p.value.auto && !pointer, pulse)
  pulse = false
  if (game.result) {
    const won = game.result === 'won'
    settle(p.value, region.value, won, game.coins, game.kills)
    sfx(won ? 'win' : 'lose')
    state.value = game.result
  }
  hudTime -= dt
  if (state.value !== 'playing') {
    clearInput()
    paint?.(game, p.value.high)
  }
  if (hudTime <= 0 || state.value !== 'playing') {
    hudTime = .065
    triggerRef(w)
  }
}

function clearInput() {
  keys.clear()
  pulse = false
  pointer = undefined
}
async function start() {
  if (!ready.value) return
  clearInput()
  unlock()
  hudTime = 0
  w.value = new Wilds(p.value, region.value, Math.random() * 2 ** 32, sfx)
  state.value = 'playing'
  await nextTick()
  if (canvas.value) {
    paint = arena(canvas.value, region.value, p.value.skin)
    paint(w.value, p.value.high)
    canvas.value.focus({ preventScroll: true })
  }
}
function camp() {
  clearInput()
  paint = undefined
  w.value = undefined
  state.value = 'menu'
}
function pause() {
  clearInput()
  if (state.value === 'playing') state.value = 'paused'
}
function focusBattle() {
  canvas.value?.focus({ preventScroll: true })
}
function resume() {
  state.value = 'playing'
  void nextTick(focusBattle)
}
function pick(i: number) {
  if (!w.value || !w.value.cards.includes(i)) return
  w.value.pick(i)
  triggerRef(w)
  if (state.value === 'playing') focusBattle()
}
function plan(i: number) {
  p.value.strategy = i
  w.value?.setStrategy(i)
  triggerRef(w)
  if (state.value === 'playing') focusBattle()
}
const duration = (sec: number) => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0')
const shortPower = ['追踪', '穿透', '弹跳', '击退', '增伤', '加速', '回血', '吸取']
function sound() {
  p.value.sound = !p.value.sound
  unlock()
  sfx('loot')
}
function keydown(event: KeyboardEvent) {
  if (event.altKey || event.metaKey || event.ctrlKey || !ready.value) return
  if (event.repeat) {
    if (state.value === 'playing' && (event.code === 'Space' || event.code.startsWith('Arrow'))) event.preventDefault()
    return
  }
  const code = event.code
  if (code === 'Escape') {
    if (work.value) work.value = false
    else if (state.value === 'paused') resume()
    else pause()
  }
  if (state.value === 'playing' || state.value === 'paused') {
    const card = w.value?.cards[Number(event.key) - 1]
    if (card !== undefined) { event.preventDefault(); pick(card) }
  }
  if (state.value !== 'playing') return
  if (code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    pulse = true
  }
  if (code.startsWith('Arrow') || ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
    event.preventDefault()
    keys.add(code)
  }
}
const keyup = (e: KeyboardEvent) => keys.delete(e.code)
function position(e: PointerEvent) {
  const bounds = canvas.value!.getBoundingClientRect()
  return { x: (e.clientX - bounds.left) * width / bounds.width, y: (e.clientY - bounds.top) * height / bounds.height }
}
function down(e: PointerEvent) {
  if (state.value !== 'playing' || pointer || e.button !== 0) return
  canvas.value!.setPointerCapture(e.pointerId)
  const start = position(e)
  pointer = { id: e.pointerId, ...start, start, touch: e.pointerType !== 'mouse' }
}
function move(e: PointerEvent) {
  if (e.pointerId === pointer?.id) Object.assign(pointer, position(e))
}
function up(e: PointerEvent) {
  if (pointer?.id === e.pointerId) pointer = undefined
}
onMounted(() => {
  window.addEventListener('keydown', keydown)
  window.addEventListener('keyup', keyup)
})
onUnmounted(() => {
  window.removeEventListener('keydown', keydown)
  window.removeEventListener('keyup', keyup)
  clearInput()
})
</script>

<template>
  <section class="spark" :data-state="state" aria-label="霆芽荒野">
    <CampSky class="sky" />
    <div class="status-msg" v-if="notice" role="status">{{ notice }}</div>
    <nav v-if="!ready || state === 'menu' && !work">
      <RouterLink to="/apps" aria-label="应用中心"><span aria-hidden="true">←</span> 应用中心</RouterLink>
      <strong v-if="ready" class="cash">金币 {{ p.coins }}</strong>
    </nav>
    <template v-if="ready">
      <div v-if="state === 'menu' || state === 'paused'" class="settings" :class="{ overlay: state === 'paused' }" v-show="!work">
        <button aria-label="音效" :aria-pressed="p.sound" @click="sound">音效 {{ p.sound ? '开' : '关' }}</button>
        <button aria-label="高清画质" :aria-pressed="p.high" @click="p.high = !p.high">画质 {{ p.high ? '高清' : '流畅' }}</button>
      </div>
      <div class="camp" v-if="state === 'menu' && !work">
        <div class="art">
          <h1>霆芽<em>荒野</em></h1>
          <img :src="portraits[p.skin]" :alt="suits[p.skin].name + '装扮的闪电兽'">
        </div>
        <div class="paper prep">
          <div class="row">
            <b>第 {{ region + 1 }} 章</b>
            <small>最高击破 {{ p.best[region] }}</small>
          </div>
          <h2>{{ stage.name }}</h2>
          <p>三波怪潮 · {{ duration(stage.seconds) }} 后迎战{{ stage.boss }}</p>
          <div class="chapters" role="group" aria-label="章节">
            <button v-for="(r, i) in regions" :key="r.name" :aria-label="r.name" :aria-pressed="region === i"
              :disabled="i > p.cleared" @click="region = i">
              <span>{{ i < p.cleared ? '✓' : i > p.cleared ? '未解锁' : '0' + (i+1) }}</span>{{ r.name }}
            </button>
          </div>
          <p class="tip">{{ stage.danger }}</p>
          <div class="row modes" role="group" aria-label="难度">
            <button v-for="(m, i) in modes" :key="m" :aria-pressed="p.mode === i" @click="p.mode = i">{{ m }}</button>
            <button aria-label="自动走位" :aria-pressed="p.auto" @click="p.auto = !p.auto">自动走位 {{ p.auto ? '开' : '关' }}</button>
          </div>
          <StrategyPicker :active="p.strategy" @change="plan" />
          <div class="row loadout">
            <div><small>{{ suits[p.skin].name }}套装 · 起手</small><strong>{{ gear[p.starter] }} +{{ p.forge[p.starter] }}</strong></div>
            <button @click="work = true">装备工坊</button>
          </div>
          <button class="go" aria-label="开始探险" @click="start">开始探险 <span aria-hidden="true">➜</span></button>
          <p class="controls">自动攻击 · WASD / 方向键 / 按住鼠标 / 触屏拖动</p>
        </div>
      </div>
      <div class="scrim" v-else-if="work">
        <div class="paper workshop">
          <div class="row">
            <h2>装备工坊</h2>
            <b class="cash">金币 {{ p.coins }}</b>
          </div>
          <p>武器每级伤害 +15%，护甲每级生命 +15。最多强化 5 次。</p>
          <div class="row forge" v-for="(name, i) in gear" :key="name">
            <div><strong>{{ name }} +{{ p.forge[i] }}</strong><small>{{ i === 4 ? '提高每局初始生命' : powers[i][1] }}</small></div>
            <button v-if="i < 4" :aria-label="'装备' + name" :aria-pressed="p.starter === i"
              @click="p.starter = i">{{ p.starter === i ? '已装备' : '装备' }}</button>
            <button :aria-label="'强化' + name" :disabled="p.forge[i] >= maxForge || p.coins < cost(p.forge[i])"
              @click="upgrade(p, i) && sfx('power')">{{ p.forge[i] >= maxForge ? '满级' : '强化 ' + cost(p.forge[i]) }}</button>
          </div>
          <h3>换装</h3>
          <div class="chapters suits">
            <button v-for="(s, i) in suits" :key="s.name" :aria-label="'换装' + s.name"
              :aria-pressed="p.skin === i" :disabled="i > p.cleared + 1" @click="p.skin = i">
              <img :src="portraits[i]" alt="">{{ i > p.cleared + 1 ? '过第' + (i - 1) + '关' : s.name }}
            </button>
          </div>
          <button class="go" aria-label="关闭工坊" @click="work = false">返回营地</button>
        </div>
      </div>
      <div v-else-if="w" class="fight">
        <div class="panel" :inert="state !== 'playing'">
          <div class="row">
            <div><small>第 {{ region+1 }} 章 · {{ modes[p.mode] }}</small><h2>{{ stage.name }}</h2></div>
            <div><small>{{ fps || '–' }} FPS</small><button @click="pause">暂停</button></div>
          </div>
          <div class="clock">
            <strong>{{ w.wave < 4 ? '第 ' + (w.wave || 1) + ' 波 / 3' : stage.boss }}</strong>
            <b>{{ w.boss ? (w.charged ? '狂暴' : '首领') : '首领 ' + duration(w.countdown) }}</b>
          </div>
          <meter v-if="w.boss" class="boss" :value="Math.max(0, w.boss.hp)" :max="w.boss.max" aria-label="首领生命" />
          <div class="meters">
            <div><span>生命 {{ w.hp }} / {{ w.max }}</span><meter :value="w.hp" :max="w.max" aria-label="生命"/></div>
            <div><span>{{ w.maxed ? '满阶' : '经验' }} Lv.{{ w.level }}</span><meter class="xp" :value="Math.min(w.xp, w.nextXP)" :max="w.nextXP" aria-label="经验"/></div>
          </div>
          <div class="row summary"><b>击破 {{ w.kills }}</b><b>金币 {{ w.coins }}</b></div>
          <div class="streak">
            <strong>{{ w.combo }} 连杀</strong>
            <div><i :style="{ width: (w.combo % comboGoal) / comboGoal * 100 + '%' }"/></div>
            <span>每 {{ comboGoal }} 杀爆发</span>
          </div>
          <div class="slots">
            <span v-for="(r,i) in w.ranks.slice(0,4)" :key="i" :class="{ empty: !r }">{{ gear[i] }} {{ r || '–' }}</span>
          </div>
          <div class="growth">
            <div class="row">
              <strong>{{ w.cards.length ? '强化待选 · 战斗继续' : w.maxed ? '已满阶' : '最近强化' }}</strong>
              <button aria-label="切换强化策略" @click="plan((p.strategy + 1) % strategies.length)">
                {{ strategies[p.strategy] }} ⇄
              </button>
            </div>
            <div class="options" v-if="w.cards.length">
              <button v-for="(i,k) in w.cards" :key="i" data-testid="spark-pick" :title="powers[i][1]" @click="pick(i)">
                <strong>{{ k+1 }} · {{ powers[i][0] }}</strong>
                <small>{{ shortPower[i] }} Lv.{{ w.ranks[i] + 1 }}</small>
              </button>
            </div>
            <div class="history" v-else-if="w.history.length">
              <span v-for="(event,n) in w.history" :key="n">{{ event }}</span>
            </div>
            <span class="intro" v-else>{{ p.strategy === 3 ? '按 1 / 2 / 3 选卡，经验会累积' : '自动从随机强化中选择，不中断战斗' }}</span>
          </div>
          <div class="actions">
            <button aria-label="自动走位" :aria-pressed="p.auto" @click="p.auto = !p.auto; focusBattle()">自动走位 {{ p.auto ? '开' : '关' }}</button>
            <button class="go" :disabled="w.cooldown > 0" aria-label="雷暴" @click="pulse = true; focusBattle()">
              雷暴 {{ w.cooldown > 0 ? Math.ceil(w.cooldown) + 's' : '就绪' }}
            </button>
          </div>
          <p>空格释放雷暴，清弹并短暂无敌。<br>拖动或方向键接管走位，Esc 暂停。</p>
        </div>
        <div class="field" :class="{ wounded: w.hp < w.max / 4 }">
          <canvas ref="canvas" tabindex="-1" data-testid="spark-canvas" :data-x="w.hero.x" :data-y="w.hero.y"
            :data-level="w.level" :data-elapsed="w.elapsed" :data-combo="w.combo" :data-best-combo="w.bestCombo"
            :data-bursts="w.bursts" :data-spawned="w.spawned" :data-kills="w.kills" :data-wave="w.wave" :data-fps="fps" aria-label="荒野战场"
            @pointerdown.prevent="down" @pointermove="move" @lostpointercapture="up" @pointercancel="up" @pointerup="up"/>
          <div v-if="w.messageTime > 0" class="toast">{{ w.message }}</div>
        </div>
        <div v-if="state !== 'playing'" class="scrim">
          <div class="paper results" :class="{ victory: state === 'won', paused: state === 'paused' }">
            <b>{{ stage.name }} · {{ modes[p.mode] }}</b>
            <h2>{{ state === 'won' ? '关卡胜利' : state === 'lost' ? '探险失败' : '已暂停' }}</h2>
            <p>生存 {{ duration(w.elapsed) }} · 击破 {{ w.kills }} · 金币 +{{ w.coins }}</p>
            <div class="record">最高 {{ w.bestCombo }} 连杀 · 雷能爆发 {{ w.bursts }} 次</div>
            <template v-if="state === 'paused'">
              <StrategyPicker :active="p.strategy" @change="plan" />
              <div class="choices" role="group" aria-label="选择升级" v-if="w.cards.length">
                <button v-for="(i,k) in w.cards" :key="i" @click="pick(i)">
                  <strong>{{ k+1 }} · {{ powers[i][0] }} Lv.{{ w.ranks[i] + 1 }}</strong>
                  <small>{{ powers[i][1] }}</small>
                </button>
              </div>
              <div v-if="w.history.length" class="log">
                <b>最近强化</b>
                <span v-for="(item, i) in w.history" :key="i">{{ item }}</span>
              </div>
              <p>每 {{ comboGoal }} 连杀自动爆发，吸取全场掉落。<br>重试或返回营地会放弃本局收益。</p>
              <div class="passives">
                <span v-for="(rank,i) in w.ranks.slice(4)" :key="i">{{ powers[i+4][0] }} {{ rank }}</span>
              </div>
            </template>
            <p v-else-if="state === 'won'">{{ region === regions.length-1 ? '荒野已重获生机！' : '下一站 · ' + regions[region+1].name }}</p>
            <p v-else>已保留捡到的金币。在工坊强化后再来挑战。</p>
            <button v-if="state === 'paused'" class="go" @click="resume">继续探险</button>
            <button v-if="state === 'won' && region < regions.length-1" class="go" @click="region++; start()">下一关</button>
            <div class="row"><button @click="start">重试</button><button @click="camp">返回营地</button></div>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped src="./spark.css"></style>
