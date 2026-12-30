<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { actions, labels, octant, type Action, type Axis, type Button, type Controls } from './input'

const props=defineProps<{controls:Controls;mode:'play'|'settings';active:boolean}>()
const punches:Button[]=['lp','lk','hp','hk','roll','throw']
const choosing=ref<Action>()
const message=ref('')
const revision=ref(0)
const flashes=new Map<Button,number>()
const playing=computed(()=>props.mode==='play' && props.active)
let owner:number | undefined
let stickRect:DOMRect | undefined
let lastPoint:{x:number;y:number} | undefined

// Controls is shared with the non-reactive simulation. Only redraw the panel
// in response to actual input changes, independently of the frame counter.
const panel=computed(()=>{
  void revision.value
  const {x,y}=props.controls.direction()
  const travel=x&&y?53:75
  return {
    x,y,
    knob:{transform:'translate('+x*travel+'%,'+y*travel+'%)'},
    keys:actions.map(id=>({id,label:labels[id],key:props.controls.binding(id)})),
    buttons:punches.map((id,i)=>({id,symbol:'ABCD'[i],label:labels[id],key:props.controls.binding(id),
      lit:flashes.has(id) || props.controls.down(id)})),
  }
})
function clear() {
  props.controls.clear()
  owner=stickRect=lastPoint=undefined
  for (const id of flashes.values()) window.clearTimeout(id)
  flashes.clear()
  revision.value++
}
function flash(id:Action) {
  const button=id as Button
  if (punches.includes(button)) {
    window.clearTimeout(flashes.get(button))
    flashes.set(button,window.setTimeout(()=>{
      flashes.delete(button)
      revision.value++
    },100))
  }
  revision.value++
}
function press(source:string|number,id:Action) {
  props.controls.press(source,id)
  flash(id)
}
function release(source:string|number) {
  if (source===owner) owner=stickRect=lastPoint=undefined
  props.controls.release(source)
  revision.value++
}
function pointer(e:PointerEvent,id?:Button) {
  if (!playing.value || e.button!==0 || (!id && owner!==undefined)) return
  e.preventDefault()
  const target=e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  if (id) press(e.pointerId,id)
  else {
    owner=e.pointerId
    stickRect=target.getBoundingClientRect()
    drag(e)
  }
}
function drag(e:PointerEvent) {
  if (!playing.value || owner!==e.pointerId || !stickRect) return
  // Walk the contact segment across the octants. Even if the browser sends
  // just the two endpoints of a quick swipe, it crosses a diagonal zone.
  const box=stickRect
  const px=(e.clientX-box.left)*2/box.width-1
  const py=(e.clientY-box.top)*2/box.height-1
  const scale=Math.max(1,Math.hypot(px,py))
  const point={x:px/scale,y:py/scale}
  const prev=lastPoint ?? point
  const steps=Math.max(1,Math.ceil(Math.hypot(prev.x-point.x,prev.y-point.y)*6))
  const before=props.controls.direction()
  for (let j=1;j<=steps;j++) {
    const d=octant(prev.x+(point.x-prev.x)*j/steps,prev.y+(point.y-prev.y)*j/steps)
    props.controls.point(owner,d.x,d.y)
  }
  lastPoint=point
  const {x,y}=props.controls.direction()
  if (x!==before.x || y!==before.y) revision.value++
}
function accessibleClick(e:MouseEvent,id:Button) {
  if (e.detail || !playing.value) return
  press('accessible',id)
  release('accessible')
}

function listen(id:Action) {
  choosing.value=id
  message.value='按下新的「'+labels[id]+'」键，Esc 取消。'
}
function resetKeys() {
  choosing.value=undefined
  props.controls.restore()
  message.value='已恢复默认键位。'
  revision.value++
}
function keydown(e:KeyboardEvent) {
  if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return
  if (props.mode==='settings' && choosing.value) {
    if (e.code==='Tab') {
      choosing.value=undefined
      message.value=''
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.repeat) return
    const id=choosing.value
    if (e.code==='Escape') {
      choosing.value=undefined
      message.value='已取消。'
      return
    }
    const other=props.controls.action(e.code)
    if (!props.controls.bind(id,e.code)) {
      message.value='请选择字母、数字或空格。P 用于暂停。'
      return
    }
    choosing.value=undefined
    message.value=labels[id]+' 已改为 '+props.controls.binding(id)+
      (other && id!==other?'，'+labels[other]+' 已换到 '+props.controls.binding(other):'')+'。'
    revision.value++
    return
  }
  if (!playing.value || (e.target instanceof HTMLElement &&
    (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) return
  const action=props.controls.action(e.code)
  const numeric=/^Numpad[1-9]$/.test(e.code)
  if (!action && !numeric) return
  e.preventDefault()
  if (e.repeat) return
  if (action) press(e.code,action)
  else {
    const n=Number(e.code.at(-1))-1
    props.controls.point(e.code,(n%3-1) as Axis,(1-Math.floor(n/3)) as Axis)
    revision.value++
  }
}
function keyup(e:KeyboardEvent) {
  if (playing.value && (props.controls.action(e.code)||/^Numpad[1-9]$/.test(e.code))) release(e.code)
}
function hidden(){if(document.hidden)clear()}
watch([()=>props.mode,()=>props.active],()=>{
  choosing.value=undefined
  message.value=''
  clear()
},{flush:'sync'})
onMounted(()=>{
  window.addEventListener('keydown',keydown,true)
  window.addEventListener('keyup',keyup)
  window.addEventListener('blur',clear)
  document.addEventListener('visibilitychange',hidden)
})
onBeforeUnmount(()=>{
  window.removeEventListener('keydown',keydown,true)
  window.removeEventListener('keyup',keyup)
  window.removeEventListener('blur',clear)
  document.removeEventListener('visibilitychange',hidden)
  clear()
})
</script>

<template>
  <section v-if="mode==='settings'" class="wind-binding" aria-label="键盘映射">
    <div class="wind-map">
      <button v-for="key in panel.keys" :key="key.id" type="button"
        :aria-pressed="choosing===key.id" :data-bind="key.id" @click="listen(key.id)">
        {{ key.label }}<kbd>{{ choosing===key.id?'…':key.key }}</kbd>
      </button>
    </div>
    <div class="wind-map-foot">
      <p role="status">{{ message || '选择一项后按新键，重复键位会互换。方向键与数字小键盘始终可用。' }}</p>
      <button type="button" @click="resetKeys">恢复默认键位</button>
    </div>
    <p v-if="!controls.persistent">浏览器未允许本地保存，设置在本次游戏内有效。</p>
  </section>
  <div v-else class="wind-stick" role="group" aria-label="格斗操作" :inert="!active" @contextmenu.prevent>
    <div class="wind-dial" data-stick role="group" aria-label="八向摇杆，可拖动或使用方向键"
      @pointerdown="pointer($event)" @pointermove="drag" @pointerup="release($event.pointerId)"
      @pointercancel="release($event.pointerId)" @lostpointercapture="release($event.pointerId)">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="45" fill="none" stroke="#e6c78266" stroke-dasharray="1 3.04"/>
        <path v-for="i in 8" :key="i" :transform="'rotate('+i*45+' 50 50)'"
          :d="i%2?'M46 15 50 10 54 15 50 14Z':'M43 17 50 8 57 17 50 14Z'"
          :fill="i%2?'#89b1c6':'#ffdb91'"/>
      </svg>
      <i :style="panel.knob" :class="{active:panel.x||panel.y}"></i>
    </div>
    <div class="wind-stick-guide">
      <div><kbd v-for="key in panel.keys.slice(0,4)" :key="key.id">{{ key.key }}</kbd> 或方向键</div>
      <span>后退防守 · 斜下蹲防</span>
    </div>
    <div class="wind-buttons">
      <button v-for="b in panel.buttons" :key="b.id" :data-key="b.id" :aria-label="b.label"
        :class="{lit:b.lit}" type="button"
        @pointerdown="pointer($event,b.id)" @pointerup="release($event.pointerId)"
        @lostpointercapture="release($event.pointerId)" @pointercancel="release($event.pointerId)"
        @click="accessibleClick($event,b.id)">
        <small v-if="b.symbol" aria-hidden="true">{{ b.symbol }}</small>
        <kbd>{{ b.key }}</kbd><span>{{ b.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.wind-stick,
.wind-binding {
  --line:#bb9b65;
  --cool:#8de9f3;
  color:#eaf4ff;
  width:100%;
  box-sizing:border-box;
}
.wind-stick *,
.wind-binding * {box-sizing:border-box}
.wind-stick {
  display:flex;align-items:center;justify-content:center;gap:clamp(12px,3vw,46px);
  height:112px;flex:none;padding:3px 12px;
  user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  -webkit-tap-highlight-color:transparent;
}
.wind-dial {
  position:relative;flex:none;display:grid;place-items:center;
  width:104px;aspect-ratio:1;border-radius:50%;
  background:radial-gradient(circle,#060f1c 0 28%,#162c44 30%,#0c182b 63%,#1e3953 68%);
  border:1px solid var(--line);
  box-shadow:inset 0 0 0 3px #050f20,inset 0 1px 5px 4px #35537688,0 5px 14px #02050d;
  touch-action:none;cursor:grab;
}
.wind-dial svg,.wind-dial i {position:absolute;pointer-events:none}
.wind-dial svg {width:100%;height:100%;inset:0}
.wind-dial i {
  width:35%;aspect-ratio:1;border-radius:50%;border:1px solid #d2e6e9;
  background:radial-gradient(circle at 36% 24%,#9bcee1 1%,#387795 32%,#143751 69%,#102239 76%);
  box-shadow:0 3px 4px 2px #020a15b8,inset 0 -2px 4px #0a172d;
}
.wind-dial i.active {border-color:white;box-shadow:0 0 12px #62f9ff9c}
.wind-stick-guide {font-size:13px;color:#b5c7da;white-space:nowrap;line-height:2.2}
.wind-stick-guide span {color:#efd59d}
.wind-stick-guide kbd,.wind-buttons kbd,.wind-binding kbd {
  display:inline-grid;place-items:center;
  color:var(--cool);border:1px solid #79adc966;background:#05142ae8;
  font:600 14px/1.25 ui-monospace,monospace;
  padding:3px 5px;min-width:24px;border-radius:5px;
}
.wind-stick-guide kbd {margin-right:4px}
.wind-buttons {
  display:grid;grid-template-columns:repeat(6,minmax(0,1fr));
  gap:clamp(6px,1vw,14px);width:min(56vw,630px);
}
.wind-buttons button,.wind-binding button {
  cursor:pointer;color:#f0f8ff;font:600 15px/1.25 system-ui,sans-serif;
  background:linear-gradient(#1c3755,#0d2138);
  border:1px solid #6296b9;border-radius:9px;
  text-align:center;letter-spacing:.05em;white-space:nowrap;
  box-shadow:inset 0 1px #98c9f12e,0 2px 0 #050a14;
}
.wind-buttons button {
  --tint:#8bdfea;position:relative;
  display:flex;flex-direction:column;align-items:center;justify-content:center;
  border-radius:15% 7% 15% 7%;gap:6px;
  color:var(--tint);border-color:color-mix(in srgb,var(--tint) 56%,#142636);
  background:linear-gradient(145deg,color-mix(in srgb,var(--tint) 19%,#0d2138),#0d2036 59%,#091427);
  min-width:0;min-height:0;padding:3px;height:78px;touch-action:none;
  box-shadow:inset 0 1px #c3eeff46,inset 0 -5px #060f1d80,0 3px 6px #030a15;
}
.wind-buttons button[data-key^="h"] {--tint:#ffce89}
.wind-buttons button[data-key="roll"],.wind-buttons button[data-key="throw"] {--tint:#d0c7f1}
.wind-buttons kbd {font-size:16px;min-width:30px;color:inherit}
.wind-buttons button>small {position:absolute;top:5px;left:6px;font:italic 700 11px/1 system-ui,sans-serif;color:var(--tint)}
.wind-buttons button>span {color:#f1f8ff}
.wind-buttons button.lit,.wind-buttons button:active {
  border-color:#feedd4;box-shadow:inset 0 0 18px #90ffff40,0 0 10px #42e5ff58;
  transform:translateY(2px);
}
.wind-binding button:focus-visible,.wind-buttons button:focus-visible {outline:3px solid #fdeda8;outline-offset:2px}
.wind-map {display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px}
.wind-map button {display:flex;justify-content:space-between;align-items:center;min-height:46px;padding:8px 12px}
.wind-map button[aria-pressed="true"] {border-color:#ffe3a0;color:#ffe3a0;background:#4c3628}
.wind-map-foot {display:flex;align-items:center;gap:8px;margin-top:10px;justify-content:space-between}
.wind-map-foot button {padding:9px 11px;color:#f3da9f;border-color:var(--line);font-size:14px}
.wind-binding p {margin:0;font-size:13px;color:#d7e5f0;line-height:1.55}
@media (max-width:860px) {
  .wind-stick-guide {display:none}
  .wind-buttons {width:calc(100% - 140px)}
}
@media (max-width:660px) {
  .wind-stick {height:clamp(134px,42vw,180px);padding:6px 8px;gap:10px}
  .wind-dial {width:min(34vw,148px)}
  .wind-buttons {width:calc(100% - min(34vw,148px) - 10px);grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
  .wind-buttons button {height:clamp(55px,17vw,74px);font-size:15px;gap:3px}
  .wind-buttons button[data-key="roll"] {grid-row:1;grid-column:3}
  .wind-buttons kbd {font-size:12px;padding:1px 4px}
}
@media (max-height:550px) and (orientation:landscape) {
  .wind-stick {
    height:100%;width:100%;padding:0 .7vw;gap:0;align-items:center;
    justify-content:space-between;pointer-events:none;
  }
  .wind-dial,.wind-buttons {pointer-events:auto}
  .wind-stick-guide {display:none}
  .wind-dial {width:min(16.6vw,56dvh)}
  .wind-buttons {width:16.6vw;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
  .wind-buttons button[data-key="roll"] {grid-row:auto;grid-column:auto}
  .wind-buttons button {height:min(22dvh,72px);font-size:clamp(12px,1.9vw,16px);gap:3px}
  .wind-buttons kbd {font-size:12px;padding:1px 4px}
}
@media (max-width:960px) {
  .wind-buttons button>small {top:4px;left:4px;font-size:10px}
  .wind-buttons button>small+kbd {margin-left:7px}
}
@media (pointer:coarse) and (max-width:960px), (max-height:280px) {
  .wind-buttons kbd {display:none}
  .wind-buttons button>small {display:block;position:static;font-size:13px}
}
</style>
