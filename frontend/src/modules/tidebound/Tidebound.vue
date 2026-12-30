<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { ArcadeClock } from '../arcade/clock'
import { SoundBank, type Effect } from '../arcade/sound'
import { useProfile } from '../arcade/runtime'
import SaveNotice from '../arcade/SaveNotice.vue'
import { Run, turnLead } from './run'
import { bindings, guide, swipe, type Key } from './guide'
import { createView, regions, regionLength } from './view'
import { equip, fresh, missions, parse, settle, skinCosts, upgrade, upgradeCost } from './progress'
import './tide.css'

const {profile:p,ready,notice,saving,check}=useProfile('tidebound',fresh,parse)
type State='menu'|'play'|'pause'|'lost'|'learned'
const state=ref<State>('menu')
const page=ref<'行装'|'航志'|'设置'|'玩法'|''>('')
const sections=['行装','航志','玩法','设置'] as const
const names=['朱绡','青羽','暮雪']
const skills=['引潮','澄镜','掣风']
const abilities=['磁吸日铢','吸收一次撞击','加速、免伤和自动转向']
const canvas=ref<HTMLCanvasElement>()
const run=shallowRef(new Run(1))
// The four stops use exactly the same bridge, actions and hit windows as
// live play. Practice never writes a result or spends currency.
const practice=ref(false)
const stops=[
  {at:14.5,key:'up',cue:'上滑或按 ↑，跃过浪槛'},
  {at:34,key:'down',cue:'下滑或按 ↓，穿过垂闸'},
  {at:50,key:'left',cue:'左滑或按 ←，绕开礁塔'},
  {at:75,key:'right',cue:'右滑或按 →，锁定转弯'}
]
const lesson=ref(0)
const waiting=ref(false)
const prompt=computed(()=>guide(run.value))
const region=computed(()=>regions[Math.floor(run.value.distance/regionLength)%3])
const act=computed(()=>{
  const r=run.value
  return r.over?'caught':r.stumble?'stumble':r.jump?'jump':r.slide?'slide':
    ((r.planned && r.seg.length-r.along<turnLead)||(r.turns && r.along<turnLead))?'turn':'run'
})
const settings=computed(()=>missions(p.value))
const reward=ref(0),record=ref(false),error=ref(''),fps=ref(0)
const clock=new ArcadeClock(), audio=new SoundBank()
let view:ReturnType<typeof createView>|undefined
let raf=0,last=-1,due=0,stamp=0,frames=0,fall=0
let touch:{id:number,x:number,y:number}|null=null
const running=()=>state.value==='play' && !run.value.over
function step(dt:number) {
  if(waiting.value) return
  run.value.step(dt)
  const stop=stops[lesson.value]
  if(practice.value && stop && run.value.distance>=stop.at) waiting.value=true
}

function halt() {
  cancelAnimationFrame(raf)
  clock.reset()
  touch=null
  last=-1
  frames=0
  fps.value=0
}
function frame(now:number) {
  if(state.value!=='play' || !view) return
  const r=run.value
  const ended=r.over
  clock.advance(now,step,running)
  if(last>=0 && now+.5<due && !r.over) {
    raf=requestAnimationFrame(frame)
    return
  }
  const elapsed=last<0?0:Math.max(0,now-last)
  if(last<0) stamp=now
  const interval=1000/p.value.target
  due=last<0 || now-due>=interval ? now+interval : due+interval
  last=now
  if(now-stamp>=750) {
    fps.value=Math.round(frames*1000/(now-stamp))
    frames=0
    stamp=now
  }
  frames++
  if(p.value.sound) for (const sound of r.events) audio.play(sound as Effect)
  r.events.length=0
  if(r.over) {
    if(!ended && !practice.value) {
      record.value=r.score>p.value.best
      reward.value=settle(p.value,r)
    }
    fall=p.value.reduced?1:Math.min(1,fall+elapsed/680)
  }
  view.draw(r,p.value,elapsed,fall)
  triggerRef(run)
  if (practice.value && r.distance>90.2) {
    state.value='learned'
    halt()
  } else if (waiting.value) {
    halt()
  } else if(fall===1) {
    state.value='lost'
    halt()
  } else raf=requestAnimationFrame(frame)
}

function begin(resume=false,training=false) {
  if(!ready.value || saving.value || !canvas.value || page.value || error.value) return
  if(p.value.sound) audio.unlock()
  try {
    view ??= createView(canvas.value)
    view.resize()
  } catch {
    error.value='无法启动 3D 画面，请使用支持 WebGL 2 的浏览器并开启硬件加速。'
    return
  }
  halt()
  if(!resume) {
    practice.value=training
    lesson.value=0
    waiting.value=false
    run.value=new Run(Math.floor(Math.random()*0x100000000),p.value.levels)
    fall=reward.value=0
  }
  state.value='play'
  if(document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if(!waiting.value) raf=requestAnimationFrame(frame)
}

function pause() {
  if(state.value!=='play') return
  halt()
  state.value=run.value.over?'lost':'pause'
}
function pauseOnTouch(e:PointerEvent) {
  // A browser can suppress the synthetic click on the first tap after a swipe.
  // Only accept a primary touch released over this button, never a drag away.
  if(e.isPrimary && e.pointerType==='touch' &&
    document.elementFromPoint(e.clientX,e.clientY)===e.currentTarget) pause()
}
function pauseOnClick(e:MouseEvent) {
  // A synthesized touch click may still target the button after a short drag out.
  if(!('pointerType' in e) || e.pointerType!=='touch') pause()
}
function camp() {
  halt()
  page.value=''
  state.value='menu'
}
function input(key:Key) {
  if(!running() || error.value) return
  if(practice.value) {
    if(!waiting.value || stops[lesson.value]?.key!==key) return
    waiting.value=false
    lesson.value++
    raf=requestAnimationFrame(frame)
  }
  run.value.input(key)
  triggerRef(run)
}
function keyboard(e:KeyboardEvent) {
  if(error.value || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
  if(page.value) {
    if(e.key==='Escape') page.value=''
    return
  }
  if(e.key==='Escape' || e.code==='KeyP') {
    if(!e.repeat) {
      if(state.value==='pause') begin(true)
      else pause()
    }
    return
  }
  if(!running()) return
  const key=bindings[e.code]
  if(!key || (e.target instanceof HTMLButtonElement && e.code==='Space')) return
  e.preventDefault()
  if(!e.repeat) input(key)
}
function down(e:PointerEvent) {
  if(!running() || !e.isPrimary || e.button!==0) return
  touch={id:e.pointerId,x:e.clientX,y:e.clientY}
  canvas.value?.setPointerCapture(e.pointerId)
}
function move(e:PointerEvent) {
  if(!touch || e.pointerId!==touch.id) return
  const key=swipe(e.clientX-touch.x,e.clientY-touch.y)
  if(key) {touch=null;input(key)}
}
function up(e:PointerEvent) {
  if(touch?.id!==e.pointerId) return
  move(e)
  touch=null
}
function visibility() { if(document.hidden) pause() }
function resize() {
  if(!view || state.value==='menu') return
  view.resize()
  view.draw(run.value,p.value,0,fall)
}
function contextLost(e:Event) {
  e.preventDefault()
  pause()
  error.value='图形设备连接中断。请刷新页面，读取最后一次成功保存的进度。'
}
function sound() {
  p.value.sound=!p.value.sound
  if(!p.value.sound) audio.close()
  else {audio.unlock();audio.play('loot')}
}
onMounted(()=>{
  // Some browsers align pointermove to the next RAF. Accept the earliest
  // uncoalesced sample when available. move() consumes the pointer only once.
  canvas.value?.addEventListener('pointerrawupdate',move as EventListener,{passive:true})
  window.addEventListener('keydown',keyboard)
  window.addEventListener('resize',resize)
  window.addEventListener('blur',pause)
  window.addEventListener('pagehide',pause)
  document.addEventListener('visibilitychange',visibility)
})
onUnmounted(()=>{
  halt()
  canvas.value?.removeEventListener('pointerrawupdate',move as EventListener)
  window.removeEventListener('keydown',keyboard)
  window.removeEventListener('resize',resize)
  window.removeEventListener('blur',pause)
  window.removeEventListener('pagehide',pause)
  document.removeEventListener('visibilitychange',visibility)
  view?.dispose()
  audio.close()
})
</script>

<template>
  <section class="tb-game" aria-label="潮痕" :data-state="state" :data-region="region" :data-action="act"
    :data-next="prompt.next" :data-eta="prompt.eta.toFixed(3)" :data-direction="prompt.direction"
    :data-lane="run.lane" :data-distance="Math.floor(run.distance)" :data-turns="run.turns"
    :data-balance="p.coins" :data-skin="p.skin" :data-magnet-level="p.levels[0]" :class="{reduced:p.reduced}">
    <canvas ref="canvas" data-testid="tide-scene" aria-label="云桥跑道。上下滑动跳跃和滑铲，左右滑动横移或转弯"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="touch=null"
      @webglcontextlost="contextLost" />
    <div v-if="state==='menu'" class="tb-home" :inert="!!page || !ready || !!error">
      <div class="tb-nav">
        <RouterLink to="/apps">‹　应用中心</RouterLink>
        <span>◆　{{ p.coins }} 日铢</span>
      </div>
      <div class="tb-title">
        <div class="tb-pre">海 崖 群 岛　 /　 无 尽 追 逐</div>
        <h1>潮痕</h1>
        <div class="tb-en">TIDEBOUND</div>
        <div class="tb-stats">最远 <b>{{ p.distance }} m</b>　 · 　最高 <b>{{ p.best }}</b></div>
        <button class="tb-primary" :disabled="!ready || saving || !!error" @click="begin()">开始奔跑</button>
      </div>
      <div class="tb-tools">
        <button v-for="s in sections" :key="s" :disabled="!ready" @click="page=s">{{ s }}</button>
      </div>
    </div>
    <template v-else>
      <div class="tb-live" :class="{hit:run.stumble && !p.reduced,rush:run.dash && !p.reduced}">
        <div class="tb-top">
          <div class="tb-score">
            <small>{{ region }}　/　{{ run.score }} 分</small>
            <strong>{{ Math.floor(run.distance) }} <i>m</i></strong>
            <b>◆ {{ run.coins }} <span v-if="run.bonus">×2</span></b>
          </div>
          <div class="tb-risk" :class="{near:run.gap<3}">
            <div>噬潮　{{ run.gap.toFixed(1) }} m</div>
            <div class="tb-track"><i :style="{width:run.gap/6*100+'%'}" /></div>
          </div>
          <button v-if="state==='play'" class="tb-pause" aria-label="暂停" @pointerup="pauseOnTouch" @click="pauseOnClick">Ⅱ</button>
        </div>
        <div v-if="prompt.visible && !run.over && (!practice || waiting)" class="tb-cue" :class="{urgent:prompt.urgent,locked:run.planned}">
          <div><b>{{ prompt.symbol }}</b> {{ prompt.label }}　{{ Math.ceil(prompt.distance) }} m</div>
          <small>{{ waiting ? stops[lesson]?.cue : prompt.detail }}</small>
        </div>
        <div v-if="run.feedback" class="tb-feedback" role="status">{{ run.feedback }}</div>
        <div class="tb-boost">
          <span v-if="run.queued">{{ run.queued==='up'?'已接跳跃':'已接滑铲' }}</span>
          <span v-if="run.magnet">引潮 · {{ Math.ceil(run.magnet) }}s</span>
          <span v-if="run.shield">护盾 · {{ Math.ceil(run.shield) }}s</span>
          <span v-if="run.dash">冲刺 · {{ Math.ceil(run.dash) }}s</span>
        </div>
        <div class="tb-foot">
          <span>{{ run.speed.toFixed(1) }} m/s</span>
          <span v-if="!run.turns" class="tb-guide"><span class="tb-pc">方向键</span><span class="tb-phone">滑动</span>　↑ 跳　↓ 滑　← → {{ run.inTurn?'转弯':'横移' }}</span>
          <span v-else>{{ run.turns }} 次转弯 · {{ run.perfects }} 次完美</span>
          <span>{{ practice ? '跟练 '+Math.min(4,lesson+1)+'/4' : (fps || '–')+' FPS' }}</span>
        </div>
      </div>
      <div v-if="state==='learned'" class="tb-backdrop">
        <div class="tb-sheet tb-result">
          <span class="tb-pre">云 桥 跟 练　 /　 4 · 4</span>
          <h2>跟练完成</h2>
          <p>已掌握跳跃、滑铲、横移和转弯。</p>
          <button class="tb-primary" @click="begin()">开始奔跑</button>
          <button @click="camp">返回营地</button>
        </div>
      </div>
      <div v-if="state==='pause' || state==='lost'"  class="tb-backdrop">
        <div class="tb-sheet tb-result">
          <span class="tb-pre">{{ region }}　 /　{{ state==='pause'?'休 整':record?'新 纪 录':'航 程 结 束' }}</span>
          <h2>{{ state==='pause'?'已暂停':run.reason }}</h2>
          <p class="tb-total">{{ Math.floor(run.distance) }} m　·　{{ run.score }} 分</p>
          <p>{{ run.turns }} 次转弯　 {{ run.perfects }} 次完美闪避</p>
          <p class="tb-coin">◆ {{ run.coins }} 日铢 <span v-if="reward">　+ {{ reward }} 任务奖励</span></p>
          <small v-if="state==='pause'">返回营地将放弃本次未结算航程</small>
          <button class="tb-primary" :disabled="!ready || saving" @click="begin(state==='pause')">
            {{ state==='pause'?'继续奔跑':'再跑一次' }}
          </button>
          <button :disabled="!ready || saving" @click="camp">返回营地</button>
        </div>
      </div>
    </template>

    <div v-if="page" class="tb-backdrop" @click.self="page=''">
      <div role="dialog" aria-modal="true" :aria-label="page" class="tb-sheet">
        <header><h2>{{ page }}</h2><span v-if="page==='行装'">◆ {{ p.coins }} 日铢</span><button aria-label="关闭" @click="page=''">×</button></header>
        <template v-if="page==='行装'">
          <div class="tb-outfits">
            <button v-for="(name,i) in names" :key="name" :data-dye="i" :class="{chosen:p.skin===i}"
              :disabled="saving || p.skin===i || (!(p.owned & (1<<i)) && p.coins<skinCosts[i])"
              :aria-label="(p.owned & (1<<i)?'穿戴':'解锁')+name" @click="equip(p,i)">
              <i></i>{{ name }}<small>{{ p.skin===i?'穿戴中':(p.owned & (1<<i))?'穿戴':'◆ '+skinCosts[i] }}</small>
            </button>
          </div>
          <div class="tb-row" v-for="(name,i) in skills" :key="name">
            <div><b>{{ name }}　{{ p.levels[i] }}/3</b><small>{{ abilities[i] }} · {{ [7+1.5*p.levels[0],12+2.5*p.levels[1],3.8+.8*p.levels[2]][i].toFixed(1) }} 秒</small></div>
            <button :aria-label="'升级'+name" :disabled="saving || p.coins<upgradeCost(p.levels[i])" @click="upgrade(p,i)">
              {{ p.levels[i]===3?'已满级':'升级 ◆ '+upgradeCost(p.levels[i]) }}
            </button>
          </div>
        </template>
        <template v-if="page==='航志'">
          <p>完成 {{ p.runs }} 次　·　最远 {{ p.distance }} m　·　最高 {{ p.best }} 分</p>
          <div class="tb-row" v-for="m in settings" :key="m.label">
            <div><b>{{ m.label }}</b><small>{{ Math.min(m.value,m.goal) }} / {{ m.goal }}</small></div>
            <span class="tb-coin">{{ m.value>=m.goal?'已领取':'◆ '+m.reward }}</span>
          </div>
          <small>首次达成时自动结算。记录保存在本机当前账号中。</small>
        </template>
        <template v-if="page==='设置'">
          <div class="tb-row">显示帧率目标<div>
            <button v-for="f in [60,120]" :key="f" :aria-pressed="p.target===f" @click="p.target=f">{{ f }}</button>
          </div></div>
          <div class="tb-row">画质<div>
            <button v-for="(q,i) in ['自动','省电','精细']" :key="q" :aria-pressed="p.quality===i" @click="p.quality=i">{{ q }}</button>
          </div></div>
          <div class="tb-row">减少动态效果<button :aria-pressed="p.reduced" @click="p.reduced=!p.reduced">{{ p.reduced?'已开':'已关' }}</button></div>
          <div class="tb-row">音效<button :aria-pressed="p.sound" @click="sound">{{ p.sound?'已开':'已关' }}</button></div>
          <small>实际帧率取决于设备和屏幕。自动画质会按帧耗时调节分辨率。减动关闭镜头倾斜、震动和环境飘动。</small>
        </template>
        <template v-if="page==='玩法'">
          <p>带着日轮跑过云桥。噬潮会在失误后逼近，连续失误会被追上。</p>
          <div class="tb-row"><b>↑ 跳　↓ 滑</b><span>越过浪槛，滑过垂闸</span></div>
          <div class="tb-row"><b>← → 横移</b><span>在直桥上躲开礁塔</span></div>
          <div class="tb-row"><b>« » 转向</b><span>转弯提示出现后按方向锁定</span></div>
          <div class="tb-row"><b>岔路二选一</b><span>主动选左日铢翻倍，选右跨道得盾</span></div>
          <p>手机向相应方向轻扫一次。跳跃或滑铲将结束时，可提前输入下一个动作。键盘用方向键或 WASD，空格跳跃，Esc 或 P 暂停。</p>
          <small>提示变金色时行动。首个错过的转弯可紧急救回，此后请用护盾或冲刺化解。连续完美闪避可加分。</small>
          <button class="tb-primary" style="margin-top:16px" @click="page='';begin(false,true)">开始跟练</button>
          <small>在四个动作前停下等你操作，跟练不计成绩。</small>
        </template>
      </div>
    </div>
    <div v-if="!ready || error" class="tb-backdrop">
      <div v-if="error" class="tb-sheet"><p>{{ error }}</p><RouterLink to="/apps">返回应用中心</RouterLink></div>
      <SaveNotice v-else :status="notice" @check="check" />
    </div>
    <div v-if="saving" role="status" class="tb-saving">正在保存</div>
  </section>
</template>
