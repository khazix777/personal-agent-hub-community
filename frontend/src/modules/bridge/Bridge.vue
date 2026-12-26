<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useApi } from '../../session'
import './bridge.css'

const api = useApi()
type Play = [number, string]
type Trick = { cards: Play[]; winner: number }
type Contract = { bid: string; bidder: number; declarer?: number; dummy?: number; target?: number }
type Table = { rev: number; seat: number; level: 'club'|'casual' }
type Result = { seat: number; number: number; contract: Contract|null; multiplier: number; won: number[]; score_ns: number|null }
type Board = Table & Result & {
  dealer: number; turn: number|null; phase: 'auction'|'play'|'done'; human: boolean;
  vul: string; hand: string[]; dummy: number|null; dummy_hand: string[];
  counts: number[]; auction: Play[]; current: Play[]; tricks: Trick[]; history: Result[];
  legal_calls: string[]; legal_cards: string[]; review?: string[][];
}
type Snapshot = (Table & { phase: 'ready' }) | Board
const seats = ['北','东','南','西']
const names = ['青岚','星野','清和','砚山']
const styles = ['稳健','积极','稳健','谨慎']
const partner = (seat: number) => (seat+2)%4
const team = (seat: number) => seat%2 ? '东西' : '南北'
const signed = (score: number) => (score>0 ? '+' : '') + score
const myScore = (g: Result) => signed((g.score_ns ?? 0) * (g.seat%2 ? -1 : 1))
const strains = ['C','D','H','S','NT']
const symbol: Record<string,string> = {S:'♠', H:'♥', D:'♦', C:'♣', NT:'NT'}
const suitLabel: Record<string,string> = {S:'黑桃', H:'红桃', D:'方块', C:'梅花', NT:'无将'}
const ranks = '23456789TJQKA'
const seatPos = ['north','east','south','west']
const state = ref<Snapshot>(), replay = ref<Board>(), busy = ref(false), error = ref('')
const nextSeat = ref(0), difficulty = ref<Table['level']>('club')
const selected = ref(''), speed = ref(1500), step = ref(0)
const hold = ref(false), dealing = ref(false), rules = ref(false)
const auctionLog = ref<HTMLElement>(), arena = ref<HTMLElement>()
let timer: ReturnType<typeof setTimeout>|undefined, pause: ReturnType<typeof setTimeout>|undefined
let deal: ReturnType<typeof setTimeout>|undefined, disposed = false, requests: AbortController
const b = computed(() => replay.value ?? (state.value?.phase === 'ready' ? undefined : state.value))
// Keep the current board (including a replay) independent of the next deal's selection.
const mySeat = computed(() => b.value?.seat ?? nextSeat.value)
const teammate = computed(() => partner(mySeat.value))
const order = computed(() => seats.map((_, offset) => ((b.value?.dealer ?? 0) + offset) % 4))
const visibleSeats = computed(() => {
  const g = b.value
  if (!g) return []
  return g.dummy !== null && g.dummy !== g.seat ? [g.dummy, g.seat] : [g.seat]
})
const completed = computed(() => replay.value ? replay.value.tricks.slice(0, step.value) : b.value?.tricks ?? [])
const won = computed(() => {
  const totals = [0, 0]
  for (const trick of completed.value) totals[trick.winner % 2]++
  return totals
})
const showTrick = computed(() => {
  const g = b.value
  if (!g) return []
  if (replay.value || hold.value || g.phase === 'done') return completed.value.at(-1)?.cards ?? []
  return g.current
})
const label = (x: string) => ({P:'不叫', X:'加倍', XX:'再加倍'}[x] ?? (x.slice(0,1) + symbol[x.slice(1)]))
const double = (x: number) => x === 4 ? ' XX' : x === 2 ? ' X' : ''
const contractLabel = (c: Contract|null, m: number) => c ? label(c.bid)+double(m) : '全员不叫'
const cardName = (c: string) => suitLabel[c[1]] + (c[0] === 'T' ? '10' : c[0])
const red = (c: string) => c.endsWith('D') || c.endsWith('H')
const groups = (cards: string[]) => ['S','H','D','C'].map(s => ({s, cards: cards.filter(c => c[1] === s).sort((a,z) => ranks.indexOf(z[0])-ranks.indexOf(a[0]))})).filter(g => g.cards.length)
const role = (i: number, g?: Board) => {
  if (!g || g.phase === 'auction') {
    if (i === order.value[0]) return '发牌'
    return i !== mySeat.value && (g?.level ?? difficulty.value) === 'club' ? styles[i] : team(i)
  }
  if (!g.contract) return team(i)
  return i === g.contract.declarer ? '庄家' : i === g.contract.dummy ? '明手' : '防守'
}
const displayHand = (g: Board, i: number) => {
  if (replay.value || g.phase === 'done') {
    const used = replay.value ? new Set(completed.value.flatMap(t=>t.cards.filter(([j])=>j===i).map(([,c])=>c))) : null
    return (g.review?.[i] ?? []).filter(c => !used?.has(c))
  }
  return i === g.seat ? g.hand : i === g.dummy ? g.dummy_hand : []
}
const paused = computed(() => rules.value || busy.value || hold.value || dealing.value || !!replay.value)
const canPlay = (g: Board, i: number, c: string) => !paused.value && g.turn === i && g.legal_cards.includes(c)
const bidHint = computed(() => {
  const bid = selected.value
  if (bid === 'P') return '这轮不提高叫品。若叫牌还没结束，下轮仍可叫牌。'
  if (bid === 'X') return '加倍对方的定约，会增加双方得分或失分的幅度。'
  if (bid === 'XX') return '对方已加倍。再加倍会进一步提高风险和回报。'
  if (bid) return '若以 ' + label(bid) + ' 成为定约，' + team(mySeat.value) + '需赢 ' + (6 + Number(bid[0])) + ' 墩。'
  return '选一个亮起的叫品，再点确认。暂时拿不准可选“不叫”。'
})
const playHint = computed(() => {
  const g = b.value
  if (!g || g.phase !== 'play' || !g.human || paused.value) return ''
  const lead = g.current[0]?.[1][1]
  if (!lead) return g.tricks.length ? '上墩赢家领出，可任选一张。' : '你来首攻，可任选一张。出牌后明手亮牌。'
  const suit = suitLabel[lead]
  if (g.legal_cards[0][1] === lead) return '本墩领出' + suit + '，有' + suit + '就必须跟，其他花色已置灰。'
  return '这手没有' + suit + '，可垫任意牌' + (g.contract?.bid.endsWith('NT') ? '。本副无将。' : '，也可出将牌争墩。')
})
const status = computed(() => {
  const g = b.value
  if (!g) return ''
  if (replay.value) return step.value ? seats[g.tricks[step.value-1].cards[0][0]]+'家领出 · '+seats[g.tricks[step.value-1].winner]+'家赢墩' : '查看本副原始手牌'
  if (g.phase === 'done') return g.contract ? (g.won[g.contract.declarer!%2] >= g.contract.target! ? '定约完成' : '定约未完成') : '四家不叫，本副 0 分'
  if (rules.value) return '牌局已暂停，收起玩法后继续'
  if (dealing.value) return '正在发牌'
  if (hold.value) return seats[g.tricks.at(-1)!.winner]+'家赢得这一墩'
  if (g.human && g.phase === 'auction') return '轮到你叫牌'
  if (g.human) return g.turn === g.seat ? '轮到你出牌' : '你是庄家，请从明手选牌'
  if (g.turn === g.contract?.dummy) return seats[g.contract.declarer!]+'家庄家代明手出牌'
  return names[g.turn!]+(g.phase === 'auction' ? ' 正在叫牌…' : ' 正在出牌…')
})
function cancelTimer(){ if(timer) clearTimeout(timer); timer=undefined }
function schedule(){
  cancelTimer()
  const g = state.value
  if (disposed || !g || g.phase==='ready' || g.human || g.phase==='done' || paused.value || error.value || document.hidden) return
  timer=setTimeout(()=>void act('ai'), speed.value)
}
function apply(g: Snapshot){
  const previous = state.value
  state.value=g
  window.dispatchEvent(new CustomEvent('hub-hand', {detail:g.phase==='auction' || g.phase==='play'}))
  if (g.phase==='ready' || !previous || previous.phase==='ready' || g.number !== previous.number) {
    selected.value=''; difficulty.value=g.level; nextSeat.value=g.seat
    if (g.phase==='ready') return
    if (!g.auction.length) {
      dealing.value=true
      clearTimeout(deal)
      deal=setTimeout(()=>{dealing.value=false;schedule()}, 650)
    }
  } else if (g.phase==='play' && g.tricks.length > previous.tricks.length) {
    hold.value=true
    clearTimeout(pause)
    pause=setTimeout(()=>{hold.value=false;schedule()}, 650)
  }
  if (!g.legal_calls.includes(selected.value)) selected.value=''
  void nextTick(()=>{ if(auctionLog.value) auctionLog.value.scrollTop=auctionLog.value.scrollHeight })
}
async function request(path: string, method='GET', payload?:object): Promise<Snapshot>{
  const response=await api('/api/bridge/'+path, {
    method, cache:'no-store', signal:requests.signal,
    ...(payload ? { headers:{'Content-Type':'application/json'},body:JSON.stringify(payload) } : {})
  })
  let data
  try { data=await response.json() } catch { throw new Error('桥牌服务未启动或版本未更新') }
  if (response.status === 409) return request('state')
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : '无法完成操作')
  return data as Snapshot
}
async function transact(fn:()=>Promise<void>){
  if (busy.value || disposed) return
  busy.value=true; error.value=''; cancelTimer()
  try { await fn() } catch(e) { if (!disposed) error.value=e instanceof Error ? e.message : '无法连接本机服务' }
  finally { busy.value=false; schedule() }
}
async function load(){ await transact(async()=>apply(await request('state'))) }
async function act(op: 'bid'|'play'|'ai', value=''){
  const g = state.value
  if (!g || g.phase==='ready' || paused.value || (op==='ai' && document.hidden)) return
  await transact(async()=>apply(await request(op,'POST',{rev:g.rev,value})))
}
async function startBoard(){
  const g = state.value
  if (!g || paused.value || (g.phase!=='ready' && g.phase!=='done')) return
  await transact(async()=>{
    apply(await request('next','POST',{rev:g.rev,value:difficulty.value,seat:nextSeat.value}))
    await nextTick()
    arena.value?.scrollIntoView({block:'nearest'})
  })
}
async function review(n: number){
  await transact(async()=>{
    const past = await request('history/'+n)
    if (past.phase!=='done') throw new Error('只能复盘已完成的牌副')
    replay.value=past
    step.value=0
    await nextTick()
    arena.value?.scrollIntoView({block:'start'})
  })
}
function back(){replay.value=undefined;step.value=0;schedule()}
watch([speed,rules],schedule)
onMounted(()=>{requests=new AbortController();document.addEventListener('visibilitychange',schedule);void load()})
onUnmounted(()=>{disposed=true; requests?.abort();cancelTimer();clearTimeout(pause);clearTimeout(deal);document.removeEventListener('visibilitychange',schedule)})
</script>
<template>
  <section class="bridge" :data-rev="state?.rev">
    <div class="bridge-top">
      <div><RouterLink class="bridge-back" to="/apps">‹ 应用中心</RouterLink>
        <h1>合约桥牌<span>♠</span></h1>
        <p v-if="state">{{replay?'当时你坐':'你坐'}}{{seats[mySeat]}}家，与{{seats[teammate]}}家{{names[teammate]}}搭档。</p></div>
      <div class="bridge-controls">
        <label>AI 节奏 <select v-model.number="speed"><option :value="1500">1.5 秒</option><option :value="650">快速</option></select></label>
        <button type="button" @click="rules=!rules" :aria-expanded="rules" aria-controls="bridge-rules">{{rules?'收起玩法':'新手玩法'}}</button>
      </div>
    </div>
    <div v-show="rules" id="bridge-rules" class="bridge-notice">
      <strong>第一次打桥牌</strong> · 南北一队，东西一队。对家是电脑搭档，另外两家是电脑对手。打开玩法时本页暂停推进。
      <ol>
        <li><b>发牌前选座。</b> 每人 13 张。发牌后座位固定，结算后可以换座或沿用原位。牌桌始终上北下南，手牌显示在桌下。<template v-if="state">你坐{{seats[mySeat]}}家，和{{seats[teammate]}}家{{names[teammate]}}组成{{team(mySeat)}}方。</template></li>
        <li><b>叫牌定目标。</b> 发牌人先叫，按顺时针轮流叫牌。1 到 7 阶加上 6 就是要赢的墩数。比如 2♥ 要赢 8 墩，红桃是将牌。3NT 要赢 9 墩，没有将牌。</li>
        <li><b>轮到你时选亮起的按钮。</b> 叫品要更高，同阶按 ♣ 梅花、♦ 方块、♥ 红桃、♠ 黑桃、NT 无将递增。也可以不叫。对方叫后可以加倍，被加倍一方可再加倍。新的更高叫品取消加倍。</li>
        <li><b>谁来打？</b> 有叫品后连续三家不叫就定约。定约方最早叫过该花色或无将的人是庄家。庄家左手对手首攻后，庄家搭档亮牌成为明手。你坐庄就操作自己和明手两手牌。你是明手时由搭档代出，旁观即可。你防守时只出自己的牌。开头四家都不叫计 0 分，可发下一副。</li>
        <li><b>四张牌算一墩。</b> 有领出花色必须跟，没有才可垫别的花色或用将牌将吃。将牌最大者赢，没有将牌时领出花色最大者赢，A 最大、2 最小。赢家领出下一墩。</li>
        <li><b>打满 13 墩看得分。</b> 庄家方达到目标就得分，否则防守方得分。有局时成局奖金和宕墩罚分更高。牌分按南北方记录，正分表示南北赢，负分表示东西赢。“我方”按你在那一副坐的方位计算。</li>
      </ol>
      <p>电脑用简化自然叫牌。A、K、Q、J 各算 4、3、2、1 点。约 12 点可开叫一阶，红桃或黑桃通常至少五张。均型牌 15–17 点可开叫 1NT。</p>
      <button type="button" @click="rules=false">收起并继续</button>
    </div>
    <div v-if="error" class="bridge-notice" role="alert">{{error}} <button @click="load">重新同步</button></div>
    <p v-if="!state && !error" class="bridge-notice">正在打开桥牌房…</p>
    <template v-if="state">
      <div v-if="b" class="bridge-meta">
        <span><small>牌副</small><b>{{String(b.number).padStart(2,'0')}}</b></span>
        <span><small>发牌</small><b>{{seats[b.dealer]}}家</b></span>
        <span><small>局况</small><b>{{({'-':'双方无局',NS:'南北有局',EW:'东西有局',B:'双方有局'})[b.vul]}}</b></span>
        <span><small>{{replay?'复盘':b.phase==='auction'?'叫牌':b.phase==='play'?'打牌中':'已完成'}}</small><b>{{b.phase==='auction' ? b.auction.length+' 叫' : b.contract ? completed.length+' / 13 墩' : '四家不叫'}}</b></span>
      </div>
      <div class="bridge-layout" :class="{ 'bridge-lobby':!b, 'bridge-finished':b?.phase==='done' && !replay }">
        <div class="bridge-arena" ref="arena">
          <div v-if="b" class="bridge-board">
            <div class="bridge-team"><span>南北<small v-if="b.seat%2===0">我方</small></span><b>{{won[0]}}</b></div>
            <div class="bridge-contract">
              <b>{{ b.contract ? contractLabel(b.contract,b.multiplier) : b.phase==='auction'?'待开叫':'全员不叫' }}</b>
              <small v-if="b.contract?.target">定约 · {{seats[b.contract.declarer!]}}庄 · {{seats[b.contract.dummy!]}}明手 · 目标 {{b.contract.target}} 墩</small>
              <small v-else>{{b.phase==='auction'?'当前叫品':'本副结束'}}</small>
            </div>
            <div class="bridge-team east-west"><span>东西<small v-if="b.seat%2===1">我方</small></span><b>{{won[1]}}</b></div>
          </div>
          <div v-if="b" class="bridge-track" aria-hidden="true">
            <i v-for="n in 13" :key="n" :class="completed[n-1] ? (completed[n-1].winner%2 ? 'ew' : 'ns') : ''"></i>
          </div>
          <div class="bridge-felt" :class="{ dealing }" :key="b?.number">
            <div class="bridge-felt-border"></div>
            <div v-for="(n,i) of names" :key="n" class="bridge-seat" :data-seat="i"
              :class="[seatPos[i],{mine:i===mySeat, partner:i===teammate, active:!paused&&b?.turn===i}]">
              <div class="bridge-seat-badge"><span class="bridge-avatar" :class="{warm:i%2}">{{seats[i]}}</span>
                <span><b>{{i===mySeat?'你':i===teammate?'搭档':'对手'}}<span v-if="i!==mySeat" class="bridge-name"> · {{n}}</span></b>
                <small>{{role(i,b)}}</small></span></div>
              <span v-if="b && i!==b.seat && !replay && b.phase!=='done' && i!==b.dummy" class="bridge-backcards" aria-hidden="true"><i></i><i></i><i></i><small>{{b.counts[i]}}</small></span>
            </div>
            <div v-if="!b" class="bridge-emblem"><span>♣ ♦ ♥ ♠</span><small>第一副 · 北家先叫</small></div>
            <div v-else-if="showTrick.length" class="bridge-trick" :class="{reviewing:replay}" aria-label="桌面出牌">
              <div v-for="[i,c] in showTrick" :aria-label="seats[i]+'家'+cardName(c)"
                 :key="b.number+'-'+(replay ? step : b.tricks.length+Number(b.current.length>0))+'-'+i+'-'+c" class="bridge-card bridge-played"
                :class="[seatPos[i],{red:red(c),winner:showTrick.length===4 && completed.at(-1)?.winner===i}]">
                <b>{{c[0]==='T'?'10':c[0]}}</b><span>{{symbol[c[1]]}}</span>
              </div>
            </div>
            <div v-else class="bridge-emblem"><span>♣ ♦ ♥ ♠</span><small>{{b.phase==='auction'?'叫牌阶段':replay?'复盘起点':b.phase==='done'?'本副结束':'第 '+(completed.length+1)+' 墩'}}</small></div>
          </div>
          <template v-if="b">
          <div class="bridge-status" aria-live="polite">
            <b v-if="!paused && b.turn!==null && b.phase!=='done'">{{seats[b.turn]}}家行动</b>{{status}}
          </div>
          <p v-if="playHint" class="bridge-hint">{{playHint}}</p>
          <template v-if="replay">
            <div v-if="b.tricks.length" class="bridge-jump" aria-label="按墩回看">
              <button :aria-pressed="step===0" @click="step=0">起点</button>
              <button v-for="(t,i) in b.tricks" :key="i" :aria-pressed="step===i+1"
                :aria-label="'第 '+(i+1)+' 墩，'+seats[t.winner]+'家赢墩'" @click="step=i+1">
                {{i+1}}<small :class="t.winner%2?'ew':'ns'">{{seats[t.winner]}}</small>
              </button>
            </div>
            <div class="bridge-replay-controls">
              <button :disabled="step===0" @click="step--">上一墩</button>
              <button @click="back">返回牌桌</button>
              <button :disabled="step>=b.tricks.length" @click="step++">下一墩</button>
            </div>
          </template>
          <div class="bridge-hands" v-if="!replay && b.phase!=='done'">
            <section v-for="i in visibleSeats" :key="i" class="bridge-hand" :data-seat="i">
              <h3>{{i===b.seat?'你的手牌 · ':''}}{{seats[i]}}家{{i===b.dummy?'明手':''}} <small v-if="!paused && b.turn===i && b.human && b.phase==='play'">选择一张可出的牌</small></h3>
              <div class="bridge-cardrow">
                <div v-for="group in groups(displayHand(b,i))" :key="group.s" class="bridge-group">
                  <button v-for="(c,index) in group.cards" :key="c" class="bridge-card" :class="{red:red(c),unavailable:b.human&&b.phase==='play'&&!canPlay(b,i,c),flip:dealing}"
                    :style="{'--order':index}" :aria-label="cardName(c)" :disabled="!canPlay(b,i,c)" @click="act('play',c)">
                    <b>{{c[0]==='T'?'10':c[0]}}</b><span>{{symbol[c[1]]}}</span>
                  </button>
                </div>
              </div>
            </section>
          </div>
          <div v-else class="bridge-hands bridge-review">
            <section v-for="i in [0,1,2,3]" :key="i" class="bridge-hand">
              <h3>{{seats[i]}}家 · {{i===b.seat?'你':names[i]}} <small>{{role(i,b)}}</small></h3>
              <div class="bridge-cardrow"><div v-for="group in groups(displayHand(b,i))" :key="group.s" class="bridge-group">
                <span v-for="c in group.cards" :key="c" class="bridge-card" :class="{red:red(c)}"><b>{{c[0]==='T'?'10':c[0]}}</b><span>{{symbol[c[1]]}}</span></span>
              </div></div>
            </section>
          </div>
          </template>
        </div>
        <aside class="bridge-side">
          <section class="bridge-panel" v-if="b?.phase==='done'">
            <div class="bridge-score"><small>{{replay?'最终 · ':''}}南北方牌分</small><strong>{{signed(b.score_ns??0)}}</strong></div>
            <p class="bridge-result">你坐{{seats[b.seat]}}家 · 我方（{{team(b.seat)}}）<b>{{myScore(b)}} 分</b></p>
            <p class="bridge-side-note">南北方牌分为正表示南北赢，为负表示东西赢。「我方」为正就是你方赢分。<template v-if="b.contract?.target">{{seats[b.contract.declarer!]}}家坐庄，目标 {{b.contract.target}} 墩，实得 {{b.won[b.contract.declarer!%2]}} 墩。</template></p>
          </section>
          <section class="bridge-panel bridge-setup" v-if="!replay && (!b || b.phase==='done')">
            <fieldset class="bridge-seat-picker" :disabled="paused">
              <legend>{{b?'下一副坐哪里？':'选择你的座位'}}</legend>
              <div>
                <label v-for="(s,i) in seats" :key="i" :class="{chosen:nextSeat===i}">
                  <input type="radio" name="bridge-seat" v-model="nextSeat" :value="i" :aria-label="s+'家 '+'NESW'[i]">
                  <b>{{s}}</b><small>{{'NESW'[i]}}</small>
                </label>
              </div>
            </fieldset>
            <p class="bridge-choice" aria-live="polite">{{b?'下副':'本副'}}坐{{seats[nextSeat]}}家 · {{team(nextSeat)}}方 · 搭档{{seats[partner(nextSeat)]}}家{{names[partner(nextSeat)]}}</p>
            <label class="bridge-next">{{b?'下副':'首副'}}难度 <select v-model="difficulty" :disabled="paused"><option value="club">俱乐部</option><option value="casual">休闲</option></select></label>
            <button class="bridge-primary" :disabled="paused" @click="startBoard">{{b?'发下一副':'发第一副'}}</button>
            <p class="bridge-side-note" v-if="difficulty==='club'"><strong>B1 · 防守出牌模型</strong><br>5,800 副同定约模拟，比原策略每副多得 0.069 防守墩、9.71 复式分。叫牌与庄家沿用原规则。</p>
            <p class="bridge-side-note" v-else>休闲档使用原规则，叫牌和出牌均不启用学习模型。</p>
            <p class="bridge-side-note" v-if="!b">对家是电脑搭档，另两家是对手。发牌人先叫，按北 → 东 → 南 → 西顺时针轮转。结算后可换座。</p>
          </section>
          <section class="bridge-panel bridge-auction" v-if="b">
            <div class="bridge-panel-title"><h2>叫牌记录</h2><span>AUCTION</span></div>
            <div class="bridge-order" aria-label="顺时针叫牌顺序">
              顺时针 <span v-for="i in order" :key="i" :class="{active:b.phase==='auction' && i===b.turn}">{{seats[i]}}{{i===b.seat?'（你）':''}}</span>
            </div>
            <div class="bridge-log" ref="auctionLog" aria-label="叫牌记录">
              <span v-if="!b.auction.length">尚未叫牌</span>
              <span v-for="([i,x],idx) of b.auction" :key="idx" :class="{red:red(x)}"><small>{{seats[i]}}</small>{{label(x)}}</span>
            </div>
            <template v-if="b.phase==='auction'">
              <p class="bridge-side-note" v-if="b.human && !rules">{{bidHint}}</p>
              <p class="bridge-side-note" v-else>均型 15–17 点开叫 1NT。无人干扰时，搭档 8–9 点邀叫 2NT，开叫人 17 点上 3NT。</p>
              <div class="bridge-bidding" aria-label="叫牌盒">
                <button v-for="x in ['P','X','XX']" :key="x" :disabled="paused||!b.legal_calls.includes(x)"
                  :class="{chosen:selected===x}" @click="selected=x">{{label(x)}}</button>
              </div>
              <div class="bridge-bidgrid" aria-label="选择定约">
                <template v-for="n in 7" :key="n"><button v-for="s in strains" :key="s" :class="{chosen:selected===n+s,red:red(s)}"
                  :aria-label="n+suitLabel[s]" :disabled="paused||!b.legal_calls.includes(n+s)" @click="selected=n+s">{{n}}{{symbol[s]}}</button></template>
              </div>
              <button class="bridge-primary" :disabled="paused||!selected||!b.legal_calls.includes(selected)" @click="act('bid',selected)">确认叫牌{{selected?'：'+label(selected):''}}</button>
            </template>
            <p v-else-if="b.phase==='play' && b.contract?.target" class="bridge-side-note">
              <template v-if="b.contract.declarer===b.seat">你是庄家，负责{{seats[b.seat]}}、{{seats[teammate]}}两手。{{team(b.seat)}}共需赢 {{b.contract.target}} 墩。</template>
              <template v-else-if="b.contract.dummy===b.seat">你是明手，由{{seats[teammate]}}家庄家代出。{{team(b.seat)}}共需赢 {{b.contract.target}} 墩，你可以旁观。</template>
              <template v-else>你和{{seats[teammate]}}家防守。{{team(b.seat)}}赢下 {{14-b.contract.target}} 墩就能阻止{{team(b.contract.declarer!)}}完成定约。</template>
              {{b.contract.bid.endsWith('NT')?'本副无将。':suitLabel[b.contract.bid.slice(1)]+'是将牌。'}}
            </p>
          </section>
          <section class="bridge-panel bridge-archive" v-if="!replay && b?.history.length">
            <div class="bridge-panel-title"><h2>已打牌副</h2><span>REVIEW</span></div>
            <button class="bridge-history" v-for="h in b.history" :key="h.number" :disabled="busy" @click="review(h.number)">
              <span>第 {{h.number}} 副 · {{contractLabel(h.contract,h.multiplier)}}<small>你坐{{seats[h.seat]}}家 · {{team(h.seat)}}方</small></span>
              <b>我方 {{myScore(h)}} ›<small>南北 {{signed(h.score_ns??0)}}</small></b>
            </button>
          </section>
        </aside>
      </div>
    </template>
    <p class="bridge-footer">离线单机 · 自动保存 · 返回应用中心暂停 AI，回来继续</p>
  </section>
</template>
