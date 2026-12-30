<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { SoundBank } from '../../arcade/sound'
import { Controls } from './input'
import { roster } from './moves'
import { modes, type Mode, type Setup } from './play'
import { difficulties, type Difficulty } from './rival'
import { portraits } from './media'
import Manual from './Manual.vue'
import Stick from './Stick.vue'
import Arena from './Arena.vue'
import './wind.css'

const props=defineProps<{reduced:boolean;audio:boolean}>()
defineEmits<{legacy:[]}>()
const controls=new Controls()
const strict=ref(false)
function toggleInput(){
  controls.clear()
  controls.strict=strict.value=!strict.value
}
const sound=new SoundBank()
const audible=ref(props.audio)
const quiet=ref(false)
const mode=ref<Mode>(0)
const rank=ref<Difficulty>(0)
const sides=['1P','CPU']
const side=ref(0)
const slot=ref(0)
const order=ref<[number[],number[]]>([[0,1,2],[3,5,4]])
const counts=computed(()=>mode.value===1?3:1)
const current=computed(()=>order.value[side.value][slot.value])
const panel=ref<'keys'|'manual'|''>('')
const setup=shallowRef<Setup>()
const intro=[
  '一局定胜负。后退站防，斜后下蹲防。近身用投技破防。',
  '点选出战位，再选角色。击败对手后回复 120 体力，保留能量，守到最后。',
  '从贴身连段开始。可看输入履历、命中判定，逐招练习。'
]
function select(kind:number){
  const list=order.value[side.value]
  const old=list.indexOf(kind)
  if(old>=0)list[old]=list[slot.value]
  list[slot.value]=kind
  if(slot.value+1<counts.value)slot.value++
}
function swapMode(i:number){
  mode.value=i as Mode
  slot.value=side.value=0
}
function toggle(){
  audible.value=!audible.value
  if(audible.value){sound.unlock();sound.play('hit')}
  else sound.close()
}
function start(){
  if(audible.value)sound.unlock()
  setup.value={mode:mode.value,difficulty:rank.value,order:[[...order.value[0]],[...order.value[1]]],
    seed:Math.floor(Math.random()*0x100000000)}
}
function shortcut(e:KeyboardEvent){
  if(e.defaultPrevented||setup.value||e.repeat)return
  if(e.code==='Escape')panel.value=''
}
onMounted(()=>window.addEventListener('keydown',shortcut))
onBeforeUnmount(()=>{
  window.removeEventListener('keydown',shortcut)
  sound.close()
})
</script>

<template>
  <section class="cw" aria-label="星炉对决 · 长风擂台">
    <Arena v-if="setup" :setup="setup" :controls="controls" :sound="sound"
      :audio="audible" :reduce="reduced||quiet" @leave="setup=undefined"/>
    <div v-else class="cw-lobby">
      <header class="cw-row cw-nav">
        <h1>星炉对决 <small>长风擂台</small></h1>
        <button @click="panel='manual'">出招表</button>
        <button @click="panel='keys'">设置</button>
        <button @click="$emit('legacy')">合成竞技</button>
        <RouterLink to="/">首页</RouterLink>
      </header>
      <div class="cw-selector">
        <div class="cw-row cw-tabs" role="group" aria-label="玩法">
          <button v-for="(name,i) in modes" :key="i" :aria-pressed="mode===i" @click="swapMode(i)">
            <small>{{ ['1 V 1','3 V 3','LAB'][i] }}</small>{{ name }}
          </button>
        </div>
        <div class="cw-duel">
          <div v-for="(team,s) in order" :key="s" class="cw-side" :class="{cpu:s}">
            <img :src="portraits[team[s===side?slot:0]]" alt="">
            <div class="cw-caption">
              <small>{{ sides[s] }}　{{ roster[team[s===side?slot:0]].style }}</small>
              <h2>{{ roster[team[s===side?slot:0]].name }}</h2>
            </div>
          </div>
          <div class="cw-seal" aria-hidden="true"><i>VS</i></div>
        </div>
        <div class="cw-pairs">
          <div v-for="(team,s) in order" :key="s" class="cw-row">
            <b>{{ sides[s] }}</b>
            <button v-for="(k,i) in team.slice(0,counts)" :key="i" :aria-pressed="s===side && i===slot"
              :aria-label="sides[s]+'第'+(i+1)+'位 '+roster[k].name" @click="side=s;slot=i">
              <small v-if="mode===1">{{ i+1 }}</small>{{ roster[k].name }}
            </button>
          </div>
        </div>
        <div class="cw-cast" role="group" :aria-label="'选择'+sides[side]+'第'+(slot+1)+'位'">
          <button v-for="(kit,i) in roster" :key="kit.name" :style="{'--tint':kit.color}" :aria-pressed="i===current"
            :aria-label="'选择'+kit.name" @click="select(i)">
            <img :src="portraits[i]" alt=""><b>{{ kit.name }}</b><small>{{ kit.style.split(' ')[0] }}</small>
          </button>
        </div>
        <div class="cw-row cw-actions">
          <div v-if="mode!==2" class="cw-row" role="group" aria-label="对手难度">
            <button v-for="(d,i) in difficulties" :key="d" :aria-pressed="i===rank"
              @click="rank=i as Difficulty">{{ d }}</button>
          </div>
          <p>{{ intro[mode] }}</p>
          <button class="cw-primary" @click="start">{{ mode===2?'开始训练':'开始对战' }}<span aria-hidden="true">❯</span></button>
        </div>
      </div>
      <div v-if="panel" class="cw-shade" @click.self="panel=''">
        <div class="cw-card" role="dialog" aria-modal="true" :aria-label="panel==='keys'?'操作设置':'出招表'">
          <Manual v-if="panel==='manual'" :kind="current" :controls="controls" @close="panel=''"/>
          <template v-else>
            <div class="cw-row">
              <h2>操作设置</h2>
              <button :aria-pressed="audible" @click="toggle">音效{{ audible?'开':'关' }}</button>
              <button :aria-pressed="reduced||quiet" :disabled="reduced" @click="quiet=!quiet">减少动态</button>
              <button class="cw-primary" @click="panel=''">完成</button>
            </div>
            <p class="cw-input">
              <button :aria-pressed="strict" @click="toggleInput">{{ strict?'严格搓招':'键盘辅助' }} ⇄</button>
              {{ strict?'按标准方向出招，含斜向。':'依次按下、前、拳即可前搓。' }} 仅本次键盘操作，触屏仍按标准。
            </p>
            <Stick :controls="controls" mode="settings" active/>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>
