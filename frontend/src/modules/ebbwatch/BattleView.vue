<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, triggerRef, watch } from 'vue'
import { abilities, classes, heroes, names, traits } from './company'
import { at, column, label, project, terrain } from './terrain'
import { bonus, execute, order, type Frame } from './battle'
import { blockReason, forecast } from './combat'
import { obstruction, occupied, reach, routes, zone } from './grid'
import { replay, type Profile } from './progress'
import { chronicle } from './chronicle'
import { approach, impact, landing, Playback, reveal } from './flow'
import { warmFigures } from './figures'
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
const playback=new Playback()
const other=ref(-1), planned=ref(-1), landed=ref(false)
let prior={active:0,skill:false}
const systemReduced=ref(false)
const action = shallowRef<Frame>()
const reducedPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
systemReduced.value=reducedPreference.matches
const reduced = computed(() => props.profile.reduced || systemReduced.value)
const updateReduced=()=>{systemReduced.value=reducedPreference.matches}
const busy = computed(() => !!action.value)
const over = computed(() => battle.value.result !== 'playing' && !busy.value)
const player = computed(() => battle.value.units[active.value])
const living = computed(() => battle.value.units.filter(u => u.hp))
const target = computed(() => occupied(battle.value,cursor.value))
const preview = computed(() => target.value && forecast(battle.value,player.value,target.value,skill.value))
const reachables = computed(() => routes(battle.value,player.value))
const route = computed(() => battle.value.pending < 0 && !target.value ? reachables.value.get(cursor.value) : undefined)
const fromHere=computed(()=>route.value ? landing(battle.value,player.value,cursor.value,skill.value) : undefined)
const firingSquare=computed(()=>{
  const b=battle.value, v=target.value
  if(!v || preview.value || b.pending>=0 || busy.value || v.id===active.value) return
  return approach(b,player.value,v,skill.value,reachables.value)
})
const columnBlock=computed(()=>target.value ? obstruction(chapter,player.value.pos,target.value.pos) : -1)
const snapshot=computed(()=>action.value??{...battle.value})
const alternate=computed(()=>occupied(battle.value,other.value))
const actionLabel=computed(()=>{
  const a=action.value
  if (!a) return ''
  const m=a.motion
  const verb=m.path.length>1 ? '移动至 '+label(m.path[m.path.length-1]) :
    m.skill ? (m.id<3 ? abilities[m.id] : a.units[m.id].role==='king' ? '震潮' : '治疗') :
    m.target===m.id ? '防守' : '攻击'
  return names[a.units[m.id].role]+' · '+verb
})
const resultLine=computed(()=>{
  const a=action.value
  if (!a) return ''
  const m=a.motion,v=a.units[m.target]
  if (!v) return m.path.map(label).join(' → ')
  if (m.id===m.target && !m.skill && !m.value) return '防护生效，本轮减伤 3'
  const effect=m.skill ? (m.id===0 ? ' · 标记' : m.id===1 ? ' · 定身' :
    m.value>=0 ? ' · 防护 3' : '') : ''
  return names[v.role]+' '+v.hp+' → '+(v.hp+m.value)+effect
})
const events=computed(()=>battle.value.events.slice(0,action.value?.eventCount))
const health=(id:number)=>{
  const a=action.value
  return snapshot.value.units[id].hp+(a && landed.value && a.motion.target===id?a.motion.value:0)
}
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
    cursor:hide ? -1 : cursor.value, seals:snapshot.value.seals, reduced:reduced.value, motion:a?.motion, progress:0,
    moves:hide || b.pending>=0 ? [] : [...reachables.value.keys()].filter(p => p!==player.value.pos),
    range:hide ? [] : zone(b,fromHere.value?.placed??player.value,skill.value), danger:hide ? [] : danger.value,
    options:hide ? [] : fromHere.value?.options.map(o=>o.unit.pos),
    aim:!hide && target.value && target.value.id!==active.value && (preview.value || columnBlock.value>=0)
      ? {from:player.value.pos,to:target.value.pos,blocked:columnBlock.value} : undefined,
    path:hide ? [] : route.value?.path ?? []}
})
const objectives = computed(() => chapter===2 ? ' · '+snapshot.value.held+'/3' :
  [1,4].includes(chapter) ? ' · '+snapshot.value.seals.length+'/2' : '')
function choose(id:number) {
  const b = battle.value, u = b.units[id]
  if (busy.value || id>2 || !u?.hp || u.done || (b.pending>=0 && b.pending!==id)) return
  other.value=planned.value=-1
  active.value=id
  cursor.value=u.pos
  skill.value=false
}
function next() {
  const b=battle.value
  if (b.result !== 'playing') return
  if(b.pending>=0) {
    active.value=b.pending
    cursor.value=planned.value>=0 ? planned.value : b.units[b.pending].pos
    planned.value=-1
    return
  }
  choose(b.units.findIndex(u=>u.hp && !u.done && u.id<3))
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
  other.value=-1
  if(kind!=='move') planned.value=-1
  playback.start(reduced.value ? [] : steps)
  last=performance.now()
  sync()
}
function undo() {
  if (busy.value || battle.value.pending<0) return
  props.profile.orders.pop()
  battle.value=replay(props.profile)
  other.value=planned.value=-1
  cursor.value=player.value.pos
}
function restart() {
  playback.start([])
  action.value=undefined
  props.profile.orders=[]
  battle.value=replay(props.profile)
  next()
  close()
}
function sync() {
  action.value=playback.current
  landed.value=playback.progress>=impact
  if (!action.value) next()
}
function inspect(p:number) {
  if (busy.value || over.value) return
  other.value=planned.value=-1
  if (p<0) { cursor.value=-1; return }
  const unit = occupied(battle.value,p)
  if (unit && unit.id<3 && !(skill.value && active.value===2) && !unit.done && battle.value.pending<0) choose(unit.id)
  else cursor.value=p
}
function selectLanding() {
  if (!firingSquare.value || !target.value) return
  planned.value=target.value.pos
  cursor.value=firingSquare.value.pos
  other.value=-1
  canvas.value?.focus({preventScroll:true})
}
function confirm() {
  if (route.value) perform('move',cursor.value)
  else if (preview.value && target.value) perform(skill.value?'skill':'attack',target.value.id)
}
function switchSkill() {
  if (!player.value.cool) {
    other.value=planned.value=-1
    skill.value=!skill.value
  }
}
function show(panel:typeof pause.value) {
  pause.value=panel
  dialog.value?.showModal()
  nextTick(()=>dialog.value?.querySelector('button')?.focus())
}
function close() {
  pause.value=''
  last=performance.now()
  dialog.value?.close()
  canvas.value?.focus({preventScroll:true})
}
function keyboard(e:KeyboardEvent) {
  // A held Enter can click the same DOM button again as its command changes
  // from moving to attacking (or to the next defender in reduced motion).
  if (e.repeat && (e.key==='Enter' || e.key===' ') &&
      e.target instanceof HTMLButtonElement && e.target.closest('.ew-war')) {
    e.preventDefault()
    return
  }
  if (e.altKey || e.ctrlKey || e.metaKey || (e.repeat && !e.key.startsWith('Arrow'))) return
  if (e.key==='Escape' || e.key.toLowerCase()==='p') {
    e.preventDefault()
    if (pause.value) close()
    else show('pause')
    return
  }
  if (pause.value || busy.value || over.value) return
  const p = cursor.value>=0 ? cursor.value : player.value.pos
  const delta:Record<string,number> = {ArrowRight:column(p)<8?1:0,ArrowLeft:column(p)>0?-1:0,ArrowUp:-9,ArrowDown:9}
  if (e.key in delta) {
    other.value=planned.value=-1
    const dest = p+delta[e.key]
    if (dest>=0 && dest<72) cursor.value=dest
    canvas.value?.focus({preventScroll:true})
  } else if (e.key==='Enter' && e.target===canvas.value) {
    if (firingSquare.value) selectLanding()
    else if (target.value && target.value.id<3 && !(skill.value && active.value===2)) choose(target.value.id)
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
  if (busy.value || over.value) return
  const hit=renderer.pick(chapter,e.clientX,e.clientY)
  prior={active:active.value,skill:skill.value}
  inspect(hit.pos)
  other.value=hit.other
  canvas.value?.focus({preventScroll:true})
}
function chooseAlternate() {
  // Reinterpret the same click. A foreground friendly may have changed the
  // selected unit and skill before the player asks for the tile behind it.
  active.value=prior.active
  skill.value=prior.skill
  inspect(other.value)
}
function revealCell(pos:number) {
  if (!zoom.value || pos<0 || !stage.value) return
  const el=stage.value
  const p=project(chapter,pos), sx=el.scrollWidth/1200, sy=el.scrollHeight/760
  el.scrollLeft=reveal(el.scrollLeft,el.clientWidth,(p.x-55)*sx,(p.x+55)*sx)
  el.scrollTop=reveal(el.scrollTop,el.clientHeight,(p.y-133)*sy,(p.y+32)*sy)
}
watch(cursor,p=>revealCell(p),{flush:'post'})
watch(action,a=>{
  if (!a) { revealCell(cursor.value); return }
  revealCell(a.motion.path[0])
})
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
let raf=0, last=0, timer=0
let cancelWarm:()=>void
function skip() { playback.start([]); sync() }
function requestDraw() {
  window.clearTimeout(timer)
  if (!raf && !pause.value) raf=requestAnimationFrame(draw)
}
function draw(now:number) {
  raf=0
  if (pause.value) return
  if (action.value) {
    playback.advance(Math.max(0,now-last)*stride.value)
    last=Math.max(now,last)
    const prev=action.value
    if (playback.current!==prev) sync()
    if (action.value) {
      const m=action.value.motion, progress=playback.progress
      board.value.progress=progress
      landed.value=progress>=impact
      if (zoom.value) {
        const pos=m.target>=0 && progress>=.42 ? action.value.units[m.target].pos :
          m.path[Math.round(progress*(m.path.length-1))]
        revealCell(pos)
      }
    }
  }
  renderer?.draw(board.value,now/1000)
  if (action.value) requestDraw()
  else if (!reduced.value) timer=window.setTimeout(requestDraw,200-now%200)
}
// Repaint on actual input even when motion is disabled. Never drive game
// simulation or saves from the screen refresh interval.
watch([board,pause],requestDraw,{flush:'post'})
watch(reduced,on=>{ if (on && action.value) skip() })
onMounted(()=>{
  renderer=createBoard(canvas.value!)
  renderer.draw(board.value,performance.now()/1000)
  cancelWarm=warmFigures([...new Set(battle.value.units.map(u=>u.role))])
  reducedPreference.addEventListener('change',updateReduced)
  requestDraw()
  document.addEventListener('visibilitychange',hide)
  window.addEventListener('keydown',keyboard)
  if (props.profile.orders.length && !over.value) show('pause')
})
onUnmounted(()=>{
  cancelAnimationFrame(raf)
  window.clearTimeout(timer)
  cancelWarm?.()
  reducedPreference.removeEventListener('change',updateReduced)
  document.removeEventListener('visibilitychange',hide)
  window.removeEventListener('keydown',keyboard)
})
</script>

<template>
  <div class="ew-war" :data-state="over ? battle.result : pause ? 'pause' : busy ? 'animation' : 'ready'">
    <div class="ew-toolbar ew-between">
      <div><h3>0{{ chapter+1 }}　{{ page.title }}</h3><span>第 {{ snapshot.round }} / {{ page.turnLimit }} 轮</span></div>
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
          <button v-for="(u,i) in snapshot.units.slice(0,3)" :key="u.id"
            :disabled="busy || !u.hp || u.done || (battle.pending>=0 && battle.pending!==i)"
            :aria-pressed="active===i" @click="choose(i)">
            <component :is="portraits[i]" aria-hidden="true"/>
            <span>{{ names[u.role] }}<br>{{ !health(i) ? '倒下' : u.done ? '已动' : health(i)+'/'+u.max }}</span>
          </button>
        </div>
        <template v-if="busy && action">
          <div class="ew-animation" role="status">
            <small>{{ action.motion.id<3?'守灯人':'黑帆' }} · 行动中</small>
            <h3>{{ actionLabel }}</h3>
            <p :class="{landed}">{{ resultLine }}</p>
            <button @click="skip">跳过演出</button>
          </div>
        </template>
        <template v-else>
          <div class="ew-actor">
            <div><strong>{{ classes[active] }}</strong>　攻 {{ player.atk }}　甲 {{ player.armor }}　步 {{ player.stride }}　距 {{ reach(battle,player,skill) }}</div>
            <div class="ew-row">
              <button :aria-pressed="!skill" @click="skill=false;other=planned=-1">普攻</button>
              <button :aria-pressed="skill" :disabled="!!player.cool" @click="switchSkill">
                {{ abilities[active] }}{{ player.cool ? ' · 冷却 '+player.cool : '' }}
              </button>
            </div>
            <p>{{ skill ? traits[player.role] : battle.pending>=0 ? '已移动。选目标出手，或防守结束本次行动。' : '点青格预演走位，点敌人查看可用射位。' }}</p>
          </div>
          <div class="ew-order">{{ skill && active===2 ? '选择治疗目标' : '敌方行动顺序' }}　<span>亮边可选</span></div>
          <div class="ew-targets" aria-label="目标及敌军行动顺序">
            <button v-for="v in living.filter(v => (v.id<3)===(skill && active===2))" :key="v.id"
              :aria-pressed="cursor===v.pos" :class="{available:forecast(battle,player,v,skill)}"
              :aria-label="label(v.pos)+' '+names[v.role]+' 生命 '+v.hp" @click="inspect(v.pos)">
              {{ label(v.pos) }} {{ names[v.role].slice(0,2) }}
            </button>
          </div>
          <div class="ew-focus" aria-live="polite" :class="{intent:route || preview || firingSquare}">
            <p v-if="cursor<0">已取消选择。点选地格或角色继续。</p>
            <template v-else>
            <strong>{{ label(cursor) }} · {{ terrain[at(chapter,cursor)] }}
              {{ target ? names[target.role]+' '+target.hp+'/'+target.max : '' }}</strong>
            <template v-if="route && fromHere">
              <p>消耗 {{ route.cost }} / {{ player.stride }} 步 · {{ skill ? abilities[active] : '普攻' }}射程 {{ reach(battle,fromHere.placed,skill) }}</p>
              <div class="ew-after">
                <span v-for="o in fromHere.options" :key="o.unit.id">{{ label(o.unit.pos) }} {{ names[o.unit.role] }} {{ o.hit.value>0?'+':'' }}{{ o.hit.value }}{{ o.hit.effect==='ward'?' 盾':'' }}</span>
                <span v-if="!fromHere.options.length">此处无可选目标，可换技或防守</span>
              </div>
            </template>
            <p v-else-if="preview && target">命中 100% · {{ preview.detail }}<br>生命 {{ target.hp }} → {{ target.hp+preview.value }}
              <template v-if="enemy"><br>{{ traits[enemy.role] }}</template>
            </p>
            <p v-else-if="enemy">{{ blockReason(battle,player,enemy,skill) }} · 攻{{ enemy.atk }} 甲{{ enemy.armor }} 步{{ enemy.stride }} 距{{ reach(battle,enemy,enemy.role==='king' && battle.round%2===0) }}<br>{{ traits[enemy.role] }}</p>
            <p v-else-if="target && skill && active===2">{{ blockReason(battle,player,target,skill) }}</p>
            <p v-else-if="!target">本次无法移动到此处</p>
            <p v-else>{{ traits[heroes[active]] }}</p>
            <p v-if="columnBlock>=0">石柱 {{ label(columnBlock) }} 挡住射线</p>
            <button v-if="firingSquare" class="ew-plan" @click="selectLanding">
              预演 {{ label(firingSquare.pos) }} · {{ firingSquare.cost }} 步后可{{ skill && active===2?'治疗':'攻击' }}
            </button>
            <button v-if="route || preview" class="ew-gold" @click="confirm">
              {{ route ? '移至 '+label(cursor) : '确认'+(skill ? abilities[active] : '攻击') }}
            </button>
            </template>
            <button class="ew-alternate" v-if="other>=0" @click="chooseAlternate">改选 {{ label(other) }} · {{ alternate ? names[alternate.role] : terrain[at(chapter,other)] }}</button>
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
          <strong>{{ chapter===3 && !battle.units[2].hp ? '素汐倒下了' : !snapshot.units.slice(0,3).some(u=>u.hp)?'队伍全灭':'未在限时内完成任务' }}</strong>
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
        <p v-for="(entry,i) in events.slice().reverse()" :key="i">{{ entry }}</p>
        <p v-if="!events.length">尚未下达指令。</p>
      </div>
      <div v-else-if="pause==='book'">
        <p>{{ page.tactic }}</p>
        <p>每轮先在我方任选队员，至多移动一次，然后攻击、施技或防守。出手前能撤销移动。全员行动后，黑帆按目标栏顺序回应。点选敌人可查看其移动后能攻击的区域。坐标从顶角 A1 起，字母往右下、数字往左下增加。</p>
        <p>先选战技再走位，可预览落点的射程、目标和实际生命变化。选定射程外的敌人，若有可命中位置，预演会优先推荐效果强、耗步少的格子。移动后仍需单独确认攻击。红色虚线表示敌人移动后可能攻击到的格子。</p>
        <p>高台比低地多造成 2 点伤害，远程射程 +1；仰攻减 1。上坡和泥滩耗 2 步，其他地面耗 1 步。距离按横纵格数之和计算。石柱及其角点挡视线，深水无法通行。矮墙能抵消来自两格及更远处的 3 点伤害。</p>
        <p>所有合法攻击必定命中，至少造成 1 点伤害。防守与还灯提供的防护不叠加，持续到下一轮。技能下轮冷却，标记和定身仅在本轮生效。全灭、超时或护送中素汐倒下即失败。</p>
        <p>数字 1–3 选人，方向键沿格移动光标，回车确认。Q 切技能，G 防守，Z 撤销，P 暂停。点击海面或空白取消选择。角色遮挡地格时用“改选”切换。触屏放大后可拖动地图。</p>
      </div>
      <template v-else-if="pause==='retire' || pause==='restart'">
        <p>本次战斗的行动将清除，已取得的勋记、装备和技艺都会保留。</p>
        <button v-if="pause==='restart'" class="ew-gold" @click="restart">确认重开</button>
        <button v-else class="ew-gold" @click="$emit('dock')">确认撤离</button>
      </template>
      <template v-else>
        <p>第 {{ snapshot.round }} 轮 · {{ page.title }} · {{ page.goal }}</p>
        <p>每次指令都会自动保存。保存完成后离开，下次进入即可续战。</p>
        <div class="ew-row"><button @click="show('restart')">重开本章</button><button @click="show('retire')">撤离整备</button></div>
      </template>
    </dialog>
  </div>
</template>
