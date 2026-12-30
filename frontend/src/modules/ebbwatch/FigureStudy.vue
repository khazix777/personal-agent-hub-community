<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { names, type Role } from './company'
import { paintModel } from './figures'

const props = defineProps<{ role: Role, reduced: boolean }>()
const actions = ['待机', '行军', '攻击', '防守', '背面']
const uid = useId()
const mode = ref(0)
const canvas = ref<HTMLCanvasElement>()
const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
let visible = true
let clock = 0
let last = 0
let frame = 0
let size: ResizeObserver
let visibility: IntersectionObserver

function select(event: KeyboardEvent) {
  const n = actions.length
  const next = {ArrowLeft:(mode.value+n-1)%n, ArrowRight:(mode.value+1)%n, Home:0, End:n-1}
  if (!Object.hasOwn(next,event.key)) return
  event.preventDefault()
  mode.value = next[event.key as keyof typeof next]
  document.getElementById(uid+'-pose-'+mode.value)?.focus()
}

function draw(time: number) {
  const el = canvas.value
  const c = el?.getContext('2d')
  if (!el || !c || !visible || document.hidden) return
  const still = preference.matches || props.reduced
  if (last && !still) clock += Math.min(.1, (time-last)/1000)
  last = time
  const t = still ? 0 : clock
  const attack = mode.value === 2
  const x = !attack ? 182 : props.role === 'lin' ? 104 : 146
  c.setTransform(el.width/376,0,0,el.height/394,0,0)
  c.clearRect(0,0,376,394)
  c.save()
  c.translate(x,364)
  c.scale(1,.15)
  const shadow = c.createRadialGradient(0,0,12,0,0,96)
  shadow.addColorStop(0,'#030c18dd')
  shadow.addColorStop(1,'#03131d00')
  c.fillStyle = shadow
  c.fillRect(-96,-96,192,192)
  c.restore()
  paintModel(c,props.role,x,364,attack ? 286 : 300,{
    phase:t,
    step:mode.value === 1 ? (still ? .25 : t*1.12 % 1) : 0,
    attack:mode.value === 3 ? .5 : attack ? (still ? .42 : Math.min(1,(t%2.1)/1.08)) : 0,
    guard:mode.value === 3,
    back:mode.value === 4,
  })
  if (!still) frame = requestAnimationFrame(draw)
}

function refresh() {
  cancelAnimationFrame(frame)
  last = 0
  draw(performance.now())
}

function resize() {
  const el = canvas.value
  if (!el) return
  const scale = Math.min(3,window.devicePixelRatio || 1)
  const width = Math.round(el.getBoundingClientRect().width*scale)
  if (!width) return
  el.width = width
  el.height = Math.round(width*394/376)
  refresh()
}

watch([mode,() => props.role,() => props.reduced], () => {
  clock = 0
  refresh()
})
onMounted(() => {
  const el = canvas.value!
  size = new ResizeObserver(resize)
  size.observe(el)
  visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  visibility.observe(el)
  document.addEventListener('visibilitychange',refresh)
  preference.addEventListener('change',refresh)
  window.addEventListener('resize',resize)
  resize()
})
onUnmounted(() => {
  size.disconnect()
  visibility.disconnect()
  document.removeEventListener('visibilitychange',refresh)
  preference.removeEventListener('change',refresh)
  window.removeEventListener('resize',resize)
  cancelAnimationFrame(frame)
})
</script>

<template>
  <div class="ew-study">
    <div role="tablist" aria-label="角色动作" @keydown="select">
      <button v-for="(action,i) in actions" :id="uid+'-pose-'+i" :key="action" role="tab" type="button"
        :aria-selected="mode===i" :aria-controls="uid+'-figure'" :tabindex="mode===i ? 0 : -1"
        @click="mode=i">{{ action }}</button>
    </div>
    <div :id="uid+'-figure'" role="tabpanel" :aria-labelledby="uid+'-pose-'+mode" tabindex="0">
      <canvas ref="canvas" width="376" height="394" role="img" :aria-label="names[role]+' · '+actions[mode]"/>
    </div>
  </div>
</template>

<style scoped>
.ew-study{width:min(100%,420px);margin:16px auto 0;display:flex;flex-direction:column-reverse;gap:6px}
.ew-study [role=tablist]{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}
.ew-study button[role=tab]{font-size:14px;padding:5px 0;min-width:0;border-color:var(--line);background:#0a2334;color:var(--muted)}
.ew-study button[aria-selected=true]{background:#1f404a;color:var(--gold);border-color:var(--gold);box-shadow:inset 0 -2px var(--gold)}
.ew-study [role=tabpanel]{position:relative;isolation:isolate;aspect-ratio:376/394}
.ew-study [role=tabpanel]::before,.ew-study [role=tabpanel]::after{
  content:"";position:absolute;pointer-events:none;border:1px solid var(--line);border-radius:50%;z-index:-1
}
.ew-study [role=tabpanel]::before{
  width:76%;aspect-ratio:1;left:12%;top:10%;box-shadow:0 0 0 8px #102b3a,0 0 0 9px var(--line);
  background:repeating-linear-gradient(#ffd8830b 0 1px,transparent 2px 6px),linear-gradient(#d79d57,#985338 53%,#264d58)
}
.ew-study [role=tabpanel]::after{inset:86% 9% 1%;background:radial-gradient(ellipse,#37606b,#092434 70%);outline:1px solid var(--line);outline-offset:4px}
.ew-study [role=tabpanel] canvas{width:100%;height:100%;display:block;position:absolute;inset:0;outline:0}
</style>
