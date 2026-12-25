<script setup lang="ts">
import { useApi, session } from '../../session'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import WalletSummary from './WalletSummary.vue'
import SeatAvatar from './SeatAvatar.vue'
import CardFace from './CardFace.vue'
import { logParts, isCard } from './cards'
import { useTableMotion } from './tableMotion'
import type { Table, Hand } from './table'

const requestApi = useApi()
const props = defineProps<{roomId?:string, watchOnly?:boolean}>()
const api = props.roomId ? '/api/poker/rooms/' + encodeURIComponent(props.roomId) : '/api/poker'
const readUrl = props.roomId ? api + (props.watchOnly ? '?watch=true' : '') : api + '/table'
let poll: number
let polling = false
const arena = ref<HTMLElement>()
const dock = ref<HTMLElement>()
const motion = useTableMotion(arena)
const phases = motion.phases
const table = ref<Table>()
const hand = computed(() => table.value?.hand)
const reviewCards = ref<string[]>([])
const reviewError = ref('')
const reviewing = ref(false)
async function showRemaining() {
  const version = table.value?.version
  if (version === undefined || reviewing.value) return
  reviewing.value = true
  reviewError.value = ''
  try {
    const response = await requestApi(api + '/review?version=' + version, {cache:'no-store', signal:AbortSignal.timeout(4000)})
    if (!response.ok) throw new Error()
    const result = await response.json()
    if (mounted && version === table.value?.version) reviewCards.value = result.cards
  } catch {
    if (version === table.value?.version) reviewError.value = '本手复盘暂不可用。'
  } finally { reviewing.value = false }
}
const busy = ref(false)
const error = ref('')
const amount = ref<number>()
const presets = computed(() => {
  const current = hand.value
  const bounds = current?.actions.raise
  if (!current || current.done || current.actor !== 0 || !bounds) return []
  // price already includes chips the player posted this street.
  const step = current.price || bounds.min
  return [...new Set([bounds.min, bounds.min + step, bounds.min + 3 * step]
    .map(target => Math.min(target, bounds.max)))]
})
type Command = { action: string, id: string, version: number, amount?: number }
const pending = ref<Command>()

const thinking = ref(false)
const room = computed(() => table.value?.room)
const mine = computed(() => !props.watchOnly && ['active','leaving'].includes(room.value?.member ?? ''))
const botTurn = computed(() => thinking.value || (!!room.value && hand.value?.actor != null && hand.value.actor !== 0))
const lastAction = ref('')
let timer: number | undefined
let committed: Table | undefined
let channel: BroadcastChannel | undefined
let mounted = false
let syncNeeded = false

function display(data: Table, animate = false) {
  // Preserve the actual wrapped controls height while the next seat is thinking.
  if (dock.value) dock.value.style.minHeight = dock.value.getBoundingClientRect().height + 'px'
  const previous = table.value
  if (previous?.version !== data.version) {
    reviewCards.value = []
    reviewError.value = ''
  }
  const sameHand = previous?.hand?.number === data.hand?.number ? previous?.hand : null
  motion.stop()
  if (previous?.version !== data.version || previous?.hand?.actor !== data.hand?.actor) {
    amount.value = data.hand?.actions.raise?.min
  }
  table.value = data
  window.dispatchEvent(new CustomEvent('hub-hand', { detail: !!data.hand && !data.hand.done && (!data.room || ['active','leaving'].includes(data.room.member)) }))
  if (animate && data.hand) {
    void motion.play(data.hand, sameHand ?? null, data.hand.events?.slice(sameHand?.events?.length ?? 0) ?? [])
  }
}

function stopTurns() {
  window.clearTimeout(timer)
  thinking.value = false
  committed = undefined
  lastAction.value = ''
}

function present(final: Table, turns: Hand[], animate: boolean) {
  stopTurns()
  if (!turns.length) { display(final, animate); return }
  committed = final
  thinking.value = true
  let index = 0
  function showTurn() {
    const current = turns[index]
    display({ version: final.version, hand: current }, true)
    timer = window.setTimeout(() => {
      const next = turns[++index] ?? final.hand
      lastAction.value = next?.log[current.log.length] ?? ''
      if (index < turns.length) showTurn()
      else {
        committed = undefined
        thinking.value = false
        display(final, true)
      }
    }, 1500)
  }
  showTurn()
}

function synchronize() {
  if (committed) display(committed)
  stopTurns()
  if (busy.value) { syncNeeded = true; return }
  if (!document.hidden && !pending.value) void request()
}

function isRoomDeal(action: string | undefined, previous: Hand | null | undefined, next: Hand | null) {
  if (!previous || !next) return false
  if (previous.number === next.number) return next.board.length > previous.board.length
  return (action === 'next' || action === 'rebuy500') && previous.done
    && next.number === previous.number + 1 && !!next.events?.some(event => event.kind === 'hole')
}

async function request(command?: Command, firstAttempt = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const response = await requestApi(command ? api + '/actions' : readUrl, command ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Poker-Turns': '1' }, body: JSON.stringify(command),
      signal: AbortSignal.timeout(10000)
    } : { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    if (!mounted) return
    if (!response.ok) {
      if ([409, 422].includes(response.status)) {
        pending.value = undefined
        const detail = await response.json().catch(() => ({}))
        throw new Error((typeof detail.detail === 'string' ? detail.detail + '。' : '') + '请重新读取牌桌。')
      }
      throw new Error('本机牌桌服务不可用，请重试。')
    }
    const { turns = [], ...data }: Table = await response.json()
    if (!mounted) return
    // Room commands return their committed view without the legacy applied header.
    const roomDeal = data.room?.key === props.roomId && isRoomDeal(command?.action, hand.value, data.hand)
    const fresh = !!command && firstAttempt && pending.value?.id === command.id
      && command.version === table.value?.version && data.version === command.version + 1
      && !document.hidden && !syncNeeded
      && (props.roomId ? !!roomDeal : response.headers.get('X-Hub-Poker-Applied') === '1')
    present(data, fresh ? turns : [], fresh)
    if (command) channel?.postMessage(data.version)
    pending.value = undefined
  } catch (cause) {
    error.value = cause instanceof Error && cause.message.includes('请') ? cause.message : '未收到牌桌响应，请重试。'
  } finally {
    busy.value = false
    if (syncNeeded && mounted) {
      syncNeeded = false
      synchronize()
    }
  }
}
async function pollRoom() {
  if (!mounted || busy.value || pending.value || polling || error.value || document.hidden) return
  polling = true
  try {
    const r = await requestApi(readUrl, {cache:'no-store', signal:AbortSignal.timeout(4000)})
    if (!r.ok) throw new Error()
    const data: Table = await r.json()
    if (mounted && !busy.value && !pending.value && data.version === table.value?.version && room.value && data.room) {
      room.value.wallet = data.room.wallet
    }
    if (mounted && !busy.value && !pending.value && data.version > (table.value?.version ?? -1)) {
      const previous = hand.value
      lastAction.value = data.hand?.number === previous?.number ? data.hand?.log[previous?.log.length ?? 0] ?? '' : ''
      display(data, !!previous && data.version === (table.value?.version ?? -1) + 1)
    }
  } catch { if (mounted && !busy.value) error.value = '房间连接中断，请重试。' }
  finally { polling = false }
}
function submit(action: string, value?: number) {
  if (!table.value || error.value || thinking.value || busy.value || pending.value) return
  pending.value = { id: crypto.randomUUID(), version: table.value.version, action, amount: value }
  void request(pending.value, true)
}
function rebuy() {
  const prompt = room.value ? '从个人虚拟账户扣除 500 枚筹码，重新买入并开始下一手？' : '用 500 枚新虚拟筹码重新入座并开始下一手？'
  if (window.confirm(prompt)) submit(room.value ? 'rebuy500' : 'rebuy')
}
onMounted(() => {
  mounted = true
  channel = new BroadcastChannel('hub-poker-commits-' + session.value?.sessionTag + '-' + (props.roomId ?? 'legacy'))
  channel.onmessage = ({ data }) => {
    if (Number.isSafeInteger(data) && data > (table.value?.version ?? 0)) synchronize()
  }
  document.addEventListener('visibilitychange', synchronize)
  void request()
  if (props.roomId) poll = window.setInterval(pollRoom, 250)
})
onUnmounted(() => {
  clearInterval(poll)
  mounted = false
  stopTurns()
  channel?.close()
  document.removeEventListener('visibilitychange', synchronize)
})
</script>
<template>
  <section class="poker">
    <RouterLink v-if="!roomId" class="back" to="/apps">← 返回应用中心</RouterLink>
    <div class="table-title" :class="{ 'room-title': roomId }">
      <div class="table-intro"><h1>{{ room?.title ?? '德州扑克' }}</h1><p>标准无限注 · 仅虚拟筹码 · 小盲 5 / 大盲 10</p></div>
      <div v-if="room" class="room-navigation" role="group" aria-label="房间操作">
        <RouterLink to="/apps/poker/rooms">返回牌室</RouterLink>
        <button v-if="!watchOnly && hand && room.member !== 'away' && room.member !== 'leaving'" :disabled="busy || !!pending || !!error" @click="submit('leave')">{{ room.member === 'waiting' ? '取消候座' : hand.done ? '离席并结回筹码' : '本手后离席' }}</button>
      </div>
      <h2 v-if="hand">第 {{ hand.number }} 手 · {{ hand.done ? '已结算' : hand.street }}</h2>
    </div>
    <p v-if="error && !hand" class="notice" role="alert">{{ error }} <button :disabled="busy" @click="request(pending)">重试</button></p>
    <p v-if="busy && !table" class="loading" role="status">正在读取牌桌…</p>
    <div v-if="!hand" class="lobby">
      <div class="lineup" aria-hidden="true"><SeatAvatar v-for="i in 5" :key="i" :seat="i-1" name="" /></div>
      <p>五个座位，每席起始 500 筹码。与四位本地对手同桌，从两张底牌和五张公共牌中选出最佳五张。</p>
      <button v-if="table" class="primary" :disabled="busy || !!pending || !!error" @click="submit('create')">创建五人桌</button>
    </div>
    <template v-if="hand">
      <section ref="arena" class="arena" :class="{extended:!!room, seven:room?.capacity === 7}" :aria-label="room ? room.capacity+'座牌桌' : '五人牌桌'">
        <div class="rail" aria-hidden="true"><div class="felt"></div></div>
        <div class="croupier" aria-label="发牌员">
          <svg viewBox="0 0 52 48" aria-hidden="true">
            <path d="M5 48q0-19 14-21h14q14 2 14 21" fill="#e7dbc4"/>
            <path d="m15 30 11 8 11-8 4 18H11z" fill="#39444a"/>
            <path d="m22 30 4-2 4 2-4 3z" fill="#a54b47"/>
            <ellipse cx="26" cy="18" rx="10" ry="12" fill="#d5a682"/>
            <path d="M15 17Q12 2 26 2q12 0 11 15l-5-7q-6 5-17 7" fill="#352f2e"/>
            <path d="M21 18h2m6 0h2m-7 6q2 2 5-1" fill="none" stroke="#5f4033" stroke-linecap="round"/>
          </svg><span>发牌员</span>
        </div>
        <div class="center-board">
          <div class="pot"><i class="chip" aria-hidden="true"></i> 底池 <strong>{{ hand.pot }}</strong></div>
          <div class="cards" role="group" aria-label="公共牌">
            <CardFace v-for="(c,j) in hand.board" :key="c" :card="c" :data-slot="'board-'+j" :phase="phases['board-'+j]" />
            <span v-for="i in 5-hand.board.length" :key="i" class="slot" aria-hidden="true"></span>
          </div>
        </div>
        <div class="seats">
          <div v-for="(s,i) in hand.seats" :key="s.name" :class="['seat','seat-'+i,{ acting:i === hand.actor, folded:s.folded }]">
            <div class="identity">
              <div class="medallion"><SeatAvatar :seat="i%5" :name="s.name" />
                <span v-if="i === hand.button" class="dealer" aria-label="庄位按钮" title="庄位按钮">D</span>
              </div>
              <div v-if="s.cards.length || (s.dealt && !s.folded)" class="pocket"
                   :aria-label="s.cards.length ? s.name+'的底牌' : '两张暗牌'" :role="s.cards.length ? 'group' : 'img'">
                <CardFace v-for="j in [0,1]" :key="j" :card="s.cards[j]" :data-slot="`hole-${i}-${j}`"
                          :phase="phases[`hole-${i}-${j}`]" />
              </div>
            </div>
            <div class="nameplate"><strong>{{ room && !s.dealt && i === 0 ? '真人预留' : s.name }}</strong><span class="stack" :aria-label="'筹码 '+s.stack"><i aria-hidden="true"></i>{{ s.stack }}</span></div>
            <div class="seat-note"><span v-if="i === hand.small">小盲 </span><span v-if="i === hand.big">大盲 </span><span v-if="room && !s.dealt && (room.incoming === i || (i === 0 && room.member === 'waiting'))">等待中</span><span v-else-if="hand.done && !s.stack && s.dealt">已出局</span><span v-else-if="!s.dealt">离桌</span><span v-else-if="s.folded">弃牌</span><span v-else-if="!s.stack && !hand.done">全下</span><span v-else-if="i === hand.actor">{{ botTurn ? '思考中' : '行动中' }}</span></div>
            <div class="wager"><span v-if="!hand.done">本街 {{ s.street }}</span>
            </div>
          </div>
        </div>
      </section>
      <WalletSummary v-if="room" :wallet="room.wallet" />
      <div v-if="room" class="room-controls">
        <span v-if="watchOnly">旁观席</span>
        <template v-else>
          <button v-if="room.member === 'away'" :disabled="busy || room.wallet.available < 500" @click="submit('buy_in')">买入 500 并入座</button>
          <span v-if="room.wallet.available < 500 && (room.member === 'away' || (hand.done && !hand.seats[0].stack))">余额不足 500</span>
          <span v-if="room.member === 'waiting'">等待中 · 下一手入座</span>
          <span v-if="room.member === 'leaving'">已预约离席，请打完本手</span>
        </template>
        <span v-if="room.incoming !== null">新对手等待中 · 下一手入座</span>
      </div>
      <RouterLink v-else class="back" to="/apps/poker/rooms">离席 · 保留五人桌进度（独立练习）</RouterLink>
      <div ref="dock" class="action-dock">
        <div class="action-status">
          <div v-if="error" class="notice" role="alert">{{ error }} <button :disabled="busy" @click="request(pending)">重试</button></div>
          <div v-else-if="busy" class="loading" role="status">{{ pending ? '正在提交行动…' : '正在同步牌桌…' }}</div>
          <div v-else-if="botTurn || lastAction" class="turn-notice" aria-live="polite">
            <span v-if="lastAction">{{ lastAction }}</span>
            <strong v-if="botTurn && hand.actor !== null">{{ hand.seats[0].folded ? '观战 · ' : '' }}{{ hand.seats[hand.actor].name }} 思考中…</strong>
          </div>
        </div>
        <fieldset v-if="!hand.done && !botTurn && (!room || mine)" :disabled="busy || !!pending || !!error">
          <legend>轮到你行动</legend>
          <div class="moves">
            <button class="primary" v-if="hand.actions.check" @click="submit('check')">过牌</button>
            <button class="primary" v-if="hand.actions.call !== undefined" @click="submit('call')">跟注 {{ hand.actions.call }}{{ hand.actions.call === hand.seats[0].stack ? '（全下）' : '' }}</button>
            <button v-if="hand.actions.fold" @click="submit('fold')">{{ hand.actions.check ? '自愿弃牌（本桌规则）' : '弃牌' }}</button>
          </div>
          <div v-if="hand.actor === 0 && hand.actions.raise" class="raise-controls">
            <div class="raise-editor">
              <label>本街总投入 <small>{{ hand.actions.raise.min }}–{{ hand.actions.raise.max }}</small>
                <input v-model.number="amount" type="number" step="1" :min="hand.actions.raise.min" :max="hand.actions.raise.max">
              </label>
              <div class="raise-presets" role="group" aria-label="快捷选择本街总投入">
                <button v-for="target in presets" :key="target" type="button"
                        :aria-pressed="amount === target" @click="amount = target">{{ target }}</button>
              </div>
            </div>
            <button :disabled="!Number.isInteger(amount) || amount! < hand.actions.raise.min || amount! > hand.actions.raise.max" @click="submit('raise', amount)">{{ hand.price ? '加注至' : '下注至' }} {{ amount }}</button>
            <button @click="submit('raise', hand.actions.raise.max)">全下 {{ hand.actions.raise.max }}</button>
          </div>
        </fieldset>
        <section v-else-if="hand.done" class="settlement">
          <h2>本手结算</h2>
          <p v-if="hand.practiceWinner !== undefined">练习亮牌（非摊牌） · {{ hand.seats[hand.practiceWinner].name }}
            <CardFace v-for="card in hand.seats[hand.practiceWinner].cards" :key="card" :card="card" compact />
          </p>
          <div v-if="hand.practiceWinner !== undefined && [3,4].includes(hand.board.length)" class="review">
            <button v-if="!reviewCards.length" :disabled="reviewing" @click="showRemaining">看看后续牌</button>
            <p v-else>未发出的牌 · 仅供复盘，不计入结果
              <span v-for="(card,i) in reviewCards" :key="card">{{ hand.board.length + i === 3 ? '转牌' : '河牌' }} <CardFace :card="card" compact /></span>
            </p>
            <span role="status">{{ reviewError }}</span>
          </div>
          <p v-for="pot in hand.pots" :key="pot.kind">{{ pot.kind }} {{ pot.amount }} · {{ pot.reason }}
            <strong v-for="(value,i) in pot.awards" :key="i">{{ hand.seats[Number(i)].name }} +{{ value }} </strong>
          </p>
          <section v-if="hand.gift" class="gift" aria-label="2–7 杂色礼金">
            <h3>2–7 杂色礼金 · 本桌规则</h3>
            <p><strong>{{ hand.seats[hand.gift.winner].name }} 独赢主池，获得 {{ hand.gift.total }} 枚礼金筹码</strong></p>
            <p>其他获发底牌的玩家各付 {{ hand.gift.rate }} 枚桌内筹码。余额不足时按余筹支付。</p>
            <ul><li v-for="pay in hand.gift.payments" :key="pay.seat">
              {{ hand.seats[pay.seat].name }} 支付 {{ pay.amount }} 枚<span v-if="pay.amount < hand.gift.rate">（少付 {{ hand.gift.rate - pay.amount }} 枚，免补）</span>
            </li></ul>
          </section>
          <template v-if="(!room || mine) && !hand.seats[0].stack">
            <p>你的筹码已用尽，本桌停在结算。</p>
            <button class="primary" :disabled="busy || !!pending || !!error || (!!room && room.wallet.available < 500)" @click="rebuy">重新买入 500</button>
            <RouterLink v-if="!room" class="back" to="/apps">暂不买入，离桌</RouterLink>
          </template>
          <button v-else-if="!room || mine" class="primary" :disabled="busy || !!pending || !!error" @click="submit('next')">下一手</button>
        </section>
      </div>
      <p v-if="hand.arrivals?.length" class="arrivals"><strong>换座记录</strong> · {{ hand.arrivals.join('；') }}</p>
      <details>
        <summary>本手行动记录</summary>
        <ol>
          <li v-for="(line,i) in hand.log" :key="i">
            <template v-for="(part,j) in logParts(line)" :key="j">
              <CardFace v-if="isCard(part)" :card="part" :phase="phases['board-'+hand.board.indexOf(part)]" compact /><template v-else>{{ part }}</template>
            </template>
          </li>
        </ol>
      </details>
    </template>
  </section>
</template>
<style src="./poker.css"></style>
