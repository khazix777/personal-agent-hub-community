<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef, watch } from 'vue'
import { abilities, classes, heroes, names, traits } from './company'
import { at, column, label, project, terrain } from './terrain'
import { bonus, execute, order, type Frame } from './battle'
import { blockReason, forecast } from './combat'
import { occupied, reach, routes, zone } from './grid'
import { replay, type Profile } from './progress'
import { chronicle } from './chronicle'
import { createBoard } from './render'
import type { BoardView } from './view'
import Lin from './art/lin.vue'
import Yan from './art/yan.vue'
import Su from './art/su.vue'

const props = defineProps<{profile:Profile}>()
defineEmits<{ dock:[] }>()
const portraits = [Lin,Yan,Su]
const battle = shallowRef(replay(props.profile))
const chapter = props.profile.chapter
const page = chronicle[chapter]
const canvas = ref<HTMLCanvasElement>()
const stage = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const pause = ref<''|'pause'|'book'|'log'|'retire'|'restart'>('')
const active = ref(0), cursor = ref(-1), skill = ref(false), zoom = ref(false)
const stride = ref(1)
const action = shallowRef<Frame>()
const reducedPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const reduced = computed(() => props.profile.reduced || reducedPreference.matches)
const busy = computed(() => !!action.value)
const over = computed(() => battle.value.result !== 'playing' && !busy.value)
const player = computed(() => battle.value.units[active.value])
const living = computed(() => battle.value.units.filter(u => u.hp))
const target = computed(() => occupied(battle.value,cursor.value))
const preview = computed(() => target.value && forecast(battle.value,player.value,target.value,skill.value))
const reachables = computed(() => routes(battle.value,player.value))
const route = computed(() => battle.value.pending < 0 && !target.value ? reachables.value.get(cursor.value) : undefined)
const enemy = computed(() => target.value && target.value.id>=3 ? target.value : undefined)
const danger = computed(() => {
  const foe = enemy.value
  if (!foe) return []
  const seen = new Set<number>()
  for (const pos of routes(battle.value,foe).keys()) {
    for (const p of zone(battle.value,{...foe,pos},foe.role==='king' && battle.value.round%2===0)) seen.add(p)
  }
  return [...seen]
})
const board = computed<BoardView>(() => {
  const b = battle.value, a = action.value, hide = !!a || over.value
  return {chapter, units:a?.units ?? b.units, active:a?.motion.id ?? active.value,
    cursor:hide ? -1 : cursor.value, seals:b.seals, reduced:reduced.value, motion:a?.motion, progress:0,
    moves:hide || b.pending>=0 ? [] : [...reachables.value.keys()].filter(p => p!==player.value.pos),
    range:hide ? [] : zone(b,player.value,skill.value), danger:hide ? [] : danger.value,
    path:hide ? [] : route.value?.path ?? []}
})
const objectives = computed(() => chapter===2 ? ' · '+battle.value.held+'/3' :
  [1,4].includes(chapter) ? ' · '+battle.value.seals.length+'/2' : '')
function choose(id:number) {
  const b = battle.value, u = b.units[id]
  if (busy.value || id>2 || !u?.hp || u.done || (b.pending>=0 && b.pending!==id)) return
  active.value=id
  cursor.value=u.pos
  skill.value=false
}
function next() {
  const b=battle.value
  if (b.result !== 'playing') return
  choose(b.pending>=0 ? b.pending : b.units.findIndex(u=>u.hp && !u.done && u.id<3))
}
next()
function perform(kind:'move'|'attack'|'skill'|'brace',dest=0) {
  if (busy.value || over.value || pause.value) return
  const code = order(active.value,kind,dest)
  const b=battle.value, steps:Frame[]=[]
  execute(b,code,steps)
  props.profile.orders.push(code)
  if (b.result==='won') props.profile.medals[chapter]=Math.max(props.profile.medals[chapter],bonus(b)?2:1)
  triggerRef(battle)
  frames = reduced.value ? [] : steps
  elapsed = 0
  advance()
}
function undo() {
  if (busy.value || battle.value.pending<0) return
  props.profile.orders.pop()
  battle.value=replay(props.profile)
  choose(active.value)
}
function restart() {
  frames=[]
  action.value=undefined
  props.profile.orders=[]
  battle.value=replay(props.profile)
  next()
  close()
}
function advance() {
  action.value=frames.shift()
  elapsed=0
  if (!action.value) next()
}
function inspect(p:number) {
  if (busy.value || over.value || p<0) return
  const unit = occupied(battle.value,p)
  if (unit && unit.id<3 && !(skill.value && active.value===2) && !unit.done && battle.value.pending<0) choose(unit.id)
  else cursor.value=p
}
function confirm() {
  if (route.value) perform('move',cursor.value)
  else if (preview.value && target.value) perform(skill.value?'skill':'attack',target.value.id)
}
function switchSkill() {
  if (!player.value.cool) skill.value=!skill.value
}
function show(panel:typeof pause.value) {
  pause.value=panel
  dialog.value?.showModal()
  nextTick(()=>dialog.value?.querySelector('button')?.focus())
}
function close() {
  pause.value=''
  dialog.value?.close()
  canvas.value?.focus({preventScroll:true})
}
function keyboard(e:KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || (e.repeat && !e.key.startsWith('Arrow'))) return
  if (e.key==='Escape' || e.key.toLowerCase()==='p') {
    e.preventDefault()
    if (pause.value) close()
    else show('pause')
    return
  }
  if (pause.value || busy.value || over.value) return
  const p = cursor.value
  const delta:Record<string,number> = {ArrowRight:column(p)<8?1:0,ArrowLeft:column(p)>0?-1:0,ArrowUp:-9,ArrowDown:9}
  if (e.key in delta) {
    const dest = p+delta[e.key]
    if (dest>=0 && dest<72) cursor.value=dest
    canvas.value?.focus({preventScroll:true})
  } else if (e.key==='Enter' && e.target===canvas.value) {
    if (target.value && target.value.id<3 && !preview.value) choose(target.value.id)
    else confirm()
  } else if (['1','2','3'].includes(e.key)) choose(Number(e.key)-1)
  else if (e.key.toLowerCase()==='q') switchSkill()
  else if (e.key.toLowerCase()==='z') undo()
  else if (e.key.toLowerCase()==='g') perform('brace')
  else return
  e.preventDefault()
}
function point(e:MouseEvent) {
  if (!renderer) return
  inspect(renderer.pick(chapter,e.clientX,e.clientY))
  canvas.value?.focus({preventScroll:true})
}
function hide() { if (document.hidden && !pause.value && !over.value) show('pause') }
function magnify() {
  zoom.value=!zoom.value
  nextTick(()=>{
    const el=stage.value!
    const pos=project(chapter,cursor.value>=0?cursor.value:player.value.pos)
    el.scrollLeft=el.scrollWidth*(pos.x*.76+600*.24)/1200-el.clientWidth/2
    el.scrollTop=el.scrollHeight*(pos.y-36)/760-el.clientHeight/2
    renderer?.draw(board.value,performance.now()/1000)
  })
}

let renderer:ReturnType<typeof createBoard> | undefined
let frames:Frame[]=[], raf=0, elapsed=0, last=0
let lastView:BoardView | undefined, nextPose=0
function skip() { frames=[]; advance() }
function draw(now:number) {
  const dt=Math.min(64,now-last)
  last=now
  if (!pause.value) {
    if (action.value) {
      elapsed+=dt*stride.value
      const steps=action.value.motion.path.length-1
      const duration=steps ? 100+steps*270 : 640
      if (elapsed>=duration || reduced.value) advance()
      else board.value.progress=elapsed/duration
    }
    if (action.value || board.value !== lastView || (!reduced.value && now >= nextPose)) {
      renderer?.draw(board.value,now/1000)
      lastView=board.value
      nextPose=(Math.floor(now/200)+1)*200
    }
  }
  raf=requestAnimationFrame(draw)
}
watch(reduced,on=>{ if (on && action.value) skip() })
onMounted(()=>{
  renderer=createBoard(canvas.value!)
  renderer.draw(board.value,0)
  raf=requestAnimationFrame(draw)
  document.addEventListener('visibilitychange',hide)
  window.addEventListener('keydown',keyboard)
  if (props.profile.orders.length && !over.value) show('pause')
})
onUnmounted(()=>{
  cancelAnimationFrame(raf)
  document.removeEventListener('visibilitychange',hide)
  window.removeEventListener('keydown',keyboard)
})
</script>

<template>
  <div class="ew-war" :data-state="over ? battle.result : pause ? 'pause' : busy ? 'animation' : 'ready'">
    <div class="ew-toolbar ew-between">
      <div><h3>0{{ chapter+1 }}　{{ page.title }}</h3><span>第 {{ battle.round }} / {{ page.turnLimit }} 轮</span></div>
      <div class="ew-row">
        <button @click="show('book')">战术</button>
        <button @click="show('log')">战报</button>
        <button @click="show('pause')">暂停</button>
      </div>
    </div>
    <div class="ew-front">
      <div class="ew-field">
        <div class="ew-mission">
          <strong>{{ page.goal }}{{ objectives }}</strong>
          <span>◇ {{ page.bonus }}</span>
        </div>
        <div ref="stage" class="ew-stage" :class="{magnified:zoom}">
          <canvas width="1200" height="760" ref="canvas" tabindex="0" role="application"
            aria-label="等距战场。方向键移动光标，回车确认，数字一至三选人，Q 技能，G 防守，Z 撤销，P 暂停。"
            @click="point"/>
        </div>
        <div class="ew-tools ew-legend">
          <div><span>◇ 移动</span>　<b>◇ 射程</b>　<em>┄ 敌袭</em></div>
          <button @click="magnify">{{ zoom ? '全景' : '放大' }}</button>
          <button @click="stride=stride===1?2:1" :disabled="reduced" aria-label="切换动画速度">×{{ stride }}</button>
        </div>
      </div>
      <div class="ew-command" v-if="!over">
        <div class="ew-party" aria-label="选择队员">
          <button v-for="(u,i) in battle.units.slice(0,3)" :key="u.id"
            :disabled="busy || !u.hp || u.done || (battle.pending>=0 && battle.pending!==i)"
            :aria-pressed="active===i" @click="choose(i)">
            <component :is="portraits[i]" aria-hidden="true"/>
            <span>{{ names[u.role] }}<br>{{ !u.hp ? '倒下' : u.done ? '已动' : u.hp+'/'+u.max }}</span>
          </button>
        </div>
        <template v-if="busy && action">
          <div class="ew-animation" role="status">
            <small>{{ action.motion.id<3?'守灯人':'黑帆' }} · 行动中</small>
            <h3>{{ names[action.units[action.motion.id].role] }} {{ action.motion.path.length>1?'移动':action.motion.skill?'战技':action.motion.target===action.motion.id?'防守':'攻击' }}</h3>
            <button @click="skip">跳过演出</button>
          </div>
        </template>
        <template v-else>
          <div class="ew-actor">
            <div><strong>{{ classes[active] }}</strong>　攻 {{ player.atk }}　甲 {{ player.armor }}　步 {{ player.stride }}　距 {{ reach(battle,player,skill) }}</div>
            <div class="ew-row">
              <button :aria-pressed="!skill" @click="skill=false">普攻</button>
              <button :aria-pressed="skill" :disabled="!!player.cool" @click="switchSkill">
                {{ abilities[active] }}{{ player.cool ? ' · 冷却 '+player.cool : '' }}
              </button>
            </div>
            <p>{{ skill ? traits[player.role] : battle.pending>=0 ? '已移动。选目标出手，或防守结束本次行动。' : '点青格移动，选敌人脚下或目标栏预览。' }}</p>
          </div>
          <div class="ew-order">{{ skill && active===2 ? '选择治疗目标' : '敌方行动顺序' }}　<span>亮边可选</span></div>
          <div class="ew-targets" aria-label="目标及敌军行动顺序">
            <button v-for="v in living.filter(v => (v.id<3)===(skill && active===2))" :key="v.id"
              :aria-pressed="cursor===v.pos" :class="{available:forecast(battle,player,v,skill)}"
              :aria-label="label(v.pos)+' '+names[v.role]+' 生命 '+v.hp" @click="inspect(v.pos)">
              {{ label(v.pos) }} {{ names[v.role].slice(0,2) }}
            </button>
          </div>
          <div class="ew-focus" aria-live="polite">
            <strong>{{ label(cursor) }} · {{ terrain[at(chapter,cursor)] }}
              {{ target ? names[target.role]+' '+target.hp+'/'+target.max : '' }}</strong>
            <p v-if="route">消耗 {{ route.cost }} / {{ player.stride }} 步　·　可撤销</p>
            <p v-else-if="preview && target">命中 100% · {{ preview.detail }}<br>生命 {{ target.hp }} → {{ target.hp+preview.value }}
              <template v-if="enemy"><br>{{ traits[enemy.role] }}</template>
            </p>
            <p v-else-if="enemy">{{ blockReason(battle,player,enemy,skill) }} · 攻{{ enemy.atk }} 甲{{ enemy.armor }} 步{{ enemy.stride }} 距{{ reach(battle,enemy,enemy.role==='king' && battle.round%2===0) }}<br>{{ traits[enemy.role] }}</p>
            <p v-else-if="target && skill && active===2">{{ blockReason(battle,player,target,skill) }}</p>
            <p v-else-if="!target">本次无法移动到此处</p>
            <p v-else>{{ traits[heroes[active]] }}</p>
            <button v-if="route || preview" class="ew-gold" @click="confirm">
              {{ route ? '移至 '+label(cursor) : '确认'+(skill ? abilities[active] : '攻击') }}
            </button>
          </div>
          <div class="ew-row ew-bottom">
            <button @click="undo" :disabled="battle.pending<0">撤销移动</button>
            <button @click="perform('brace')">防守 · 减伤 3</button>
          </div>
        </template>
      </div>
      <div v-else class="ew-command ew-end" role="status">
        <small>0{{ chapter+1 }} &nbsp; / &nbsp; {{ page.title }}</small>
        <template v-if="battle.result==='won'">
          <h2>{{ chapter===5 ? '长夜已尽' : '潮路已开' }}</h2>
          <strong>{{ bonus(battle)?'◆ 支线完成':'◇ 仅完成主线' }}</strong>
          <p>{{ page.found }}</p>
          <button class="ew-gold" @click="$emit('dock')">返回航海志</button>
        </template>
        <template v-else>
          <h2>潮水回涌</h2>
          <strong>{{ chapter===3 && !battle.units[2].hp ? '素汐倒下了' : !battle.units.slice(0,3).some(u=>u.hp)?'队伍全灭':'未在限时内完成任务' }}</strong>
          <p>{{ page.tactic }}</p>
          <button @click="$emit('dock')">返回航海志</button>
        </template>
        <button @click="restart">重试本章</button>
      </div>
    </div>
    <dialog ref="dialog" class="ew-modal" aria-labelledby="ew-heading" @cancel.prevent="close">
      <div class="ew-row ew-between">
        <h3 id="ew-heading">{{ pause==='log'?'守夜战报':pause==='book'?'战术札记':pause==='retire'?'撤离战场？':pause==='restart'?'重新开战？':'守夜暂停' }}</h3>
        <button @click="close">{{ over?'返回':'继续战斗' }}</button>
      </div>
      <div v-if="pause==='log'" class="ew-log">
        <p v-for="(entry,i) in battle.events.slice().reverse()" :key="i">{{ entry }}</p>
        <p v-if="!battle.events.length">尚未下达指令。</p>
      </div>
      <div v-else-if="pause==='book'">
        <p>{{ page.tactic }}</p>
        <p>每轮先在我方任选队员，至多移动一次，然后攻击、施技或防守。出手前能撤销移动。全员行动后，黑帆按目标栏顺序回应。点选敌人可查看其移动后能攻击的区域。坐标从顶角 A1 起，字母往右下、数字往左下增加。</p>
        <p>高台比低地多造成 2 点伤害，远程射程 +1；仰攻减 1。上坡和泥滩耗 2 步，其他地面耗 1 步。距离按横纵格数之和计算。石柱及其角点挡视线，深水无法通行。矮墙能抵消来自两格及更远处的 3 点伤害。</p>
        <p>所有合法攻击必定命中，至少造成 1 点伤害。防守与还灯提供的防护不叠加，持续到下一轮。技能下轮冷却，标记和定身仅在本轮生效。全灭、超时或护送中素汐倒下即失败。</p>
        <p>数字 1–3 选人，方向键沿格移动光标，回车确认。Q 切技能，G 防守，Z 撤销，P 暂停。触屏放大后可拖动地图。</p>
      </div>
      <template v-else-if="pause==='retire' || pause==='restart'">
        <p>本次战斗的行动将清除，已取得的勋记、装备和技艺都会保留。</p>
        <button v-if="pause==='restart'" class="ew-gold" @click="restart">确认重开</button>
        <button v-else class="ew-gold" @click="$emit('dock')">确认撤离</button>
      </template>
      <template v-else>
        <p>第 {{ battle.round }} 轮 · {{ page.title }} · {{ page.goal }}</p>
        <p>每次指令都会自动保存。保存完成后离开，下次进入即可续战。</p>
        <div class="ew-row"><button @click="show('restart')">重开本章</button><button @click="show('retire')">撤离整备</button></div>
      </template>
    </dialog>
  </div>
</template>
