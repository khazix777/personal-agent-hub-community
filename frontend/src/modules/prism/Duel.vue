<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, nextTick, watch } from 'vue'
import { useArcade } from '../arcade/runtime'
import { CD, CORE_REACH, HEAVY, LIMIT, REACH, SKILLS, createBattle, tick, type Battle, type Fighter, type Input } from './battle'
import { names, elements, combo } from './guide'
import { Theatre } from './render'
import type { Profile } from './progress'

const props=defineProps<{p:Profile,stage:number,images:HTMLImageElement[],lesson:boolean,reduce:boolean}>()
const emit=defineEmits<{finish:[battle:Battle],restart:[],leave:[],trained:[]}>()
const {kind,gear,core,ranks,partner,squad}=props.p
const b=createBattle(props.lesson?1:props.stage,{kind,gear,core,level:ranks[gear]||0},squad?partner:undefined)
const theatre=new Theatre()
const field=ref<HTMLCanvasElement>()
const pauseControl=ref<HTMLButtonElement>()
const resumeControl=ref<HTMLButtonElement>()
const paused=ref(false)
const running=ref(false)
const ended=ref(false)
const tutorial=ref(0)
const lessons=[
  '按住 D 前进，直到蓝色射程线变绿。',
  '靠近对手，按住 J 发动普攻。',
  '按住 K 用职业技破防，挂上元素印记。',
  '5 秒内按住 L 符核，触发联动或共鸣。',
  '按 I 格挡普攻和符核。命中前一刻按下可反震。',
  '按空格闪避重击，配合方向键控制落点。'
]
if(squad) lessons.push('按 U 与伙伴换位，后备角色也能恢复冷却。')
const trained=computed(()=>props.lesson && tutorial.value>=lessons.length)
const mapping:Record<string,keyof Input>={KeyA:'left',KeyD:'right',ArrowLeft:'left',ArrowRight:'right',
  KeyJ:'attack',KeyK:'skill',KeyL:'core',KeyI:'guard',Space:'dash',KeyU:'swap'}
const controls: {id:keyof Input,key:string,label:string}[]=[
  {id:'left',key:'A',label:'后退'}, {id:'right',key:'D',label:'前进'},
  {id:'guard',key:'I',label:'格挡'}, {id:'dash',key:'空格',label:'闪避'},
  {id:'attack',key:'J',label:'普攻'}, {id:'skill',key:'K',label:'重击'}, {id:'core',key:'L',label:'符核'}
]
if(squad) controls.push({id:'swap',key:'U',label:'换人'})
const held=new Map<string|number,keyof Input>()
const input:Input={}
let tap:Input={}
let queued:'skill'|'core'|'attack'|undefined
let ttl=0
let context:CanvasRenderingContext2D|null=null
let finishedTimer=0, hudTime=-1, fall=0
function status(f:Fighter) {
  return [f.shield?'盾 '+f.shield:'',f.stun?'眩晕':'',f.slow?'减速':'',f.burn?'灼烧':'',f.charged?'蓄能':'',
    f.aura?elements[f.element]+'印 '+f.aura.toFixed(1):''].filter(Boolean).join(' · ')
}
function snapshot(){
  const me=b.left[0],foe=b.right[0], gap=foe.x-me.x
  return {
    sides:[b.left,b.right].map(([f,reserve])=>({
      kind:f.kind,name:names[f.kind],hp:f.hp,max:f.maxHp,guard:f.guard,status:status(f),
      reserve: reserve ? names[reserve.kind]+' '+reserve.hp : ''
    })),
    combo:combo(me.kind,me.core),
    timer:Math.max(0,Math.ceil(LIMIT-b.time)), plan:foe.plan,
    threat:foe.casting && gap<=foe.range?(foe.casting==='skill'?'破防 · 闪避':'可格挡')+' '+foe.windup.toFixed(1)+'s':'',
    keys:controls.map(({id,key,label})=>{
      const reach=id==='attack'?REACH[me.kind]:id==='skill'?HEAVY[me.kind]:id==='core'?CORE_REACH:Infinity
      const cd=id==='left'||id==='right'||id==='guard'?0:me.cd[id]
      return {id,key,label:id==='skill'?SKILLS[me.kind]:id==='core'?elements[me.core]+'核':label,
        hint:cd>0?cd.toFixed(1)+'s':id==='swap'&&!b.left[1]?.hp?'阵亡':gap>reach?'靠近':id==='guard'?'按住':id==='skill'?'破防':'',
        pressed:!!input[id], fill:cd?cd/CD[id as keyof typeof CD]:0}
    })
  }
}
const hud=ref(snapshot())
const game=useArcade({
  running:()=>running.value && !paused.value,
  sound:()=>props.p.sound,
  pause,
  step(dt){
    if(ended.value) { fall+=dt; return }
    // Carry a short tap over to the next simulation tick even between two frames.
    const command={...input,...tap}
    // Briefly buffer a follow-up tapped during a windup or recovery.
    if(queued && ttl>0) command[queued]=true
    ttl--
    tick(b,command)
    if(queued && (b.left[0].casting===queued || ttl<=0 || command.swap || command.dash)) queued=undefined
    tap={}
    const hero=b.left[0], foe=b.right[0]
    for(const ev of b.events){
      theatre.add(ev,b.time)
      if(ev.type==='hit') game.sfx(ev.side?'hurt':'hit')
      if(ev.type==='combo'||ev.type==='phase') game.sfx('boom')
      if(ev.type==='swap'||ev.type==='block') game.sfx('power')
    }
    if(props.lesson){
      // Practice has no reward. Restore health and leave time for each action.
      hero.hp=hero.maxHp
      foe.hp=foe.maxHp
      if(b.time>80) b.time=0
      const done=[foe.x-hero.x<=REACH[hero.kind] && command.right,
        hero.casting==='attack',hero.casting==='skill',hero.casting==='core',
        hero.action==='guard',hero.dashTime>0,b.events.some(e=>!e.side&&e.type==='swap')]
      if(done[tutorial.value]) {
        tutorial.value++
        game.sfx('loot')
        if(trained.value) {
          paused.value=true
          resetInput()
          void nextTick(()=>resumeControl.value?.focus())
        }
      }
    }
    if(b.result!=='playing'){
      ended.value=true
      resetInput()
      game.sfx(b.result==='win'?'win':'lose')
      finishedTimer=window.setTimeout(()=>emit('finish',b),550)
    }
  },
  draw(){
    if(context) theatre.draw(context,props.images,b,props.reduce,fall)
    if(b.time-hudTime>=1/25 || b.time<hudTime || ended.value){
      hud.value=snapshot()
      hudTime=b.time
    }
  }
})
function resetInput(){
  held.clear()
  queued=undefined
  for(const k of Object.keys(input) as (keyof Input)[]) delete input[k]
  tap={}
}
function pause(){
  if(paused.value||ended.value) return
  paused.value=true
  resetInput()
  void nextTick(()=>resumeControl.value?.focus())
}
function resume(){
  game.unlock()
  paused.value=false
  void nextTick(()=>pauseControl.value?.focus({preventScroll:true}))
}
function press(key:string|number,id:keyof Input) {
  if(paused.value||ended.value) return
  game.unlock()
  held.set(key,id)
  input[id]=tap[id]=true
  if(id==='attack'||id==='skill'||id==='core'){
    queued=id
    ttl=32
  }
}
function release(key:string|number) {
  const id=held.get(key)
  if(!id) return
  held.delete(key)
  input[id]=[...held.values()].includes(id)
}
function pointer(e:PointerEvent,id:keyof Input) {
  if(e.button!==0) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  press(e.pointerId,id)
}
function down(e:KeyboardEvent) {
  if(e.ctrlKey||e.metaKey||e.altKey||ended.value||trained.value) return
  if(e.code==='Escape'||e.code==='KeyP'){
    e.preventDefault()
    if(!e.repeat) paused.value?resume():pause()
  } else if(mapping[e.code]&&!paused.value){
    e.preventDefault()
    if(!e.repeat) press(e.code,mapping[e.code])
  }
}
function up(e:KeyboardEvent){release(e.code)}
function click(e:MouseEvent,id:keyof Input){
  if(e.detail===0 && !paused.value) tap[id]=true
}
onMounted(()=>{
  running.value=true
  context=field.value!.getContext('2d')
  if(context) theatre.draw(context,props.images,b,props.reduce,fall)
  window.addEventListener('keydown',down)
  window.addEventListener('keyup',up)
  pauseControl.value?.focus({preventScroll:true})
})
watch(()=>props.p.sound,on=>{if(on) game.unlock()})
onUnmounted(()=>{
  clearTimeout(finishedTimer)
  window.removeEventListener('keydown',down)
  window.removeEventListener('keyup',up)
})
</script>

<template>
  <div class="duel" :data-mode="lesson?'training':'campaign'">
    <div class="pf-row battle-header" :inert="paused">
      <span>{{ lesson?'演武教学':'第 '+stage+' 关' }} · {{ squad?'双人接力':'单人决斗' }}</span>
      <span class="rate">{{ game.fps.value }} FPS</span>
      <button ref="pauseControl" @click="pause">暂停 <kbd>P</kbd></button>
    </div>
    <div class="stage">
      <canvas ref="field" width="1600" height="840" role="img" aria-label="蚀日天阙对战场，左侧我方，右侧对手"></canvas>
      <div class="hud">
        <div v-for="(s,i) in hud.sides" :key="i" class="fighter" :class="{opponent:i}">
          <i class="face" aria-hidden="true" :style="{backgroundPosition:s.kind*25+'% 0'}"></i>
          <div class="pf-row"><strong>{{ s.name }}</strong><span>{{ s.hp }} / {{ s.max }}</span></div>
          <div class="life"><i :style="{width:(s.hp/s.max*100)+'%'}"></i></div>
          <div class="posture"><i :style="{width:s.guard+'%'}"></i></div>
          <small v-if="s.reserve">后备　{{ s.reserve }}</small>
          <small v-if="s.status">{{ s.status }}</small>
        </div>
        <div class="timer">{{ lesson?'∞':hud.timer }}</div>
      </div>
      <div class="tell" :class="{danger:hud.threat}" role="status">{{ hud.threat||('敌策 · '+hud.plan) }}</div>
    </div>
    <div class="lesson" v-if="lesson && !trained" role="status">{{ tutorial+1 }}/{{ lessons.length }}　{{ lessons[tutorial] }}</div>
    <div class="pf-mobile-advice" v-if="!lesson">
      <strong>{{ hud.combo }}</strong>
      <span>靠近后按住普攻，在五秒内接职业技与符核。</span>
      <span>格挡普攻与符核，闪避破防重击。</span>
    </div>
    <div class="commands" :inert="paused">
      <button v-for="key in hud.keys" :key="key.id" :data-key="key.id" :aria-label="key.label"
        :class="{held:key.pressed}" :style="{'--cool':(key.fill*100)+'%'}" @pointerdown="pointer($event,key.id)"
        @pointerup="release($event.pointerId)" @pointercancel="release($event.pointerId)" @lostpointercapture="release($event.pointerId)"
        @contextmenu.prevent @click="click($event,key.id)">
        <kbd>{{ key.key }}</kbd><b>{{ key.label }}</b><small>{{ key.hint }}</small>
      </button>
    </div>
    <div v-if="paused" class="veil">
      <div class="pf-modal compact" role="dialog" aria-modal="true" aria-labelledby="duel-pause">
        <small>PRISM FOUNDRY</small>
        <h2 id="duel-pause">{{ trained?'演武完成':'对决已暂停' }}</h2>
        <p>蓝线是普攻射程，变绿即可出手。看准敌方预警，格挡普攻与符核，闪避破防重击。</p>
        <p>快速连用职业技和符核，五秒内命中两种元素会引发联动。倒计时结束时，队伍剩余生命比例更高的一方获胜，平局判负。</p>
        <p v-if="!lesson">离开或重开会放弃本场进度，保留已结算的奖励。</p>
        <div class="pf-row">
          <button v-if="!trained" ref="resumeControl" class="pf-gold" @click="resume">继续对决</button>
          <button v-else ref="resumeControl" class="pf-gold" @click="emit('trained')">正式挑战</button>
          <button @click="emit('restart')">重新开始</button><button @click="emit('leave')">返回备战</button>
        </div>
      </div>
    </div>
  </div>
</template>
