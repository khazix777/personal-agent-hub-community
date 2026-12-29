<script setup lang="ts">
import {imeGuard} from './ime'
import { computed, nextTick, ref, shallowRef, onBeforeUnmount } from 'vue'
import AtlasScene from './AtlasScene.vue'
import Inspector from './Inspector.vue'
import Icon from './Icon.vue'
import Dialogue from './Dialogue.vue'
import {answer,type Turn} from './dialogue'
import {topics,understand} from './question'
import { MAX_SCAN_BYTES, parseScan, rank } from './analysis'
import { intents, layers, type Intent, type Layer } from './focus'
import { taskKeys, followup, steps, type Step } from './intent'
import { inspect, related, edgeText } from './inspection'
import { walkthrough } from './walkthrough'
import { demo, demoTask } from './demo'
import { indexReport, kinds, viewport, within, type Region } from './view'
import type { AtlasReport, SceneControls, Viewpoint } from './types'

const taskInput = imeGuard(submit)
const scopeInput = imeGuard(applyScope)
const graph = shallowRef<AtlasReport>(demo)
const example = computed(() => graph.value === demo)
const index = computed(() => indexReport(graph.value))
const input = ref(demoTask)
const task = ref(demoTask)
const intent = ref<Intent>('auto')
const scope = ref('')
const draftIntent = ref<Intent>('auto')
const draftScope = ref('')
const scopeBox = ref<HTMLDialogElement>()
const keys = shallowRef<string[]>([])
const turn=shallowRef<Turn>()
const talking=ref(false)
const thread=computed(()=>previous.value.flatMap(item=>item.turn?[item.turn.text]:[]))
const original = computed(() => rank(graph.value, task.value, {intent:intent.value,scope:scope.value,keys:keys.value}))
const alerts = computed(()=>new Set(example.value ? [] : graph.value.nodes
  .filter(n=>n.kind!=='module' && inspect(n,turn.value?.target??original.value.target).length).map(n=>n.id)))
type Lens = {title?:string,step:Step,ids:string[],anchor:string,total:number}
const lens=shallowRef<Lens>()
const previous=shallowRef<{region?:Region,levels:Level[],view?:Viewpoint,turn?:Turn,talking:boolean,task:string,keys:string[],scope:string,intent:Intent,lens?:Lens,id:string,context:boolean,isolated:boolean,stage:number,hidden:string[],folded:string[]}[]>([])
const notice=ref('')
const question=ref<HTMLDialogElement>()
const ranking = computed(()=>{
  const base=original.value, current=lens.value
  if (!current) return base
  const details=new Map(base.details), reasons=new Map(base.reasons)
  for (const id of current.ids) {
    const entry=details.get(id)!
    const via=(index.value.links.get(id)??[]).find(e=>e.kind!=='contains' && current.ids.includes(e.source) && current.ids.includes(e.target))
    const reason=[current.title??steps[current.step],via ? edgeText(via)+' · L'+via.line : '',entry.reason].filter(Boolean).join(' · ')
    details.set(id,{...entry,via,reason,exclusion:undefined})
    reasons.set(id,reason)
  }
  return {...base,details,reasons,constraints:turn.value?.rules??base.constraints,target:turn.value?.target??base.target,path:current.ids,context:new Map<string,string>()}
})
const refineSteps = ['up','down','tests','risk','expand','reset'] as const
const issues = computed(()=>currentPath.value.filter(id=>alerts.value.has(id)))
let action=0
function remember() {
  previous.value=[...previous.value.slice(-7),{region:region.value,levels:levels.value,view:scene.value?.snapshot(),lens:lens.value,id:selected.value,stage:reviewStage.value,
    hidden:[...hidden.value],folded:[...folded.value],isolated:isolated.value,context:includeContext.value,
    turn:turn.value,talking:talking.value,task:task.value,keys:keys.value,scope:scope.value,intent:intent.value}]
}
async function refine(step:Step) {
  action++
  question.value?.close()
  input.value=task.value
  notice.value=''
  if (step==='back') {
    const last=previous.value.at(-1)
    if (!last) { notice.value='已在最初的任务范围'; return }
    previous.value=previous.value.slice(0,-1)
    turn.value=last.turn
    talking.value=last.talking
    task.value=input.value=last.task
    keys.value=last.keys
    scope.value=last.scope
    intent.value=last.intent
    lens.value=last.lens
    includeContext.value=last.context
    isolated.value=last.isolated
    reviewStage.value=last.stage
    hidden.value=new Set(last.hidden)
    folded.value=new Set(last.folded)
    levels.value=last.levels
    region.value=last.region
    select(last.id)
    if (!last.talking && last.isolated) await reviewAt(last.stage,last.id)
    return nextTick(()=>scene.value?.recall(last.view))
  } else {
    const ids=step==='reset'?[]:related(graph.value,ranking.value,currentPath.value,selected.value,step,alerts.value)
    if (step!=='reset' && !ids.length) {
      notice.value='未发现可核对的'+steps[step]+'证据，已保留原范围。'
      return
    }
    remember()
    clearRegion()
    turn.value=undefined
    talking.value=false
    if (step==='reset') { restore();return }
    lens.value={step,ids:ids.slice(0,36),anchor:selected.value,total:ids.length}
    hidden.value.clear()
    folded.value.clear()
    includeContext.value=false
    isolated.value=true
    const entry=ids.includes(selected.value)?selected.value:ids[0]
    select(entry)
    reviewStage.value=step==='tests'?3:step==='risk' && ranking.value.intent==='runtime'?1:step==='up'||step==='down'?2:0
  }
  if (isolated.value) await reviewAt(reviewStage.value,selected.value)
  else await nextTick(()=>scene.value?.fit())
}
function showPanel() {
  talking.value=true
  drawer.value=minimal.value=false
  if(matchMedia('(max-width: 900px)').matches)
    void nextTick(()=>document.querySelector('.dialogue')?.scrollIntoView({block:'start'}))
}
function activate(t:Turn) {
  remember()
  turn.value=t
  notice.value=''
  showPanel()
  if(!t.ids.length) return
  clearRegion()
  input.value=task.value=t.subject
  keys.value=t.keys
  isolated.value=true
  hidden.value.clear()
  folded.value.clear()
  includeContext.value=false
  lens.value={step:'expand',title:topics[t.topic],ids:t.ids,total:t.available,anchor:t.anchor}
  select(t.anchor)
  void nextTick(()=>scene.value?.advance(selected.value))
}
async function ask(text:string,forceNew=false) {
  const command=followup(text)
  if(!forceNew && (command==='back'||command==='reset')) return refine(command)
  const ticket=++action
  let prior=turn.value
  const query=understand(text)
  if(!prior && query.follow && !forceNew && !query.reference) {
    prior=await answer(graph.value,task.value||node.value?.name||'架构总览',
      {forceNew:true,scope:scope.value,intent:intent.value})
    if(ticket!==action) return
  }
  const t=await answer(graph.value,text,{previous:prior,forceNew,selected:prior?.ids.length?selected.value:undefined,
    path:prior?.ids.length && currentPath.value.length?currentPath.value:undefined,
    scope:scope.value,intent:intent.value==='auto'?undefined:intent.value})
  if(ticket===action) activate(t)
}
async function openDialogue() {
  if(turn.value && input.value.trim()===task.value) showPanel()
  else await ask(input.value.trim()||'架构总览',true)
}
function showMap() {
  document.querySelector('.map')?.scrollIntoView({block:'start'})
}
async function submit() {
  const text=input.value.trim()
  if (text && (talking.value || /第\d+条|\bE\d+\b|如果改成|尚未验证|这处|给我对应|架构总览|技术债|重构|安全审查/i.test(text))) return ask(text)
  const step=!example.value && task.value && followup(text)
  if (step) return refine(step)
  const ticket=++action
  const routeKeys=await taskKeys(text)
  if (ticket!==action || text!==input.value.trim()) return
  keys.value=routeKeys
  analyze()
}
const reviewStage = ref(0)
const menu = computed(()=>['定位依据',ranking.value.intent==='runtime'?'版本检查':'改修对照','影响范围','回归与审查'])
function editFocus() {
  draftIntent.value=intent.value
  draftScope.value=scope.value
  scopeBox.value?.showModal()
}
function applyScope() {
  intent.value=draftIntent.value
  scope.value=draftScope.value.trim()
  scopeBox.value?.close()
  void submit()
}
const includeContext = ref(false)
const focusPath = computed(()=>includeContext.value ? [...ranking.value.path,...ranking.value.context.keys()] : ranking.value.path)
function toggleContext() {
  clearRegion()
  includeContext.value=!includeContext.value
  isolated.value=true
  if (!focusPath.value.includes(selected.value)) select(ranking.value.path[0])
  void nextTick(()=>scene.value?.advance(selected.value))
}
const selected = ref(ranking.value.ids[0])
const node = computed(() => index.value.byId.get(selected.value))
const isolated = ref(false)
const folded = ref(new Set<string>())
const hidden = ref(new Set<string>())
const scene = ref<SceneControls>()
const layoutKey = ref(0)
const universe = ref(true)
const flat = ref(false)
type Level = { region?:Region, id:string, view?:Viewpoint, hidden:string[], folded:string[] }
const region=shallowRef<Region>()
const levels=shallowRef<Level[]>([])
const homeModule=computed(()=>[...(index.value.ancestors.get(selected.value)??[]),selected.value]
  .find(id=>index.value.byId.get(id)?.kind==='module') ?? graph.value.nodes.find(n=>n.kind==='module')?.id)
const cluster=computed(()=>{
  const id=selected.value
  const root=index.value.parents.has(id)?id:node.value?.parent
  if(region.value && 'root' in region.value && region.value.root===root) return
  return root
})
function clearRegion(){
  region.value=undefined
  levels.value=[]
}
function enterRegion(id:string,modules=false) {
  levels.value=[...levels.value,{region:region.value,id:selected.value,view:scene.value?.snapshot(),
    hidden:[...hidden.value],folded:[...folded.value]}]
  region.value=modules?{modules:true}:{root:id}
  folded.value.delete(id)
  select(id)
  drawer.value=false
  void nextTick(()=>scene.value?.fit())
}
function ascend(){
  const last=levels.value.at(-1)
  if(!last) return
  levels.value=levels.value.slice(0,-1)
  region.value=last.region
  hidden.value=new Set(last.hidden)
  folded.value=new Set(last.folded)
  select(last.id)
  void nextTick(()=>scene.value?.recall(last.view))
}
const mode = ref<'2d'|'3d'>('3d')
const inspector = ref<InstanceType<typeof Inspector>>()
const drawer = ref(false)
const minimal = ref(false)
const lite = ref(false)
const adaptive = ref(false)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const motion = ref(!reduced.matches)
function syncMotion() { motion.value = !reduced.matches }
reduced.addEventListener('change', syncMotion)
const expanded = ref(false)
const fullscreenAvailable = ref(document.fullscreenEnabled)
function syncFullscreen() { expanded.value = !!document.fullscreenElement }
document.addEventListener('fullscreenchange', syncFullscreen)
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { fullscreenAvailable.value = false }
}
onBeforeUnmount(() => {
  reduced.removeEventListener('change', syncMotion)
  document.removeEventListener('fullscreenchange', syncFullscreen)
  action++
  closeImport()
})
async function readDetails() {
  talking.value=false
  minimal.value = false
  await nextTick()
  document.querySelector('.inspector')?.scrollIntoView({block:'start'})
}
const filter = ref('')
const subset = ref<'all'|'excluded'|Layer>('all')
const choices = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return index.value.tree.filter(n => {
    if (q && !(n.name+' '+n.path).toLowerCase().includes(q)) return false
    if (subset.value==='all') return true
    if (subset.value==='excluded') return !inScene.value.has(n.id)
    return ranking.value.details.get(n.id)?.layer===subset.value
  })
})
const pageSize = 100
const page = ref(0)
const windowed = computed(() => viewport(graph.value, index.value, selected.value, focusPath.value,
  isolated.value, hidden.value, folded.value,region.value))
const inScene = computed(()=>new Set(windowed.value.nodes.map(n=>n.id)))
const currentPath = computed(()=>focusPath.value.filter(id=>inScene.value.has(id)))
function explainVisibility(id:string) {
  if (!within(index.value,id,region.value)) return region.value && 'modules' in region.value ? '仅显示模块' : '当前星团之外'
  if (hidden.value.has(id)) return '手动隐藏'
  if (index.value.ancestors.get(id)?.some(k=>hidden.value.has(k)||folded.value.has(k))) return '上层隐藏或折叠'
  const detail=ranking.value.details.get(id)!
  if (!inScene.value.has(id)) return isolated.value ? detail.exclusion ?? '路径之外' : '超出画布上限'
  return detail.exclusion ?? layers[detail.layer]
}
function openIndex(removed=false) {
  subset.value = removed?'excluded':'all'
  filter.value=''
  page.value=0
  drawer.value = removed || !drawer.value
}
async function openStage(i:number) {
  talking.value=false
  minimal.value=false
  await nextTick()
  inspector.value?.showReview(i)
}
async function reviewAt(i:number,id?:string) {
  talking.value=false
  minimal.value=false
  reviewStage.value=i
  if (id) select(id)
  drawer.value=false
  await nextTick()
  inspector.value?.showReview()
  scene.value?.advance(selected.value)
}
const step = ref(0)
const guided = computed(() => example.value && isolated.value && !turn.value &&
  ['n9','n10','n11','n12'].every(id => windowed.value.nodes.some(n => n.id === id)))
function advance(index: number) {
  minimal.value = false
  step.value = index
  select(walkthrough[index].sources[0].id)
  drawer.value = false
  void nextTick(() => {
    inspector.value?.showGuide()
    scene.value?.advance(selected.value)
  })
}
const importBox = ref<HTMLDialogElement>()
const authorized = ref(false)
const invalid = ref('')
const busy = ref(false)
let request = 0

function select(id: string) {
  if(!within(index.value,id,region.value)) clearRegion()
  selected.value = id
  if (isolated.value && !focusPath.value.includes(id)) {
    if (ranking.value.context.has(id)) includeContext.value=true
    else isolated.value = false
  }
  hidden.value.delete(id)
  for (const key of index.value.ancestors.get(id) ?? []) {
    folded.value.delete(key)
    hidden.value.delete(key)
  }
}
async function jump(id: string) {
  select(id)
  drawer.value = false
  await nextTick()
  scene.value?.focus(id)
}
async function cite(id: string, side: 'before'|'after', line: number) {
  talking.value=false
  minimal.value = false
  await jump(id)
  inspector.value?.cite(side, line)
}
function hide() {
  hidden.value.add(selected.value)
  selected.value = windowed.value.nodes[0]?.id ?? ''
}
function toggleFold() {
  const id = selected.value
  if (folded.value.has(id)) folded.value.delete(id)
  else folded.value.add(id)
}
function restore() {
  clearRegion()
  turn.value=undefined
  talking.value=false
  lens.value=undefined
  notice.value=''
  includeContext.value=false
  hidden.value.clear()
  folded.value.clear()
  isolated.value = false
  if (!selected.value) select(ranking.value.ids[0])
  void nextTick(() => scene.value?.fit())
}
function isolate() {
  clearRegion()
  isolated.value = !isolated.value
  if (isolated.value) {
    hidden.value.clear()
    folded.value.clear()
    if (guided.value) return advance(0)
    if (!example.value) return void reviewAt(0, ranking.value.path[0])
    else if (!ranking.value.path.includes(selected.value)) select(ranking.value.path[0])
  }
  void nextTick(() => scene.value?.fit())
}
const revision = ref(0)
function analyze() {
  action++
  previous.value=[]
  minimal.value = false
  task.value = input.value.trim()
  reviewStage.value = 0
  revision.value++
  restore()
  select(ranking.value.ids[0])
  drawer.value = false
  // A single hit has no neighbourhood to peel. Keep the wider context.
  if (!example.value && ranking.value.path.length && (ranking.value.path.length>1 || scope.value || intent.value!=='auto')) {
    isolated.value = true
    void nextTick(()=>scene.value?.advance(selected.value))
  }
}
function useReport(report: AtlasReport, routeKeys:string[]=[]) {
  keys.value=routeKeys
  intent.value='auto'
  scope.value=''
  draftScope.value=''
  layoutKey.value++
  graph.value = report
  input.value = report.task ?? ''
  filter.value = ''
  page.value = 0
  analyze()
}
async function readFile(event: Event) {
  const picker = event.target as HTMLInputElement
  const file = picker.files?.[0]
  picker.value = ''
  if (!authorized.value || !file || busy.value || !importBox.value?.open) return
  const ticket = ++request
  busy.value = true
  invalid.value = ''
  try {
    if (file.size > MAX_SCAN_BYTES) {
      invalid.value = '文件超过 8 MiB，请缩小扫描范围。'
      return
    }
    if (!/\.json$/i.test(file.name)) {
      invalid.value = '请仅选择本机生成的 .json 扫描文件。'
      return
    }
    const bytes = await file.arrayBuffer()
    if (ticket !== request || !authorized.value || !importBox.value?.open) return
    const report = parseScan(new TextDecoder('utf-8', { fatal:true }).decode(bytes))
    const routeKeys=await taskKeys(report.task??'')
    if (ticket !== request || !authorized.value || !importBox.value?.open) return
    useReport(report,routeKeys)
    importBox.value?.close()
  } catch {
    if (ticket !== request) return
    invalid.value = '无法读取此文件。请检查格式、大小和行号，使用本地工具重新生成 atlas/1 文件。'
  } finally { busy.value = false }
}
function closeImport() {
  request++
  authorized.value = false
  invalid.value = ''
}
</script>

<template>
  <main class="desk" :class="{ still: !motion || lite, minimal }">
    <header class="brandbar row">
      <div class="product row">
        <svg class="logo" width="44" height="44" viewBox="0 0 48 48" aria-hidden="true" fill="none">
          <g stroke="currentColor" stroke-width="1.6">
            <ellipse v-for="angle in [30,90,150]" :key="angle" cx="24" cy="24" rx="10" ry="21" :transform="'rotate('+angle+' 24 24)'"/>
          </g>
          <circle cx="24" cy="24" r="4" fill="#dfffff"/>
          <circle cx="34" cy="6" r="2.3" fill="#74f8ef"/>
        </svg>
        <div><h1>Code Atlas</h1><span>代码全息诊断台</span></div>
      </div>
      <div class="query row" role="search">
        <label for="task" aria-label="任务"><Icon name="search"/></label>
        <input v-bind="taskInput" id="task" autocomplete="off" v-model="input" placeholder="描述异常、函数名或报错关键词" maxlength="500" spellcheck="false"/>
        <button class="primary" @click="submit"><Icon name="scan"/>定位任务</button>
      </div>
      <div class="actions row">
        <span v-if="example" class="sample">合成示例</span>
        <button v-else @click="useReport(demo)">清除并返回示例</button>
        <button @click="importBox?.showModal()"><Icon name="file"/>导入扫描</button>
        <button v-if="fullscreenAvailable" class="bare fullscreen"
                :aria-label="expanded?'退出全屏':'全屏'" :title="expanded?'退出全屏':'全屏'" @click="fullscreen">
          <Icon :name="expanded?'contract':'expand'"/>
        </button>
      </div>
    </header>

    <section class="workspace">
      <section class="map" aria-label="代码地图">
        <header class="toolbar row">
          <button class="catalog" :aria-expanded="drawer" aria-label="节点索引" @click="openIndex()">
            <Icon name="grid"/>节点索引<span class="counter">{{ windowed.nodes.length }} / {{ graph.nodes.length }}</span>
          </button>
          <button class="isolate" :title="graph.index?'全图仅限当前切片，最多同时绘制 90 个节点':undefined" :aria-pressed="isolated" :disabled="!ranking.path.length" @click="isolate">
            <Icon name="route"/>{{ isolated?'显示全图':'只看任务路径' }}
          </button>
          <button v-if="!example" class="scope-button" @click="editFocus" :title="scope||'控制任务意图和路径范围'">
            <Icon name="layer"/>{{ scope?'已筛选':intent==='auto'?'筛选':intents[intent] }}
          </button>
          <button class="talk" :aria-pressed="talking" @click="openDialogue"><Icon name="ai"/>工程问答</button>
          <button v-if="!example" class="follow" @click="question?.showModal()"><Icon name="search"/>追问</button>
          <button v-if="previous.length" class="back" @click="refine('back')">回退</button>
          <button class="restore" v-if="folded.size || hidden.size" @click="restore">恢复全部</button>
          <span class="spacer"/>
          <div class="segmented">
            <button aria-label="3D" :aria-pressed="mode==='3d' && universe" @click="universe=true;flat=false">宇宙 3D</button>
            <button aria-label="立体地图" :aria-pressed="mode==='3d' && !universe" @click="universe=false;flat=false">地图</button>
            <button :aria-pressed="mode==='2d'" @click="flat=true">2D</button>
          </div>
          <button class="bare fold-panel" :aria-label="minimal?'展开详情':'收起详情'" :title="minimal?'展开详情':'收起详情'"
                  @click="minimal=!minimal"><Icon name="dock"/></button>
        </header>
        <div class="field">
          <AtlasScene ref="scene" :key="layoutKey" :nodes="windowed.nodes"
                      :all-nodes="graph.nodes" :alerts="alerts" :edges="windowed.edges" :selected="selected" :path="focusPath"
                      :universe="universe" :flat="flat" :motion="motion" :lite="lite" :revision="revision" :guided="guided" :step="example ? step : reviewStage"
                      @performance="adaptive=$event==='lite'" @select="select" @mode="mode=$event" />
          <div v-if="revision && motion && !lite && mode==='3d'" :key="revision" class="scanline" aria-hidden="true"/>
          <div v-if="!windowed.nodes.length" class="empty">
            暂无可见节点 <button @click="restore">恢复全部</button>
          </div>
          <div class="map-tools">
            <button title="放大" aria-label="放大" @click="scene?.zoom(1.25)"><Icon name="plus"/></button>
            <button title="缩小" aria-label="缩小" @click="scene?.zoom(.8)"><Icon name="minus"/></button>
            <button title="适应画面" aria-label="适应画面" @click="scene?.fit()"><Icon name="fit"/></button>
            <button title="复位相机与布局" aria-label="复位相机与布局" @click="scene?.reset()"><Icon name="reset"/></button>
          </div>
          <div class="range-label row" v-if="!example">
            <span v-if="lens" class="lens-title">{{ lens.title??steps[lens.step] }} · {{ currentPath.length }}/{{ lens.total }}</span>
            <span v-else-if="ranking.path.length">{{ intents[ranking.intent] }} · 入选 {{ currentPath.length }}/{{ focusPath.length }}</span>
            <span v-else>未命中 · 调整任务或路径</span>
            <button v-if="ranking.context.size && isolated" :aria-pressed="includeContext" @click="toggleContext">{{ includeContext?'剥离配置':'配置 +'+ranking.context.size }}</button>
            <button class="coverage" v-if="graph.index" @click="editFocus">切片 {{ graph.stats.files }} / 索引 {{ graph.index.indexed }}</button>
            <button class="warning" v-if="issues.length" @click="refine('risk')">待查 {{ issues.length }}</button>
            <button class="outside" v-if="inScene.size<graph.nodes.length" @click="openIndex(true)">未显示 {{ graph.nodes.length-inScene.size }} <Icon name="next"/></button>
          </div>
          <button class="atlas-notice" role="status" v-if="notice" @click="notice=''">{{ notice }} ×</button>
          <section v-if="drawer" class="drawer">
            <div class="row">
              <input v-model="filter" autocomplete="off" spellcheck="false" aria-label="搜索全部节点" placeholder="搜索路径或名称" @input="page=0" @keydown.esc="drawer=false">
              <button aria-label="关闭索引" @click="drawer=false"><Icon name="close"/></button>
            </div>
            <div class="row" v-if="!example">
              <select v-model="subset" aria-label="索引范围" @change="page=0">
                <option value="all">全部节点</option><option value="excluded">未显示</option>
                <option v-for="(text,key) in layers" :key="key" :value="key">{{ text }}</option>
              </select>
              <span class="muted">{{ choices.length }} 项 · 选取可恢复</span>
            </div>
            <div class="results">
              <button v-for="n in choices.slice(page*pageSize,(page+1)*pageSize)" :key="n.id" :title="n.path"
                      :aria-pressed="selected===n.id" :style="{paddingLeft: 8 + 10*(index.ancestors.get(n.id)?.length ?? 0)+'px'}"
                      @click="jump(n.id)">
                <small>{{ kinds[n.kind] }}</small><span>{{ n.name }}</span>
                <small v-if="!example" :title="ranking.details.get(n.id)?.reason">{{ explainVisibility(n.id) }}</small>
                <small v-else-if="n.parser==='unparsed'">未解析</small>
                <small v-if="example && hidden.has(n.id)">已隐藏</small>
              </button>
              <p v-if="!choices.length">没有匹配节点</p>
            </div>
            <div v-if="choices.length>pageSize" class="row">
              <button :disabled="!page" @click="page--">上一页</button>{{ page+1 }} / {{ Math.ceil(choices.length/pageSize) }}
              <button :disabled="(page+1)*pageSize>=choices.length" @click="page++">下一页</button>
            </div>
          </section>
        </div>
        <div class="telemetry row">
          <div class="legend" aria-label="关系图例"><span>调用</span><span>引用</span><span>包含</span><span>推断</span></div>
          <span class="spacer"/>
          <nav v-if="!isolated" class="clusters row" aria-label="结构层级">
            <button v-if="levels.length" @click="ascend">上一级</button>
            <code v-if="region">{{ 'root' in region ? index.byId.get(region.root)?.name : '模块层' }}</code>
            <button v-if="homeModule && !region" @click="enterRegion(homeModule,true)">模块聚合</button>
            <button v-if="cluster" :title="'只看 '+index.byId.get(cluster)?.name+' 及其内部结构'" @click="enterRegion(cluster)">进入星团</button>
          </nav>
          <span class="spacer"/>
          <span class="hint" v-if="mode==='2d' && !flat">WebGL 不可用，已切换 2D</span>
          <span class="hint gestures" v-else>{{ mode==='2d'?'拖动平移 · 滚轮缩放':universe?'拖空白环绕 · 飞行 WASD / Q E':'旋转 · Shift 拖动平移' }} · 双击聚焦</span>
        </div>
        <div class="mobile-jump row" v-if="node">
          <code>{{ node.name }}</code>
          <button @click="readDetails">节点详情<Icon name="next"/></button>
        </div>
        <div v-if="guided" class="steps" aria-label="讲解顺序">
          <button v-for="(stage,i) in walkthrough" :key="stage.title" :aria-pressed="step===i" @click="advance(i)">
            <span>{{ i+1 }}</span>{{ stage.title }}
          </button>
        </div>
        <div v-else-if="!example && isolated && currentPath.length" class="steps task-steps" aria-label="任务走查步骤">
          <button v-for="(title,i) in menu" :key="title" :aria-pressed="reviewStage===i" @click="openStage(i)">
            <span>{{ i+1 }}</span>{{ title }}
          </button>
        </div>
        <div v-else class="candidates">
          <b><Icon name="nodes"/>任务关联</b>
          <div v-if="ranking.path.length" class="path">
            <button v-for="id in ranking.path" :key="id" :title="ranking.reasons.get(id)"
                    :aria-pressed="selected===id" @click="jump(id)">{{ index.byId.get(id)?.name }}</button>
          </div>
          <span v-else>没有直接命中，试试函数名或报错关键词。</span>
        </div>
      </section>

      <Dialogue v-if="turn && talking" v-show="!minimal" :g="graph" :t="turn" :selected="selected" :history="thread"
                @ask="ask" @cite="cite" @focus="jump" @close="talking=false" @back="refine('back')" @map="showMap"/>
      <Inspector v-if="node" v-show="!minimal && !talking" :key="layoutKey" ref="inspector" :graph="graph" :node="node" :by-id="index.byId"
                 :ranking="ranking" :current-path="currentPath" :review-stage="reviewStage" @review="reviewAt"
                 :example="example" :reason="ranking.reasons.get(selected)" :links="index.links.get(selected) ?? []"
                 :guided="guided" :step="step" @advance="advance" @cite="cite"
                 :group="index.parents.has(selected)" :folded="folded.has(selected)"
                 @jump="jump" @hide="hide" @fold="toggleFold" @focus="scene?.focus(selected)"/>
      <aside v-else v-show="!minimal && !talking" class="panel empty">从索引选择节点，或恢复全部。</aside>
    </section>
    <footer class="status row">
      <span class="local"><Icon name="lock"/>静态分析 · 仅本机</span>
      <span class="stats">{{ graph.stats.files }} 文件 · {{ graph.stats.unresolved }} 未解析项 · {{ graph.stats.skipped }} 跳过</span>
      <button class="bare" v-if="!example" @click="editFocus">可能遗漏{{ graph.stats.omitted?' · 省略 '+graph.stats.omitted+' 段':'' }}</button>
      <strong v-if="graph.stats.truncated">已触发扫描上限</strong>
      <strong v-if="windowed.limited">局部视图 · 从索引定位其他节点</strong>
      <span class="spacer"/>
      <span class="auto" v-if="adaptive && !lite && mode==='3d'">已自适应降载</span>
      <button class="bare" :disabled="lite || mode==='2d'" :aria-label="motion&&!lite&&mode==='3d'?'关闭动画':'开启动画'"
              :title="lite?'关闭精简渲染后可开启动画':'切换轨迹和重建动画'" @click="motion=!motion">
        <Icon :name="motion&&!lite&&mode==='3d'?'pause':'play'"/>动画{{ motion&&!lite&&mode==='3d'?'开':'关' }}
      </button>
      <button class="bare" :aria-pressed="lite" title="降低绘制负载并暂停动画" @click="lite=!lite"><Icon name="layer"/>精简渲染</button>
    </footer>
  </main>

  <dialog ref="question" class="ask" aria-labelledby="ask-title">
    <header><h2 id="ask-title">追问当前范围</h2><button aria-label="关闭追问" @click="question?.close()"><Icon name="close"/></button></header>
    <p>围绕 <b>{{ node?.name }}</b> 查上下游，或在当前任务中缩小范围。只读本机静态关系。</p>
    <div class="intent-grid">
      <button v-for="step in refineSteps" :key="step" @click="refine(step)">{{ steps[step] }}</button>
    </div>
    <p class="muted">也可以在任务框输入「只看风险」「谁调用它」「关联测试」「回退」。最多显示 36 项，保留最近 8 步。其他输入按新任务处理。</p>
    <button v-if="previous.length" @click="refine('back')">退回上次</button>
  </dialog>

  <dialog ref="scopeBox" aria-labelledby="scope-title">
    <header><h2 id="scope-title">任务筛选与覆盖范围</h2><button aria-label="关闭筛选" @click="scopeBox?.close()"><Icon name="close"/></button></header>
    <div>
      <div class="intent-grid">
        <button type="button" v-for="(title,key) in intents" :key="key" :aria-pressed="draftIntent===key" @click="draftIntent=key">{{ title }}</button>
      </div>
      <p>{{ ({auto:'先找匹配的改动和符号，再保留有依据的调用关系。最多 12 个节点。',change:'只保留任务命中的改动。清空任务可查看范围内的变更。',impact:'纳入调用方、被调用方、引用和测试候选，最多 36 个节点。',runtime:'优先版本检查、依赖、构建、流水线与测试入口。只读配置摘录。'})[draftIntent] }}</p>
      <label>相对路径包含<input class="scope-path" v-bind="scopeInput" autocomplete="off" v-model="draftScope" spellcheck="false" maxlength="240" placeholder="例如 frontend/ 或 .py，留空不限"></label>
      <p class="muted">在当前扫描文件内匹配，不访问磁盘。不会把不同文件里的独立命中连成虚构的调用路径。</p>
      <template v-if="graph.index">
        <h3>本机索引 · 已提交版本</h3>
        <p>所选范围 {{ graph.index.tracked }} 个跟踪路径，可检索 {{ graph.index.indexed }} 个。重新提取 {{ graph.index.read }}，复用 {{ graph.index.reused }}，关键词命中 {{ graph.index.matched }}。</p>
        <p class="criteria">当前切片 {{ graph.stats.files }} 个文件。另有 {{ graph.index.indexed-graph.stats.files }} 个可检索文件未导入。{{ graph.index.limited?'已触发索引或切片上限。':'' }}要换范围，请在本机重新查询索引并导入新切片。</p>
      </template>
      <h3>可能遗漏</h3>
      <p>{{ graph.index?"切片内":"" }}已读 {{ graph.stats.files }} 个文件，跳过 {{ graph.stats.skipped }} 个。{{ graph.stats.unresolved }} 处未解析，含外部库和歧义调用。{{ graph.stats.omitted??0 }} 个补充片段省略。{{ graph.stats.truncated?'已触发扫描上限。':'' }}</p>
      <p class="muted">Python 采用 AST，JS / TS 为启发式推断。配置仅保留受控字段。动态分派、框架注入、范围外的依赖和复杂 CI 脚本可能缺失。请回到原项目核对。</p>
      <div class="row"><button type="button" @click="draftScope='';draftIntent='auto'">清空筛选</button><span class="spacer"/><button class="primary" @click="applyScope">应用筛选</button></div>
    </div>
  </dialog>

  <dialog ref="importBox" aria-labelledby="import-title" @close="closeImport">
    <header><h2 id="import-title">在本机打开扫描文件</h2>
      <button aria-label="关闭导入" @click="importBox?.close()"><Icon name="close"/></button>
    </header>
    <p>在本机或 WSL 已获授权的 Git 项目根目录手动运行。替换工具路径、子目录和版本。</p>
    <p>大仓可用配套 index.py 查询已提交版本，仅导入局部切片。缓存目录不能导入。</p>
    <pre>python3 -I -S ~/personal-agent-hub-community/tools/atlas/scan.py --include src --base HEAD --out /tmp/atlas-review.json</pre>
    <p>省略 <code>--ref</code> 可读取已跟踪的工作树。未指定 <code>--base</code> 时仅显示当前片段。Python 使用 AST，JS / TS 使用启发式识别。</p>
    <p class="muted">可重复指定 --include。版本迁移可按授权范围加入 package.json、锁文件、版本文件、Dockerfile 或 .github/workflows。只摘录受控字段。</p>
    <p class="notice">文件含源码。仅在本机存放，用后删除，勿上传或发到聊天。在线网页提供方可更新网页，无法保证绝对安全。公司或敏感源码仅限获准的本机离线环境，勿导入公共站。</p>
    <label class="confirm"><input v-model="authorized" type="checkbox" :disabled="busy">确认我有权读取此来源，并仅在本机打开</label>
    <input type="file" autocomplete="off" accept=".json" :disabled="!authorized || busy" @change="readFile"/>
    <p v-if="invalid" role="alert">{{ invalid }}</p>
    <p class="muted">atlas/1 · 最大 8 MiB · 仅在浏览器内读取，不上传。刷新或退出工作区即清除。</p>
  </dialog>
</template>
