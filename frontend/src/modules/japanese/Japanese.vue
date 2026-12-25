<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import DailyGoal from '../learning/DailyGoal.vue'
import { useCourse } from '../learning/useCourse'
import '../learning/studio.css'
import Fuji from './Fuji.vue'
import { choices, mix, modes, shuffle, topics, type Mode, type Progress, type Word } from './deck'

const { state, items, record, learned, done, due, error, load, busy, save } = useCourse<Word, Progress>('japanese')
const goal = 10
const tabs = ['今日学习', '词句库', '错题本', '收藏夹']
const tab = ref(tabs[0])
const query = ref('')
const topic = ref('')
const level = ref('')
const scope = ref('')
const mode = ref<Mode>('word')
const queue = shallowRef<{ word: Word, mode: Mode }[]>([])
const cursor = ref(0)
const active = computed(() => queue.value[cursor.value])
const word = computed(() => active.value?.word)
const quiz = computed(() => {
  const type = active.value?.mode
  return type === 'reading' || type === 'meaning' ? type : undefined
})
const selected = ref('')
const result = ref<boolean>()
const flipped = ref(false)
const saved = ref(false)
const answers = shallowRef<Word[]>([])
const points = ref(0)
const wrong = computed(() => items.value.filter(w => record(w).mistakes?.length))
const favorites = computed(() => items.value.filter(w => record(w).favorite))
const fresh = computed(() => mix(items.value.filter(w => !record(w).last)))
const accuracy = computed(() => {
  const total = learned.value.reduce((sum, w) => sum + (record(w).attempts ?? 0), 0)
  const right = learned.value.reduce((sum, w) => sum + (record(w).correct ?? 0), 0)
  return total ? Math.round(right * 100 / total) + '%' : '—'
})
const filtered = computed(() => {
  const list = tab.value === tabs[2] ? wrong.value : tab.value === tabs[3] ? favorites.value : items.value
  const keyword = query.value.trim().toLowerCase()
  return list.filter(w => (!level.value || level.value === w.level) && (!topic.value || topic.value === w.topic)
    && (!scope.value || (scope.value === 'new' ? !record(w).last : scope.value === 'due' ? due.value.includes(w) : record(w).last))
    && (!keyword || Object.values(w).some(s => s.toLowerCase().includes(keyword))))
})
const eligible = computed(() => filtered.value.filter(i => mode.value !== 'reading' || i.term !== i.reading))
const root = ref<HTMLElement>()
function focusPage() {
  nextTick(() => {
    root.value?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  })
}
function show(name: string, category = '') {
  tab.value = name
  topic.value = category
  scope.value = query.value = level.value = ''
  queue.value = []
  mode.value = 'word'
  focusPage()
}
function resetCard() {
  selected.value = ''
  flipped.value = saved.value = false
  result.value = undefined
  answers.value = quiz.value && word.value ? choices(items.value, word.value, quiz.value) : []
  focusPage()
}
function start(list: Word[], type: Mode | 'review') {
  cursor.value = points.value = 0
  queue.value = list.slice(0, goal).map(w => ({
    word: w, mode: type === 'review' ? record(w).mistakes?.[0] ?? 'word' : type
  }))
  resetCard()
}
async function star(item: Word) {
  await save('favorite', item, { favorite: !record(item).favorite })
}
async function mark(remembered: boolean) {
  if (saved.value) return
  if (await save('study', word.value, { remembered })) {
    saved.value = true
    if (remembered) points.value++
  }
}
async function submit() {
  if (!selected.value || saved.value) return
  const data = await save<{correct: boolean}>('quiz', word.value, { mode: quiz.value, choice: selected.value })
  if (data) {
    result.value = data.correct
    if (data.correct) points.value++
    flipped.value = saved.value = true
  }
}
async function reload() {
  await load()
  // A response can be lost after commit. Never reuse the old question with a new revision.
  if (!error.value) show(tab.value)
}
function advance() {
  cursor.value++
  resetCard()
}
</script>

<template>
  <div ref="root" class="studio jp" tabindex="-1">
    <div class="head between">
      <RouterLink to="/apps">‹ 应用中心</RouterLink>
      <div class="tabs">
        <button v-for="name in tabs" :key="name" :aria-pressed="tab === name && !queue.length"
          :disabled="busy" @click="show(name)">{{ name }}</button>
      </div>
    </div>
    <div v-if="error" role="alert" class="alert between">{{ error }}
      <button @click="reload" :disabled="busy">重新读取</button>
    </div>
    <p v-if="!state && !error" role="status">正在准备词句…</p>
    <template v-if="state">
      <div v-if="active" class="practice stack">
        <div class="between"><button class="subtle" @click="queue = []; focusPage()" :disabled="busy">‹ 结束练习</button>
          <b>{{ modes[active.mode] }}　{{ cursor + 1 }} / {{ queue.length }}</b>
          <button :aria-pressed="!!record(word).favorite" :disabled="busy" @click="star(word)">
            {{ record(word).favorite ? '★ 已收藏' : '☆ 收藏' }}
          </button>
        </div>
        <div class="track"><span :style="{ width: (cursor + Number(saved)) / queue.length * 100 + '%' }"></span></div>
        <section class="tile sheet stack">
          <div class="row"><span class="tag">{{ word.level }}</span> <span class="muted">{{ word.topic }} · {{ word.scene }}</span></div>
          <div class="prompt">
            <p class="muted">{{ quiz ? (quiz === 'reading' ? '选出正确读音' : '选出符合语境的中文释义') : '试着读出来，想一想它的意思' }}</p>
            <h1 lang="ja" :class="{ example: active.mode === 'sentence' }">{{ active.mode === 'sentence' ? word.example : word.term }}</h1>
            <p v-if="!quiz && flipped" lang="ja" class="reading">{{ active.mode === 'sentence' ? word.kana : word.reading }}</p>
          </div>
          <template v-if="quiz">
            <div class="choices">
              <button v-for="(option, i) in answers" :key="option.id" :aria-pressed="selected === option.id"
                :disabled="saved || busy" :class="{ correct: saved && option.id === word.id, miss: saved && selected === option.id && !result }"
                @click="selected = option.id">
                <span>{{ 'ABCD'[i] }}</span> <span :lang="quiz === 'reading' ? 'ja' : 'zh-CN'">{{ option[quiz] }}</span>
              </button>
            </div>
            <button v-if="!saved" :disabled="!selected || busy" class="primary" @click="submit">提交答案</button>
            <p v-else role="status"><b>{{ result ? '答对了' : '再记一次' }}</b> · 正确答案为 {{ word[quiz] }}</p>
          </template>
          <button v-else :aria-expanded="flipped" :disabled="saved" @click="flipped = !flipped">
            {{ flipped ? '返回正面' : '翻卡看读音与释义' }} ↻
          </button>
          <div v-if="flipped" class="back stack">
            <div>
              <p v-if="quiz || active.mode === 'sentence'" lang="ja" class="reading">{{ word.term }}　{{ word.reading }}</p>
              <h2>{{ word.meaning }}</h2>
              <p class="muted">{{ word.pos }} · {{ word.usage }}</p>
            </div>
            <div class="feedback">
              <p lang="ja">{{ word.example }}</p>
              <p lang="ja" class="reading">{{ word.kana }}</p>
              <p>{{ word.translation }}</p>
            </div>
            <div v-if="!quiz && !saved" class="row grade">
              <button :disabled="busy" @click="mark(false)">还需复习</button>
              <button :disabled="busy" class="primary" @click="mark(true)">记住了</button>
            </div>
            <div v-if="saved" class="between">
              <p class="muted" role="status">{{ record(word).mistakes?.length ? '已加入错题本，答对相应题型后移出' :
                record(word).stage ? '下次复习 ' + record(word).due : '已加入今日复习' }}</p>
              <button class="primary" @click="advance" :disabled="busy">{{ cursor + 1 === queue.length ? '查看小结' : '下一条' }} →</button>
            </div>
          </div>
        </section>
      </div>

      <div v-else-if="queue.length" class="practice tile stack">
        <span class="meta">本轮小结</span>
        <h1>完成 {{ queue.length }} 条练习</h1>
        <p>答对或标记记住 {{ points }} 条，今日已学 {{ done }} 条。下次复习时间已保存。</p>
        <div class="row">
          <button class="primary" @click="queue = []; focusPage()">返回{{ tab }}</button>
          <button v-if="wrong.length" @click="start(wrong, 'review')">重练错题 {{ wrong.length }}</button>
        </div>
      </div>

      <template v-else-if="tab === tabs[0]">
        <div class="banner">
          <section class="cover">
            <Fuji />
            <span class="meta" lang="ja">ことばの庭　／　N3・N2・N1</span>
            <h1>日语学习馆</h1>
            <p>从一句日常，练到一场技术沟通。</p>
            <div class="row">
              <button class="primary" @click="start(fresh, 'word')" :disabled="!fresh.length">学习新词 {{ Math.min(goal, fresh.length) }} →</button>
              <button @click="show(tabs[1])">浏览词句</button>
            </div>
          </section>
          <DailyGoal :goal="goal" :done="done" :due="due.length" :learned="learned.length" :total="items.length"
            unit="条" @review="start(due, 'review')" />
        </div>
        <div class="between section-title"><h2>按场景学习</h2><span class="muted">共 {{ items.length }} 条 · 难度仅供学习参考</span></div>
        <div class="topics">
          <button v-for="t in topics" :key="t.title" class="tile topic" @click="show(tabs[1], t.title)">
            <span class="between"><span class="seal">{{ t.label }}</span>
              <span class="muted">{{ learned.filter(w => w.topic === t.title).length }} / {{ items.filter(w => w.topic === t.title).length }}</span>
            </span>
            <span class="topic-title">{{ t.title }} <span aria-hidden="true">↗</span></span>
            <span class="muted">{{ t.hint }}</span>
          </button>
        </div>
        <div class="section-title between"><h2>随机练习</h2><span class="muted">小测正确率 {{ accuracy }}</span></div>
        <div class="triplet">
          <button class="action-tile" @click="start(shuffle(items), 'sentence')">
            <span>例句翻卡<span class="muted">放进完整句子读一遍</span></span><span class="count">文</span>
          </button>
          <button class="action-tile" @click="start(shuffle(items), 'meaning')">
            <span>释义练习<span class="muted">从日文选出中文意思</span></span><span class="count">译</span>
          </button>
          <button class="action-tile" @click="start(shuffle(items.filter(i => i.term !== i.reading)), 'reading')">
            <span>读音练习<span class="muted">辨认词句中的假名</span></span><span class="count" lang="ja">あ</span>
          </button>
        </div>
        <p class="foot muted">N3、N2、N1 为学习难度参考，包含原创例句和行业用语，不代表 JLPT 官方分级词表。</p>
      </template>

      <div v-else class="stack">
        <div class="between">
          <h1>{{ tab }}</h1><span class="muted">学习难度参考 · {{ filtered.length }} 条</span>
        </div>
        <div class="filters row">
          <input class="search" v-model="query" type="search" placeholder="搜索日文、假名、中文或场景" aria-label="搜索词句" />
          <select v-model="topic" aria-label="主题"><option value="">全部主题</option><option v-for="t in topics" :key="t.title">{{ t.title }}</option></select>
          <select v-model="level" aria-label="学习难度"><option value="">全部难度</option><option>N3</option><option>N2</option><option>N1</option></select>
          <select v-model="scope" aria-label="进度"><option value="">全部进度</option><option value="new">未学习</option><option value="learned">已学习</option><option value="due">到期复习</option></select>
        </div>
        <div class="row">
          <button v-if="tab === tabs[2]" :disabled="!filtered.length" class="primary" @click="start(filtered, 'review')">重练错题</button>
          <select v-model="mode" aria-label="练习模式"><option v-for="(label, key) in modes" :key="key" :value="key">{{ label }}</option></select>
          <button :disabled="!eligible.length" @click="start(shuffle(eligible), mode)">随机练 {{ Math.min(goal, eligible.length) }} 条</button>
          <span v-if="mode === 'reading'" class="muted">跳过纯假名条目</span>
        </div>
        <p v-if="!filtered.length" class="tile empty">{{ tab === tabs[2] && !wrong.length ? '还没有错题。小测答错后，会在这里按题型记录。' : tab === tabs[3] && !favorites.length ? '点击词句旁的星号，把它加入收藏夹。' : '没有匹配的词句，请调整筛选条件。' }}</p>
        <div v-else class="bank">
          <div v-for="w in filtered" :key="w.id" class="tile entry">
            <div class="between">
              <span class="muted">{{ w.level }} · {{ w.topic }} / {{ w.scene }}</span>
              <button class="star" :aria-label="(record(w).favorite ? '取消收藏 ' : '收藏 ') + w.term"
                :aria-pressed="!!record(w).favorite" :disabled="busy" @click="star(w)">{{ record(w).favorite ? '★' : '☆' }}</button>
            </div>
            <h3 lang="ja">{{ w.term }}</h3>
            <div class="between">
              <span class="muted">{{ record(w).mistakes?.map(m => modes[m]).join('、') || (record(w).last ? '复习 ' + record(w).due : '新词') }}</span>
              <button :disabled="mode === 'reading' && w.term === w.reading" @click="start([w], mode)">{{ modes[mode] }} →</button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.jp {
  --ink:var(--hub-text); --muted:#536077; --line:#ccd7e4; --accent:#a23c2c; --wash:#ffe3d3;
  position:relative; font-family:var(--hub-type);
}
.jp:focus { outline:none; }
.jp .tile {
  border-radius:var(--hub-radius); border-color:var(--line);
  background:linear-gradient(128deg,#fffdf9f2,#f5f9fff0); box-shadow:var(--hub-shadow);
}
.jp .cover { box-shadow:var(--hub-shadow); border:1px solid #ebcfc4; }
.jp .cover { background:linear-gradient(118deg,#fff4e9 10%,#fbe4d6 72%,#f6d1b4); color:#462c23; }
.jp h1,.jp [lang=ja],.topic-title,.seal { font-family:"Yu Mincho","Noto Serif CJK JP","Songti SC",serif; }
.jp .cover p { font-size:.94rem; text-shadow:0 0 6px #fff; }
.topics,.bank { display:grid; gap:.85rem; grid-template-columns:repeat(4,minmax(0,1fr)); }
.bank { grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr)); }
.jp .topic { display:grid; text-align:left; gap:.45rem; font-weight:400; padding:1.2rem; }
.topic-title { display:flex; align-items:center; justify-content:space-between; font-weight:bold; font-size:1.25rem; }
.topic-title span { font:1.1rem sans-serif; color:var(--muted); }
.seal { display:grid; place-items:center; font-size:1.25rem; border-radius:50%; height:2.5rem; width:2.5rem; background:#fce3d6; color:#a4422f; font-weight:bold; }
.topic:nth-child(2) .seal { color:#315d54; background:#dbede3; }
.topic:nth-child(3) .seal { color:#405484; background:#e6ebff; }
.topic:nth-child(4) .seal { color:#7c5216; background:#f8eccf; }
.foot { margin-top:1rem; }
.jp .entry { padding:1rem; display:grid; gap:.75rem; grid-template-rows:auto 1fr auto; }
.entry h3 { font-size:1.35rem; }
.jp .star { font-size:1.3rem; padding:0; width:44px; color:var(--accent); }
.jp .prompt { text-align:center; padding-block:1.5rem; }
.prompt h1 { margin:.65rem 0; }
.jp .example { font-size:clamp(1.4rem,4vw,2rem); line-height:1.7; }
.reading { color:var(--accent); }
.back { border-top:1px solid var(--line); padding-top:1rem; animation:turn .25s ease-out; }
@keyframes turn { from { transform:perspective(1000px) rotateX(-15deg); opacity:0; } }
.feedback p:first-child { font-size:1.25rem; font-weight:600; }
.feedback p:last-child { margin-top:.55rem; }
.grade button { flex:1; }
.choices { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.65rem; }
.choices button { display:flex; gap:.7rem; padding:1rem; align-items:center; text-align:left; font-size:1rem; }
.choices button span:first-child { color:var(--muted); }
.choices button:disabled { opacity:1; }
.choices .correct { border-color:#328162; background:#e1f4e9; color:#1a5d41; }
.choices .miss { border-color:var(--accent); }
@media(max-width:880px) { .topics { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media(max-width:600px) {
  .jp .cover { min-height:295px; justify-content:flex-start; }
  .jp .cover svg { width:60%; }
  .jp .cover .row { flex-direction:column; align-items:flex-start; }
  .jp .topic { padding:.75rem; }
  .topic .muted { font-size:.77rem; }
  .choices { grid-template-columns:minmax(0,1fr); }
  .choices button { padding:.65rem; }
  .jp .prompt { padding-block:.45rem; }
}
</style>
