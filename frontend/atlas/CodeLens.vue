<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import { sections } from './focus'
import CodeSpan from './CodeSpan.vue'
import Icon from './Icon.vue'
import type { AtlasNode, AtlasReport } from './types'
import { demo, demoPath } from './demo'

const props = defineProps<{ node: AtlasNode, graph: AtlasReport }>()
const emit = defineEmits<{ close: [] }>()
const pane = ref<HTMLElement>()
const body = ref<HTMLElement>()
const sides = ['before','after'] as const
const x = ref(0), y = ref(0)
let drag: { id: number, dx: number, dy: number } | undefined
let observer: ResizeObserver
const previous = document.activeElement

function move(left = x.value, top = y.value) {
  if (!pane.value) return
  x.value = Math.max(8, Math.min(innerWidth - pane.value.offsetWidth - 8, left))
  y.value = Math.max(8, Math.min(innerHeight - pane.value.offsetHeight - 8, top))
}
function down(event: PointerEvent) {
  if (event.button || !event.isPrimary) return
  drag = { id: event.pointerId, dx:event.clientX - x.value, dy:event.clientY - y.value }
  const grip = event.currentTarget as HTMLElement
  grip.setPointerCapture(event.pointerId)
}
function slide(event: PointerEvent) {
  if (event.pointerId===drag?.id) move(event.clientX - drag.dx, event.clientY - drag.dy)
}
function nudge(event: KeyboardEvent) {
  if (!event.key.startsWith('Arrow')) return
  event.preventDefault()
  move(x.value + (event.key==='ArrowRight' ? 16 : event.key==='ArrowLeft' ? -16 : 0),
    y.value + (event.key==='ArrowDown' ? 16 : event.key==='ArrowUp' ? -16 : 0))
}
function clamp() { move() }
function dismiss(event: KeyboardEvent) {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]')) emit('close')
}
onMounted(() => {
  const map = document.querySelector('.map')?.getBoundingClientRect()
  const el = pane.value!
  move((map?.left ?? 0) + ((map?.width ?? innerWidth)-el.offsetWidth)/2, innerHeight - el.offsetHeight - 52)
  observer = new ResizeObserver(clamp)
  observer.observe(el)
  window.addEventListener('resize',clamp)
  window.addEventListener('keydown',dismiss)
  el.focus({ preventScroll:true })
})
watch(() => props.node, () => nextTick(() => body.value?.scrollTo(0,0)))
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize',clamp)
  window.removeEventListener('keydown',dismiss)
  if (previous instanceof HTMLElement && pane.value?.contains(document.activeElement)) previous.focus({ preventScroll:true })
})
</script>

<template>
  <Teleport to="body">
    <section ref="pane" class="float-code" role="dialog" aria-labelledby="lens-title" tabindex="-1"
             :style="{ transform:'translate3d('+x+'px,'+y+'px,0)' }">
      <header class="row">
        <div class="float-grip row" tabindex="0" title="拖动或用方向键移动"
             @pointerdown="down" @pointermove="slide" @lostpointercapture="drag=undefined" @keydown="nudge">
          <Icon name="grip"/><Icon name="code"/>
          <h2 id="lens-title">{{ node.name }}{{ node.kind==='function'?'()':'' }}</h2>
        </div>
        <button class="bare" title="关闭悬浮代码 (Esc)" aria-label="关闭悬浮代码" @click="emit('close')"><Icon name="close"/></button>
      </header>
      <div class="lens-body" ref="body" :class="{ single: !graph.base }" :key="node.id">
        <template v-for="side in sides" :key="side">
          <div v-if="side==='after'||graph.base">
            <code class="lens-file">{{ graph===demo ? demoPath(node,side) : node.path }}</code>
            <CodeSpan :projected="node.parser==='manifest'" :side="side" :span="node[side]" :more="sections(node,side).filter(part=>part!==node[side])" :current="!graph.base" :version="side==='before'?graph.base:graph.ref"/>
          </div>
        </template>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.float-code { position:fixed; z-index:6; inset:0 auto auto 0; width:min(68vw,1190px); min-width:min(710px,100vw - 16px);
  color:var(--text); border-radius:14px; border:1px solid #51bcdf96; background:linear-gradient(150deg,#102e48fa,#08172afa);
  box-shadow:0 16px 60px #0009,inset 0 1px #99ffff30,0 0 24px #00caff1e; outline:none; container-type:inline-size }
.float-code header { padding:0 9px; border-bottom:1px solid var(--line); color:var(--cyan) }
.float-grip { cursor:move; touch-action:none; user-select:none; flex:1; min-width:0; height:46px }
.float-grip svg:first-child { stroke-width:3; color:var(--muted) }
h2 { font:600 16px var(--mono); text-overflow:ellipsis; overflow:hidden; white-space:nowrap }
.lens-body { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; padding:14px 16px 16px;
  max-height:min(60dvh,580px); overflow:auto }
.lens-body .snippet { margin-top:8px }
.lens-file { color:var(--muted); font-size:12px; overflow-wrap:anywhere }
.lens-body.single { grid-template-columns:minmax(0,1fr) }
@media(min-width:901px) and (max-height:870px) {
  .float-grip { height:37px }
  .lens-body { padding-block:7px 9px; max-height:42dvh }
  .lens-body :deep(.source) { line-height:1.7; padding-block:5px }
}
@container(max-width:740px) {
  .lens-body { grid-template-columns:minmax(0,1fr); gap:10px; padding:12px }
}
</style>
