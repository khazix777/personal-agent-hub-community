<script setup lang="ts">
import { computed } from 'vue'
import { baseline, DT } from './physics.ts'
import { sample, type Point } from './track.ts'
import type { Race } from './race.ts'
import { timestamp, colors } from './game.ts'

const props = defineProps<{ race: Race; frame: number; countdown: number }>()
const emit = defineEmits<{
  pause: []
  reset: []
  control: [id: string, button?: string, stamp?: number]
}>()
const { track, racers } = props.race
const touch = matchMedia('(any-pointer:coarse)').matches
const practice = track.mode === 'practice'
const player = racers[0]
const car = player.car
const xs = track.points.map(p => p.x)
const zs = track.points.map(p => p.z)
const left = Math.min(...xs), top = Math.min(...zs)
const scale = 160 / Math.max(Math.max(...xs) - left, Math.max(...zs) - top)
const x = (point: Pick<Point, 'x'>) => 12 + (point.x - left) * scale
const y = (point: Pick<Point, 'z'>) => 12 + (point.z - top) * scale
const path = track.points.filter((_, i) => i % 4 === 0).map(p => x(p).toFixed(1) + ',' + y(p).toFixed(1)).join(' ')
const bounds = '0 0 ' + (x({ x: Math.max(...xs) }) + 12) + ' ' + (y({ z: Math.max(...zs) }) + 12)
const speed = () => Math.round(Math.abs(car.speed) * 3.6)
const signal = computed(() => {
  const frame = props.frame
  if (props.countdown) return String(Math.ceil(props.countdown * DT))
  if (!practice && frame < 72) return 'GO!'
  if (car.speed < -1 || (car.speed > 3 && Math.cos(sample(track, player.progress).yaw - car.yaw + car.slip) < -.3)) return touch ? '逆行 · 点 ↺ 复位' : '逆行 · R 复位'
  if (car.mini > 0) return car.combo > 1 ? car.combo + ' 连喷' : '小喷'
  if (car.cut > 0) return '断位'
  if (car.window > 0) return touch ? '松按油门小喷' : '松按 ↑ 小喷'
  if (car.drag) return '氮气拖漂'
  if (car.drift) return '漂移'
  if (car.boost > 0) return '氮气加速'
  if (practice && frame < 480) return touch ? '按住油门和方向，点漂移' : '按住 ↑ 加速，转向时点 Shift'
  return ''
})
const keys = [
  ['left', '←'], ['right', '→'], ['drift', '漂移'],
  ['brake', '刹车'], ['gas', '油门'], ['nitro', '氮气']
]
function pressed(action: string) {
  const { steer, throttle, brake, drift, nitro } = player.input
  return ({ left: steer < 0, right: steer > 0, gas: throttle, brake, drift, nitro } as Record<string, boolean>)[action]
}
function press(event: PointerEvent, action: string) {
  const el = event.currentTarget as HTMLButtonElement
  el.setPointerCapture(event.pointerId)
  emit('control', String(event.pointerId), action, event.timeStamp)
}
</script>

<template>
  <div class="hud" :data-frame="frame">
    <div class="rank pane">
      <div v-if="practice">自由训练</div>
      <div v-else><b>{{ player.rank }}</b> / {{ racers.length }} <span>排名</span></div>
      <strong>{{ practice ? '第 ' + player.lap + ' 圈' : '圈数　' + player.lap + ' / ' + race.laps }}</strong>
    </div>
    <div class="timer pane">
      <time>{{ timestamp(race.elapsed) }}</time>
      <span>本圈　{{ timestamp(race.elapsed - player.lastLapAt) }}</span>
      <span v-if="player.lapTimes.length">上圈　{{ timestamp(player.lapTimes.at(-1)!) }}</span>
    </div>
    <div class="buttons">
      <button class="pane" aria-label="复位" title="复位 (R)" @click="emit('reset')">↺</button>
      <button class="pane" aria-label="暂停" title="暂停 (Esc)" @click="emit('pause')">Ⅱ</button>
    </div>
    <svg class="map" :viewBox="bounds" aria-label="赛道地图" role="img">
      <polygon :points="path" stroke="#0b2049" stroke-width="12" fill="none" stroke-linejoin="round" opacity=".68" />
      <polygon :points="path" stroke="#fcfbec" stroke-width="5" stroke-linejoin="round" fill="none" />
      <path :d="'M'+(x(track.points[0])-6)+' '+y(track.points[0])+'h12'" stroke="#ffca1a" stroke-width="5" />
      <circle v-for="(r, i) in racers.slice(1)" :key="i" :cx="x(r.car)" :cy="y(r.car)" :fill="colors[i+1]"
        stroke="#13253e" stroke-width="1.7" r="5" :opacity="r.finish === null ? 1 : 0" />
      <path :transform="'translate('+x(car)+' '+y(car)+') rotate('+car.yaw * 180 / Math.PI+')'"
        d="M0 -10 7 7 0 4 -7 7Z" fill="#ff4816" stroke="white" stroke-width="2" />
    </svg>
    <div v-if="practice" class="telemetry pane">
      <div class="inputs">
        <kbd v-for="[action, key] in keys" :key="action" :class="{ held: pressed(action) }">{{ key }}</kbd>
      </div>
      <span>横滑角　{{ (Math.abs(car.slip) * 180 / Math.PI).toFixed(1) }}°</span>
      <span>小喷窗口　{{ (car.window * 1000).toFixed(0) }} ms</span>
    </div>
    <div class="signal" :class="{ large: countdown || (!practice && frame < 72) }">{{ signal }}</div>
    <div class="gauge">
      <div class="speed"><b>{{ speed() }}</b> km/h</div>
      <div class="nitro pane">
        <strong>N₂O</strong>
        <div class="fill"><i :style="{ width: (car.tanks === 2 ? 100 : car.charge*100) + '%' }"></i></div>
        <span v-for="n in 2" :key="n" :class="{ full: car.tanks >= n }"></span>
        <div v-if="car.boost > 0" class="boost" :style="{ width: car.boost / baseline.nitroTime * 100 + '%' }"></div>
      </div>
    </div>
    <div class="touch" @contextmenu.prevent>
      <button v-for="[action, label] in keys" :key="action" :class="[action, { held: pressed(action) }]" :aria-label="label"
        @pointerdown.prevent="press($event, action)" @lostpointercapture="emit('control', String($event.pointerId), undefined, $event.timeStamp)">{{ label }}</button>
    </div>
  </div>
</template>

<style scoped>
.hud { position:absolute; inset:0; touch-action:none; pointer-events:none; font-variant-numeric:tabular-nums;
  --edge:clamp(16px,3.5vw,52px); --top:clamp(16px,4vh,36px); color:white; font-weight:700 }
.pane { background:linear-gradient(125deg,#0b2046ef,#0a3158c9); border:1px solid #d6f3ff65; box-shadow:0 3px 12px #081a381c;
  border-radius:14px; padding:12px 20px }
.rank,.timer,.telemetry,.buttons,.map,.signal,.gauge { position:absolute }
.rank,.timer,.buttons { top:var(--top) }
.rank,.map { left:var(--edge) }
.rank div { font-size:18px; font-style:italic; line-height:1.1 }
.rank b { color:var(--gold); font-size:40px; line-height:.9 }
.rank span { margin-left:8px; font-style:normal; font-size:13px }
.rank strong { display:block; margin-top:8px; font-size:14px; color:#b6e8ff }
.timer,.signal,.gauge { left:50%; transform:translateX(-50%); text-align:center }
.timer time { display:block; font:italic 800 26px/1.2 Arial,sans-serif; letter-spacing:.04em }
.timer span,.telemetry span { display:block; color:#cef0ff; font-size:13px; margin-top:2px }
.buttons { right:var(--edge); display:flex; gap:10px }
.buttons button { pointer-events:auto; width:48px; height:48px; padding:0; font-size:21px; font-weight:800; line-height:1 }
.map { bottom:6vh; width:clamp(136px,16vw,225px); max-height:26vh; filter:drop-shadow(0 3px 5px #00123285) }
.telemetry { bottom:6vh; right:var(--edge); text-align:right }
.inputs { display:flex; gap:4px; margin-bottom:5px }
kbd { font:600 12px/1.6 var(--hub-type); min-width:20px; padding:2px 4px; border-radius:4px;
  text-align:center; background:#173150; color:var(--ice); border:1px solid #9ccafc6e }
.held { background:var(--gold); color:var(--night) }
.signal { top:28%; background:#082843d9; border-radius:10px; padding:6px 16px; font-size:18px; white-space:nowrap;
  color:var(--gold); font-style:italic; font-weight:900 }
.signal:empty { display:none }
.signal.large { background:none; top:30%; font:bold italic clamp(70px,13vh,132px)/1 Arial,sans-serif;
  text-shadow:0 5px 0 #082345,0 8px 18px #04193760 }
.gauge { bottom:3.5%; width:clamp(225px,22vw,318px); font:italic 800 17px/1 Arial,sans-serif }
.speed { text-shadow:0 3px 0 #0a2446,0 1px 12px #041432 }
.speed b { font-size:clamp(36px,7.5vh,60px); letter-spacing:-.05em }
.nitro { display:flex; align-items:center; position:relative; gap:8px; padding:9px 16px; border-radius:12px; transform:skew(-9deg); margin-top:7px }
.nitro strong { color:var(--gold) }
.fill { flex:1; background:#6882a2; height:10px; border-radius:3px; overflow:hidden }
.fill i { display:block; height:100%; background:linear-gradient(90deg,#24e8ee,#fff681) }
.nitro span { width:13px; height:19px; border:1px solid #91b3df; border-radius:4px }
.nitro span.full { background:var(--gold); box-shadow:0 0 9px #ffdc40aa; border-color:white }
.boost { background:#40fbff; height:4px; border-radius:4px; position:absolute; bottom:0; left:0 }
.touch { display:none }
@media (min-width:980px) and (pointer:fine) {
  .timer { left:auto; right:calc(var(--edge) + 116px); transform:none }
}
@media (any-pointer:coarse), (max-width:760px) {
  .touch { display:grid; position:absolute; inset:auto var(--edge) max(15px,env(safe-area-inset-bottom)); gap:7px;
    grid-template-columns:repeat(2,1fr) .5fr repeat(2,1fr); grid-template-areas:"drift drift . brake nitro" "left right . gas gas" }
  .touch button { height:clamp(48px,8vh,74px); padding:0; background:#081f42cc; border:1px solid #edfcff99; color:white;
    box-shadow:inset 0 -4px #051b3c40; border-radius:16px; pointer-events:auto; touch-action:none; -webkit-touch-callout:none; font-weight:750 }
  .touch button:active,.touch button.held { outline:2px solid white; filter:brightness(1.25) }
  .left { grid-area:left }
  .right { grid-area:right }
  .left,.right { font-size:26px }
  .touch .gas { grid-area:gas; background:#ffdb3ae8; color:var(--night) }
  .drift { grid-area:drift }
  .brake { grid-area:brake }
  .touch .nitro { grid-area:nitro; margin:0; justify-content:center; transform:none; background:#006fb3dd }
  .pane { padding:8px 10px; border-radius:10px }
  .rank div,.timer time { font-size:15px }
  .rank b { font-size:22px }
  .rank span,.telemetry { display:none }
  .rank strong,.timer span { font-size:11px; margin-top:3px }
  .buttons { gap:4px }
  .buttons button { width:40px; height:40px; font-size:18px }
  .map { width:100px; max-height:17vh; bottom:auto; top:calc(var(--top) + 68px) }
  .signal { font-size:13px; padding:5px 10px; top:30% }
  .gauge { width:165px; font-size:13px; bottom:calc(clamp(48px,8vh,74px) * 2 + 36px) }
  .speed b { font-size:32px }
  .nitro { padding:5px 9px; gap:5px }
  .nitro span { width:10px; height:14px }
  .fill { height:7px }
}
@media(orientation:landscape) and (max-height:540px), (orientation:landscape) and (any-pointer:coarse) {
  .touch { grid-template-columns:repeat(2,min(11vw,96px)) 1fr repeat(2,min(11vw,96px)) }
  .gauge { bottom:4%; width:min(33vw,190px) }
  .map { max-height:19vh }
}
</style>
