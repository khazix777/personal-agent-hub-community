<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import CardFace from './modules/poker/CardFace.vue'
import SeatAvatar from './modules/poker/SeatAvatar.vue'
import { nextPoll } from './cadence'
import Launch from './Launch.vue'
import { tableTurn, openChat, failure, friends, serverTime, useSocial } from './social'

type Seat = {
  seat: number
  name: string
  ai: number
  state: 'player' | 'waiting' | 'bot' | 'left' | 'pending' | 'empty'
  host: boolean
  stack: number
  paid: number
  bet: number
  folded: boolean
  cards: string[]
  dealt: boolean
  last: string
}
type Action = {
  call?: number
  check?: boolean
  fold?: boolean
  raise?: { min: number; max: number }
}
type Pot = { kind: string; amount: number; awards: Record<number, number>; reason?: string }
type Hand = {
  number: number
  street: string
  actor: number | null
  button: number
  small: number
  big: number
  pot: number
  board: string[]
  actions: Action
  pots: Pot[]
  gift: { winner: number; total: number; payments: { seat: number; amount: number }[] } | null
}
type Table = {
  room: string
  version: number
  me: number
  host: boolean
  claim: boolean
  seen: number | null
  seats: Seat[]
  due: number | null
  phase: 'lobby' | 'play' | 'done'
  hand: Hand | null
}
const { send, sync } = useSocial()
const room = shallowRef<Table>(),
  busy = ref(false),
  error = ref(''),
  loading = ref(true)
const modal = ref<HTMLDialogElement>(),
  leave = ref<HTMLDialogElement>(),
  pick = ref(-1)
const amount = ref(0),
  style = ref(2),
  time = ref(0)
const seat = computed(() => room.value?.seats[pick.value])
const me = computed(() => room.value?.seats[room.value.me])
const hand = computed(() => room.value?.hand)
const actions = computed(() => hand.value?.actions ?? {})
const phase = computed(() => room.value?.phase)
const candidates = computed(() =>
  friends.value.filter(
    (f) => !room.value?.seats.some((s) => s.name === f.name && s.state !== 'bot'),
  ),
)
const seated = computed(
  () =>
    room.value?.seats.filter((s) => ['bot', 'player', 'waiting'].includes(s.state) && s.stack > 0)
      .length ?? 0,
)
const pending = computed(() => room.value?.seats.filter((s) => s.state === 'pending').length ?? 0)
const actor = computed(() =>
  hand.value?.actor == null ? null : room.value!.seats[hand.value.actor],
)
const automated = computed(() => actor.value?.ai || actor.value?.state === 'left')
const styles = ['松跟', '稳健', '谨慎', '进取']
function editable(s: Seat) {
  return (
    room.value?.host &&
    ['bot', 'empty', 'pending'].includes(s.state) &&
    !(s.dealt && phase.value === 'play') &&
    s.stack > 0
  )
}
function explain(s: Seat) {
  if (s.state === 'pending') return '待答复'
  if (s.state === 'left') return '离席 · 本手结束后腾空'
  if (s.state === 'empty')
    return !s.stack
      ? '无余额'
      : room.value?.host
        ? phase.value === 'play'
          ? '邀请'
          : '邀请 / 添加 AI'
        : '未入座'
  if (!s.stack && !s.dealt) return '无余额'
  if (s.state === 'waiting' || (phase.value === 'play' && !s.dealt)) return '下手入座'
  if (s.folded) return '已弃牌'
  if (actor.value === s) return s.ai ? '思考中…' : '行动中'
  if (s.last) return s.last
  return s.host ? '房主' : s.ai ? '电脑玩家' : '已入座'
}
let timer = 0,
  clock = 0,
  disposed = false,
  polling = false,
  repeats = 0,
  failures = 0,
  backup = false,
  serial = 0
function apply(t: Table) {
  if (disposed) return
  const prev = room.value
  backup = false
  failures = 0
  repeats = prev?.room === t.room && prev?.version === t.version ? repeats + 1 : 0
  if (!t.room) {
    room.value = undefined
    modal.value?.close()
    leave.value?.close()
    if (prev) void sync().catch(() => {})
  } else {
    if (prev?.version !== t.version || prev?.room !== t.room) {
      if (prev?.hand?.actor !== t.hand?.actor || prev?.hand?.number !== t.hand?.number)
        amount.value = t.hand?.actions.raise?.min ?? 0
      const slot = t.seats[pick.value]
      if (
        !t.host ||
        !slot ||
        slot.state !== seat.value?.state ||
        slot.name !== seat.value?.name ||
        t.phase !== prev?.phase
      )
        modal.value?.close()
    }
    room.value = t
  }
  tableTurn.value = !!room.value && actor.value === me.value
  loading.value = false
  countdown()
  if (prev?.phase !== t.phase)
    window.dispatchEvent(new CustomEvent('hub-hand', { detail: t.phase === 'play' }))
}
function countdown() {
  time.value = Math.max(0, Math.ceil(((room.value?.due ?? 0) - serverTime()) / 1000))
}
function schedule() {
  clearTimeout(timer)
  if (disposed || document.hidden || busy.value || polling) return
  const t = room.value
  if (!t && !error.value) return
  const delay =
    !t || error.value
      ? Math.min(60000, 9000 * 2 ** Math.min(3, Math.max(0, failures - 1)))
      : nextPoll(t, serverTime(), repeats, backup)
  timer = window.setTimeout(() => void refresh(), delay)
}
async function refresh(readOnly = false) {
  if (busy.value || polling || disposed || document.hidden) return
  polling = true
  const latest = ++serial,
    t = room.value
  try {
    const task =
      !readOnly && t?.due && (t.host || backup) && serverTime() >= t.due
        ? 'tick'
        : t?.host && t.seen && serverTime() - t.seen * 1000 > 40000
          ? 'pulse'
          : ''
    // Never reuse a snapshot after navigation, a manual sync, or a failed request.
    const cursor =
      t && !task && !readOnly && !error.value ? t.room + '.' + t.version : undefined
    const data = await send<Table & { unchanged?: boolean }>(
      'table',
      task ? { action: task, room: t?.room, version: t?.version } : undefined,
      cursor,
    )
    if (latest === serial) {
      if (data.unchanged) {
        if (!cursor || !t || data.room !== t.room || data.version !== t.version)
          throw Error('请重新同步牌桌')
        repeats++
        failures = 0
        if (t.seen !== data.seen || t.claim !== data.claim)
          room.value = { ...t, seen: data.seen, claim: data.claim }
        countdown()
      } else apply(data)
      // A visible guest takes over only after confirming the same overdue turn.
      backup = !!(
        t &&
        !t.host &&
        t.due &&
        t.due <= serverTime() &&
        t.room === data.room &&
        t.version === data.version
      )
      error.value = ''
    }
  } catch (e) {
    if (latest === serial) {
      failures++
      backup = false
      error.value = failure(e)
    }
  } finally {
    loading.value = false
    polling = false
    schedule()
  }
}
function wake() {
  if (document.hidden) clearTimeout(timer)
  else void refresh(true)
}
onMounted(() => {
  wake()
  clock = window.setInterval(countdown, 500)
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('friend-table', wake)
})
onUnmounted(() => {
  tableTurn.value = false
  disposed = true
  clearInterval(clock)
  clearTimeout(timer)
  serial++
  document.removeEventListener('visibilitychange', wake)
  window.removeEventListener('friend-table', wake)
  window.dispatchEvent(new CustomEvent('hub-hand', { detail: false }))
})
async function command(action: string, extra: object = {}) {
  const t = room.value
  if (!t || busy.value) return
  serial++
  busy.value = true
  error.value = ''
  clearTimeout(timer)
  try {
    const next = await send<Table>('table', {
      room: t.room,
      version: t.version,
      action,
      ...extra,
    })
    apply(next)
    modal.value?.close()
    leave.value?.close()
  } catch (e) {
    error.value = failure(e)
    try {
      apply(await send<Table>('table'))
    } catch {}
  } finally {
    busy.value = false
    schedule()
  }
}
function choose(s: Seat) {
  if (!editable(s)) return
  pick.value = s.seat
  style.value = s.ai || 2
  modal.value?.showModal()
  void sync().catch((e) => {
    error.value = failure(e)
  })
}
function contacts() {
  modal.value?.close()
  window.dispatchEvent(new Event('friend-list'))
}
</script>

<template>
  <section class="together" :data-version="room?.version">
    <header>
      <RouterLink to="/apps/poker/rooms">‹ 牌室</RouterLink>
      <button v-if="room" @click="openChat('t.'+room.room)">桌聊</button>
      <button @click="refresh(true)" :disabled="busy">同步牌桌</button>
      <button v-if="room" @click="leave?.showModal()">离席</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading">正在同步牌桌…</p>
    <template v-else-if="room">
      <div class="title">
        <div>
          <h1>好友牌桌</h1>
          <span>{{ room.seats.length }} 席 · 盲注 5 / 10 · 虚拟筹码</span>
        </div>
        <strong>{{ room.host ? '房主 · ' : '' }}你在 {{ room.me + 1 }} 席</strong>
      </div>
      <button v-if="room.claim" :disabled="busy" @click="command('claim')">
        房主暂离 · 接管房间
      </button>
      <section class="felt" :class="{ lobby: !hand }">
        <div class="seats">
          <button
            v-for="s in room.seats"
            :key="s.seat"
            class="chair"
            :data-seat="s.seat"
            :aria-label="s.seat + 1 + ' 号席 ' + (s.name || explain(s))"
            :aria-disabled="!editable(s) || busy"
            :tabindex="editable(s) ? 0 : -1"
            @click="choose(s)"
            :class="{
              empty: s.state === 'empty',
              pending: s.state === 'pending',
              current: actor === s,
              self: s === me,
              dim: s.folded,
            }"
          >
            <div class="seathead">
              <span>{{ String(s.seat + 1).padStart(2, '0') }}</span
              ><span v-if="s.host && s !== me">房主</span><span v-if="s === me">我</span
              ><span v-if="s.seat === hand?.button">庄</span
              ><span v-if="s.seat === hand?.small">小盲</span
              ><span v-if="s.seat === hand?.big">大盲</span>
            </div>
            <div class="person">
              <span v-if="s.state === 'empty'" class="plus">＋</span>
              <SeatAvatar v-else :seat="s.seat % 5" :name="s.name" />
              <strong :title="s.name">{{ s.name || '空席' }}</strong>
            </div>
            <small>{{ explain(s) }}</small>
            <span class="chips" v-if="s.state !== 'pending' && s.state !== 'empty'"
              >{{ s.stack }} <span v-if="s.bet && phase === 'play'">· 本街 {{ s.bet }}</span></span
            >
            <div v-if="phase === 'done' && s.cards.length" class="reveal">
              <CardFace v-for="c in s.cards" :card="c" :key="c" compact />
            </div>
          </button>
        </div>
        <div v-if="hand" class="board">
          <div class="line">
            <span>第 {{ hand.number }} 手 · {{ phase === 'done' ? '已结算' : hand.street }}</span
            ><strong v-if="phase === 'play'">底池 {{ hand.pot }}</strong>
          </div>
          <div class="cards">
            <template v-for="i in 5" :key="i"
              ><CardFace v-if="hand.board[i - 1]" :card="hand.board[i - 1]" /><i v-else
            /></template>
          </div>
          <p v-if="actor" aria-live="polite">
            {{ actor === me ? '轮到你行动' : actor.name + (automated ? ' 思考中…' : ' 行动中') }}
            <span v-if="!automated">· {{ time }} 秒</span>
          </p>
          <template v-if="phase === 'done'">
            <p v-for="(pot, i) in hand.pots" :key="i">
              {{ pot.kind }} {{ pot.amount }} · {{ pot.reason }}
              <span v-for="(n, k) in pot.awards" :key="k">{{ Number(k) + 1 }} 席 +{{ n }} </span>
            </p>
            <p v-if="hand.gift">
              27 杂色奖励 · {{ hand.gift.winner + 1 }} 席 +{{ hand.gift.total }}（每人最多 88）
            </p>
          </template>
        </div>
        <div v-else class="pre">
          <strong>{{ seated }} 人已入座</strong> · {{ pending }} 个邀请待答复
        </div>
      </section>
      <section v-if="phase === 'play'" class="controls">
        <div class="line">
          <div class="my-cards">
            <CardFace v-for="card in me?.cards" :key="card" :card="card" /><b>{{
              me?.dealt ? '我的手牌' : '等待下一手'
            }}</b>
          </div>
          <strong>{{ me?.stack }} 枚</strong>
        </div>
        <fieldset v-if="actions.fold" :disabled="busy">
          <div class="moves">
            <button @click="command('fold')">弃牌</button>
            <button class="primary" @click="command(actions.check ? 'check' : 'call')">
              {{ actions.check ? '过牌' : '跟注 ' + actions.call }}
            </button>
          </div>
          <form v-if="actions.raise" @submit.prevent="command('raise', { amount })">
            <label
              >加注至
              <input
                type="number"
                required
                v-model.number="amount"
                :min="actions.raise.min"
                :max="actions.raise.max"
            /></label>
            <button type="button" @click="amount = actions.raise.max">全下金额</button
            ><button>确认加注</button>
          </form>
        </fieldset>
        <small>每次行动限时 45 秒。超时自动过牌，无法过牌时弃牌。暂离后可从好友入口返回。</small>
      </section>
      <section class="controls" v-else>
        <template v-if="room.host">
          <p>
            点空席邀请好友或添加 AI。开局撤回未答复的邀请，{{
              seated < 4 ? '自动补至 4 人（有余额的空席）' : '按现有人数开始'
            }}。
          </p>
          <button class="primary start" @click="command('start')" :disabled="busy">
            {{ hand ? '下一手' : '开始对局' }}
          </button>
        </template>
        <p v-else>已入座，等待房主{{ hand ? '发下一手' : '开始对局' }}。</p>
      </section>
      <p class="terms">
        邀请 10 分钟有效。中途加入等下一手。筹码归席位，离席不带走，不可充值或兑换。12
        小时无牌桌操作后房间关闭。
      </p>
    </template>
    <Launch v-else-if="!error" />
    <dialog ref="modal" aria-labelledby="slot">
      <template v-if="seat"
        ><header>
          <h2 id="slot">第 {{ seat.seat + 1 }} 席</h2>
          <button @click="modal?.close()" aria-label="关闭席位">×</button>
        </header>
        <p v-if="error" role="alert">{{ error }}</p>
        <fieldset :disabled="busy">
          <template v-if="seat.state === 'pending'"
            ><p>等待 {{ seat.name }} 接受邀请</p>
            <button @click="command('clear', { seat: pick })">撤回邀请</button></template
          >
          <template v-else>
            <template v-if="!seat.ai">
              <h3>邀请好友</h3>
              <p v-if="phase === 'play'">接受后从下一手开始。</p>
              <button
                class="friend"
                v-for="p in candidates"
                :key="p.name"
                @click="command('invite', { seat: pick, name: p.name })"
              >
                {{ p.name }} <span>邀请</span>
              </button>
              <button v-if="!candidates.length" @click="contacts">查看好友与通知</button>
            </template>
            <h3>电脑牌风</h3>
            <div class="styles">
              <button
                v-for="(s, i) in styles"
                :key="s"
                @click="style = i + 1"
                :aria-pressed="style === i + 1"
              >
                {{ s }}
              </button>
            </div>
            <button class="primary start" @click="command('bot', { seat: pick, style })">
              {{ seat.ai ? '更换 AI' : '添加 AI' }}
            </button>
            <button v-if="seat.ai" class="start" @click="command('clear', { seat: pick })">
              清空席位
            </button>
          </template>
        </fieldset>
      </template>
    </dialog>
    <dialog ref="leave" aria-labelledby="exit">
      <h2 id="exit">离开牌桌？</h2>
      <p>
        筹码留在原席，未结束的手牌会自动过牌或弃牌。房主离开会移交下一个玩家，最后一人离开则解散房间。
      </p>
      <div class="moves">
        <button @click="leave?.close()">取消</button
        ><button class="primary" :disabled="busy" @click="command('leave')">确认离席</button>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.together {
  max-width: 860px;
  margin: auto;
  overflow-wrap: anywhere;
}
header,
.line,
.title,
.my-cards,
form,
.friend {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}
header,
.title,
.line,
.friend {
  justify-content: space-between;
}
header a,
header h2 {
  margin-right: auto;
}
h1,
h2,
p,
h3 {
  margin: 0;
}
header a {
  font-weight: 650;
  color: var(--hub-accent);
  text-decoration: none;
}
button,
input {
  font: inherit;
  color: var(--hub-text);
  border-radius: 12px;
  border: 1px solid var(--hub-border);
  min-height: 44px;
  padding: 0.52rem 0.85rem;
  background: #fff;
}
button {
  font-size: 0.9rem;
  font-weight: 600;
}
button:disabled {
  opacity: 0.65;
  cursor: wait;
}
.title {
  margin: 1rem 0;
}
.title h1 {
  font-size: clamp(1.7rem, 4vw, 2.25rem);
}
.title span,
.terms,
small {
  font-size: 0.86rem;
  color: var(--hub-muted);
}
.title strong {
  font-size: 0.88rem;
  background: #ddf2ff;
  color: #105392;
  border-radius: 14px;
  padding: 0.4rem 0.72rem;
}
.felt {
  --card-w: clamp(33px, 10vw, 48px);
  --card-h: calc(var(--card-w) * 1.4);
  --rank: clamp(19px, 5vw, 25px);
  padding: clamp(10px, 3vw, 24px);
  border: 5px solid #174451;
  border-radius: 28px;
  background: radial-gradient(ellipse at 45% 65%, #267667, #115049 75%, #124344);
  color: #eefaf3;
  box-shadow:
    inset 0 0 0 1px #75a899,
    0 16px 36px #08283c28;
}
.seats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.7rem;
}
.chair {
  text-align: left;
  display: flex;
  align-items: start;
  flex-direction: column;
  justify-content: flex-start;
  gap: 0.25rem;
  position: relative;
  min-width: 0;
  background: #102d36bd;
  color: white;
  border: 1px solid #72a99a;
  padding: 0.72rem;
  border-radius: 17px;
}
.chair[aria-disabled='true'] {
  cursor: default;
}
.chair.empty,
.chair.pending {
  background: #07353555;
  border: 1px dashed #8ccbbd;
}
.chair.self {
  border-color: #ffe498;
  background: #173d4d;
}
.chair.current {
  outline: 2px solid #ffce6a;
  outline-offset: 1px;
  background: #25596b;
}
.chair[aria-disabled='false']:hover {
  background: #1d5862;
  border-color: white;
}
.chair.dim {
  opacity: 0.72;
}
.person,
.seathead,
.reveal,
.cards,
.pre {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  max-width: 100%;
}
.person strong {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.seathead {
  font-size: 0.74rem;
  line-height: 1.3;
  color: #ffdca1;
  flex-wrap: wrap;
}
.seathead span:first-child {
  font-variant-numeric: tabular-nums;
  color: #bce1db;
}
.person svg,
.plus {
  width: 34px;
  aspect-ratio: 1;
  flex: none;
}
.plus {
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #297469;
  font-size: 1.3rem;
}
.chair small {
  font-size: 0.8rem;
  color: #b6eddf;
}
.chips {
  font-size: 0.84rem;
  font-variant-numeric: tabular-nums;
  color: #ffe29f;
}
.chips span {
  color: white;
}
.board,
.pre {
  text-align: center;
  max-width: 500px;
  margin: 1rem auto 0;
  font-size: 0.92rem;
  justify-content: center;
}
.board strong,
.pre strong {
  color: #ffe1a6;
}
.cards {
  justify-content: center;
  margin: 0.75rem 0;
  gap: 0.42rem;
}
.cards i {
  width: var(--card-w);
  height: var(--card-h);
  border-radius: 7px;
  border: 1px solid #9bd6cb80;
  background: #103c3947;
}
.controls,
dialog {
  padding: clamp(1rem, 3vw, 1.5rem);
  border: 1px solid var(--hub-border);
  border-radius: 20px;
  color: var(--hub-text);
  background: linear-gradient(135deg, #fff, #edf6ff);
  box-shadow: var(--hub-shadow);
}
.controls,
.terms,
form {
  margin-top: 0.85rem;
}
.controls small {
  display: block;
  margin-top: 0.75rem;
}
.my-cards {
  --card-w: 38px;
  --card-h: 52px;
  --rank: 20px;
}
fieldset {
  border: 0;
  min-width: 0;
  padding: 0;
  margin: 0;
}
.moves,
.styles {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
  margin-top: 0.9rem;
}
.styles {
  grid-template-columns: repeat(4, 1fr);
}
.styles button {
  padding: 0.4rem 0.2rem;
}
[aria-pressed='true'] {
  color: #174f92;
  border-color: #337dca;
  background: #d9ebff;
}
.start,
.friend {
  width: 100%;
  margin-top: 0.65rem;
}
.friend span {
  color: var(--hub-accent);
  flex: none;
}
.primary {
  background: var(--hub-fill);
  color: white;
  border: 0;
}
input {
  min-width: 0;
  width: 100%;
  flex: 1;
  padding-inline: 0.5rem;
}
form label {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.9rem;
}
dialog {
  width: min(94vw, 420px);
  max-height: 85dvh;
  padding: 1.3rem;
}
dialog::backdrop {
  background: #0e214c73;
  backdrop-filter: blur(4px);
}
dialog h3 {
  font-size: 1rem;
  margin: 1.2rem 0 0.35rem;
}
dialog p,
[role='alert'] {
  margin: 0.65rem 0;
}
[role='alert'] {
  background: #ffe9e4;
  color: #8e2536;
  padding: 0.55rem;
  border-radius: 12px;
}
@media (max-width: 650px) {
  .lobby .seats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .seats {
    gap: 0.38rem;
  }
  .chair {
    padding: 0.42rem;
    border-radius: 12px;
    gap: 0.13rem;
  }
  .person svg,
  .plus {
    width: 26px;
  }
  .felt:not(.lobby) .person svg,
  .felt:not(.lobby) .plus {
    display: none;
  }
  .felt:not(.lobby) .chair {
    padding: 0.32rem 0.18rem;
    align-items: center;
    font-size: 0.76rem;
  }
  .seathead {
    font-size: 0.68rem;
    gap: 0.17rem;
    justify-content: center;
  }
  .chair small,
  .chips {
    font-size: 0.73rem;
  }
  .chips span {
    display: block;
  }
  .reveal {
    gap: 0.12rem;
  }
  .board {
    margin-top: 0.7rem;
  }
  button {
    padding: 0.4rem 0.55rem;
  }
  form {
    gap: 0.32rem;
  }
  form button {
    padding: 0.35rem 0.42rem;
    font-size: 0.8rem;
  }
  .terms {
    font-size: 0.8rem;
  }
}
.title h1 {
  color: var(--hub-text);
}
@media (min-width: 651px) {
  .together {
    margin-top: -2rem;
  }
  .title {
    margin: 0.35rem 0 0.7rem;
    align-items: center;
  }
  .title h1 {
    font-size: 1.8rem;
  }
  .felt {
    padding: 14px 20px;
  }
  .chair {
    padding: 0.42rem 0.7rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.1rem 0.4rem;
    align-items: center;
  }
  .seathead,
  .person,
  .reveal {
    grid-column: 1/-1;
  }
  .chips {
    font-size: 0.76rem;
  }
  .chips span {
    display: block;
  }
  .board,
  .controls,
  .terms {
    margin-top: 0.6rem;
  }
  .controls {
    padding: 0.8rem 1.2rem;
  }
  .controls fieldset {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .controls fieldset form {
    flex: 1;
  }
  .controls fieldset form,
  .moves {
    margin-top: 0.6rem;
  }
  .moves {
    min-width: 37%;
  }
}
@media (max-width: 650px) {
  .together {
    margin-top: -1rem;
  }
  .title {
    margin: 0.6rem 0;
  }
  .title h1 {
    font-size: 1.4rem;
  }
  .felt:not(.lobby) .seathead {
    gap: 0.15rem;
  }
  .felt:not(.lobby) .chair.empty .person {
    display: none;
  }
  .chair small {
    line-height: 1.35;
  }
  .controls {
    padding: 0.7rem;
  }
  .controls,
  .moves,
  form {
    margin-top: 0.55rem;
  }
  .title strong {
    padding: 0.3rem 0.5rem;
  }
}
</style>
