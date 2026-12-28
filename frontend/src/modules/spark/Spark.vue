<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef, watch } from 'vue'
import SaveNotice from '../arcade/SaveNotice.vue'
import { useArcade, useProfile } from '../arcade/runtime'
import {
  cost, drainLimit, drainRate, freshProfile, gear, maxForge, modes, packChance, packHeal,
  parseProfile, powers, regions, settle, strategies, suits, upgrade,
} from './camp'
import StrategyPicker from './StrategyPicker.vue'
import { comboGoal, height, width, Wilds } from './world'
import { arena, type Pointer } from './paint'
import { cub } from './art'
import CampSky from './CampSky.vue'

const { profile: p, ready, saving, notice, check } = useProfile('spark', freshProfile, parseProfile)
const region = ref(0)
const stage = computed(() => regions[region.value])
const state = ref<'menu' | 'playing' | 'paused' | 'won' | 'lost'>('menu')
const work = ref(false)
const canvas = ref<HTMLCanvasElement>()
const w = shallowRef<Wilds>()
const portraits = suits.map((_, i) => cub(i).toDataURL())
const keys = new Set<string>()
const hotkeys = ['J', 'K', 'L']
const cardCodes = hotkeys.map(letter => 'Key' + letter)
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
watch(ready, active => {
  if (!active) pause()
})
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
const percent = (v: number) => Number((v * 100).toFixed(2)) + '%'
const packRate = computed(() => percent(packChance[p.value.mode]))
const shortPower = ['追踪单体', '穿透减速', '连锁弹跳', '范围击退', '伤害 +20%', '冷却缩短', '', '吸取 +40']
function preview(power: number, rank: number) {
  return power === 6 ? '吸血 ' + percent(drainRate(rank)) : shortPower[power]
}
function sound() {
  p.value.sound = !p.value.sound
  unlock()
  sfx('loot')
}
function keydown(event: KeyboardEvent) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing || !ready.value) return
  const code = event.code
  const fighting = state.value === 'playing' || state.value === 'paused'
  const slot = /^[123]$/.test(event.key) ? Number(event.key) - 1 : cardCodes.indexOf(code)
  if (fighting && slot !== -1) {
    event.preventDefault()
    // One press per pick, even if a new offer arrives while the key is held.
    if (event.repeat || keys.has(code)) return
    keys.add(code)
    const card = w.value?.cards[slot]
    if (card !== undefined) pick(card)
    return
  }
  if (event.repeat) {
    if (fighting && (code === 'Space' || code === 'Enter' || code.startsWith('Arrow'))) event.preventDefault()
    return
  }
  if (code === 'Escape') {
    if (work.value) work.value = false
    else if (state.value === 'paused') resume()
    else pause()
    return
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
// A second finger does not emit a click while the first owns the joystick.
// Leave single taps, mouse clicks and keyboard activation to the button.
function secondTouch(e: PointerEvent, card?: number) {
  if (e.pointerType !== 'touch' || e.isPrimary || !pointer?.touch || state.value !== 'playing') return
  e.preventDefault()
  if (card !== undefined) pick(card)
  else if (w.value && w.value.cooldown <= 0) {
    pulse = true
    focusBattle()
  }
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
    <CampSky class="sky" :region="region" />
    <nav v-if="state === 'menu' && (!ready || !work)">
      <RouterLink to="/apps" aria-label="应用中心"><span aria-hidden="true">←</span> 应用中心</RouterLink>
      <strong v-if="ready" class="cash">金币 {{ p.coins }}</strong>
    </nav>
    <SaveNotice v-if="!ready && !w" :status="notice" @check="check" />
    <template v-else>
      <div v-if="ready && (state === 'menu' || state === 'paused')" class="settings" :class="{ overlay: state === 'paused' }" v-show="!work">
        <button aria-label="音效" :aria-pressed="p.sound" @click="sound">音效 {{ p.sound ? '开' : '关' }}</button>
        <button aria-label="高清画质" :aria-pressed="p.high" @click="p.high = !p.high">画质 {{ p.high ? '高清' : '流畅' }}</button>
      </div>
      <div class="camp" v-if="state === 'menu' && !work">
        <div class="art">
          <h1>霆芽<em>荒野</em></h1>
          <img :src="portraits[p.skin]" :alt="suits[p.skin].name + '装扮的闪电兽'">
        </div>
        <div class="paper prep">
          <div class="row chapter-title">
            <h2><b>第 {{ region + 1 }} 章</b>{{ stage.name }}</h2>
            <small>最高击破 {{ p.best[region] }}</small>
          </div>
          <p class="story">{{ stage.story }}</p>
          <div class="chapters" role="group" aria-label="章节">
            <button v-for="(r, i) in regions" :key="r.name" :aria-label="r.name" :aria-pressed="region === i"
              :title="i > p.cleared ? '通过第 ' + i + ' 章解锁' : r.story" :disabled="i > p.cleared" @click="region = i">
              <span>0{{ i + 1 }}
                <svg v-if="i > p.cleared" viewBox="0 0 14 16" fill="currentColor" aria-hidden="true">
                  <path d="M3 7V5a4 4 0 1 1 8 0v2" fill="none" stroke="currentColor" stroke-width="2"/>
                  <rect x="1" y="6" width="12" height="9" rx="2"/>
                </svg>
                <template v-else-if="i < p.cleared">✓</template>
              </span>{{ r.name }}
            </button>
          </div>
          <div class="mission">
            <b>三波怪潮 · {{ duration(stage.seconds) }} 后迎战{{ stage.boss }}</b>
            <p>{{ stage.danger }}</p>
          </div>
          <div class="row modes" role="group" aria-label="难度">
            <button v-for="(m, i) in modes" :key="m" :aria-pressed="p.mode === i" @click="p.mode = i">{{ m }}</button>
            <button aria-label="自动走位" :aria-pressed="p.auto" @click="p.auto = !p.auto">自动走位 {{ p.auto ? '开' : '关' }}</button>
          </div>
          <p class="supplies">吸血初阶 {{ percent(drainRate(1)) }} · 击破掉血包 {{ packRate }}，回复 {{ packHeal }} 生命</p>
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
      <div v-else-if="w" class="fight" :class="{ manual: p.strategy === 3 }">
        <div class="panel" :inert="state !== 'playing'">
          <div class="row">
            <div><small>第 {{ region+1 }} 章 · {{ modes[p.mode] }}</small><h2>{{ stage.name }}</h2></div>
            <div><small>{{ fps || '–' }} FPS</small><button @click="pause">暂停</button></div>
          </div>
          <div class="clock">
            <strong>{{ w.wave < 4 ? '第 ' + (w.wave || 1) + ' 波 / 3' : stage.boss }}</strong>
            <b>{{ w.boss ? '阶段 ' + w.bossPhase + ' / 3' : '首领 ' + duration(w.countdown) }}</b>
          </div>
          <div v-if="w.boss" class="boss-move">
            <strong>{{ w.bossMove || '蓄势' }}</strong>
            <meter class="boss" :value="Math.max(0, w.boss.hp)" :max="w.boss.max" aria-label="首领生命" />
          </div>
          <div class="meters">
            <div><span>生命 {{ Math.ceil(w.hp) }} / {{ w.max }}</span><meter :value="w.hp" :max="w.max" aria-label="生命"/></div>
            <div><span>{{ w.maxed ? '满阶' : '经验' }} Lv.{{ w.level }}</span><meter class="xp" :value="Math.min(w.xp, w.nextXP)" :max="w.nextXP" aria-label="经验"/></div>
          </div>
          <div class="row summary">
            <b>击破 {{ w.kills }}</b><b>金币 {{ w.coins }}</b>
            <b class="drain" :title="powers[6][1]">吸血 {{ percent(drainRate(w.ranks[6])) }}</b>
          </div>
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
              <strong>{{ w.maxed ? '已满阶' : '最近强化' }}</strong>
              <button aria-label="切换强化策略" @click="plan((p.strategy + 1) % strategies.length)">
                {{ strategies[p.strategy] }} ⇄
              </button>
            </div>
            <div class="history" v-if="w.history.length">
              <span v-for="(event,n) in w.history" :key="n">{{ event }}</span>
            </div>
            <span class="intro" v-else>{{ p.strategy === 3 ? '选卡不限时，战斗与经验累积继续' : '自动从随机强化中选择，不中断战斗' }}</span>
          </div>
          <div class="actions">
            <button aria-label="自动走位" :aria-pressed="p.auto" @click="p.auto = !p.auto; focusBattle()">自动走位 {{ p.auto ? '开' : '关' }}</button>
            <button class="go" :disabled="w.cooldown > 0" aria-label="雷暴"
              @pointerdown="secondTouch($event)" @click="pulse = true; focusBattle()">
              雷暴 {{ w.cooldown > 0 ? Math.ceil(w.cooldown) + 's' : '就绪' }}
            </button>
          </div>
          <p>WASD / 方向键 / 拖动走位 · Esc 暂停<br>空格释放雷暴，清弹并短暂无敌。</p>
        </div>
        <div class="arena" :inert="state !== 'playing'">
          <div class="offers" v-if="p.strategy === 3" aria-live="polite">
            <div v-if="w.cards.length" class="options" role="group" aria-label="选择升级">
              <button v-for="(i,k) in w.cards" :key="i" data-testid="spark-pick" :title="powers[i][1]"
                :aria-keyshortcuts="hotkeys[k] + ' ' + (k+1)" @pointerdown="secondTouch($event, i)" @click="pick(i)">
                <strong><kbd>{{ hotkeys[k] }}</kbd>{{ powers[i][0] }} <span>Lv.{{ w.ranks[i] + 1 }}</span></strong>
                <small>{{ preview(i, w.ranks[i] + 1) }}</small>
              </button>
            </div>
            <div class="waiting" v-else-if="!w.maxed">
              <strong><kbd v-for="key in hotkeys" :key="key">{{ key }}</kbd> 升级时选一项</strong>
              <small>也可按 1 / 2 / 3 或点选 · 不限时，战斗继续</small>
            </div>
            <div v-else class="waiting">全部强化已满阶</div>
          </div>
          <div class="field" :class="{ wounded: w.hp < w.max / 4 }">
            <canvas ref="canvas" tabindex="-1" data-testid="spark-canvas" :data-x="w.hero.x" :data-y="w.hero.y"
              :data-level="w.level" :data-elapsed="w.elapsed" :data-combo="w.combo" :data-best-combo="w.bestCombo"
              :data-phase="w.boss ? w.bossPhase : 0" :data-bursts="w.bursts" :data-spawned="w.spawned" :data-kills="w.kills"
              :data-wave="w.wave" :data-fps="fps" aria-label="荒野战场"
              @pointerdown.prevent="down" @pointermove="move" @lostpointercapture="up" @pointercancel="up" @pointerup="up"/>
            <div v-if="w.messageTime > 0" class="toast">{{ w.message }}</div>
          </div>
        </div>
        <div v-if="state !== 'playing'" class="scrim">
          <div class="paper results" :class="{ victory: state === 'won', paused: state === 'paused' }">
            <b>{{ stage.name }} · {{ modes[p.mode] }}</b>
            <h2>{{ state === 'won' ? '关卡胜利' : state === 'lost' ? '探险失败' : '已暂停' }}</h2>
            <p>生存 {{ duration(w.elapsed) }} · 击破 {{ w.kills }} · 金币 +{{ w.coins }}</p>
            <div class="record">最高 {{ w.bestCombo }} 连杀 · 雷能爆发 {{ w.bursts }} 次</div>
            <small>吸血回复 {{ Math.floor(w.drained) }} 生命 · 掉落 {{ w.packs }} 个血包</small>
            <SaveNotice v-if="!ready" :status="notice" @check="check" />
            <p v-else-if="saving && state !== 'paused'" role="status">正在保存…</p>
            <template v-else>
              <template v-if="state === 'paused'">
                <StrategyPicker :active="p.strategy" @change="plan" />
                <div class="choices" role="group" aria-label="选择升级" v-if="w.cards.length">
                  <button v-for="(i,k) in w.cards" :key="i" @click="pick(i)">
                    <strong>{{ hotkeys[k] }} / {{ k+1 }} · {{ powers[i][0] }} Lv.{{ w.ranks[i] + 1 }}</strong>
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
                <p class="recovery">血包掉率 {{ packRate }} · 每包回复 {{ packHeal }} 生命<br>
                  吸血 {{ percent(drainRate(w.ranks[6])) }} · 对首领按 1/4 计算<br>
                  <template v-if="w.ranks[6]">吸血额度每秒恢复 {{ Number(drainLimit(w.ranks[6]).toFixed(2)) }}，最多积攒 4 秒</template>
                  <template v-else>吸血初阶 {{ percent(drainRate(1)) }}，每级提高 1 个百分点</template>
                </p>
              </template>
              <p v-else-if="state === 'won'">{{ region === regions.length-1 ? '灯塔亮了，阿离在港口接住了浑身冒电的霆芽。' : '下一站 · ' + regions[region+1].name }}</p>
              <p v-else>本局捡到的金币可用于强化。</p>
              <button v-if="state === 'paused'" class="go" @click="resume">继续探险</button>
              <button v-if="state === 'won' && region < regions.length-1" class="go" @click="region++; start()">下一关</button>
              <div class="row"><button @click="start">重试</button><button @click="camp">返回营地</button></div>
            </template>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped src="./spark.css"></style>
