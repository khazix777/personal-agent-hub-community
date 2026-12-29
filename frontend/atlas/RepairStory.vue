<script setup lang="ts">
import { computed } from 'vue'
import { demo, demoPath } from './demo'
import { walkthrough, testLines } from './walkthrough'
import Icon from './Icon.vue'

const props = defineProps<{ step: number }>()
const emit = defineEmits<{ advance: [index:number], cite: [id:string, version:'before'|'after', line:number] }>()
const current = computed(() => walkthrough[props.step])
const evidence = { test: '合成示例 · 开发测试', source: '源码事实', inference: '静态推断', diff: '合成片段 · 改前改后' }
const lines = computed(() => current.value.sources.map(item => {
  const node = demo.nodes.find(n => n.id===item.id)!
  const span = node[item.version]!
  const path = demoPath(node, item.version)
  return { ...item, path, code:span.code.split('\n')[item.line-span.line].trim() }
}))
</script>
<template>
  <section class="story" aria-label="修复讲解">
    <div class="row">
      <span class="signal" :class="{ guess: current.kind==='inference' }">{{ evidence[current.kind] }}</span>
      <span class="spacer"/>
      <button class="bare" :disabled="!step" @click="emit('advance',step-1)">上一步</button>
      <button @click="emit('advance',(step+1)%walkthrough.length)">{{ step===5?'回到开头':'下一步' }}<Icon name="next"/></button>
    </div>
    <h3 aria-live="polite"><span>0{{ step+1 }} / 06</span>{{ current.title }}</h3>
    <p>{{ current.message }}</p>
    <button v-for="line in lines" :key="line.path+line.version+line.line" class="evidence-link"
            @click="emit('cite',line.id,line.version,line.line)">
      <span>{{ line.version==='before'?'改前':'改后' }} · {{ line.path }} · L{{ line.line }}</span>
      <code>{{ line.code }}</code>
    </button>
    <small v-if="current.kind==='diff'">对照两个样例文件。改前 L7 对应改后 L7–10。</small>
    <div v-if="current.tests" class="tests">
      <strong>合成用例 · test_replay.py</strong>
      <code v-for="test in current.tests" :key="test">{{ test }} · L{{ testLines[test] }}</code>
    </div>
  </section>
</template>
<style scoped>
.story h3 { font-size:18px;display:flex;align-items:center;gap:10px }
.story h3 span { font:600 12px var(--mono);color:var(--blue) }
.story p { font-size:14px }
.guess { background:#efa05422;color:#ffd78f }
.guess::before { background:#e68927 }
.evidence-link { width:100%;display:grid;justify-content:stretch;gap:2px;text-align:left;padding:8px 12px;margin-bottom:6px;background:#102943;border-color:#76bcf545 }
.evidence-link span { font-size:12px;color:#81d5ff }
.evidence-link code { font:13px/1.5 var(--mono);color:#e2f3ff }
.tests { display:grid;gap:3px;color:#75e5d2;font-size:12px;margin-top:10px }
</style>
