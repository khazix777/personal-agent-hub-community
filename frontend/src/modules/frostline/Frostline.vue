<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { useArcade, useProfile } from '../arcade/runtime'
import SaveNotice from '../arcade/SaveNotice.vue'
import Plate from './Plate.vue'
import { challengeRecord, challengeUnlocked, cost, fresh, parse, settle, settleChallenge, unlocked, upgrade } from './profile.ts'
import { routes, Trail, type Mode } from './trail.ts'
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
const events = { race:'经典速降', style:'花式连招', hunt:'限时采晶' }
const mode = ref<Mode>('race')
const trail = computed(()=>new Trail(selection.value,mode.value))
const record = computed(()=>challengeRecord(p.value,selection.value,p.value.hard))
const badges = computed(()=>mode.value==='style'?record.value.styleStars:record.value.huntStars)
const goals = computed(()=>mode.value==='style' ?
  ['花式分达到 1,200','2,400 分并连招 3 次','4,800 分、连招 4 次且高台干净落地'] :
  ['收集 3 颗晶石','收集 6 颗晶石','收集 9 颗且完整穿过一组三晶门'])
const clockLimit = computed(()=>trail.value.info.par+(p.value.hard?-3:4))
const preview = computed(()=>trail.value.features.filter(f=>f.kind==='launch'||f.kind==='thread'))
const gemCount = computed(()=>preview.value.filter(f=>f.kind==='thread').length)
const firstCrystal = computed(()=>preview.value.find(f=>f.kind==='thread')?.s)
const stars = (n:number)=>'★'.repeat(n)+'☆'.repeat(3-n)
const available = (id:number)=>mode.value==='race'?unlocked(p.value,id):challengeUnlocked(p.value,id)
const board = computed(()=>selection.value+(p.value.hard?3:0))
const allowed = computed(()=>available(selection.value))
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
      const {points,best,gems}=run.tricks
      reward.value=mode.value==='race' ? settle(p.value,selection.value,run.hard,run) :
        settleChallenge(p.value,selection.value,run.hard,mode.value,{
          win:run.win,time:run.time,points,combo:best,gems,stars:run.stars
        })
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
  if(mode.value==='race' && ['KeyQ','KeyE','KeyZ','KeyX'].includes(e.code)) return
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
    if(run.freeride) {
      const t=run.tricks
      if(t.hold && run.airtime<.35) return '立即松板 · 准备落地'
      if(t.label) return t.label+(run.rotating && !t.hold?' ＋ 空翻':'')
      if(!run.rotating && run.airtime>.65) return '按住抓板或交叉 · 落地前松开'
    }
    if(run.rotating) return '后空翻  '+ Math.round(run.rotation*180/Math.PI)+'°'
    return run.canFlip ? '再按跳跃 · 后空翻' : '准备落地'
  }
  if(run.freeride && run.time<run.messageUntil) return run.message
  if(run.freeride && f && (f.kind==='thread' || f.kind==='launch')) {
    const side=f.offset<0?'左':'右'
    const line=f.kind==='thread' ? '晶石窄道' : mode.value==='hunt' ? '紫台特技 +1.5s' : '紫台 ×1.5'
    return side+'线 · '+line+' '+Math.ceil(f.s-run.s)+' m'
  }
  if(run.time<run.messageUntil && run.impact>0) return run.message
  if(run.gap<35 && run.closing>0) return '雪崩逼近 · 直线蹲伏'
  if(run.freeride && run.time<2.1) return mode.value==='hunt'?'穿过冰晶 · 延长倒计时':'左线紫台 · 中线安全'
  if(run.time<2.1) return '穿过橙旗 · 蹲伏提速'
  if(f?.kind==='jump' && f.s-run.s<34) return run.lip ? '即将腾空 · 准备翻转' : '对准蓝台 · 自动起跳'
  if(f?.kind==='rock' && f.s-run.s<32 && Math.abs(run.offset-f.offset)<3) return '避开红旗岩石'
  if(run.time<run.messageUntil) return run.message
  if(mode.value==='style' && run.tricks.chargeUntil>run.time) return '下一招 ×1.5 · '+Math.ceil(run.tricks.chargeUntil-run.time)+' 秒'
  if(run.trail.icy(run.s)) return run.brake>.4 ? '蓝冰 · 刹车抓地' : '蓝冰 · 提前换刃'
  if(f) return ({rock:'岩石',gate:'旗门',jump:'跳台',launch:'紫台',thread:'晶门'})[f.kind]+'  '+Math.ceil(f.s-run.s)+' m'
  return '终点冲刺'
})
const turn = computed(()=>{
  const run=r.value
  const f=run.next
  // Point at a nearby gate or ramp, allowing the full width between posts.
  if(f && f.kind!=='rock' && (f.s-run.s<32 || f.kind==='launch' || f.kind==='thread')) {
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
        <div v-if="page===0 || page===2" class="fl-events" role="group" aria-label="比赛项目">
          <button v-for="(name,key) in events" :key="key" :aria-pressed="mode===key" @click="mode=key">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path v-if="key==='race'" d="M3 20 10 3m-1 3 12 2-4 8-11-2m5-5-2 4m6-3-2 4"/>
              <path v-else-if="key==='style'" d="M3 14a9 9 0 1 0 2-8L3 9m0-6v6h6m0 8 6-10"/>
              <path v-else d="m12 2 8 9-8 11-8-11zM4 11h16M12 2l-3 9 3 11 3-11z"/>
            </svg>{{ name }}
          </button>
        </div>
        <div v-if="page===0 || page===2" class="fl-pick">
          <div class="fl-list">
            <button v-for="(route,i) in routes" :key="route.code" @click="selection=i" :aria-pressed="selection===i">
              <b>0{{ i+1 }}</b>
              <span><strong>{{ route.title }}</strong><small>{{ route.note }}</small></span>
              <em>{{ available(i) ? (route.length/1000).toFixed(2)+' km' : '待解锁' }}</em>
            </button>
            <div v-if="mode!=='race'" class="fl-survey">
              <div><b>左线 · 紫台 {{ preview[0]?.s }} m</b><b>右线 · 首晶 {{ firstCrystal }} m</b></div>
              <svg viewBox="0 0 320 44" role="img" :aria-label="'分线预览，紫台 '+preview.filter(f=>f.kind==='launch').length+' 座，晶石 '+gemCount+' 颗'">
                <path d="M8 22H312" stroke="#a3c6d9" stroke-width="2" stroke-dasharray="5 4"/>
                <g v-for="f in preview" :key="f.s" :transform="'translate('+(8+304*f.s/trail.info.length)+' '+(f.offset<0?10:34)+')'">
                  <path v-if="f.kind==='launch'" fill="#f39be0" d="M-7 5 6-5V5Z"/>
                  <path v-else fill="#66e7ef" d="M0-6 3 0 0 6-3 0Z"/>
                </g>
                <circle cx="7" cy="22" r="4" fill="white"/><path d="M312 15v14m4-14v14" stroke="white" stroke-width="2"/>
              </svg>
              <small>上方左线，下方右线。走中线可绕过支线。</small>
            </div>
          </div>
          <div class="fl-detail">
            <div class="fl-mode">
              <b>{{ trail.info.code }}</b>
              <button :aria-pressed="!p.hard" @click="p.hard=false">标准</button>
              <button :aria-pressed="p.hard" @click="p.hard=true">挑战</button>
            </div>
            <template v-if="page===0">
              <template v-if="mode==='race'">
              <p>{{ p.hard?'雪崩加速，取消转向辅助，碰撞损失更大。':'轻微转向辅助，连续通过橙色旗门可累加分数。' }}</p>
              <ul class="fl-tasks">
                <li v-for="(goal,i) in targets" :key="goal">
                  <span :class="{earned:p.medals[selection] & 1<<i}">{{ p.medals[selection] & 1<<i?'◆':'◇' }}</span>{{ goal }}
                </li>
              </ul>
              </template>
              <template v-else>
                <p v-if="mode==='style'">十秒内换招并干净落地可连招，重复招式分数递减。紫台得分 ×1.5，三晶全收让下一招再乘 1.5。漏门或摔倒会断连扣分。</p>
                <p v-else>{{ clockLimit }} 秒内冲线。每晶 +1 秒，三连再加 2 秒，紫台换招并干净落地 +1.5 秒。漏门 −1 秒，撞击 −2 秒。</p>
                <p class="fl-lesson">
                  <span class="fl-keys">Q / E 左右旋 · 空格跳跃或翻转<br>按住 Z 抓板或 X 交叉板，落地前松开。</span>
                  <span class="fl-fingers">轻点左右旋，腾空后可再点翻转。<br>按住抓板或交叉，落地前松开。</span>
                </p>
                <ul class="fl-tasks">
                  <li v-for="(goal,i) in goals" :key="goal"><span :class="{earned:badges>i}">{{ badges>i?'★':'☆' }}</span>{{ goal }}</li>
                </ul>
              </template>
              <button v-if="allowed" class="fl-go" ref="startButton" @click="start">开始速降 <span aria-hidden="true">↗</span></button>
              <p v-else-if="mode!=='race'" class="fl-lock">上一条雪道任一新项目获 {{ selection }} 星，或在经典速降解锁。</p>
              <p v-else class="fl-lock">{{ selection===1?'在松风隘口完赛并通过至少 65% 旗门。':'在蓝冰裂谷完赛并通过至少 65% 旗门，且前两条雪道任一完成限时双翻。' }}</p>
            </template>
            <template v-else-if="mode!=='race'">
              <p class="fl-winnings">{{ events[mode] }}　{{ stars(badges) }}</p>
              <p v-if="mode==='style'">个人最高 {{ record.points }} 花式分　最长 {{ record.combo }} 连招</p>
              <p v-else>最多 {{ record.gems }} / {{ gemCount }} 晶石　同晶最快 {{ record.ms?time(record.ms/1000):'—' }}</p>
              <p v-for="(goal,i) in goals" :key="i">{{ badges>i?'★':'☆' }}　{{ goal }}</p>
              <button class="fl-go" @click="page=0">再去挑战</button>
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
            <p>经典速降按难度记录前五。花式和采晶可在地面按 Q / E 起跳旋转，空中按空格组合空翻。紫台腾空更久，起跳后也可按 Q / E。</p>
            <p>按住 Z 抓板或 X 交叉板，看到松开提示就收手。重复同招依次只得 45%、15%、0 分。落地前摆正，十秒内换招继续连击。</p>
          </section>
          <section><h2>雪崩追逐</h2>
            <p>距离归零即出局。红旗标出岩石，撞击会减速，随后短暂保护。雪雾逼近时，选直线蹲伏提速。</p>
            <p>限时采晶用倒计时替代雪崩。沿青色轨迹贴地穿过岩柱，三晶全收能额外加时。花式项目收齐后 12 秒内下一招额外 ×1.5。</p>
            <p>按 P 或 Esc 暂停。中途离开不结算，完赛或被追上后自动保存经验、装备与纪录。</p>
          </section>
        </div>
      </div>
    </div>
    <dialog v-else class="fl-run" ref="stage" @cancel.prevent aria-label="高山速降"
      @contextmenu.prevent @pointerup="input.up" @pointercancel="input.up" @lostpointercapture="input.up">
      <canvas ref="canvas" tabindex="-1" aria-label="雪道。左右转向，上加速，下刹车，空格跳跃或翻转，P 暂停。"
        @webglcontextlost="lost" @pointerdown="input.down($event)" @pointermove="input.move" />
      <div v-if="phase==='playing'" class="fl-hud" :class="{'fl-free':r.freeride}" :data-station="Math.floor(r.s)">
        <div class="fl-panel fl-speed"><strong>{{ Math.round(r.speed*3.6) }}</strong> km/h
          <small>{{ time(r.time) }}</small>
        </div>
        <div class="fl-timer fl-panel">
          <div><b>{{ trail.info.title }}</b><span>{{ Math.floor(r.s) }} / {{ trail.info.length }} m</span></div>
          <div class="fl-line"><i :style="{width:100*r.s/trail.info.length+'%'}" /></div>
          <div v-if="mode==='style'"><span>{{ r.tricks.points }} 分 · {{ r.tricks.combo }} 连<em v-if="r.tricks.combo" class="fl-chain" aria-label="连招剩余时间" :style="{transform:'scaleX('+Math.max(0,(r.tricks.chainUntil-r.time)/10)+')'}"/></span><b>{{ stars(r.stars) }}</b></div>
          <div v-else-if="mode==='hunt'"><span>晶石 {{ r.tricks.gems }}/{{ gemCount }}</span><b>{{ stars(r.stars) }}</b></div>
          <div v-else><span>旗门 {{ r.gates }}/{{ trail.gates }}</span><span>{{ r.score }} 分</span></div>
        </div>
        <button class="fl-pause fl-panel" @click="pause" aria-label="暂停">Ⅱ</button>
        <div class="fl-cue" :class="{urgent:r.gap<35 || r.crash>0, 'fl-lift':r.freeride && r.air}">
          <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" fill="none" stroke-width="2.5"
            role="img" :aria-label="turn===1?'右弯':turn===-1?'左弯':'直行'">
            <path v-if="!turn" d="M12 22V3m-8 8 8-8 8 8"/>
            <path v-else :transform="turn===-1?'translate(24 0) scale(-1 1)':undefined" d="M4 22v-7q0-6 6-6h11m-7-7 7 7-7 7"/>
          </svg>
          {{ hint }}
          <span v-if="r.freeride && r.air" :class="{'fl-drop':r.airtime<.35}">{{ r.airtime.toFixed(1) }}s</span>
        </div>
        <div v-if="mode==='hunt'" class="fl-storm fl-panel fl-countdown" :class="{urgent:r.remaining<10}">
          倒计时 <b>{{ r.remaining.toFixed(1) }}s</b>
          <div class="fl-line"><i :style="{width:Math.min(100,100*r.remaining/clockLimit)+'%'}"/></div>
          <small>完整晶门 {{ r.tricks.sets }} 组</small>
        </div>
        <div v-else class="fl-storm fl-panel" :class="{urgent:r.gap<35}">
          雪崩　<b>{{ Math.ceil(r.gap) }} m</b>
          <div class="fl-line"><i :style="{width:100*r.gap/140+'%'}"/></div>
          <small>{{ r.closing>0 ? (r.gap<35?'加速脱离！':'正在逼近') : (r.gap<35?'正在拉开':'保持领先') }}</small>
        </div>
        <div v-if="r.freeride" class="fl-tip">Q / E 左右旋　按住 Z 抓板 · X 交叉板　空格 跳跃 / 翻转</div>
        <div v-else class="fl-tip">← → 压弯　↑ 蹲伏　↓ 刹车　空格 跳跃 / 翻转　P 暂停</div>
        <span class="fl-fps">{{ fps }} FPS</span>
        <!-- Button handlers read the stable input controller. Only the jump label changes in flight. -->
        <div v-if="r.freeride" class="fl-touch fl-airpad" v-memo="[]">
          <button v-for="(label,cmd) in {spinLeft:'左旋',spinRight:'右旋',grab:'抓板',cross:'交叉'}" :key="cmd"
            :data-cmd="cmd" tabindex="-1" @pointerdown.prevent="input.down($event,cmd)">
            {{ label }}<small>{{ cmd==='grab'||cmd==='cross' ? '按住':'轻点' }}</small>
          </button>
        </div>
        <div class="fl-touch" v-memo="[r.air]">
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
            <h2>{{ phase==='paused'?'已暂停':r.win?'成功冲线':r.status==='timeout'?'倒计时结束':'被雪崩追上' }}</h2>
            <template v-if="r.freeride">
              <p class="fl-winnings">{{ events[mode] }}　{{ r.win?stars(r.stars):time(r.time) }}</p>
              <p v-if="mode==='style'">{{ r.tricks.points }} 花式分 · 最长 {{ r.tricks.best }} 连招 · 紫台 {{ r.tricks.pro }} 次</p>
              <p v-else>晶石 {{ r.tricks.gems }}/{{ gemCount }} · 完整晶门 {{ r.tricks.sets }} 组 · 余 {{ r.remaining.toFixed(1) }} 秒</p>
              <p v-if="r.win">{{ time(r.time) }}　{{ r.stars===3?'已达成全部目标':'下一星 · '+goals[r.stars] }}</p>
              <p v-else-if="phase==='paused'">
                <span class="fl-keys">Q / E 左右旋，Z 抓板，X 交叉板。</span><span class="fl-fingers">轻点左右旋，腾空后可再点翻转。</span>按住姿势键，落地前松开。
              </p>
            </template>
            <p v-else>{{ time(r.time) }}　·　{{ Math.round(r.s) }} m　·　{{ r.score }} 分</p>
            <p>过门 {{ r.gates }}/{{ trail.gates }}　翻转 {{ r.flips }} 次　碰撞 {{ r.hits }} 次</p>
            <p v-if="reward" class="fl-winnings">+{{ reward.xp }} XP　{{ reward.best?'个人新纪录':'' }}
              {{ reward.medals?'新徽章 '+[1,2,4].filter(m=>m & reward!.medals).length+' 枚':'' }}</p>
            <p v-if="reward && r.status==='timeout'">连收三晶可增加 5 秒。太快时先减速，穿过岩隙再蹲伏。</p>
            <p v-else-if="!r.win && reward">留意雪崩距离，直道蹲伏追速，入弯前松开蹲伏。</p>
            <SaveNotice v-if="!ready" :status="notice" @check="check"/>
            <template v-else>
              <button v-if="phase==='paused'" class="fl-go" ref="primary" @click="resume">继续滑行</button>
              <button v-else class="fl-go" ref="primary" @click="start">再滑一次</button>
              <button v-if="phase==='paused'" @click="start">重新开始</button>
              <button v-else-if="r.win && available(selection+1)" @click="nextTrail">下一条雪道</button>
            </template>
          </template>
          <button v-if="phase!=='loading'" @click="exit">返回雪场</button>
        </div>
      </div>
    </dialog>
  </section>
</template>
