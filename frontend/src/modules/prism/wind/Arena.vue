<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { SoundBank } from '../../arcade/sound'
import { fighters, portraits } from './media'
import { Cast } from './cast'
import type { Controls } from './input'
import { getMove, roster } from './moves'
import { HP, LIMIT } from './fight'
import { Match, guards, command, keys, history, modes, type Setup } from './play'
import { difficulties } from './rival'
import { Scene } from './scene'
import Manual from './Manual.vue'
import Notation from './Notation.vue'
import Stick from './Stick.vue'

const props=defineProps<{setup:Setup;controls:Controls;sound:SoundBank;audio:boolean;reduce:boolean}>()
defineEmits<{leave:[]}>()
let game=new Match(props.setup)
let scene=new Scene()
const cast=new Cast(fighters)
const bench=ref<string[]>([])
const standby=ref('')
const training=props.setup.mode===2
const view=ref<HTMLCanvasElement>()
let c:CanvasRenderingContext2D
let sheets:CanvasImageSource[]=[]
let handle=0,previous=0,carry=0,burst=0,count=0,since=0,serial=0
const interval=1000/60
const phase=ref<'loading'|'failed'|'ready'|'live'|'ko'|'next'|'result'>('loading')
const panel=ref<'pause'|'manual'|''>('')
let fromPause=false
const active=computed(()=>phase.value==='live' && !panel.value)
const hp=ref([HP,HP])
const guard=ref([100,100])
const meter=ref([100,100])
const clock=ref(75)
const round=ref(1)
const fps=ref(0)
const mode=ref(0)
const free=ref(true)
const boxes=ref(false)
const kinds=ref(game.f.players.map(p=>p.kind))
const me=computed(()=>roster[kinds.value[0]])
const lesson=ref(0)
const course=computed(()=>me.value.combos[lesson.value])
const stepMoves=computed(()=>course.value.ids.map(id=>getMove(kinds.value[0],id)))
const input=ref('')
const hint=ref('')
const success=ref(false)
const stepIndex=ref(0)
const face=ref(1)
const nextKeys=computed(()=>{
  const m=stepMoves.value[stepIndex.value]
  return m && !props.controls.strict?keys(m,face.value,props.controls):''
})
const last=shallowRef<typeof game.coach.last>()
const damage=ref(0)
const status=ref('')
const best=ref(0)
const banners=ref(['',''])
const hits=ref([0,0])
const until=[0,0]
const bannerUntil=[0,0]
let lastEntry=-1
const headline=ref('')
const sideLabel=['1P','CPU']
function refresh(){
  const f=game.f
  clock.value=Math.ceil((LIMIT-f.elapsed)/60)
  for(const p of f.players){
    const i=p.side
    hp.value[i]=p.hp
    guard.value[i]=Math.round(p.guard)
    meter.value[i]=p.meter
    if(p.combo>0){
      hits.value[i]=p.combo
      until[i]=f.frame+24
    }else if(f.frame>until[i])hits.value[i]=0
    if(f.frame>bannerUntil[i])banners.value[i]=''
  }
  if(!training)return
  const p=f.players[0],coach=game.coach
  if(lastEntry!==(p.reader.history.at(-1)?.frame??0)){
    lastEntry=p.reader.history.at(-1)?.frame??0
    input.value=p.reader.history.slice(-12).map(history).join(' ')
  }
  face.value=p.face
  hint.value=coach.hint
  status.value=coach.status
  last.value=coach.last
  best.value=coach.best
  damage.value=coach.damage
  stepIndex.value=coach.confirmed
  success.value=coach.success
}
function tick(){
  scene.prepare(game.f)
  game.tick(props.controls.read())
  const f=game.f
  scene.events(f)
  for(const e of f.events){
    const special=e.move?.type==='super'
    if(props.audio){
      if(e.type==='hit')props.sound.play(special?'boom':e.side?'hurt':'hit')
      if(e.type==='block'||e.type==='clash')props.sound.play('shot')
      if(e.type==='start' && special)props.sound.play('power')
    }
    if(e.type==='start'||e.type==='reject'||e.type==='counter'||e.type==='break'||e.type==='block'||e.type==='clash'){
      const i=e.type==='block'||e.type==='break'?1-e.side:e.side
      banners.value[i]=e.text
      bannerUntil[i]=f.frame+(special?61:40)
    }
  }
  if(f.winner!==-1){
    phase.value='ko'
    props.controls.clear()
    headline.value=f.elapsed>=LIMIT?'时间到':f.winner===2?'双 KO':'K.O.'
    burst=0
  }
}
function render(alpha=1,end=0){
  scene.draw(c,game.f,sheets,alpha,props.reduce,boxes.value,end)
}
// Freeze the finished canvas before retiring the outgoing sheet. This does
// not advance the match or start the next countdown on the player's behalf.
function warmNext(){
  const id=serial
  const pair=props.setup.order.map((team,s)=>team[game.index[s]+Number(game.f.winner!==s)])
  const names=pair.map(i=>roster[i].name).join(' 对 ')
  sheets=[]
  standby.value=names+' · 准备中'
  void cast.load(pair).then(()=>{
    if(id===serial)standby.value=names+' · 已就绪'
  },()=>{if(id===serial)standby.value='点击下一场重新载入'})
}
function animate(now:number){
  handle=0
  if(panel.value)return
  const elapsed=previous?now-previous:0
  const dt=Math.min(100,elapsed)
  previous=now
  if(phase.value==='ready'){
    burst+=dt
    if(burst>=840){phase.value='live';burst=0}
  }else if(phase.value==='live'){
    if(!since)since=now
    else count++
    if(now-since>800){
      fps.value=Math.round(1000*count/(now-since))
      count=0
      since=now
    }
    carry+=dt
    if(carry>=interval){
      do{tick();carry-=interval}while(carry>=interval && active.value)
      refresh()
    }
    render(carry/interval)
  }else if(phase.value==='ko'){
    // Only the still intermission uses wall time. Combat stays at 60 Hz.
    burst+=burst<460?dt:elapsed
    if(burst<460)render(1,Math.min(1,Math.max(0,(burst-150)/260)))
    else if(game.result===-1 && !standby.value)warmNext()
    if(burst>=1300){
      phase.value=game.result===-1?'next':'result'
      if(phase.value==='result' && props.audio)props.sound.play(game.result===0?'win':'lose')
      return
    }
  }else return
  handle=requestAnimationFrame(animate)
}
function resume(){
  panel.value=''
  if(handle)cancelAnimationFrame(handle)
  previous=since=count=0
  handle=requestAnimationFrame(animate)
  view.value?.focus({preventScroll:true})
}
function pause(){
  if(panel.value || !['ready','live'].includes(phase.value))return
  props.controls.clear()
  panel.value='pause'
}
function manual(){
  fromPause=panel.value==='pause'
  props.controls.clear()
  panel.value='manual'
}
function close(){
  if(panel.value==='manual' && fromPause)panel.value='pause'
  else resume()
}
function shortcuts(e:KeyboardEvent){
  if(e.repeat || e.defaultPrevented || !['Escape','KeyP'].includes(e.code))return
  if(panel.value)close()
  else pause()
}
function hidden(){if(document.hidden)pause()}
function reset(){
  props.controls.clear()
  game.reset(lesson.value)
  hits.value=[0,0]
  banners.value=['','']
  lastEntry=-1
  scene=new Scene()
  scene.prepare(game.f)
  refresh()
  render()
  view.value?.focus({preventScroll:true})
}
function changeGuard(){
  mode.value=(mode.value+1)%guards.length
  game.guard=mode.value
  reset()
}
function cycle(){
  lesson.value=(lesson.value+1)%me.value.combos.length
  reset()
}
async function prepare(){
  const id=++serial
  if(handle)cancelAnimationFrame(handle)
  panel.value=''
  props.controls.clear()
  phase.value='loading'
  round.value=game.rounds.length+1
  kinds.value=game.f.players.map(p=>p.kind)
  standby.value=''
  bench.value=props.setup.order.map((team,s)=>team.slice(game.index[s]+1).map(i=>roster[i].name).join(' · '))
  hits.value=[0,0]
  banners.value=['','']
  carry=burst=0
  scene=new Scene()
  scene.prepare(game.f)
  sheets=[]
  refresh()
  try {
    const pics=await cast.load(kinds.value)
    if(id!==serial)return
    sheets=pics
    render()
    phase.value=training?'live':'ready'
    resume()
    hidden()
  }catch{if(id===serial)phase.value='failed'}
}
function restart(){
  game=new Match(props.setup)
  mode.value=lesson.value=0
  free.value=true
  lastEntry=-1
  void prepare()
}
function next(){if(game.advance())void prepare()}
onMounted(()=>{
  c=view.value!.getContext('2d')!
  void prepare()
  window.addEventListener('keydown',shortcuts)
  window.addEventListener('blur',pause)
  document.addEventListener('visibilitychange',hidden)
})
onBeforeUnmount(()=>{
  serial++
  cast.clear()
  if(handle)cancelAnimationFrame(handle)
  props.controls.clear()
  window.removeEventListener('keydown',shortcuts)
  window.removeEventListener('blur',pause)
  document.removeEventListener('visibilitychange',hidden)
})
</script>

<template>
  <div class="cw-arena" :class="{practice:training}" :data-state="phase" :data-round="round">
    <header class="cw-row cw-tools">
      <strong>{{ modes[setup.mode] }}<small v-if="!training">　{{ difficulties[setup.difficulty] }} · 第 {{ round }} 场</small></strong>
      <small class="cw-fps">{{ fps||'—' }} FPS</small>
      <template v-if="training">
        <button :disabled="!active" @click="changeGuard">{{ guards[mode] }}</button>
        <button :disabled="!active" :aria-pressed="free" @click="free=!free;game.free=free">无限气</button>
        <button :disabled="!active" :aria-pressed="boxes" @click="boxes=!boxes">判定框</button>
        <button :disabled="!active" @click="reset">重置</button>
      </template>
      <button :disabled="!active" @click="manual">出招表</button>
      <button :disabled="!active" @click="pause">暂停</button>
    </header>
    <div class="cw-field">
      <canvas ref="view" width="1600" height="840" tabindex="-1" aria-label="月门擂台"/>
      <div v-for="(k,s) of kinds" :key="s" v-memo="[k,hp[s],guard[s],meter[s],banners[s],hits[s],bench[s]]" class="cw-hud" :class="{cpu:s}" :data-hp="hp[s]" :data-meter="meter[s]">
        <div class="cw-face"><img :src="portraits[k]" alt=""></div>
        <div class="cw-name">{{ sideLabel[s] }}　{{ roster[k].name }}
          <small v-if="setup.mode===1">{{ bench[s] }}</small>
          <b>{{ hp[s] }}</b>
        </div>
        <div class="cw-bar health"><i :style="{transform:'scaleX('+hp[s]/HP+')'}"></i></div>
        <div class="cw-bar shield"><i :style="{transform:'scaleX('+guard[s]/100+')'}"></i></div>
        <div class="cw-banner">{{ banners[s] }}</div>
        <div v-if="hits[s]>1" class="cw-hits">{{ hits[s] }} <small>连击</small></div>
        <div class="cw-gauge">
          <strong>{{ Math.floor(meter[s]/100) }}</strong>
          <div v-for="i in 3" :key="i" class="cw-bar"><i :style="{transform:'scaleX('+Math.min(1,Math.max(0,meter[s]/100-i+1))+')'}"></i></div>
        </div>
      </div>
      <div class="cw-time">{{ training?'∞':clock }}</div>
      <div v-if="phase==='ready'||phase==='ko'" class="cw-ko">{{ phase==='ready'?'第 '+round+' 场':headline }}</div>
    </div>
    <div v-if="training" class="cw-lab">
      <div class="cw-row cw-sequence">
        <button :disabled="!active" @click="cycle">{{ course.name }} {{ lesson+1 }}/{{ me.combos.length }} ⇢</button>
        <span v-for="(m,i) in stepMoves" :key="m.id" :class="{done:i<stepIndex,now:i===stepIndex}"><Notation :text="command(m,face)"/> <small>{{ m.name }}</small></span>
        <b class="cw-hint" :class="{done:success}" role="status"><kbd v-if="nextKeys">{{ nextKeys }}</kbd>{{ hint||course.tip }}</b>
      </div>
      <div class="cw-readout">
        <b><Notation v-if="input" :text="input"/><template v-else>方向履历 · A 轻拳 B 轻脚 C 重拳 D 重脚</template></b>
        <span v-if="last">{{ last.name }} · {{ status }}　起 {{ last.startup }} / 判 {{ last.active }} / 收 {{ last.recovery }}</span>
        <span v-else>后退防守 · 投技破防</span>
        <span>伤害 {{ damage }} · 最高 {{ best }} 连</span>
      </div>
    </div>
    <div class="cw-pad">
      <Stick :controls="controls" mode="play" :active="active"/>
    </div>
    <div v-if="panel||['loading','failed','next','result'].includes(phase)" class="cw-shade">
      <div class="cw-card" :class="{compact:panel!=='manual'}" role="dialog" aria-modal="true" aria-label="对战菜单">
        <Manual v-if="panel==='manual'" :kind="kinds[0]" :controls="controls" @close="close"/>
        <template v-else-if="panel==='pause'">
          <h2>已暂停</h2>
          <button class="cw-primary" @click="resume">继续对战</button>
          <button @click="manual">出招表</button>
          <button @click="restart">重新开始</button>
        </template>
        <template v-else-if="phase==='loading'||phase==='failed'">
          <h2>{{ phase==='loading'?'选手入场…':'人物图集载入失败' }}</h2>
          <button v-if="phase==='failed'" @click="prepare">重试</button>
        </template>
        <template v-else>
          <h2>{{ phase==='result'?['胜利','惜败','平局'][game.result]:['我方守擂','对方守擂','双方换人'][game.f.winner] }}</h2>
          <div v-for="(r,i) in game.rounds" :key="i" class="cw-score">
            <span :class="{done:r.winner===0}">{{ roster[r.kinds[0]].name }}　{{ r.hp[0] }}</span>
            <small>第 {{ i+1 }} 场</small>
            <span :class="{done:r.winner===1}">{{ r.hp[1] }}　{{ roster[r.kinds[1]].name }}</span>
          </div>
          <small v-if="phase==='next'" role="status">{{ standby }}</small>
          <button v-if="phase==='next'" class="cw-primary" @click="next">下一场</button>
          <button v-else class="cw-primary" @click="restart">再战一局</button>
        </template>
        <button v-if="panel!=='manual'" @click="$emit('leave')">返回选人</button>
      </div>
    </div>
  </div>
</template>
