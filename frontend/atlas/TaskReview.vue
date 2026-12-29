<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { declaration as verdict } from './inspection'
import { buildReview, version } from './review'
import type { Ranking, Side, Source } from './focus'
import type { AtlasNode,AtlasReport } from './types'
import Icon from './Icon.vue'

const props = defineProps<{graph:AtlasReport, ranking:Ranking, byId:Map<string,AtlasNode>, ids:string[], stage:number, selected:string}>()
const emit = defineEmits<{ next:[stage:number,id?:string], cite:[id:string,side:Side,line:number], select:[id:string] }>()
const review = computed(()=>buildReview(props.graph,props.ranking,props.ids))
const section = computed(()=>review.value.stages[props.stage])
const limit = ref(12)
const expanded = ref(new Set<number>())
watch(section,()=>{limit.value=12;expanded.value.clear()})
function focus(step:number) {
  const next = review.value.stages[step].items.flatMap(i=>i.refs).find(r=>props.ids.includes(r.id))
  emit('next',step,next?.id)
}
function jump(event:MouseEvent,i:number) {
  const wrap=(event.target as Element).closest('.walk')
  wrap?.querySelectorAll('article')[i]?.scrollIntoView({block:'nearest'})
}
function cite(r:Source) { emit('cite',r.id,r.side,r.line) }
defineExpose({focus})
</script>
<template>
  <section class="walk" aria-label="任务走查">
    <header class="row">
      <span class="signal">静态分析 · 未运行项目</span><span class="spacer"/>
      <button class="bare" :disabled="stage===0" @click="focus(stage-1)">上一步</button>
      <button @click="focus((stage+1)%4)">{{ stage===3?'回到开头':'下一步' }}<Icon name="next"/></button>
    </header>
    <h3><span>0{{ stage+1 }} / 04</span>{{ section.title }}</h3>
    <p>{{ section.description }}</p>
    <div v-if="stage===1 && ranking.intent==='runtime'" class="check-nav">
      <button v-for="(item,i) in section.items.slice(0,6)" :key="i" :class="{missing:!item.refs.length}" @click="jump($event,i)">
        {{ item.title }} · {{ item.refs.length||'未覆盖' }}
      </button>
    </div>
    <p v-if="stage===2 && ranking.api" class="criteria">同方法、同路径的静态候选。未确认代理、前缀和真实请求。测试关联不代表覆盖率。</p>
    <p v-if="section.items.length===0" class="notice">
      {{ stage===2?'未找到可引用的调用或引用行。请核对动态调用、框架注册和未解析项。':'本次筛选缺少对应证据，调整路径或补充扫描范围。' }}
    </p>
    <template v-if="stage===3">
      <p v-if="review.risk.length" class="notice">{{ review.risk.length }} 处待查 · 建议先核对以下条件与版本声明。</p>
      <p v-if="ranking.intent==='runtime'" class="criteria">建议核对 · 原版和目标版使用同一锁文件，核对安装、构建、测试及启动，记录版本与退出状态。另核对 CI 和容器。</p>
      <p v-if="!review.tests" class="notice">还未找到能关联的测试断言。请在获准环境核对测试文件与实际日志。</p>
      <details>
        <summary>本机审查清单 · 选择复制</summary>
        <p class="muted">包含相对路径、符号和行号。请勿上传。</p>
        <textarea autocomplete="off" readonly spellcheck="false" aria-label="本机审查清单" :value="review.list" @focus="($event.target as HTMLTextAreaElement).select()"/>
      </details>
    </template>
    <article v-for="(item,i) in section.items.slice(0,limit)" :key="stage+'-'+i" :class="{current:item.refs.some(r=>r.id===selected)}">
      <div class="row">
        <b>{{ item.title }}</b><small v-if="item.state" class="state">{{ item.state }}</small><span class="spacer"/>
        <button v-if="item.refs.length && ids.includes(item.refs[0].id)" class="bare locate" title="在图中定位"
                :aria-label="'图中定位 '+item.title" @click="emit('select',item.refs[0].id)"><Icon name="focus"/></button>
      </div>
      <p>{{ item.note }}</p>
      <button v-for="r in item.refs.slice(0,expanded.has(i)?undefined:3)" :key="r.side+r.line+r.id"
              class="reference" @click="cite(r)">
        <small>{{ version(graph,r.side) }} · {{ byId.get(r.id)?.path }} · L{{ r.line }}</small>
        <code dir="ltr">{{ r.text }}</code>
        <span v-if="stage===1 && ranking.intent==='runtime' && byId.get(r.id)?.parser==='manifest'" :class="{action:verdict(r,ranking.target)?.startsWith('需变更')}">{{ verdict(r,ranking.target) }}</span>
      </button>
      <button v-if="item.refs.length>3" class="bare" @click="expanded.has(i)?expanded.delete(i):expanded.add(i)">
        {{ expanded.has(i)?'收起':'其余 '+(item.refs.length-3)+' 处' }}
      </button>
    </article>
    <button v-if="section.items.length>limit" @click="limit+=12">查看更多 · 还剩 {{ section.items.length-limit }} 项</button>
    <p v-if="stage===3" class="muted">审查时确认剥离范围、间接调用和失败分支，再对照真实日志。不自动执行脚本。</p>
  </section>
</template>
<style scoped>
.walk header { gap:5px;flex-wrap:wrap }
.walk h3 { font-size:18px }
.walk h3 span { font:600 12px var(--mono); color:var(--cyan) }
.walk article { padding:10px 0; border-top:1px solid var(--line) }
.walk article p { font-size:13px; color:#a9c8e1; margin:2px 0 7px }
.current b { color:var(--amber) }
.locate { flex:none; min-height:27px; padding:3px 5px }
.reference { display:grid; grid-template-columns:minmax(0,1fr); width:100%; text-align:left; gap:3px; margin:5px 0;
  background:#06172cf0; border-color:#35719177; padding:7px 10px; font-weight:400 }
.reference small { color:#7cd9ff; font-size:12px }
.reference code { white-space:pre-wrap; overflow-wrap:anywhere; overflow:hidden; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical }
.reference span:not(:empty),.criteria { color:var(--mint); font-size:12px }
.check-nav { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:10px }
.check-nav button { min-height:28px; padding:4px 7px; font-size:12px }
.reference span.action:not(:empty),.check-nav .missing,.state { color:var(--amber) }
.state { flex:none; font-size:12px }
textarea { width:100%; min-height:170px; padding:10px; border-radius:8px; border:1px solid var(--line); background:#06172c; color:var(--text); font:13px/1.65 var(--mono) }
</style>
