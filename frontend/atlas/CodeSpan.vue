<script setup lang="ts">
import { computed } from 'vue'
import type { Snapshot } from './types'
const props = defineProps<{ span?: Snapshot, projected?: boolean, more?: Snapshot[], side: 'before' | 'after', version?: string, highlight?: number, current?: boolean }>()
// Lightweight display tokens only. Source is always rendered as text, including quotes and markup.
const keywords = /^(?:def|async|await|return|class|raise|try|except|if|else|elif|throw|catch|function|let|const|import|from|export|new)$/
function tokenize(text: string) {
  return [...text.matchAll(/#[^\n]*|\/\/[^\n]*|"[^"\n]*"|'[^'\n]*'|[a-zA-Z_$][\w$]*|\d+|[^\w]/gu)].map(match => {
    const value = match[0]
    let kind = ''
    if (/^(?:#|\/\/)/.test(value)) kind = 'comment'
    else if (/^["']/.test(value)) kind = 'str'
    else if (keywords.test(value)) kind = 'keyword'
    else if (/^(?:None|True|False|true|false|null|undefined|\d+)$/.test(value)) kind = 'literal'
    else if (text[match.index! + value.length]==='(') kind = 'fn'
    return { value, kind }
  })
}
const parts = computed(()=>props.span ? [props.span,...props.more ?? []].sort((a,b)=>a.line-b.line) : [])
const lines = computed(() => parts.value.flatMap((span,j)=>span.code.split('\n').map((text,i) => {
  const number = span.line + i
  return { number, tokens:tokenize(text), changed: span.changed.includes(number), gap: i===0 && j>0 && parts.value[j-1].end+1<number }
})).filter(row=>!props.projected || row.tokens.length))
</script>
<template>
  <section class="snippet" :class="side">
    <header>
      <b>{{ side === 'before' ? '改前' : current ? '当前' : '改后' }}</b>
      <code :title="version">{{ version?.slice(0,12) || '未选基线' }}</code>
      <span v-if="span">{{ parts.length>1 ? parts.length+' 段' : 'L'+span.line+'–'+span.end }}</span>
    </header>
    <div v-if="span" tabindex="0" class="source" dir="ltr">
      <template v-for="line in lines" :key="line.number">
      <div v-if="line.gap" class="gap">··· 省略行 ···</div>
      <div :class="{ changed: line.changed, cited: highlight===line.number }">
        <span>{{ line.number }} {{ line.changed ? (side==='before'?'−':'+') : ' ' }}</span><code><i v-for="(token,i) in line.tokens" :key="i" :class="token.kind">{{ token.value }}</i></code>
      </div>
      </template>
    </div>
    <p v-else>{{ version ? '该版本没有此节点的代码片段。' : '扫描时指定 --base 才能对比。' }}</p>
  </section>
</template>
