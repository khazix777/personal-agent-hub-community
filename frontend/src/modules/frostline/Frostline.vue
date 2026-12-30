<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { useArcade, useProfile } from '../arcade/runtime'
import SaveNotice from '../arcade/SaveNotice.vue'
import Plate from './Plate.vue'
import { cost, fresh, parse, settle, unlocked, upgrade } from './profile.ts'
import { routes, Trail } from './trail.ts'
import { Run } from './run.ts'
import { controls } from './inputs.ts'
import { createScene } from './scene.ts'
import './frostline.css'

const { profile: p, ready, saving, notice, check } = useProfile('frostline',fresh,parse)
const titles = ['赛道','整备','纪录','指南']
const items = [
  ['钨钢板刃','加快换刃，冰面更易控向'],
  ['竞速底蜡','降低雪面阻力，提高极速'],
  ['轻量固定器','每级缩短 35 毫秒翻转时间']
]
const page = ref(0)
const selection = ref(0)
const trail = computed(()=>new Trail(selection.value))
const board = computed(()=>selection.value+(p.value.hard?3:0))
const allowed = computed(()=>unlocked(p.value,selection.value))
const targets = computed(()=>[
  '逃离雪崩并冲线',
  '完赛并通过 ' + Math.ceil(trail.value.gates * .65) + ' / ' + trail.value.gates + ' 道旗门',
  (trail.value.info.par + 15) + ' 秒内完赛并完成 2 次翻转'
])
const phase = ref<'lobby'|'loading'|'playing'|'paused'|'result'|'error'>('lobby')
const stage = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const startButton = ref<HTMLButtonElement>()
const primary = ref<HTMLButtonElement>()
const r = shallowRef(new Run(trail.value,false,[0,0,0]))
const input = controls()
const lowMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const reward = ref<ReturnType<typeof settle>>()
let scene: ReturnType<typeof createScene> | undefined
let lastHud = 0
let closed = false
const running = ()=>phase.value==='playing'

function draw() {
  const run = r.value
  scene?.draw(run,p.value.calm || lowMotion.matches)
  if (run.time - lastHud > .05 || !running()) {
    lastHud=run.time
    triggerRef(r)
  }
}
function pause() {
  if (!running()) return
  input.reset()
  phase.value='paused'
  triggerRef(r)
  void nextTick(()=>primary.value?.focus())
}
function resume() {
  if(phase.value!=='paused' || !ready.value) return
  unlock()
  phase.value='playing'
  canvas.value?.focus()
}
const { fps, unlock, sfx } = useArcade({
  running, pause, draw, sound:()=>p.value.sound,
  step(dt) {
    const run = r.value
    run.step(dt,input.value)
    input.consume()
    if (run.status!=='race') {
      input.reset()
      phase.value='result'
      reward.value=settle(p.value,selection.value,run.hard,run)
      void nextTick(()=>primary.value?.focus())
    }
  }
})
async function start() {
  if (!ready.value || !allowed.value || phase.value==='loading') return
  unlock()
  input.reset()
  reward.value=undefined
  r.value=new Run(trail.value,p.value.hard,p.value.gear,sfx)
  lastHud=0
  phase.value='loading'
  await nextTick()
  if(closed || !canvas.value) return
  try {
    if(!stage.value?.open) stage.value?.showModal()
    scene ??= createScene(canvas.value,trail.value,!p.value.high)
    scene.resize()
    draw()
    phase.value='playing'
    canvas.value.focus()
  } catch {
    phase.value='error'
  }
}
function exit() {
  input.reset()
  scene?.dispose()
  scene=undefined
  stage.value?.close()
  phase.value='lobby'
  void nextTick(()=>startButton.value?.focus())
}
async function nextTrail() {
  exit()
  selection.value++
  await nextTick()
  await start()
}
function lost(e:Event) {
  e.preventDefault()
  input.reset()
  phase.value='error'
}
function key(e:KeyboardEvent) {
  if((e.code==='Escape'||e.code==='KeyP') && !e.repeat && e.type==='keydown') {
    if (running()) pause()
    else if(phase.value==='paused') resume()
    return
  }
  if(running() && !(e.type==='keydown' && e.code==='Space' && e.target instanceof HTMLButtonElement)) input.key(e)
}
function resize() {
  if(!scene || phase.value==='error') return
  scene.resize()
  draw()
}
function time(seconds:number) {
  const ms=Math.round(seconds*1000)
  return Math.floor(ms/60000)+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0')
}
const hint = computed(()=>{
  const run=r.value, f=run.next
  if(run.crash && run.time<run.messageUntil) return run.message
  if(run.air) {
    if(run.rotating) return '后空翻  '+ Math.round(run.rotation*180/Math.PI)+'°'
    return run.canFlip ? '再按跳跃 · 后空翻' : '准备落地'
  }
  if(run.time<run.messageUntil && run.impact>0) return run.message
  if(run.gap<35 && run.closing>0) return '雪崩逼近 · 直线蹲伏'
  if(run.time<2.1) return '穿过橙旗 · 蹲伏提速'
  if(f?.kind==='jump' && f.s-run.s<34) return run.lip ? '即将腾空 · 准备翻转' : '对准蓝台 · 自动起跳'
  if(f?.kind==='rock' && f.s-run.s<32 && Math.abs(run.offset-f.offset)<3) return '避开红旗岩石'
  if(run.time<run.messageUntil) return run.message
  if(run.trail.icy(run.s)) return run.brake>.4 ? '蓝冰 · 刹车抓地' : '蓝冰 · 提前换刃'
  if(f) return ({rock:'岩石',gate:'旗门',jump:'跳台'})[f.kind]+'  '+Math.ceil(f.s-run.s)+' m'
  return '终点冲刺'
})
const turn = computed(()=>{
  const run=r.value
  const f=run.next
  // Point at a nearby gate or ramp, allowing the full width between posts.
  if(f && f.kind!=='rock' && f.s-run.s<32) {
    const diff=run.trail.center(f.s)+f.offset-run.x
    return Math.abs(diff)>f.radius-.65 ? Math.sign(diff) : 0
  }
  const diff=run.trail.center(run.s+24)-run.x
  return diff>4?1:diff< -4?-1:0
})
onMounted(()=>{
  window.addEventListener('keydown',key)
  window.addEventListener('keyup',key)
  window.addEventListener('resize',resize)
})
onUnmounted(()=>{
  closed=true
  window.removeEventListener('keydown',key)
  window.removeEventListener('keyup',key)
  window.removeEventListener('resize',resize)
  input.reset()
  scene?.dispose()
})
</script>

<template>
  <section class="frostline" aria-label="霜线疾降">
    <div v-if="phase==='lobby'" class="fl-base">
      <div class="fl-art">
        <Plate />
        <div class="fl-options" v-if="ready">
          <button :aria-pressed="p.sound" @click="p.sound=!p.sound">{{ p.sound?'音效开':'音效关' }}</button>
          <button :aria-pressed="p.high" @click="p.high=!p.high">{{ p.high?'高画质':'流畅' }}</button>
          <button :aria-pressed="p.calm" @click="p.calm=!p.calm">{{ p.calm?'减弱动效':'标准动效' }}</button>
        </div>
        <div class="fl-title">
          <h1>霜线疾降</h1>
          <span>高山速降系列赛　/　{{ p.xp }} XP</span>
        </div>
      </div>
      <SaveNotice v-if="!ready" :status="notice" @check="check" />
      <div v-else class="fl-dock">
        <nav aria-label="雪场菜单">
          <button v-for="(title,i) in titles" :key="title" :aria-pressed="page===i" @click="page=i">{{ title }}</button>
          <small>{{ saving?'保存中…':'自动保存' }}</small>
        </nav>
        <div v-if="page===0 || page===2" class="fl-pick">
          <div class="fl-list">
            <button v-for="(route,i) in routes" :key="route.code" @click="selection=i" :aria-pressed="selection===i">
              <b>0{{ i+1 }}</b>
              <span><strong>{{ route.title }}</strong><small>{{ route.note }}</small></span>
              <em>{{ unlocked(p,i) ? (route.length/1000).toFixed(2)+' km' : '待解锁' }}</em>
            </button>
          </div>
          <div class="fl-detail">
            <div class="fl-mode">
              <b>{{ trail.info.code }}</b>
              <button :aria-pressed="!p.hard" @click="p.hard=false">标准</button>
              <button :aria-pressed="p.hard" @click="p.hard=true">挑战</button>
            </div>
            <template v-if="page===0">
              <p>{{ p.hard?'雪崩加速，取消转向辅助，碰撞损失更大。':'轻微转向辅助，连续通过橙色旗门可累加分数。' }}</p>
              <ul class="fl-tasks">
                <li v-for="(goal,i) in targets" :key="goal">
                  <span :class="{earned:p.medals[selection] & 1<<i}">{{ p.medals[selection] & 1<<i?'◆':'◇' }}</span>{{ goal }}
                </li>
              </ul>
              <button v-if="allowed" class="fl-go" ref="startButton" @click="start">开始速降 <span aria-hidden="true">↗</span></button>
              <p v-else class="fl-lock">{{ selection===1?'在松风隘口完赛并通过至少 65% 旗门。':'在蓝冰裂谷完赛并通过至少 65% 旗门，且前两条雪道任一完成限时双翻。' }}</p>
            </template>
            <template v-else>
              <p>个人计时榜　/　最高分 {{ p.scores[board] }}</p>
              <ol class="fl-rank">
                <li v-for="n in 5" :key="n"><b>0{{ n }}</b>{{ p.times[board][n-1] ? time(p.times[board][n-1]/1000) : '—' }}</li>
              </ol>
            </template>
          </div>
        </div>
        <div v-else-if="page===1" class="fl-equipment">
          <section v-for="(item,i) in items" :key="item[0]">
            <small>0{{ i+1 }}　/　LV. {{ p.gear[i] }}　{{ '◆'.repeat(p.gear[i])+'◇'.repeat(3-p.gear[i]) }}</small>
            <h2>{{ item[0] }}</h2><p>{{ item[1] }}</p>
            <button :disabled="!cost(p,i) || p.xp<cost(p,i)" @click="upgrade(p,i)">
              {{ cost(p,i)?'升级 · '+cost(p,i)+' XP':'已满级' }}
            </button>
          </section>
        </div>
        <div v-else class="fl-guide">
          <section><h2>压弯与控速</h2>
            <p>A / D 或左右方向键移动重心，松开逐渐回正。也可按住画面横向拖动。提前入弯，遇蓝冰要更早换向。</p>
            <p>W / ↑ 蹲伏加速，S / ↓ 刹车增强抓地。手机可同时按住方向与动作。</p>
          </section>
          <section><h2>飞越与得分</h2>
            <p>对准蓝色箭头跳台自动腾空，或按空格起跳。离地后尽早再按一次空格翻转，太晚会摔倒。临近台沿时可提前按下翻转。触屏使用跳跃键。</p>
            <p>连续过门、翻转落稳、快速冲线都可得分。完赛后按难度分别记入个人前五。</p>
          </section>
          <section><h2>雪崩追逐</h2>
            <p>距离归零即出局。红旗标出岩石，撞击会减速，随后短暂保护。雪雾逼近时，选直线蹲伏提速。</p>
            <p>按 P 或 Esc 暂停。中途离开不结算，完赛或被追上后自动保存经验、装备与纪录。</p>
          </section>
        </div>
      </div>
    </div>
    <dialog v-else class="fl-run" ref="stage" @cancel.prevent aria-label="高山速降"
      @contextmenu.prevent @pointerup="input.up" @pointercancel="input.up" @lostpointercapture="input.up">
      <canvas ref="canvas" tabindex="-1" aria-label="雪道。左右转向，上加速，下刹车，空格跳跃或翻转，P 暂停。"
        @webglcontextlost="lost" @pointerdown="input.down($event)" @pointermove="input.move" />
      <div v-if="phase==='playing'" class="fl-hud" :data-station="Math.floor(r.s)">
        <div class="fl-panel fl-speed"><strong>{{ Math.round(r.speed*3.6) }}</strong> km/h
          <small>{{ time(r.time) }}</small>
        </div>
        <div class="fl-timer fl-panel">
          <div><b>{{ trail.info.title }}</b><span>{{ Math.floor(r.s) }} / {{ trail.info.length }} m</span></div>
          <div class="fl-line"><i :style="{width:100*r.s/trail.info.length+'%'}" /></div>
          <div><span>旗门 {{ r.gates }}/{{ trail.gates }}</span><span>{{ r.score }} 分</span></div>
        </div>
        <button class="fl-pause fl-panel" @click="pause" aria-label="暂停">Ⅱ</button>
        <div class="fl-cue" :class="{urgent:r.gap<35}">
          <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" fill="none" stroke-width="2.5"
            role="img" :aria-label="turn===1?'右弯':turn===-1?'左弯':'直行'">
            <path v-if="!turn" d="M12 22V3m-8 8 8-8 8 8"/>
            <path v-else :transform="turn===-1?'translate(24 0) scale(-1 1)':undefined" d="M4 22v-7q0-6 6-6h11m-7-7 7 7-7 7"/>
          </svg>
          {{ hint }}
        </div>
        <div class="fl-storm fl-panel" :class="{urgent:r.gap<35}">
          雪崩　<b>{{ Math.ceil(r.gap) }} m</b>
          <div class="fl-line"><i :style="{width:100*r.gap/140+'%'}"/></div>
          <small>{{ r.closing>0 ? (r.gap<35?'加速脱离！':'正在逼近') : (r.gap<35?'正在拉开':'保持领先') }}</small>
        </div>
        <div class="fl-tip">← → 压弯　↑ 蹲伏　↓ 刹车　空格 跳跃 / 翻转　P 暂停</div>
        <span class="fl-fps">{{ fps }} FPS</span>
        <div class="fl-touch">
          <button v-for="(label,cmd) in {left:'左',right:'右',brake:'刹车',tuck:'蹲伏',action:r.air?'翻转':'跳跃'}" :key="cmd"
            :data-cmd="cmd" tabindex="-1" @pointerdown.prevent="input.down($event,cmd)">{{ label }}</button>
        </div>
      </div>
      <div v-else class="fl-veil">
        <div class="fl-card">
          <small>FROSTLINE　/　{{ trail.info.title }}　·　{{ p.hard?'挑战':'标准' }}</small>
          <h2 v-if="phase==='loading'">正在准备雪道…</h2>
          <template v-else-if="phase==='error'">
            <h2>无法显示雪道</h2>
            <p>请确认浏览器已启用 WebGL 2，可尝试切换到流畅画质后重新开始。</p>
          </template>
          <template v-else>
            <h2>{{ phase==='paused'?'已暂停':r.win?'成功冲线':'被雪崩追上' }}</h2>
            <p>{{ time(r.time) }}　·　{{ Math.round(r.s) }} m　·　{{ r.score }} 分</p>
            <p>过门 {{ r.gates }}/{{ trail.gates }}　翻转 {{ r.flips }} 次　碰撞 {{ r.hits }} 次</p>
            <p v-if="reward" class="fl-winnings">+{{ reward.xp }} XP　{{ reward.best?'个人新纪录':'' }}
              {{ reward.medals?'新徽章 '+[1,2,4].filter(m=>m & reward!.medals).length+' 枚':'' }}</p>
            <p v-if="!r.win && reward">留意雪崩距离，直道蹲伏追速，入弯前松开蹲伏。</p>
            <SaveNotice v-if="!ready" :status="notice" @check="check"/>
            <template v-else>
              <button v-if="phase==='paused'" class="fl-go" ref="primary" @click="resume">继续滑行</button>
              <button v-else class="fl-go" ref="primary" @click="start">再滑一次</button>
              <button v-if="phase==='paused'" @click="start">重新开始</button>
              <button v-else-if="r.win && unlocked(p,selection+1)" @click="nextTrail">下一条雪道</button>
            </template>
          </template>
          <button v-if="phase!=='loading'" @click="exit">返回雪场</button>
        </div>
      </div>
    </dialog>
  </section>
</template>
