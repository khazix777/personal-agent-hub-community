<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useApi } from '../../session'

const legacy = { deepmind: 'Google DeepMind', google: 'Google AI', aws: 'AWS Machine Learning' }
const publishers = { techxplore: 'TechXplore.com', mit: 'MIT News', govuk: 'GOV.UK' }
const names = { ...legacy, ...publishers }
type Source = keyof typeof names
type Article = { source: Source, url: string, title: string } & ({ published: string } | { time: string })
const articleTime = (item: Article) => 'time' in item ? item.time : item.published
interface Edition {
  mode?: 'snapshot' | 'daily'
  dailyUnavailable?: boolean
  paused?: boolean
  fallbackChecked?: string | null
  enabled: boolean
  day: string | null
  checked: string | null
  sources: {
    id: Source, status: 'ok' | 'failed' | 'unchanged' | 'empty' | 'waiting' | 'pending' | 'blocked' | 'archive'
    success: string | null, origin?: 'daily' | 'snapshot' | 'none', stale?: boolean
    scheduled?: string | null, checked?: string | null
  }[]
  items: Article[]
}
const categories = computed(() => indexed.value
  ? ['全部', '研究', '工程', '政策', '产品', '动态'] : ['全部', '研究', '工程', '产品', '动态'])
function category({ title, source }: Article) {
  if (source === 'govuk' || (source === 'techxplore' && /\b(regulators?|legislation|oversight|regulation|policy)\b/i.test(title))) return '政策'
  if (/\b(research|benchmark\w*|science|study|discover\w*|papers?)\b|研究|评测/i.test(title)) return '研究'
  if (/\b(build\w*|how to|deploy\w*|training|inference|code|api|sdk|developer\w*|tools?)\b|部署|推理|开发/i.test(title)) return '工程'
  if (/\b(releas\w+|announc\w+|introduc\w+|launch\w*|new|updat\w+|available)\b|推出|发布|上线/i.test(title)) return '产品'
  return source === 'mit' ? '研究' : '动态'
}
function flag(title: string) {
  if (/\b(rumou?rs?|unconfirmed|unverified|reportedly)\b|传闻|未证实/i.test(title)) return '提及传闻'
  return /^(breaking\b|突发)/i.test(title) ? '突发' : ''
}
function jst(value: string) {
  return new Date(Date.parse(value) + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
}

const request = useApi()
const edition = ref<Edition>()
const loading = ref(false)
const failed = ref(false)
const source = ref<Source>()
const topic = ref('全部')
const date = ref('')
const now = ref(Date.now())
const snapshot = computed(() => edition.value?.mode === 'snapshot')
const daily = computed(() => edition.value?.mode === 'daily')
const indexed = computed(() => snapshot.value || daily.value)
const ids = computed(() => daily.value ? (edition.value?.sources.map(s => s.id) ?? [])
  : Object.keys(snapshot.value ? publishers : legacy) as Source[])
const statuses = {failed:'更新失败', ok:'已读取', unchanged:'无变化', empty:'无新增标题', blocked:'来源拒绝访问，已暂停', archive:'仅展示历史快照', waiting:'等待首次检查', pending:'检查中'}
function historical(id: Source) {
  if (!daily.value) return ''
  const sourceRow = edition.value?.sources.find(s => s.id === id)
  if (sourceRow?.origin === 'snapshot') return '静态回退'
  return sourceRow?.stale || sourceRow?.status !== 'ok' ? '历史标题' : ''
}
const stale = computed(() => daily.value ? edition.value?.sources.some(s => s.stale || (s.checked && now.value - Date.parse(s.checked) >= 87300000)) : snapshot.value
  ? edition.value?.checked && now.value - Date.parse(edition.value.checked) >= 86400000
  : edition.value?.day && edition.value.day < new Date(now.value + 3600000).toISOString().slice(0, 10))
const recent = computed(() => (edition.value?.items ?? []).filter(item =>
  Date.parse(articleTime(item)) >= now.value - 30 * 86400000))
const dates = computed(() => [...new Set(recent.value.map(item => jst(articleTime(item)).slice(0,10)))])
const articles = computed(() => recent.value.filter(item =>
  (!date.value || jst(articleTime(item)).startsWith(date.value)) &&
  (!source.value || source.value === item.source) && (topic.value === '全部' || topic.value === category(item))))
const overview = computed(() => {
  const total = recent.value.length
  const publishers = new Set(recent.value.map(i => i.source)).size
  const week = recent.value.filter(i => Date.parse(articleTime(i)) >= now.value - 7 * 86400000).length
  return publishers + ' 个来源 · ' + total + ' 条原题 · 近 7 天发布或更新 ' + week + ' 条'
})
const stop = new AbortController()
async function load() {
  if (loading.value) return
  failed.value = false
  loading.value = true
  try {
    const response = await request('/api/news', { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]) })
    if (!response.ok) throw Error()
    const next: Edition = await response.json()
    if (next.mode !== edition.value?.mode) {
      source.value = undefined
      date.value = ''
      topic.value = '全部'
    }
    edition.value = next
  } catch {
    failed.value = true
  } finally {
    loading.value = false
    now.value = Date.now()
  }
}
let timer: number
function ageEdition() {
  now.value = Date.now()
  if (date.value && !dates.value.includes(date.value)) date.value = ''
}
onMounted(() => {
  void load()
  // No polling. Age titles locally while the tab stays open or resumes from sleep.
  timer = window.setInterval(ageEdition, 60000)
  document.addEventListener('visibilitychange', ageEdition)
})
onUnmounted(() => {
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', ageEdition)
  stop.abort()
})
</script>

<template>
  <section class="bulletin" aria-labelledby="news-title">
    <header>
      <svg viewBox="-140 -95 280 190" fill="none" aria-hidden="true">
        <g transform="rotate(-25)" stroke="currentColor" stroke-width=".8">
          <circle r="78" fill="#c1e5ff" fill-opacity=".33" />
          <ellipse v-for="r in [19,40,59,72]" :key="r" :rx="r" ry="78" />
          <path v-for="y in [-67,-50,-26,0,26,50,67]" :key="y"
            :d="'M '+(-Math.sqrt(78**2-y*y))+' '+y+' q '+Math.sqrt(78**2-y*y)+' 11 '+(2*Math.sqrt(78**2-y*y))+' 0'" />
          <path d="M -70 -34 C -193 -13 -107 57 55 22 S 117 -47 66 -42" stroke-width="1.8" stroke="#3264bf" />
          <circle cx="55" cy="22" r="5" fill="#2856a8" stroke="white" stroke-width="2" />
        </g>
      </svg>
      <div class="eyeline"><i></i> GLOBAL AI &nbsp; / &nbsp; {{ edition?.day || (edition?.enabled ? 'DAILY' : '新闻索引') }}</div>
      <h1 id="news-title">AI 新闻角</h1>
      <p v-if="indexed && recent.length" class="overview">{{ overview }}</p>
      <p>{{ edition?.paused ? '自动检查已暂停' : daily ? '每日分源检查' : snapshot ? '静态快照' : '官方原题' }} · 规则分类 · <span>未启用 AI 摘要</span></p>
    </header>
    <div class="edition">
      <span v-if="edition?.checked">最近检查 <time :datetime="edition.checked">{{ jst(edition.checked) }} JST</time></span>
      <span v-else>{{ loading ? '正在读取新闻' : '暂无检查记录' }}</span>
      <button :disabled="loading" @click="load" title="仅读取本站已有数据">重新读取</button>
    </div>
    <p role="alert" v-if="failed">暂时无法读取新闻。{{ edition ? '已保留本次打开的内容。' : '请稍后再试。' }}</p>
    <div v-if="edition && !edition.enabled" class="offline" role="status">
      <h2>定时采集已关闭</h2>
      <p>当前没有提供真实新闻。开启前不会请求外部来源，也不会展示历史缓存或示例标题。</p>
      <p>「重新读取」仅检查本站状态。启用方式请参阅社区版新闻说明。</p>
    </div>
    <p role="status" v-if="edition?.dailyUnavailable">定时新闻库暂不可读，当前使用已审核的静态快照。</p>
    <p role="status" v-if="daily && edition?.fallbackChecked">部分来源正在使用 {{ jst(edition.fallbackChecked) }} JST 的静态快照。</p>
    <p role="status" v-if="stale">{{ daily ? '有来源超过一天未检查，请留意上次成功时间。' : snapshot ? '快照已超过 24 小时，以下是历史标题。' : '当前期尚未更新，下方为历史缓存。' }}</p>
    <p role="status" v-if="edition?.sources.some(s => s.status === 'failed')">部分来源未能更新，保留其未过期的标题。</p>
    <div class="columns" v-if="edition?.enabled">
      <div class="stream">
        <div class="tabs" aria-label="分类" role="group">
          <button v-for="label in categories" :key="label" :aria-pressed="topic === label" @click="topic = label">{{ label }}</button>
          <select class="source-select" v-model="source" aria-label="来源">
            <option :value="undefined">全部来源</option>
            <option v-for="id in ids" :key="id" :value="id">{{ names[id] }}</option>
          </select>
          <select v-model="date" :aria-label="indexed ? '新闻日期（JST）' : '发布日期（JST）'">
            <option value="">全部日期</option>
            <option v-for="d in dates" :key="d">{{ d }}</option>
          </select>
          <span aria-live="polite">{{ articles.length }} 条</span>
        </div>
        <ul v-if="articles.length">
          <li v-for="item in articles" :key="item.url">
            <div class="meta">
              <b v-if="flag(item.title)">{{ flag(item.title) }}</b>
              <strong>{{ names[item.source] }}</strong>
              <b v-if="historical(item.source)">{{ historical(item.source) }}</b>
              <span>{{ category(item) }}</span>
              <time :datetime="articleTime(item)">{{ item.source === 'govuk' ? '更新' : '发布' }} {{ jst(articleTime(item)) }} JST</time>
            </div>
            <a :href="item.url" rel="noopener noreferrer" target="_blank">{{ item.title }} <span aria-hidden="true">↗</span></a>
          </li>
        </ul>
        <div class="empty" v-else-if="recent.length">
          <h2>没有符合筛选条件的标题</h2>
          <button @click="source = undefined; topic = '全部'; date = ''">查看全部</button>
        </div>
        <div class="empty" v-else>
          <h2>暂无可读标题</h2>
          <p>{{ edition.day ? '最近一次检查没有可显示的内容。' : '首期采集完成后，原始标题与发布时间会出现在这里。' }}</p>
        </div>
      </div>
      <aside>
        <h2>按来源筛选</h2>
        <button v-for="id in ids" :key="id" :aria-pressed="source === id"
                @click="source = source === id ? undefined : id">
          <strong>{{ names[id] }}</strong>
          <template v-for="row in edition.sources.filter(s => s.id === id)" :key="row.id">
            <span :class="{warn: row.status === 'failed' || row.status === 'blocked' || row.stale}">{{ statuses[row.status] }}</span>
            <small v-if="row.scheduled">计划 08:{{ row.scheduled }} JST</small>
            <small v-if="row.success">上次成功 {{ jst(row.success) }} JST</small>
          </template>
          <span v-if="!edition.sources.some(s => s.id === id)">暂无记录</span>
        </button>
        <h2>阅读说明</h2>
        <template v-if="indexed">
          <p>{{ edition.paused ? '已暂停自动检查，保留最近的标题。' : daily ? '每天按来源分别检查，可能延迟或没有新文章。' : '人工更新。' }}重新读取只查看本站已有数据。每源最多 3 条，保留近 30 天的标题。<template v-if="ids.includes('govuk')">GOV.UK 采用页面更新时间。</template></p>
          <p class="credit" v-if="recent.some(i => i.source === 'govuk')">Contains public sector information licensed under the
            <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" rel="noopener noreferrer" target="_blank">Open Government Licence v3.0</a>.
          </p>
        </template>
        <p v-else>每天日本时间 08:00 计划检查一次。每个来源最多保留近 30 天内的 6 条标题，可能没有新文章。</p>
        <p>突发和传闻标记仅依据标题用词。点击标题将在新标签页打开原文，请以来源为准。</p>
      </aside>
    </div>
  </section>
</template>

<style scoped>
:global(main:has(> .bulletin)) { width:min(1100px,100% - 36px); padding-block:clamp(1rem,3vw,2.5rem) 4rem; }
.bulletin { color:var(--hub-text); font:1rem/1.55 var(--hub-type); }
header { position:relative; isolation:isolate; overflow:hidden; padding:1.65rem clamp(1rem,4vw,3rem); border-radius:22px;
  background:linear-gradient(104deg,#fff 0%,#f5fbff 40%,#c4e5ff 80%,#d2d5ff); border:1px solid #fff; box-shadow:var(--hub-shadow); }
header svg { position:absolute; top:50%; right:2%; transform:translateY(-50%); height:114%; color:#3778ba; z-index:-1; }
.overview { margin-bottom:.3rem; color:#164e81; font-weight:600; }
header p span { white-space:nowrap; }
.offline { margin-top:1rem; padding:clamp(1rem,4vw,2rem); background:var(--hub-surface,#fff); border-radius:18px; }
.offline h2 { font-size:1.25rem; color:var(--hub-text); }
.offline p + p { margin-top:.6rem; }
.eyeline { display:flex; gap:.6rem; align-items:center; letter-spacing:.16em; font-weight:700; font-size:.74rem; color:#1a5ba5; }
.eyeline i { display:block; width:1.8rem; border-bottom:2px solid currentColor; }
h1 { font-size:clamp(2rem,4vw,3.2rem); margin:.6rem 0 .45rem; }
h2 { font-size:1rem; margin:0 0 .75rem; }
p { margin:0; color:var(--hub-muted); font-size:.9rem; }
button { color:var(--hub-accent); background:transparent; border:none; font-size:.9rem; border-radius:.55rem; min-height:44px; }
button:hover { background:#e3efff; }
button[aria-pressed=true] { color:#124380; background:#dcecff; font-weight:700; }
.edition, .tabs, .meta { display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .75rem; color:var(--hub-muted); font-size:.875rem; }
.edition { margin:.6rem 0; justify-content:space-between; }
.edition button { padding:.375rem .75rem; border:1px solid #92accb; }
p[role] { margin-bottom:.75rem; border-left:3px solid #b16e20; padding:.6rem 1rem; background:#fff8e7; color:#734214; }
.columns { display:grid; grid-template-columns:minmax(0, 1fr) minmax(275px,28%); align-items:start; gap:1.2rem; }
.stream, aside { background:#fff; border-radius:18px; box-shadow:var(--hub-shadow); }
.tabs { padding:.75rem clamp(.6rem,2vw,2rem); border-bottom:1px solid #d6e2f1; gap:.2rem; }
.tabs select { margin-left:auto; min-height:40px; border:1px solid #b4c9e1; padding:0 .5rem; border-radius:.5rem; color:var(--hub-muted); background:white; font:inherit; }
.tabs span { margin-left:.5rem; }
.source-select { display:none; }
ul { list-style:none; margin:0; padding:0 clamp(1rem,3vw,2.25rem); }
li { padding:1.45rem 0; }
li + li { border-top:1px solid #dce6f3; }
.meta { font-size:.8rem; margin-bottom:.5rem; }
.meta strong, a span { color:#1b5ba4; }
.meta b, .warn { color:#a04615; }
.meta time { margin-left:auto; font-variant-numeric:tabular-nums; }
a { display:block; color:var(--hub-text); font-size:1.12rem; font-weight:630; line-height:1.4; text-decoration:none; overflow-wrap:anywhere; }
li:first-child a { font-size:clamp(1.25rem,2vw,1.75rem); }
a:hover { text-decoration:underline; color:var(--hub-accent); }
.empty { padding:3rem 1.25rem; text-align:center; }
aside { padding:1.35rem; background:#f7fbffea; }
aside h2:not(:first-child) { margin-top:1.75rem; }
aside p + p { margin-top:.7rem; }
.credit, .credit a { font-size:.79rem; line-height:1.55; }
.credit a { display:inline; color:#1b5ba4; text-decoration:underline; }
aside button { display:grid; width:100%; gap:.16rem; padding:.75rem; text-align:left; border:1px solid #cad9ec; background:white; margin-top:.5rem; }
aside small, aside span:not(.warn) { color:var(--hub-muted); font-weight:400; }
@media(max-width:810px) {
  .columns { grid-template-columns:minmax(0,1fr); }
  aside { order:-1; display:flex; gap:.4rem; flex-wrap:wrap; padding:1rem; }
  aside button { width:auto; margin:0; padding:.45rem .65rem; font-size:.8rem; }
  aside h2, aside p { width:100%; margin:0; }
  aside h2:not(:first-child), aside p + p { margin-top:.35rem; }
  aside p { font-size:.8rem; }
  header svg { height:95%; right:-7%; }
}
@media(max-width:560px) {
  header svg { height:73%; top:36%; right:-12%; opacity:.28; }
  li a span { display:none; }
  .tabs .source-select { display:block; width:41%; }
  .tabs button { padding:.4rem .2rem; }
  .tabs select { margin-left:0; padding:0 .2rem; font-size:.78rem; }
  .tabs span { margin-left:auto; }
  .edition { gap:.25rem; font-size:.78rem; }
  .edition button { padding:0 .35rem; }
  .meta time { margin:0; width:100%; }
  .columns { display:flex; flex-direction:column; }
  .stream, aside { width:100%; }
  aside { order:0; }
}
</style>
