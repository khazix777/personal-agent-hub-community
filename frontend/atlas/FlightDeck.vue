<script setup lang="ts">
import {ref} from 'vue'
import {directions,headings,type Heading,type Direction} from './flight'
import Icon from './Icon.vue'
const props=defineProps<{flying:boolean,canBack:boolean,readout:{
  yaw:number,pitch:number,x:number,y:number,z:number,distance:number,behind:boolean
}}>()
const emit=defineEmits<{flight:[],undo:[],align:[side:Heading],target:[],hold:[key:Direction,on:boolean],stop:[],escape:[]}>()
const expanded=ref(false)
const pressed=new Map<number,Direction>()
function hold(e:PointerEvent,key:Direction){
  if(e.button!==0) return
  e.preventDefault()
  const el=e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  pressed.set(e.pointerId,key)
  emit('hold',key,true)
}
function release(e:PointerEvent) {
  const key=pressed.get(e.pointerId)
  if(!key) return
  pressed.delete(e.pointerId)
  emit('hold',key,false)
}
function align(key:Heading){
  expanded.value=false
  emit('align',key)
}
const label=(side:Heading)=>(props.flying?'朝向':'从')+headings[side][0]+(props.flying?'方':'方观察')
const glyphs={KeyW:'↑',KeyA:'←',KeyS:'↓',KeyD:'→',KeyQ:'降',KeyE:'升'}
</script>

<template>
  <div class="deck" @keydown.esc="expanded=false;emit('escape')">
    <button class="compass" title="切换方向 · 水平方位 / 视线仰角" aria-label="六向视图" :aria-expanded="expanded" @click="expanded=!expanded">
      <svg viewBox="-30 -30 60 60" aria-hidden="true">
        <circle r="27" stroke="#5cbcf7" stroke-opacity=".38"/>
        <circle r="23" stroke="#80ccff" stroke-dasharray="1 5.02" stroke-width="3"/>
        <g :transform="'rotate('+(-readout.yaw)+')'">
          <path d="M0 -20L6 7L0 3L-6 7Z" fill="#65edff"/>
          <path d="M0 17L-4 8L0 5L4 8Z" fill="#669ac4"/>
        </g>
        <path :d="'M-18 '+(readout.pitch*.15)+'h9m18 0h9'" stroke="#ffbc63" stroke-width="2"/>
      </svg>
      <span>{{ readout.yaw }}° / {{ -readout.pitch }}°</span>
    </button>
    <aside class="directions" v-if="expanded">
      <b>{{ flying?'原地转向':'绕图观察' }}</b>
      <div>
        <button v-for="([letter],key) in headings" :key="key" :aria-label="label(key)" @click="align(key)">{{ letter }}</button>
      </div>
      <code>XYZ　{{ [readout.x,readout.y,readout.z].map(n=>n.toFixed(1)).join('　') }}</code>
      <p v-if="flying">空白拖动转头，WASD 移动，E 上升，Q 下降。Shift 加速，Esc 退出。</p>
      <p v-else>拖空白环绕，拖节点移动。双击聚焦。点击自由飞行进入图内。</p>
    </aside>
    <div class="pad" v-if="flying" aria-label="飞行方向">
      <button v-for="(name,key) in directions" :key="key" :aria-label="name" :class="key"
              :title="name+' · '+key.at(-1)" @pointerdown="hold($event,key)" @pointerup="release"
              @pointercancel="release" @lostpointercapture="release"
              @keydown.space.prevent="emit('hold',key,true)" @keyup.space.prevent="emit('hold',key,false)"
              @keydown.enter.prevent="emit('hold',key,true)" @keyup.enter.prevent="emit('hold',key,false)" @blur="emit('stop')">
        {{ glyphs[key] }}<small>{{ key.at(-1) }}</small>
      </button>
    </div>
    <div class="controls">
      <button class="launch" :aria-label="flying?'环绕观察':'自由飞行'" @click="expanded=false;emit('flight')">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M3 16L10 2L17 16L10 13Z" :transform="flying?'rotate(180 10 10)':'rotate(35 10 10)'"/>
        </svg>
        {{ flying?'环绕观察':'自由飞行' }}
      </button>
      <button @click="emit('target')" :class="{lost:readout.behind}" aria-label="聚焦目标" title="聚焦选中节点 · 数字为场景距离">
        <Icon name="focus"/>{{ readout.behind?'找回目标':'聚焦' }}
        <code>{{ readout.distance.toFixed(1) }}</code>
      </button>
      <button @click="emit('undo')" :disabled="!canBack" title="返回视角" aria-label="返回视角"><Icon name="reset"/><span>返回</span></button>
    </div>
  </div>
</template>

<style scoped>
.deck {position:absolute;inset:0;pointer-events:none;font-size:12px;color:#d3e8ff;user-select:none}
.deck button,.directions {pointer-events:auto}
.compass {position:absolute;top:8px;right:13px;padding:0;border:0;background:none;display:flex;flex-direction:column;gap:0}
.compass svg {width:50px;height:50px;fill:#031527a8}
.compass span {font:11px var(--mono);color:#b8e5ff;text-shadow:0 1px 4px #000}
.directions,.controls,.pad {background:linear-gradient(120deg,#0c2644f7,#06182eef);border:1px solid #64dbff47;
  border-radius:12px;box-shadow:0 6px 16px #0002;position:absolute}
.directions {top:79px;right:12px;width:215px;padding:12px;z-index:3}
.directions div {display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:8px 0}
.directions code {font-size:11px;color:var(--mint)}
.directions p {font-size:12px;line-height:1.6;margin:8px 0 0}
.controls {display:flex;bottom:9px;left:50%;transform:translateX(-50%);padding:4px;gap:4px;white-space:nowrap}
.controls button {padding:5px 10px;min-height:28px;font-size:12px;background:transparent;border:0}
.controls button:hover {color:var(--cyan);background:#1a3e60}
.controls button.launch {background:#145175;color:#affaff;box-shadow:inset 0 0 0 1px #43cdff57}
.controls .lost {color:var(--amber)}
.controls code {color:#9abed7;font-size:11px}
.pad {display:grid;grid-template-columns:repeat(3,1fr);grid-template-areas:'KeyQ KeyW KeyE' 'KeyA KeyS KeyD';
  left:var(--pad);bottom:11px;gap:3px;padding:4px}
.pad button {touch-action:none;min-width:40px;padding:4px;font-size:16px;line-height:1}
.pad button:active {background:#2e89ac}
.pad small {color:#8dcaf0;font:10px var(--mono)}
.pad .KeyW {grid-area:KeyW}.pad .KeyQ{grid-area:KeyQ}.pad .KeyE{grid-area:KeyE}
.pad .KeyA{grid-area:KeyA}.pad .KeyS{grid-area:KeyS}.pad .KeyD{grid-area:KeyD}
@media(max-width:1150px){.pad{bottom:55px}.controls code{display:none}}
@media(max-width:620px){
  .controls button{padding:4px 7px;min-height:30px}.controls span,.pad small{display:none}
  .pad{left:54px;bottom:54px}.compass{top:4px;right:6px}.compass svg{width:41px;height:41px}
  .directions{top:60px;right:6px}
}
</style>
