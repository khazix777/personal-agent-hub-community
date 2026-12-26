// Run from the repository root. stdout = reproducible model, diagnostics go to stderr.
import assert from 'node:assert/strict'
import frozen from '../../backend/app/modules/poker/strategy.json' with { type: 'json' }
import { deal, act, actWithoutGift, observe } from '../src/poker.mjs'
import { decide, handRoll } from '../src/opponents.mjs'
import { proposal, select } from '../src/policy.mjs'
import { add, empty, fit, mixer, report, rng, round, stats } from './training.mjs'
const start = { time: Date.now(), cpu: process.cpuUsage() }
const seeds = { train: 724113, validation: 20261227, test: 20261228 }
const model = { version: 'P1.1', enabled: true, seeds, weights: {} }
const samples = {}
const styles = ['', 'loose', 'steady', 'tight', 'bold']
function setup(random, index, testing) {
  const n = 5 + (index % 4),
    turn = Math.floor(index / 4),
    seat = turn % n
  const stacks = Array(n).fill(500)
  const prev = { button: Math.floor(random() * n), number: 1 + index, seats: [] }
  const hand = deal(stacks, prev, [], mixer(random))
  const style = 1 + (Math.floor(turn / n) % 4)
  const profiles = hand.seats.map((s, i) => {
    s.mood = Math.floor(random() * 5) - 2
    return i === seat ? style : 1 + Math.floor(random() * 4)
  })
  const memory = stacks.map(() => random() * 0.06 - 0.03)
  // Distinct opposition mixtures. Test also includes peers using the frozen fitted table.
  const field = ['standard', 'sticky', 'pressure', ...(testing ? ['peers'] : [])][
    Math.floor(random() * (testing ? 4 : 3))
  ]
  return { hand, seat, profiles, style, field, memory }
}
function move(h, i, d, memory, bonus = true) {
  const action = bonus ? act : actWithoutGift
  action(h, i, ...d)
  h.seats.forEach((s, j) => {
    if (i !== j && !s.folded)
      memory[j] = memory[j] * 0.88 + (d[0] === 'raise' ? 0.06 : -0.03) * 0.12
  })
}
function opponent(v, i, mem, field) {
  if (field === 'peers' && i % 2) return select(v, i, mem, model)
  const d = decide(v, i, mem)
  if (
    field === 'sticky' &&
    d[0] === 'fold' &&
    v.actions.call <= Math.min(50, v.pot * 0.45) &&
    handRoll(v, i) < 0.45
  )
    return ['call']
  if (
    field === 'pressure' &&
    d[0] === 'check' &&
    v.board.length &&
    v.actions.raise &&
    handRoll(v, i) < 0.27
  )
    return [
      'raise',
      Math.min(v.actions.raise.max, Math.max(v.actions.raise.min, Math.floor(v.pot * 0.5))),
    ]
  return d
}
function run(x, h, memory, target, training = false, bonus = true) {
  const buyins = h.seats.map((s) => s.stack + s.paid)
  const forks = [],
    joined = new Set()
  let raises = 0,
    decisions = 0,
    low = true,
    bet = 0,
    opens = 0,
    flop = 0
  while (!h.done) {
    const i = h.actor,
      v = observe(h, i)
    Object.assign(v.seats[i], { profile: x.profiles[i], mood: h.seats[i].mood })
    const d =
      i === target
        ? select(v, i, memory[i], model)
        : opponent(v, i, memory[i], i === x.seat ? 'standard' : x.field)
    if (training && forks.length < 4) {
      const alt = proposal(v, i, d)
      if (alt && d[0] === decide(v, i, memory[i])[0]) {
        const branch = structuredClone(h),
          mem = [...memory]
        move(branch, i, alt[1], mem)
        if (!branch.done) run(x, branch, mem, -1)
        forks.push([i, alt[0], branch.seats[i].stack, v.pot])
      }
    }
    if (!h.street) {
      if (['call', 'raise'].includes(d[0])) joined.add(i)
      if (d[0] === 'raise' && (++opens > 1 || d[1] > 40)) low = false
    }
    if (i === x.seat) {
      decisions++
      if (d[0] === 'raise') {
        raises++
        bet += d[1] - v.seats[i].street
      }
    }
    move(h, i, d, memory, bonus)
    if (!flop && h.board.length) flop = h.seats.filter((s) => !s.folded).length
  }
  assert.equal(
    h.seats.reduce((s, p) => s + p.stack, 0),
    buyins.reduce((a, b) => a + b, 0),
  )
  for (const [i, key, stack, pot] of forks)
    add((samples[key] ??= empty()), Math.max(-2, Math.min(2, (stack - h.seats[i].stack) / pot)))
  const potNet =
    h.pots.reduce((total, p) => total + (p.awards[x.seat] ?? 0), 0) - h.seats[x.seat].paid
  const giftNet =
    h.gift?.winner === x.seat
      ? h.gift.total
      : -(h.gift?.payments.find((p) => p.seat === x.seat)?.amount ?? 0)
  const profit = h.seats[x.seat].stack - buyins[x.seat]
  assert.equal(potNet + giftNet, profit)
  assert(bonus || !h.gift)
  return {
    profit,
    potNet,
    giftNet,
    gifts: +!!h.gift,
    vpip: +joined.has(x.seat),
    raises,
    decisions,
    bet,
    low,
    flop: flop >= 3,
    multi: joined.size >= 3,
  }
}
function evaluate(seed, n, test, bonus = true) {
  const random = rng(seed),
    groups = {}
  function summary() {
    return {
      potNet: 0,
      giftNet: 0,
      gifts: 0,
      profit: 0,
      vpip: 0,
      raises: 0,
      decisions: 0,
      bet: 0,
      light: 0,
      flop: 0,
      multi: 0,
    }
  }
  for (let j = 0; j < n; j++) {
    const x = setup(random, j, test)
    const a = run(x, structuredClone(x.hand), [...x.memory], -1, false, bonus),
      b = run(x, x.hand, x.memory, x.seat, false, bonus)
    for (const key of [
      'all',
      'seats' + x.hand.seats.length,
      styles[x.style],
      x.field,
      ...(x.field === 'standard' ? [] : ['mixed']),
    ]) {
      const g = (groups[key] ??= {
        base: summary(),
        candidate: summary(),
        diff: empty(),
        pot: empty(),
        gift: empty(),
      })
      // Big blind 10. Net chips per deal * 100 / 10 = BB/100.
      add(g.pot, (b.potNet - a.potNet) * 10)
      add(g.gift, (b.giftNet - a.giftNet) * 10)
      add(g.diff, (b.profit - a.profit) * 10)
      for (const [s, r] of [
        [a, g.base],
        [b, g.candidate],
      ]) {
        for (const m of [
          'potNet',
          'giftNet',
          'gifts',
          'profit',
          'vpip',
          'raises',
          'bet',
          'decisions',
        ])
          r[m] += s[m]
        if (s.low) {
          r.light++
          r.flop += +s.flop
          r.multi += +s.multi
        }
      }
    }
  }
  return Object.fromEntries(
    Object.entries(groups).map(([k, g]) => {
      const rate = (r) => ({
        gifts: r.gifts,
        potBB100: round((r.potNet * 10) / g.diff.n),
        giftBB100: round((r.giftNet * 10) / g.diff.n),
        bb100: round((r.profit * 10) / g.diff.n),
        vpip: round(r.vpip / g.diff.n),
        raiseRate: round(r.raises / r.decisions),
        meanWager: round(r.bet / Math.max(r.raises, 1)),
        light: r.light,
        flop3: round(r.flop / Math.max(1, r.light)),
        threePlus: round(r.multi / Math.max(1, r.light)),
      })
      return [
        k,
        {
          delta: stats(g.diff),
          potDelta: stats(g.pot),
          giftDelta: stats(g.gift),
          base: rate(g.base),
          candidate: rate(g.candidate),
        },
      ]
    }),
  )
}
// Independent matched sessions; re-use the same deck stream after stacks diverge.
function sessions(bonus) {
  const rounds = 40,
    count = 400,
    random = rng(438034)
  const fields = ['standard', 'sticky', 'pressure', 'peers']
  const blank = () => ({ pot: 0, gift: 0, net: 0, gifts: 0 })
  const total = [blank(), blank()]
  const differences = { pot: empty(), gift: empty(), net: empty() }
  for (let k = 0; k < count; k++) {
    const n = 5 + (k % 4),
      seat = Math.floor(k / 4) % n
    const field = fields[Math.floor(random() * 4)],
      seed = Math.floor(random() * 0xffffffff)
    const profiles = Array.from({ length: n }, () => 1 + Math.floor(random() * 4))
    const button = Math.floor(random() * n)
    const scores = total.map((sum, arm) => {
      const result = blank(),
        stream = rng(seed),
        memory = profiles.map(() => 0)
      let prev = { button, number: 0, seats: [] }
      for (let round = 0; round < rounds; round++) {
        const stacks = profiles.map((_, i) => prev.seats[i]?.stack || 500)
        const hand = deal(stacks, prev, [], mixer(stream))
        for (let i = 0; i < n; i++) if (!prev.seats[i]?.stack) memory[i] = 0
        const r = run({ seat, profiles, field }, hand, memory, arm ? seat : -1, false, bonus)
        result.pot += r.potNet
        result.gift += r.giftNet
        result.net += r.profit
        result.gifts += r.gifts
        prev = hand
      }
      for (const m of Object.keys(sum)) sum[m] += result[m]
      return result
    })
    for (const m of Object.keys(differences))
      add(differences[m], ((scores[1][m] - scores[0][m]) * 10) / rounds)
  }
  const rate = (r) => ({
    gifts: r.gifts,
    potBB100: round((r.pot * 10) / count / rounds),
    giftBB100: round((r.gift * 10) / count / rounds),
    bb100: round((r.net * 10) / count / rounds),
  })
  return {
    seed: 438034,
    rounds,
    count,
    base: rate(total[0]),
    candidate: rate(total[1]),
    delta: stats(differences.net),
    potDelta: stats(differences.pot),
    giftDelta: stats(differences.gift),
  }
}
if (process.argv[2] === '--paired') {
  assert.equal(frozen.version, model.version)
  model.weights = frozen.weights
  // Fresh complete game paths from the same held-out deals, never a subtraction.
  const withGift = evaluate(seeds.test, 32000, true)
  const withoutGift = evaluate(seeds.test, 32000, true, false)
  console.log(
    JSON.stringify({ withGift, withoutGift, carry: sessions(true), carryOff: sessions(false) }),
  )
  report(start)
  process.exitCode = 0
} else {
  const random = rng(seeds.train)
  model.hands = 24000
  for (let j = 0; j < model.hands; j++) {
    const x = setup(random, j, false)
    run(x, x.hand, x.memory, -1, true)
  }
  model.weights = fit(samples, 50)
  console.error(
    'training pairs',
    Object.values(samples).reduce((s, x) => s + x.n, 0),
  )
  const validation = evaluate(seeds.validation, 6000, false)
  const test = evaluate(seeds.test, 32000, true)
  model.enabled =
    validation.all.delta.mean > 0 &&
    test.all.delta.lo > 0 &&
    test.mixed.delta.mean > 0 &&
    Math.abs(test.all.base.vpip - test.all.candidate.vpip) <= 0.01
  console.log(JSON.stringify(model, null, 2))
  console.error(JSON.stringify({ validation, test }))
  report(start)
}
