<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import SaveNotice from '../arcade/SaveNotice.vue'
import { useArcade, useProfile } from '../arcade/runtime'
import { clamp, Flight, HEIGHT, icons, limits, MAX_RANK, systems, WIDTH, type Input, type System } from './flight.ts'
import { cannons, cost, frames, freshProfile, parseProfile, parts, routes, settle, unlocked, upgrade, waves, type Part } from './hangar.ts'
import { mural } from './illustration.ts'
import { createRenderer } from './renderer.ts'

const { profile, ready, saving, notice, check } = useProfile('aero', freshProfile, parseProfile)
const stage = ref(0)
const shortcuts = ['J','K','L']
const lastStage = routes.length - 1
const route = computed(() => routes[stage.value])
const bay = ref<HTMLCanvasElement>()
const field = ref<HTMLCanvasElement>()
const workshop = ref(false)
const screen = ref<'menu' | 'playing' | 'paused' | 'victory' | 'lost'>('menu')
const keys = new Set<string>()
const input: Input = { dx: 0, dy: 0 }
let drag: { id: number, x: number, y: number } | undefined
let game: Flight | undefined
let paint: (() => void) | undefined
let lastHud = -1
const hud = ref({
  x:240, y:610, kills:0, wave:1, phase:0, power:{ gun:1, wing:1, rocket:1 },
  time:0, charge:0, score:0, credits:0, bestCombo:0,
  focus:undefined as System | undefined, hp:0, shield:0, elapsed:0, bossX:'',
})

function publish(g: Flight) {
  hud.value = {
    x:Math.round(g.player.x), y:Math.round(g.player.y), kills:g.kills, wave:g.wave, phase:g.phase,
    bestCombo:g.bestCombo, focus:g.focus, hp:Math.ceil(g.hp), shield:Math.floor(g.shield),
    elapsed:+g.time.toFixed(2), bossX:g.boss ? String(Math.round(g.boss.x)) : '',
    power:{ ...g.power }, time:Math.floor(g.time), charge:Math.ceil(g.charge), score:g.score, credits:g.credits,
  }
  lastHud = g.time
}
function release() {
  keys.clear()
  input.dx = input.dy = 0
  if (drag && field.value?.hasPointerCapture(drag.id)) field.value.releasePointerCapture(drag.id)
  drag = input.target = undefined
}
function pause() {
  release()
  if (screen.value !== 'playing' || !game) return
  publish(game)
  screen.value = 'paused'
}
function resume() {
  unlock()
  field.value?.focus({ preventScroll:true })
  screen.value = 'playing'
}
function step(dt: number) {
  if (!game || screen.value !== 'playing') return
  game.step(dt, input)
  if (game.status === 'playing') return
  release()
  screen.value = game.status
  publish(game)
  paint?.()
  settle(profile.value, stage.value, game.credits, game.status === 'victory' ? game.score : 0)
}
function draw() {
  if (!game || screen.value !== 'playing') return
  paint?.()
  if (game.time - lastHud > .07 || Math.ceil(game.charge) !== hud.value.charge) publish(game)
}
const { fps, unlock, sfx } = useArcade({
  running: () => ready.value && screen.value === 'playing', step, draw, pause, sound: () => profile.value.sound,
})

function renderBay() {
  const surface = bay.value
  if (!surface || !ready.value) return
  const w = surface.clientWidth, h = surface.clientHeight
  const scale = Math.min(window.devicePixelRatio, profile.value.high ? 2 : 1)
  if (!w || !h) return
  surface.width = Math.round(w * scale)
  surface.height = Math.round(h * scale)
  const c = surface.getContext('2d')!
  c.scale(scale,scale)
  mural(c, stage.value, profile.value, w, h, window.innerWidth <= 760)
}
const observer = new ResizeObserver(renderBay)
watch(bay, (canvas, old) => {
  if (old) observer.unobserve(old)
  if (canvas) observer.observe(canvas)
}, { flush: 'post' })
watch([stage, () => profile.value.frame, () => profile.value.cannon, () => profile.value.high], renderBay, { flush:'post' })
watch(ready, flag => {
  if (screen.value !== 'menu') {
    if (!flag) pause()
    return
  }
  if (flag) {
    const next = profile.value.best.indexOf(0)
    stage.value = next === -1 ? lastStage : next
  } else menu()
})

async function start() {
  if (!ready.value || !unlocked(profile.value, stage.value)) return
  release()
  unlock()
  game = new Flight(profile.value, stage.value, Math.floor(Math.random()*4294967296), sfx)
  screen.value = 'playing'
  publish(game)
  await nextTick()
  if (field.value && game) {
    paint = createRenderer(field.value, game)
    paint()
    field.value.focus({ preventScroll:true })
  }
}
function menu() {
  release()
  game = paint = undefined
  screen.value = 'menu'
  workshop.value = false
}
function pulse() {
  if (game && screen.value === 'playing' && game.pulse()) publish(game)
}
function prioritize(system: System) {
  if (!game || screen.value !== 'playing') return
  game.prioritize(system)
  publish(game)
  field.value?.focus({ preventScroll:true })
}
function toggleSound() {
  profile.value.sound = !profile.value.sound
  if (profile.value.sound) { unlock(); sfx('loot') }
}
function buy(id: Part) {
  if (upgrade(profile.value,id)) { unlock(); sfx('power') }
}
function moveKeys() {
  const held = (a: string,b: string) => Number(keys.has(a) || keys.has(b))
  input.dx = held('KeyD','ArrowRight') - held('KeyA','ArrowLeft')
  input.dy = held('KeyS','ArrowDown') - held('KeyW','ArrowUp')
}
function keyboard(event: KeyboardEvent) {
  if (!ready.value) return
  if (event.type === 'keydown' && (event.altKey || event.metaKey || event.ctrlKey)) return
  const { code } = event
  if (screen.value !== 'playing' && screen.value !== 'paused') return
  if (code === 'Escape' || code === 'KeyP') {
    event.preventDefault()
    if (event.type === 'keydown' && !event.repeat) screen.value === 'playing' ? pause() : resume()
    return
  }
  if (screen.value !== 'playing') return
  const choice = shortcuts.findIndex((key, i) => code === 'Key' + key || code === 'Digit' + (i + 1))
  if (choice >= 0) {
    event.preventDefault()
    if (event.type === 'keydown' && !event.repeat) prioritize(systems[choice])
    return
  }
  if (code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    if (event.type === 'keydown' && !event.repeat) pulse()
  }
  if (!['KeyA','KeyD','KeyW','KeyS','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(code)) return
  event.preventDefault()
  if (event.type === 'keydown') keys.add(code)
  else keys.delete(code)
  moveKeys()
}
function beginDrag(event: PointerEvent) {
  if (drag || event.button !== 0 || screen.value !== 'playing' || !field.value || !game) return
  field.value.setPointerCapture(event.pointerId)
  drag = { id:event.pointerId, x:event.clientX, y:event.clientY }
  input.target = { x:game.player.x, y:game.player.y }
}
function moveDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId || !field.value || !input.target || !game) return
  const box = field.value.getBoundingClientRect()
  input.target.x += (event.clientX - drag.x) * WIDTH / box.width
  input.target.y += (event.clientY - drag.y) * HEIGHT / box.height
  input.target.x = clamp(input.target.x, limits.left, limits.right)
  input.target.y = clamp(input.target.y, limits.top, limits.bottom)
  drag.x = event.clientX
  drag.y = event.clientY
}
function endDrag(event: PointerEvent) {
  if (drag?.id === event.pointerId) drag = input.target = undefined
}
onMounted(() => {
  window.addEventListener('keydown',keyboard)
  window.addEventListener('keyup',keyboard)
})
onUnmounted(() => {
  release()
  observer.disconnect()
  window.removeEventListener('keydown',keyboard)
  window.removeEventListener('keyup',keyboard)
})
</script>

<template>
  <section class="aero" :style="{ '--sky':route.color }" aria-label="星隼航线">
    <SaveNotice v-if="!ready && screen === 'menu'" :status="notice" @check="check" />
    <div v-if="ready && screen === 'menu'" class="bay">
      <canvas ref="bay" class="mural" aria-hidden="true" />
      <div class="shade"></div>
      <div class="tools">
        <b>◆ {{ profile.credits }} 晶片</b>
        <button aria-label="音效" :aria-pressed="profile.sound" @click="toggleSound">
          音效 {{ profile.sound ? '开' : '关' }}
        </button>
        <button aria-label="高清画质" :aria-pressed="profile.high" @click="profile.high = !profile.high">
          {{ profile.high ? '高清' : '流畅' }}画质
        </button>
      </div>
      <div class="mark" v-if="!workshop">
        <span><svg aria-hidden="true" viewBox="0 0 46 20"><path d="M0 1h16l7 10 7-10h16L31 6l-8 13-8-13zM6 8l8 2 5 8zm34 0-8 2-5 8z"/></svg> STARFALCON</span>
        <h1>星隼<span>航线</span></h1>
      </div>
      <div class="ship-name" aria-hidden="true">
        <span>SF-0{{ profile.frame+1 }}</span>
        <strong>{{ frames[profile.frame] }}</strong>
        {{ cannons[profile.cannon] }}　/　双僚机　/　追踪导弹
      </div>
      <div v-if="!workshop" class="controls">
        <div class="sub"><b>选择航线</b><span>{{ route.waveTime * waves }} 秒后迎战旗舰　最高分 {{ profile.best[stage] || '—' }}</span></div>
        <div class="row routes">
          <button v-for="(item,i) in routes" :key="item.name" :aria-label="item.name"
            :aria-pressed="stage === i" :disabled="!unlocked(profile,i)" @click="stage = i">
            <small>0{{ i+1 }}　{{ unlocked(profile,i) ? profile.best[i] ? '✓' : '›' : '锁定' }}</small>
            {{ item.name }}
          </button>
        </div>
        <p class="brief">{{ route.style }}　/　旗舰「{{ route.boss }}」</p>
        <div class="mode">
          <span>任务难度</span>
          <div class="row">
            <button :aria-pressed="!profile.hard" @click="profile.hard = false">休闲</button>
            <button :aria-pressed="profile.hard" @click="profile.hard = true">突袭</button>
          </div>
        </div>
        <p class="advice">{{ profile.hard ? '密集弹幕 · 靠近拾取 · 通关奖励翻倍' : stage < lastStage ? '自动吸附补给 · 击败旗舰解锁新航线' : '自动吸附补给 · 击败织夜者打通全航线' }}</p>
        <div class="actions">
          <button @click="workshop = true">机库整备</button>
          <button class="launch" @click="start">开始出击 <span aria-hidden="true">▶</span></button>
        </div>
        <p class="help">拖动 / WASD / 方向键移动，黄点避弹，自动开火<br>拾取自动升级，J K L 可指定优先项，再按取消<br>空格脉冲清弹补盾，Esc 暂停</p>
      </div>
      <div v-else class="controls hangar">
        <h2>机库整备</h2>
        <div class="row">
          <button v-for="(name,i) in frames" :key="name" :aria-pressed="profile.frame === i"
            :disabled="i === 1 && !profile.best[0]" @click="profile.frame = i">
            {{ name }}{{ i === 1 && !profile.best[0] ? ' · 通关 01 解锁' : '' }}
          </button>
        </div>
        <p class="brief">{{ profile.frame ? '轻装拦截型 · 主炮 +12%　机速 +45　耐久 −20' : '均衡护航型 · 标准机速与耐久' }}</p>
        <div class="row">
          <button v-for="(name,i) in cannons" :key="name" :aria-pressed="profile.cannon === i"
            @click="profile.cannon = i">{{ name }}</button>
        </div>
        <p class="brief">{{ profile.cannon ? '穿透整列目标 · 拾取 P 解锁多束齐射' : '单线起步 · 拾取 P 展开扇面，满级七路齐射' }}</p>
        <div class="parts">
          <button v-for="part in parts" :key="part.id" :aria-label="'升级'+part.title"
            :disabled="profile.credits < cost(profile[part.id])" @click="buy(part.id)">
            <b>{{ part.title }}　Lv.{{ profile[part.id] }}</b>
            <span>{{ profile[part.id] < 5 ? '↑ ◆ ' + cost(profile[part.id]) : '已满级' }}</span>
            <small>{{ part.perk }}</small>
          </button>
        </div>
        <button class="launch" @click="menu">返回基地</button>
      </div>
    </div>
    <div v-else-if="screen !== 'menu'" class="flight" :class="{ stopped:screen !== 'playing' }">
      <div class="play">
        <div v-if="screen === 'playing'" class="priorities" role="group" aria-label="补给优先级">
          <button v-for="(id,i) in systems" :key="id" :aria-label="'优先'+icons[id]" :aria-pressed="hud.focus === id"
            :disabled="hud.power[id] >= MAX_RANK" @click="prioritize(id)">
            <kbd>{{ shortcuts[i] }}</kbd>{{ icons[id] }}
            <b>{{ hud.power[id] === MAX_RANK ? '满' : hud.power[id] }}</b>
            <i :style="{ width: hud.power[id] / MAX_RANK * 100 + '%' }"></i>
          </button>
        </div>
        <canvas ref="field" data-testid="aero-canvas" :data-x="hud.x" :data-y="hud.y"
          :data-kills="hud.kills" :data-wave="hud.wave" :data-power="hud.power.gun"
          :data-phase="hud.phase" :data-elapsed="hud.elapsed" :data-boss-x="hud.bossX"
          :data-hp="hud.hp" :data-shield="hud.shield" :data-status="screen" aria-label="星隼航线战场" tabindex="-1"
          @pointerdown="beginDrag" @pointermove="moveDrag" @lostpointercapture="endDrag"
          @pointerup="endDrag" @pointercancel="endDrag" />
        <aside v-if="screen === 'playing'" class="telemetry" aria-label="作战简报">
          <small>STARFALCON　 /　 0{{ stage+1 }}</small>
          <strong>旗舰 · {{ route.boss }}</strong>
          <p>{{ route.hint }}</p>
          <div class="timeline">
            <i v-for="n in waves + 1" :key="n" :class="{ active:n <= hud.wave }"></i>
          </div>
          <b>击破 {{ hud.kills }}　 /　 {{ hud.time }} 秒</b>
          <dl>
            <dt>P</dt><dd>主炮增强</dd>
            <dt>W</dt><dd>僚机加速</dd>
            <dt>M</dt><dd>导弹增幅</dd>
            <dt>＋</dt><dd>机体修复</dd>
            <dt>◆</dt><dd>晶片 +3</dd>
          </dl>
          <p>每 15 连破缩短脉冲冷却 1.5 秒。清弹和连破越多，脉冲越强。</p>
        </aside>
        <div class="dashboard" v-if="screen === 'playing'">
          <div class="stats">
            <strong>0{{ stage+1 }}　{{ route.name }}</strong>
            <span>{{ fps || '—' }} FPS</span>
            <b>{{ hud.focus ? '优先' + icons[hud.focus] + ' · 再按取消' : systems.every(id => hud.power[id] === MAX_RANK) ? '火力全满 · 补给转晶片' : '点选优先 · 默认自动升级' }}</b>
          </div>
          <button aria-label="脉冲" class="pulse" :disabled="hud.charge > 0" @click="pulse">脉冲 {{ hud.charge ? hud.charge+'s' : '⚡' }}</button>
          <button @click="pause">暂停</button>
          <p>拖动 / WASD 移动<br>空格脉冲 · Esc 暂停</p>
        </div>
      </div>
      <div v-if="screen !== 'playing'" class="cover">
        <div class="panel" role="dialog" aria-labelledby="aero-title">
          <small>0{{ stage+1 }}　/　{{ route.name }}　/　{{ profile.hard ? '突袭' : '休闲' }}</small>
          <h2 id="aero-title">{{ screen === 'paused' ? '飞行暂停' : screen === 'victory' ? '航线打通' : '战机坠落' }}</h2>
          <p>击破 {{ hud.kills }}　最高连破 {{ hud.bestCombo }}<br>得分 {{ hud.score }}　{{ hud.time }} 秒</p>
          <p v-if="screen === 'paused'">重新出击或返回基地将放弃本次奖励</p>
          <p v-else>获得 ◆ {{ hud.credits }} 晶片</p>
          <SaveNotice v-if="!ready" :status="notice" @check="check" />
          <p v-else-if="saving && screen !== 'paused'" role="status">正在保存…</p>
          <template v-else>
            <p v-if="screen === 'victory'">{{ stage === lastStage ? '全部航线已打通' : '已解锁 ' + routes[stage+1].name + (stage === 0 ? ' 和苍刃战机' : '') }}</p>
            <p v-if="screen === 'lost'">{{ hud.phase ? route.hint : '保持移动，使用脉冲清弹补盾。试试优先升级僚机。' }}</p>
            <button v-if="screen === 'paused'" class="launch" @click="resume">继续飞行</button>
            <button v-if="screen === 'victory' && stage < lastStage" class="launch" @click="stage++; start()">下一航线</button>
            <button @click="start">重新出击</button>
            <button @click="menu">返回基地</button>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="./aero.css"></style>
