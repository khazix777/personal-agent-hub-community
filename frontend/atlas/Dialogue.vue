<script setup lang="ts">
import {imeGuard} from './ime'
import {computed,ref,watch} from 'vue'
import type {AtlasReport} from './types'
import {checklist,kinds,type Turn} from './dialogue'
import {demo,demoPath} from './demo'
import {topics} from './question'
import Icon from './Icon.vue'

const props=defineProps<{g:AtlasReport,t:Turn,selected:string,history:string[]}>()
const emit=defineEmits<{ask:[q:string],cite:[id:string,side:'before'|'after',line:number],focus:[id:string],close:[],back:[],map:[]}>()
function pathAt(g:AtlasReport,id:string,side:'before'|'after') {
  const node=g.nodes.find(n=>n.id===id)!
  return g===demo?demoPath(node,side):node.path
}
const ime = imeGuard(submit)
const input=ref('')
const entry=ref<HTMLInputElement>()
function paths(labels:string[]) {
  return labels.map(x=>x==='@tests'?'测试文件':x==='@samples'?'示例目录':x).join('、')
}
const content=ref<HTMLElement>()
const log=computed(()=>checklist(props.g,props.t))
const suggestions=computed(()=>props.t.target ? ['只看尚未验证','给我对应测试','这处调用改了什么'] :
  ['这处调用改了什么','给我对应测试','扩大范围'])
watch(()=>props.t,()=>{input.value='';content.value?.scrollTo(0,0)},{flush:'post'})
function submit() {
  if(input.value.trim()) emit('ask',input.value.trim())
}
</script>
<template>
  <aside class="dialogue panel" aria-label="工程问答">
    <header class="row">
      <Icon name="ai"/><b>工程问答</b><small>本机静态</small><span class="spacer"/>
      <button class="bare to-map" @click="emit('map')">地图</button>
      <button class="bare" aria-label="返回节点详情" @click="emit('close')"><Icon name="close"/></button>
    </header>
    <div class="journal" ref="content">
      <details v-if="history.length" class="thread">
        <summary>上一轮 · {{ history.at(-1) }}</summary>
        <ol><li v-for="(item,i) of history" :key="i">{{ item }}</li></ol>
        <button @click="emit('back')">退回上一轮</button>
      </details>
      <div class="question">{{ t.text }}</div>
      <div class="meta row"><b>{{ topics[t.topic] }}</b>
        <span v-if="t.origin">依据 {{ t.origin }}</span><span v-else>{{ t.ids.length }} 个节点</span>
      </div>
      <p v-if="t.rules.include.length||t.rules.exclude.length||t.scope" class="scope">
        {{ t.scope?'路径含 '+t.scope+' ':'' }}{{ t.rules.include.length?'限定 '+paths(t.rules.include):'' }}
        {{ t.rules.exclude.length?'排除 '+paths(t.rules.exclude):'' }}
      </p>
      <h2 aria-live="polite">{{ t.summary }}</h2>
      <p v-if="!t.ids.length" class="notice">画布保留上次范围，没有新增匹配。</p>
      <p class="limit">{{ t.caveat }}</p>
      <details class="plan" :open="!t.facts.length">
        <summary>下一步与本机清单</summary><p>{{ t.next }}</p>
        <small>含路径和符号，请在本机手动复制。先检查剪贴板同步设置，建议须按项目标准复核。</small>
        <textarea autocomplete="off" readonly spellcheck="false" :value="log" aria-label="本机工作记录" @focus="($event.target as HTMLTextAreaElement).select()"/>
      </details>
      <div v-if="t.facts.length" class="count row">可查证据 · {{ t.facts.length }}<span class="spacer"/>
      </div>
      <article v-for="f of t.facts" :key="f.key" :data-type="f.kind" :class="{highlight:f.refs.some(r=>r.id===selected)}">
        <div class="row top">
          <b>{{ f.key }}</b><span>{{ kinds[f.kind] }}</span><span class="spacer"/>
          <button class="bare" :aria-label="'定位 '+f.key" @click="emit('focus',f.refs[0].id)"><Icon name="focus"/></button>
          <button class="bare" :aria-label="'追问 '+f.key" @click="input=f.key+' 的对应测试';entry?.focus()">追问</button>
        </div>
        <h3>{{ f.title }}</h3><p>{{ f.reason }}</p>
        <button class="ref" v-for="r in f.refs" :key="r.id+r.line+r.side" @click="emit('cite',r.id,r.side,r.line)">
          <span>{{ r.side==='before'?'改前 '+g.base?.slice(0,8):g.base?'改后 '+g.ref.slice(0,8):g.ref.slice(0,8) }} · {{ pathAt(g,r.id,r.side) }} · L{{ r.line }}</span>
          <code dir="ltr">{{ r.text }}</code>
        </button>
      </article>
    </div>
    <footer>
      <div class="quick"><button v-for="s in suggestions" :key="s" @click="emit('ask',s)">{{ s }}</button></div>
      <div class="row prompt">
        <input ref="entry" v-bind="ime" autocomplete="off" v-model="input" aria-label="继续追问" maxlength="500" placeholder="问 E2 的上游，或只看 src/" spellcheck="false">
        <button class="primary" aria-label="发送追问" @click="submit" :disabled="!input.trim()"><Icon name="arrow"/></button>
      </div>
    </footer>
  </aside>
</template>
<style scoped>
.dialogue{min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:linear-gradient(160deg,#113654 0,#0a203a 25%,#08192e 100%)}
header,footer{flex:none;padding:12px 16px}
header{border-bottom:1px solid var(--line);gap:9px}
header>svg{width:20px;height:20px;color:var(--mint)}
header b{font-size:16px}
header small{color:var(--mint);font-size:12px}
header .to-map{display:none}
.journal{overflow:auto;overflow-wrap:anywhere;overscroll-behavior:contain;min-height:0;padding:12px 17px 18px;flex:1}
.thread{color:#9cbad6;font-size:12px;margin-bottom:10px}
.thread summary{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
summary{cursor:pointer;color:var(--cyan)}
.question{border-radius:12px 12px 1px 12px;margin:0 0 14px auto;padding:9px 13px;max-width:92%;width:fit-content;color:#e0f6ff;border:1px solid #49a9e24a;background:#164066}
.meta{gap:10px;color:var(--muted);font-size:12px;flex-wrap:wrap}
.meta b{color:var(--mint);letter-spacing:.09em}
h2{font-size:17px;line-height:1.6;margin:6px 0}
.limit,.scope,small{color:#abc1df;font-size:12px;margin:3px 0}
.plan{padding:6px 0;color:#d3eeff;font-size:13px}
textarea{width:100%;border:1px solid var(--line);background:#061526;color:var(--text);height:120px;padding:8px;font:12px/1.6 var(--mono)}
.count{font-weight:600;font-size:13px;color:#c6e2fa;margin-top:6px}
article{position:relative;--tint:#91d6ff;padding:8px 0 11px;border-top:1px solid var(--line)}
article.highlight:before{content:'';position:absolute;left:-17px;width:3px;height:36px;background:var(--amber);border-radius:8px}
[data-type=conflict],[data-type=risk]{--tint:#ffae96}
[data-type=counter],[data-type=binding]{--tint:var(--mint)}
[data-type=candidate],[data-type=test]{--tint:#c6b4fc}
.top{gap:7px;color:var(--tint);font-size:12px;font-weight:600}
.top b{border-radius:4px;border:1px solid currentColor;padding:0 5px;font:600 12px/1.55 var(--mono)}
.top button{font-size:12px;padding:3px 4px;min-height:26px}
article h3{margin:3px 0;font-size:14px}
article p,.plan p{font-size:13px;color:#bdd3eb;line-height:1.55;margin:4px 0 8px}
.ref{display:block;width:100%;text-align:left;padding:8px 9px;background:#061629;margin:5px 0}
.ref span{color:var(--cyan);display:block;font-size:12px;margin-bottom:3px}
.ref code{display:block;font:12px/1.55 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
footer{border-top:1px solid var(--line);background:#0e2742;box-shadow:0 -6px 18px #03132470}
.quick{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}
.quick button{font-size:12px;padding:3px 7px;color:#a9def9;min-height:27px;border-radius:12px}
.prompt{gap:6px}.prompt input{flex:1;width:0;background:#051a31}.prompt button.primary{padding-inline:12px}
@media(max-width:900px){.dialogue{height:min(760px,90dvh);margin-inline:var(--pad)}header .to-map{display:block}header,footer{padding:8px 11px}.journal{padding:10px 12px}.quick button{padding-inline:5px}}
</style>
