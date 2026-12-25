<script setup lang="ts">
import { onMounted, ref } from 'vue'

const surface = ref<HTMLCanvasElement>()

// One static drawing. Six depth-ordered spans let each strand weave over the next.
// A fixed-size backing store keeps the cost independent of the display's pixel ratio.
onMounted(() => {
  const c = surface.value?.getContext('2d')
  if (!c) return
  c.scale(2, 2)
  c.translate(320, 209)
  const tau = 2 * Math.PI
  let seed = 307
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function star(x: number, y: number, size: number, alpha: number) {
    if (!c) return
    c.beginPath()
    c.arc(x, y, size, 0, tau)
    c.fillStyle = `rgba(185,225,255,${alpha})`
    c.fill()
  }
  for (let i = 0; i < 440; i++) {
    const a = random() * tau, r = 115 + random() * 177
    star(Math.cos(a) * r, Math.sin(a) * r * .76, .24 + random() ** 3 * 1.05, .13 + random() * .6)
  }
  for (const [x,y,angle] of [[274,94,-.28], [246,123,.37], [192,192,0]]) {
    c.beginPath()
    c.ellipse(0, 0, x, y, angle, 0, tau)
    c.strokeStyle = '#81ccff38'
    c.lineWidth = .7
    c.stroke()
  }
  c.setLineDash([1, 6])
  c.beginPath()
  c.ellipse(0, 0, 201, 201, 0, 0, tau)
  c.strokeStyle = '#ace0ff62'
  c.lineWidth = 1.6
  c.stroke()
  c.setLineDash([])
  const light = c.createLinearGradient(-150, -116, 132, 112)
  for (const [i, color] of ['#b3faff','#44dbfd','#599bff','#8379ff','#ceb3ff'].entries())
    light.addColorStop(i / 4, color)

  // Offset a trefoil along a rotating normal. Fine filaments follow the same curve
  // as the wider translucent ribbon, so the mark remains recognisable at small sizes.
  const { sin, cos } = Math
  function point(t: number, strand: number, radius: number) {
    const u = strand * tau + t * 2
    const dx = cos(t) + 4 * cos(2*t), dy = -sin(t) + 4 * sin(2*t)
    const n = Math.hypot(dx, dy)
    const width = radius * (1 + .14*cos(3*t + .8))
    const offset = width * cos(u)
    const x = 46 * (sin(t) + 2*sin(2*t)) - offset * dy/n
    const y = 46 * (cos(t) - 2*cos(2*t)) + offset * dx/n
    return [x + .14*y, y - .14*x + 10 + 7*sin(u)]
  }
  c.lineJoin = 'round'
  for (const span of [0,2,4,1,3,5]) {
    for (let k = -1; k < 84; k++) {
      const halo = k >= 68
      c.beginPath()
      for (let j = 0; j <= 84; j++) {
        const t = (span + j/84) * tau/6
        const [x,y] = point(t, k/68, k < 0 ? 0 : halo ? 44 + (k-68)*.69 : 34)
        if (j === 0) c.moveTo(x,y)
        else c.lineTo(x,y)
      }
      c.strokeStyle = k < 0 ? '#081431' : light
      c.lineWidth = k < 0 ? 34 : halo ? .65 : (k%7 === 0 ? 1.66 : .97)
      c.globalAlpha = k < 0 ? .93 : halo ? .25 : (.50 + .34*cos(k*2.67)) * (span%2 ? 1 : .84)
      c.stroke()
    }
  }
  c.globalAlpha = 1
  for (const [x,y] of [[-236,104], [229,-104], [190,27], [-156,-112], [84,173]]) {
    const glow = c.createRadialGradient(x,y,0,x,y,13)
    glow.addColorStop(0,'#87edff99')
    glow.addColorStop(1,'#52aaff00')
    c.fillStyle = glow
    c.fillRect(x-13,y-13,26,26)
    star(x,y,2.5,1)
  }
})
</script>
<template>
  <canvas ref="surface" width="1280" height="840" aria-hidden="true" class="hub-signal"></canvas>
</template>
<style scoped>
.hub-signal {
  width:100%; height:auto; display:block; pointer-events:none;
  background:radial-gradient(ellipse closest-side at 42% 42%,#105d902f,transparent),
    radial-gradient(ellipse closest-side at 62% 66%,#4532bd30,transparent);
}
</style>
