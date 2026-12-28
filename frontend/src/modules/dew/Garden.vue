<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { collect, createBattle, plant, remove, step, tileHint } from './battle'
import { beasts, levels, plants } from './catalog'
import { campaign, code } from './progress'
import { position, renderer, spade, type Cell } from './render'
import { useArcade } from '../arcade/runtime'
import Portrait from './Portrait.vue'
import Icon from './Icon.vue'
import Panel from './Panel.vue'

const props = defineProps<{
  index:number, deck:number[], rank:number, locked:boolean, saving:boolean, outcome:{amber:number, newSeed:number}
}>()
const emit = defineEmits<{win:[hearts:number], back:[won:boolean], prepare:[index:number]}>()
const sound = defineModel<boolean>('sound',{required:true})
const level = levels[props.index]
const canvas = ref<HTMLCanvasElement>()
const state = ref<'ready'|'playing'|'paused'|'won'|'lost'>('ready')
const selected = ref(-1)
const speed = ref(1)
const message = ref('')
let world = createBattle(props.index,props.deck,props.rank,Math.random()*4294967296)
let paint:ReturnType<typeof renderer> | undefined
let hover:Cell | undefined
let until=0
let guide:Cell | undefined
let lastHud=-1

function snapshot() {
  const boss = world.enemies.find(e=>beasts[e.id].boss)
  return {
    wave:world.wave, enemies:world.enemies.length, energy:world.energy, hearts:world.hearts, kills:world.kills,
    cd:world.cd.map(Math.ceil), drops:world.drops.length, units:world.units.length,
    time:Math.floor(world.time), next:Math.ceil(world.nextIn),
    boss:boss ? beasts[boss.id].name+' · '+Math.ceil(100*boss.hp/boss.maxHp)+'%' : '',
  }
}
const hud = shallowRef(snapshot())
function publish() {
  lastHud=world.time
  if (world.time>=until) message.value=''
  if (props.index===0 && props.deck.includes(1)) {
    const row = [2,1,3].find(r=>!world.units.some(u=>u.row===r && u.id===1))
    const col = [1,2,0,3,4,5,6,7].find(k=>!world.units.some(u=>u.row===row && u.col===k))
    guide = row===undefined || col===undefined ? undefined : { row,col }
  }
  hud.value=snapshot()
}

const hint = computed(() => {
  const h = hud.value
  if (message.value) return message.value
  if (selected.value===spade) return '点选要移除的植物，返还一半露水。'
  if (props.index===0 && guide && (selected.value===-1 || selected.value===1)) {
    if (selected.value===-1) return '每种一株都要先选种子。选绯羽草，再点发光的田格。'
    if (h.cd[1]) return '种子冷却中，倒计时结束后继续种下一行。'
    return '点发光的田格种下绯羽草，守住三条花径。'
  }
  if (props.index!==0 && !h.wave && selected.value===-1) return '右侧数字是各路未来 5 秒的来袭数，红色表示首领。'
  if (h.drops) return '点击露滴或按 E 收集，每滴多得 5 点。5 秒后自动收取。'
  if (selected.value>=0) return plants[selected.value].name+' · '+plants[selected.value].desc
  return props.index===0 ? '在左边种蜜铃兰收露水，前排放岩鳞果抵挡变异兽。' : level.desc
})

function draw() {
  if (world.time-lastHud>=.075 || world.energy!==hud.value.energy) publish()
  paint?.(selected.value,hover,guide)
}
function tick(dt:number) {
  const kills=world.kills, hearts=world.hearts, wave=world.wave
  for (let i=0;i<speed.value;i++) step(world,dt)
  if (world.status!=='playing') {
    state.value=world.status
    if (world.status==='won') emit('win',world.hearts)
    sfx(world.status==='won'?'win':'lose')
    publish()
  } else if (world.hearts<hearts) sfx('hurt')
  else if (world.kills>kills) sfx('hit')
  else if (world.wave>wave) sfx('power')
}
function pause() {
  if (state.value!=='playing') return
  publish()
  state.value='paused'
}
watch(() => props.locked, locked => {
  if (locked) pause()
})
function resume() {
  if (props.locked) return
  if (state.value!=='paused') return
  unlock()
  state.value='playing'
  canvas.value?.focus({preventScroll:true})
}
const { fps, unlock, sfx } = useArcade({
  running:()=>!props.locked && state.value==='playing', step:tick, draw, pause, sound:()=>sound.value,
})
function reset() {
  selected.value=-1
  message.value=''
  until=0
  hover=undefined
  speed.value=1
  unlock()
  if (state.value!=='ready') world=createBattle(props.index,props.deck,props.rank,Math.random()*4294967296)
  paint=renderer(canvas.value!,world)
  publish()
  draw()
  state.value='playing'
  canvas.value?.focus({preventScroll:true})
}

function say(text:string) {
  message.value=text
  until=world.time+1.4
}
function choose(id:number) {
  unlock()
  selected.value = id===spade && selected.value===spade ? -1 : id
  message.value=''
  canvas.value?.focus({preventScroll:true})
}
function act(row:number,col:number) {
  const id = selected.value
  if (id===spade) {
    if (!remove(world,row,col)) { say('请选择有植物的田格'); return }
    sfx('boom')
  } else {
    const reason=tileHint(world,id,row,col)
    if (reason) { say(reason); return }
    if (!plant(world,id,row,col)) return
    sfx('loot')
  }
  selected.value=-1
  message.value=''
  publish()
  draw()
}
function pointer(ev:PointerEvent) {
  if (state.value!=='playing' || !ev.isPrimary || ev.button!==0) return
  unlock()
  const point=position(canvas.value!,ev)
  if (collect(world,point.x,point.y)) {
    sfx('loot')
    say('手动采集，额外 +5 露水')
    publish()
  } else act(point.row,point.col)
}
function move(ev:PointerEvent) {
  if (ev.pointerType==='mouse') hover=position(canvas.value!,ev)
}
function gather() {
  if (!world.drops.length) return
  for (const d of [...world.drops]) collect(world,d.x,d.y)
  sfx('loot')
  publish()
}
function key(ev:KeyboardEvent) {
  if (props.locked) return
  if (ev.altKey || ev.ctrlKey || ev.metaKey) return
  if (ev.target instanceof Element && ev.target.closest('a, input, textarea, select, .hub-header')) return
  const k=ev.key.toLowerCase()
  if (state.value!=='playing') {
    if (state.value==='paused' && (k==='p' || k===' ' && !(ev.target instanceof HTMLButtonElement))) {
      ev.preventDefault()
      if (!ev.repeat) resume()
    }
    return
  }
  if ((k==='enter' || k===' ') && ev.target instanceof HTMLButtonElement) return
  const id=props.deck[Number(k)-1]
  if (k===' ' || k==='p') { if (!ev.repeat) pause() }
  else if (k==='escape') choose(-1)
  else if (k==='q') { if (!ev.repeat) choose(spade) }
  else if (k==='e') gather()
  else if (id!==undefined) { if (!ev.repeat) choose(id) }
  else if (['arrowleft','arrowright','arrowup','arrowdown','a','d','w','s','enter','f'].includes(k)) {
    hover ??= guide ? {...guide} : {row:2,col:1}
    const dx=Number(k==='d'||k==='arrowright')-Number(k==='a'||k==='arrowleft')
    const dy=Number(k==='s'||k==='arrowdown')-Number(k==='w'||k==='arrowup')
    hover.col=Math.max(0,Math.min(7,hover.col+dx))
    hover.row=Math.max(level.rows[0],Math.min(level.rows.at(-1)!,hover.row+dy))
    if (!dx && !dy && !ev.repeat) act(hover.row,hover.col)
  } else return
  ev.preventDefault()
}

onMounted(() => {
  reset()
  window.addEventListener('keydown',key)
})
onUnmounted(() => window.removeEventListener('keydown',key))
</script>
<template>
  <div class="fight" :data-state="state">
    <div class="arena">
      <header class="hud line">
        <div class="row">
          <strong>{{ code(index) }} <span>{{ level.name }}</span></strong>
          <div class="hearts" :aria-label="'剩余 '+hud.hearts+' 点生命'">
            <Icon v-for="i in 3" :key="i" name="heart" :class="{empty:hud.hearts<i}"/>
          </div>
        </div>
        <div class="wave">
          <strong v-if="hud.boss">{{ hud.boss }}</strong>
          <strong v-else-if="hud.wave===level.waves.length">末波·在场 {{ hud.enemies }}</strong>
          <strong v-else>{{ hud.wave?'第 '+hud.wave+' / '+level.waves.length+' 波':'来袭 '+hud.next+'s' }}</strong>
          <div><i :style="{width:(hud.wave/level.waves.length*100)+'%'}"/></div>
        </div>
        <div class="row">
          <small class="fps" v-if="fps">{{ fps }} FPS</small>
          <button aria-label="切换速度" @click="speed=speed===1?2:1">{{ speed }}×</button>
          <button aria-label="暂停" @click="pause"><Icon name="pause"/></button>
        </div>
      </header>
      <div class="play">
        <div class="tools">
          <button class="energy" aria-label="收集露滴" @click="gather" :class="{glow:hud.drops}">
            <Icon name="drop"/>{{ hud.energy }}<kbd>E</kbd>
          </button>
          <button v-for="(id,i) in deck" :key="id" class="card" :class="{dim:hud.energy<plants[id].cost}"
            :data-testid="'dew-seed-'+id" :aria-pressed="selected===id" :aria-label="plants[id].name"
            :title="plants[id].desc" @click="choose(id)">
            <Portrait kind="plant" :id="id"/>
            <span>{{ plants[id].name }}<small><Icon name="drop"/>{{ plants[id].cost }}</small></span>
            <kbd>{{ i+1 }}</kbd>
            <b v-if="hud.cd[id]">{{ hud.cd[id] }}s</b>
          </button>
          <button aria-label="移除植物" :aria-pressed="selected===spade" @click="choose(spade)">
            <Icon name="spade"/>移除<kbd>Q</kbd>
          </button>
        </div>
        <canvas ref="canvas" class="garden" tabindex="0" data-testid="dew-canvas" aria-label="花园防线"
          :data-kills="hud.kills" :data-units="hud.units" :data-time="hud.time" :data-wave="hud.wave" :data-enemies="hud.enemies"
          @pointerdown="pointer" @pointermove="move" @pointerleave="hover=undefined"
          @contextmenu.prevent="choose(-1)"/>
      </div>
      <div class="tip"><Icon name="seed"/>{{ hint }}</div>
    </div>
    <Panel v-if="state!=='playing' && state!=='ready'" :title="state==='paused'?'守望暂停':state==='won'?'守望成功':'温室失守'"
      @close="resume" class="result">
      <strong>{{ code(index) }}　{{ level.name }}　·　击退 {{ hud.kills }} 只</strong>
      <div v-if="state==='won'" class="tally"><span class="stars">{{ '★'.repeat(hud.hearts) }}</span><Icon name="amber"/> +{{ outcome.amber }}</div>
      <slot v-if="locked"/>
      <p v-else-if="saving && state!=='paused'" role="status">正在保存…</p>
      <template v-else>
        <template v-if="state==='paused'">
          <p>右侧数字预告各路未来 5 秒的来袭数，红色表示首领。不含临时召唤和分裂。</p>
          <p>变异兽进入左侧温室会扣一颗心。首领闯入会直接失守。点露滴提前收集可多得 5 点。</p>
          <p>数字 1–6 选种，方向键或 WASD 移动，回车或 F 种植。Q 移除，E 采集，Esc 取消，空格暂停。</p>
          <button @click="sound=!sound"><Icon :name="sound?'sound':'mute'"/>音效{{ sound?'开':'关' }}</button>
          <button autofocus class="primary" @click="resume">继续守望</button>
        </template>
        <template v-else-if="state==='won'">
          <div v-if="outcome.newSeed>=0" class="discovery">
            <Portrait kind="plant" :id="outcome.newSeed"/>
            <div><strong>解锁 {{ plants[outcome.newSeed].name }}</strong>
              <p>{{ plants[outcome.newSeed].desc }}</p></div>
          </div>
          <p v-if="index===campaign-1">五座花园重归安宁。霜林围城挑战已开放！</p>
          <button v-if="index<campaign" class="primary" @click="$emit('prepare',index+1)">
            {{ index===campaign-1?'极限挑战':'下一关' }}<Icon name="arrow"/>
          </button>
        </template>
        <template v-else>
          <p>{{ level.desc }}</p>
          <button @click="$emit('prepare',index)">调整卡组</button>
        </template>
        <div class="line">
          <button @click="$emit('back',state==='won')">返回花园</button>
          <button :class="{primary:state==='lost'}" @click="reset">重试</button>
        </div>
        <small v-if="state==='paused'">重试或离开将放弃本局。</small>
      </template>
    </Panel>
  </div>
</template>
