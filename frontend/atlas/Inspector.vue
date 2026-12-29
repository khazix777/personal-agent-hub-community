<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { explainStatic } from './analysis'
import { explainDemo, demoPath } from './demo'
import { kinds, parsers, relations } from './view'
import type { AtlasReport, AtlasNode, AtlasEdge } from './types'
import Icon from './Icon.vue'
import { walkthrough } from './walkthrough'
import RepairStory from './RepairStory.vue'
import CodeLens from './CodeLens.vue'
import CodeSpan from './CodeSpan.vue'
import TaskReview from './TaskReview.vue'
import { clue } from './review'
import { basis, inspect, signalText, edgeText } from './inspection'
import { comparison } from './evidence'
import { changed, layers, rows, sections, type Ranking } from './focus'

const props = defineProps<{
  graph: AtlasReport, node: AtlasNode, byId: Map<string, AtlasNode>, links: AtlasEdge[],
  ranking:Ranking, currentPath:string[], reviewStage:number, example: boolean, reason?: string, group: boolean, folded: boolean, guided: boolean, step: number
}>()
const emit = defineEmits<{ review:[step:number,id?:string], advance:[index:number], cite:[id:string,side:'before'|'after',line:number], jump: [id:string], fold: [], focus: [], hide: [] }>()
function showMap() {
  document.querySelector('.map')?.scrollIntoView({block:'start'})
}
const tabs = ['诊断', '代码差异', '证据'] as const
const tab = ref<typeof tabs[number] | '讲解' | '走查'>('诊断')
const explanation = computed(() => props.example ? explainDemo(props.node.id) : explainStatic(props.graph, props.node))
const codeView = ref<'before' | 'after' | 'both'>('both')
const floating = ref(false)
const finding = computed(()=>props.ranking.details.get(props.node.id))
const attention=computed(()=>props.example?[]:inspect(props.node,props.ranking.target))
const hit = computed(()=>finding.value?.source)
const review = ref<InstanceType<typeof TaskReview>>()
const pair = computed(()=>{
  if (props.example || !finding.value) return
  const calls = new Map(props.links.filter(e=>e.kind==='call' && e.source===props.node.id && props.currentPath.includes(e.target))
    .map(e=>[e.line!,props.byId.get(e.target)!.name]))
  return comparison(props.node,finding.value,calls)
})
const changes = computed(() => {
  if (pair.value) return pair.value.refs
  const rows = []
  for (const side of versions) {
    const snippet = props.node[side]
    if (!snippet) continue
    const lines = snippet.code.split('\n')
    const changed = snippet.changed.filter(n => lines[n-snippet.line]?.trim())
    const line = changed.find(n => /^\s*(?:except|catch|throw|raise)\b/.test(lines[n-snippet.line])) ?? changed[0]
    if (line) rows.push({side, line, text:lines[line-snippet.line].trim()})
  }
  return rows
})
const expanded = ref<HTMLDialogElement>()
const content = ref<HTMLElement>()
const citation = ref<{ side: 'before' | 'after', line: number }>()
const side = computed(() => {
  if (tab.value === '讲解' && walkthrough[props.step].sources.every(s => s.version === 'before')) return 'before'
  return tab.value === '代码差异' && codeView.value === 'before' ? 'before' : 'after'
})
const span = computed(() => {
  const focus = citation.value ?? hit.value
  const range = sections(props.node,side.value).find(s=>focus?.side===side.value && s.line<=focus.line && focus.line<=s.end)
  return range ?? props.node[side.value] ?? props.node.before ?? props.node.after
})
const location = computed(() => tab.value==='走查' ? '' : span.value ? ' · L' + span.value.line + '–' + span.value.end : '')
const links = computed(() => [...props.links].sort((a,b) => Number(a.kind==='contains') - Number(b.kind==='contains')))
const versions = ['before','after'] as const

watch(() => props.node, () => {
  if (!span.value) floating.value = false
  if (tab.value==='讲解') tab.value = '诊断'
  citation.value = undefined
  codeView.value = 'both'
  content.value?.scrollTo(0,0)
})
watch(tab, () => content.value?.scrollTo(0,0))
function cite(side: 'before' | 'after', line: number) {
  floating.value = false
  citation.value = { side, line }
  codeView.value = side
  tab.value = '代码差异'
  void nextTick(() => content.value?.querySelector('.cited')?.scrollIntoView({ block: 'center' }))
}
async function showReview(step?:number) {
  tab.value='走查'
  content.value?.scrollTo(0,0)
  if (step!==undefined) {
    await nextTick()
    review.value?.focus(step)
  }
}
watch(()=>props.currentPath.length, n=>{if (!n && tab.value==='走查') tab.value='诊断'})
async function locateInReview(id:string) {
  const y=content.value?.scrollTop
  emit('review',props.reviewStage,id)
  await nextTick()
  if (content.value && y!==undefined) content.value.scrollTop=y
}
function showGuide() {
  tab.value = '讲解'
  content.value?.scrollTo(0,0)
}
watch(() => props.guided, active => {
  if (!active && tab.value==='讲解') tab.value = '诊断'
})
defineExpose({ cite, showGuide, showReview })
</script>

<template>
  <aside class="inspector panel" aria-label="节点详情">
    <div class="node-heading">
      <div class="row">
        <span class="tag"><Icon name="nodes"/>{{ kinds[node.kind] }}</span>
        <span class="muted">{{ parsers[node.parser] }}</span>
        <span v-if="changed(node)" class="mod">有改动</span>
        <span class="spacer"/>
        <button class="bare back-map" @click="showMap">地图</button>
        <button v-if="span" class="bare float-trigger" title="悬浮代码" aria-label="悬浮代码" :aria-pressed="floating" @click="floating=!floating"><Icon name="float"/><span>悬浮</span></button>
        <button class="bare" title="聚焦节点" aria-label="聚焦节点" @click="emit('focus')"><Icon name="focus"/></button>
        <button v-if="group" class="bare" @click="emit('fold')">{{ folded?'展开':'折叠' }}</button>
        <button class="bare" title="隐藏此节点和子节点" aria-label="隐藏节点" @click="emit('hide')"><Icon name="hide"/></button>
      </div>
      <h2><i aria-hidden="true"/>{{ node.name }}{{ node.kind==='function'?'()':'' }}</h2>
      <div class="file-path">{{ example ? demoPath(node,side) : node.path }}{{ location }}</div>
    </div>
    <div class="tabs">
      <button v-if="!example && currentPath.length" :aria-pressed="tab==='走查'" @click="showReview()">走查</button>
      <button v-if="guided" :aria-pressed="tab==='讲解'" @click="emit('advance',step)">讲解</button>
      <button v-for="t in tabs" :key="t" :aria-pressed="tab===t" @click="tab=t">{{ t }}</button>
    </div>
    <div ref="content" class="detail-content" :key="node.id">
      <TaskReview v-if="tab==='走查'" ref="review" :graph="graph" :by-id="byId" :ranking="ranking"
                  :ids="currentPath" :stage="reviewStage" :selected="node.id"
                  @next="(i,id)=>emit('review',i,id)" @select="locateInReview"
                  @cite="(id,side,line)=>emit('cite',id,side,line)"/>
      <RepairStory v-else-if="tab==='讲解'" :step="step" @advance="emit('advance',$event)"
                   @cite="(id,side,line)=>emit('cite',id,side,line)"/>
      <template v-else-if="tab==='诊断'">
        <span class="signal">{{ example ? '合成案例 · 静态讲解' : '静态候选 · 原因未确认' }}</span>
        <div v-if="!example" class="evidence-basis">{{ basis(node,ranking) }}</div>
        <button v-for="risk in attention" :key="risk.title+risk.refs[0].line" class="attention"
                @click="cite('after',risk.refs[0].line)">
          <b>待查 · L{{ risk.refs[0].line }} · {{ risk.title }}</b>
          <span>{{ risk.note }}</span>
        </button>
        <div v-if="reason && (example || !ranking.signals.has(node.id))" class="why">{{ reason }}</div>
        <template v-if="!example && finding">
          <div v-if="node.signals?.length" class="signals">
            <button v-for="(s,i) in node.signals" :key="i" @click="cite('after',s.line)">
              {{ signalText(s) }} · L{{ s.line }}
            </button>
          </div>
          <p v-if="finding.exclusion" class="why">剥离原因 · {{ finding.exclusion }}</p>
          <button v-if="hit && !pair?.refs.some(r=>r.side===hit?.side && r.line===hit.line)" class="hit-row" @click="cite(hit.side,hit.line)">
            <span>{{ layers[finding.layer] }} · {{ hit.side==='before'?'改前':graph.base?'改后':'当前' }} L{{ hit.line }}</span>
            <code>{{ hit.text }}</code>
          </button>
          <p v-if="node.parser==='manifest'" class="why">仅读取白名单字段，复核请看原文件。未显示完整配置。</p>
        </template>
        <h3 class="question">{{ example ? '为什么从这里改' : '为什么关注这里' }}</h3>
        <p>{{ graph.base && changes.length && pair ? pair.note : explanation.why }}</p>
        <div class="change old"><b>改前</b><p>{{ explanation.before }}</p></div>
        <div class="change new"><b>{{ graph.base ? '改后' : '当前' }}</b><p>{{ explanation.after }}</p></div>
        <div v-if="changes.length && graph.base" class="delta" aria-label="改动行预览">
          <button v-for="c in changes" :key="c.side" :class="c.side" :title="'查看 '+(c.side==='before'?'改前':'改后')+' L'+c.line"
                  @click="cite(c.side,c.line)">
            <span>{{ c.side==='before'?'−':'+' }} {{ c.line }}</span><code>{{ c.text }}</code><Icon name="next"/>
          </button>
        </div>
        <h3 class="observed">{{ example ? '修复后现象' : '验证状态' }}</h3>
        <p>{{ !example && hit && clue(hit) ? '未运行项目。'+clue(hit)?.[2] : explanation.symptom }}</p>
        <div class="row switch-detail">
          <button @click="tab='代码差异'"><Icon name="code"/>看代码</button>
          <button @click="tab='证据'">核对证据<Icon name="arrow"/></button>
        </div>
      </template>
      <template v-else-if="tab==='代码差异'">
        <div class="row">
          <div class="segmented">
            <button :aria-pressed="codeView==='both'" @click="codeView='both'">对比</button>
            <button :aria-pressed="codeView==='before'" @click="codeView='before'">改前</button>
            <button :aria-pressed="codeView==='after'" @click="codeView='after'">{{ graph.base?'改后':'当前' }}</button>
          </div>
          <span class="spacer"/>
          <button v-if="span" @click="expanded?.showModal()"><Icon name="open"/>并排</button>
        </div>
        <p v-if="!span">选择文件、类或函数查看源码。</p>
        <template v-else>
          <template v-for="s in versions" :key="s">
            <template v-if="codeView==='both' || codeView===s">
              <CodeSpan :projected="node.parser==='manifest'" :span="node[s]" :more="sections(node,s).filter(part=>part!==node[s])" :side="s" :current="!graph.base" :version="s==='before'?graph.base:graph.ref"
                        :highlight="citation?.side===s?citation.line:undefined"/>
              <p>{{ explanation[s] }}</p>
            </template>
          </template>
          <p class="muted">行号对应各自版本。仅显示保留片段。配置为字段摘录，敏感路径等可能已替换。</p>
        </template>
        <dialog ref="expanded" class="pair" aria-labelledby="pair-title">
          <header>
            <h2 id="pair-title">{{ node.path }} · {{ node.name }}</h2>
            <button aria-label="关闭对比" @click="expanded?.close()"><Icon name="close"/></button>
          </header>
          <div>
            <div v-for="s in versions" :key="s">
              <CodeSpan :projected="node.parser==='manifest'" :span="node[s]" :more="sections(node,s).filter(part=>part!==node[s])" :side="s" :current="!graph.base" :version="s==='before'?graph.base:graph.ref"/>
              <p>{{ explanation[s] }}</p>
            </div>
          </div>
          <p>{{ explanation.symptom }}</p>
        </dialog>
      </template>
      <template v-else>
        <span class="signal">{{ example ? '合成用例 · 4 项开发测试通过' : '未运行任何项目测试' }}</span>
        <p>{{ explanation.evidence }}</p>
        <template v-if="example">
          <h3>在社区版仓库根目录复现</h3>
          <pre>python3 -B -m unittest tools.atlas.example.test_replay -v</pre>
          <p>测试使用内置合成卡片，覆盖封面超时的改前和改后行为、正常保存、写入失败。网页只展示示例开发测试结果，未执行导入代码。</p>
        </template>
        <template v-else>
          <h3>{{ graph.base ? 'Git 版本差异' : '代码版本' }} · 来自扫描文件</h3>
          <p>{{ graph.ref==='WORKTREE'?'目标是未提交的工作树。':'目标为 Git 提交。' }}浏览器无法独立核验导入内容，请对照原仓库。</p>
          <template v-if="graph.base">
            <p v-for="s in versions" :key="s">
              {{ s==='before'?'改前':'改后' }} · {{ node.path }} ·
              {{ rows(node,s).some(r=>r.changed) ? rows(node,s).filter(r=>r.changed).map(r=>'L'+r.line).join('、') : '片段未标出变更行' }}
            </p>
          </template>
          <code v-if="graph.base">基线　{{ graph.base }}<br></code><code>目标　{{ graph.ref }}</code>
          <details v-if="graph.history?.length">
            <summary>所选文件的最近提交</summary>
            <code v-for="sha in graph.history" :key="sha">{{ sha }}<br></code>
          </details>
        </template>
      </template>
      <section v-if="tab!=='代码差异' && tab!=='讲解' && tab!=='走查' && links.length" class="connections">
        <h3>相邻关系 · {{ links.length }}</h3>
        <button v-for="(edge,i) in links.slice(0,50)" :key="i"
                @click="emit('jump', edge.source===node.id?edge.target:edge.source)">
          <span>{{ byId.get(edge.source)?.name }} → {{ byId.get(edge.target)?.name }}</span>
          <small>{{ edge.kind==='contains'?relations[edge.kind]:edgeText(edge) }} {{ edge.line?'L'+edge.line:'' }}</small>
        </button>
        <p v-if="links.length>50">仅列前 50 条相邻关系。</p>
      </section>
    </div>
    <CodeLens v-if="floating && span" :node="node" :graph="graph" @close="floating=false"/>
  </aside>
</template>
