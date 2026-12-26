<script setup lang="ts">
import { computed, ref } from 'vue'
import { levels, colors, timestamp, useGame } from './game.ts'
import RaceHud from './RaceHud.vue'
import notices from './notices.md?raw'

const canvas = ref<HTMLCanvasElement>()
const {
  quality, difficulty, phase, help, unavailable, loading, race, frame, countdown,
  rebuild, prepare, start, menu, pause, resume, reset, button
} = useGame(canvas)
const practice = computed(() => race.value.track.mode === 'practice')
const results = computed(() => {
  // The physics state is intentionally shallow. Read the published frame to
  // refresh standings as the remaining drivers cross the line.
  return frame.value ? [...race.value.racers].sort((a, b) => a.rank - b.rank) : []
})
const player = computed(() => race.value.racers[0])
</script>

<template>
  <section class="kart" aria-label="逐风卡丁车" :data-state="phase">
    <canvas :key="quality + race.track.mode" ref="canvas" aria-label="三维卡丁车赛场" />
    <template v-if="phase === 'menu'">
      <div class="shade"></div>
      <div class="bar">
        <RouterLink class="glass" to="/apps"><span aria-hidden="true">←</span> 应用中心</RouterLink>
        <div class="tools">
          <select :disabled="loading" v-model="quality" class="glass" aria-label="画质">
            <option value="low">流畅画质</option>
            <option value="medium">均衡画质</option>
            <option value="high">高清画质</option>
          </select>
          <button class="glass" @click="help = true">操作指南</button>
        </div>
      </div>
      <div class="lobby">
        <div class="wordmark">
          <span><i></i> WINDLINE <b>RACING</b></span>
          <h1>逐风<em>卡丁车</em></h1>
        </div>
        <div class="routes" role="group" aria-label="模式">
          <button :disabled="loading" :aria-pressed="!practice" @click="prepare('race')">单人竞速</button>
          <button :disabled="loading" :aria-pressed="practice" @click="prepare('practice')">漂移训练</button>
        </div>
        <div class="course">
          <h2>{{ practice ? '晴湾训练场' : '海风环线' }}</h2>
          <p>{{ (race.track.length / 1000).toFixed(2) }} km <i>/</i>
            {{ practice ? '自由练习　不限圈数' : '2 圈　4 名电脑车手' }}</p>
        </div>
        <div v-if="!practice" class="level" role="group" aria-label="对手难度">
          <span>对手难度</span>
          <button v-for="(label, index) in levels" :key="label" :aria-pressed="difficulty === index"
            @click="difficulty = index as 0 | 1 | 2">{{ label }}</button>
        </div>
        <div v-else class="tip">反打回正后，松开再按 ↑ 触发小喷。</div>
        <button class="launch" :disabled="loading" @click="start">{{ loading ? '准备赛场…' : practice ? '开始训练' : '开始竞速' }} <span aria-hidden="true">››</span></button>
      </div>
      <div class="hints"><kbd>↑</kbd> 油门 <kbd>← →</kbd> 转向 <kbd>Shift</kbd> 漂移 <kbd>Ctrl</kbd> 氮气</div>
    </template>
    <RaceHud v-if="phase === 'driving'" :race="race" :frame="frame" :countdown="countdown"
      @pause="pause" @reset="reset" @control="button" />
    <div v-else-if="phase === 'paused' && !help" class="scrim">
      <div class="panel">
        <small>{{ practice ? '晴湾训练场' : '海风环线' }}　/　{{ timestamp(race.elapsed) }}</small>
        <h2>已暂停</h2>
        <button class="launch" @click="resume">继续驾驶 <span aria-hidden="true">››</span></button>
        <button class="glass" @click="help = true">操作指南</button>
        <button class="glass" @click="start">重新开始</button>
        <button class="glass" @click="menu">返回车库</button>
      </div>
    </div>
    <div v-else-if="phase === 'results'" class="scrim">
      <div class="panel result">
        <small>海风环线　/　{{ levels[difficulty] }}　/　2 圈</small>
        <h2>第 {{ player.rank }} 名　<em>{{ timestamp(player.finish!) }}</em></h2>
        <p>单圈用时　{{ player.lapTimes.map(timestamp).join('　') }}</p>
        <ol>
          <li v-for="r in results" :key="r.name" :class="{ mine: r === player }">
            {{ r.rank }} <i :style="{ background: colors[race.racers.indexOf(r)] }"></i>{{ r.name }}
            <b>{{ r.finish === null ? '比赛中' : timestamp(r.finish) }}</b>
          </li>
        </ol>
        <button class="launch" @click="start">再跑一场 <span aria-hidden="true">››</span></button>
        <button class="glass" @click="menu">返回车库</button>
      </div>
    </div>
    <div v-if="help" class="scrim" @click.self="help = false">
      <div class="panel manual" role="dialog" aria-label="操作指南">
        <small>DRIVING SCHOOL　/　驾驶技巧</small>
        <h2>操作指南</h2>
        <p><kbd>↑</kbd> 油门　<kbd>↓</kbd> 刹车或倒车　<kbd>← →</kbd> 转向</p>
        <p><kbd>Shift</kbd> 或 <kbd>Z</kbd> 漂移　<kbd>Ctrl</kbd> 或 <kbd>X</kbd> 氮气</p>
        <p><kbd>R</kbd> 复位　<kbd>Esc</kbd> 或 <kbd>P</kbd> 暂停与继续</p>
        <h3>以右弯为例</h3>
        <dl>
          <dt>小喷</dt><dd>加速到 51 km/h 以上，按 ↑ → 并点 Shift 起漂。松开 → 和 Shift，按 ↑ ← 反打。车头回正时，松开再按 ↑。</dd>
          <dt>双喷</dt><dd>第一漂回正时先松 ↑，用 → Shift 再漂一小段，按 ↑ ← 反打喷一次。回正后松按 ↑ 喷第二次。</dd>
          <dt>连喷</dt><dd>第一喷后，重复「→ Shift 小漂、↑ ← 回正」，最后松按 ↑ 收尾。</dd>
          <dt>断位</dt><dd>起漂后松开 Shift，再按 ↑ ← Shift 快速收尾，松按 ↑ 接小喷。</dd>
          <dt>拖漂</dt><dd>漂移集满一罐，按 ↑ Ctrl 加速。入弯起漂，保持 ↑，松开方向和 Shift，出弯反打。</dd>
        </dl>
        <details><summary>第三方许可</summary><pre>{{ notices }}</pre></details>
        <button class="launch" @click="help = false">知道了</button>
      </div>
    </div>
    <div v-if="unavailable" class="scrim">
      <div class="panel">
        <h2>无法启动 3D 画面</h2>
        <p>请确认浏览器支持 WebGL 2 并开启硬件加速。</p>
        <button class="launch" @click="quality === 'low' ? rebuild() : quality = 'low'">用流畅画质重试</button>
        <RouterLink class="glass" to="/apps">返回应用中心</RouterLink>
      </div>
    </div>
  </section>
</template>

<style scoped src="./kart.css"></style>
