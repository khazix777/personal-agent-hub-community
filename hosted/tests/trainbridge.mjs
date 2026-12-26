import frozen from '../../backend/app/modules/bridge/strategy.json' with { type: 'json' }
import assert from 'node:assert/strict'
import {
  deal,
  controller,
  observe,
  calls,
  cards,
  call,
  play,
  chooseBid,
  chooseCard,
} from '../src/bridge.mjs'
import { alternative, adjustBridge } from '../src/contract.mjs'
import { add, empty, fit, mixer, report, rng, stats, round } from './training.mjs'
const start = { time: Date.now(), cpu: process.cpuUsage() }
const seeds = { train: 413527, validation: 617933, test: 888419 }
const roles = ['bid', 'declare', 'defend']
const model = {
  version: 'B1',
  enabled: { bid: true, declare: true, defend: true },
  seeds,
  boards: 6000,
  weights: {},
}
const samples = {}
function next(g) {
  const auction = g.phase === 'auction',
    v = observe(g, controller(g))
  const legal = auction ? calls(g) : cards(g)
  const base = auction ? chooseBid(v, legal) : chooseCard(v, legal)
  return { v, legal, base, apply: auction ? call : play }
}
function finish(g, side = -1, policy) {
  while (g.phase !== 'done') {
    const { v, legal, base, apply } = next(g)
    const move = g.turn % 2 === side ? adjustBridge(v, legal, base, policy) : base
    apply(g, move)
  }
  return g
}
function fitBoard(g) {
  const forks = []
  const counts = { bid: 0, declare: 0, defend: 0 }
  while (g.phase !== 'done') {
    const { v, legal, base, apply } = next(g),
      alt = alternative(v, legal, base)
    if (alt && counts[alt[0]] < 3) {
      const [role, key, choice] = alt
      const branch = structuredClone(g)
      apply(branch, choice)
      forks.push([role, key, g.turn % 2, finish(branch)])
      counts[role]++
    }
    apply(g, base)
  }
  for (const [role, key, side, other] of forks) {
    const score = (other.score_ns - g.score_ns) * (side ? -1 : 1)
    const reward = role === 'bid' ? score / 500 : (other.won[side] - g.won[side]) / 3
    add((samples[key] ??= empty()), Math.max(-2, Math.min(2, reward)))
  }
}
const research = process.argv[2]?.match(/^--research=(bid|declare|defend)$/)?.[1]
if (process.argv[2] && !research) throw Error('expected --research=bid|declare|defend')
if (!research) {
  const random = rng(seeds.train)
  for (let j = 0; j < model.boards; j++) fitBoard(deal(j + 1, 'club', j % 4, mixer(random)))
  model.weights = fit(samples, 40)
  console.error(
    'training pairs',
    Object.values(samples).reduce((s, x) => s + x.n, 0),
  )
}
function table() {
  return { raw: 0, contracts: 0, made: 0, tricks: 0, declarer: 0 }
}
function collect(t, g, side) {
  t.raw += g.score_ns * (side ? -1 : 1)
  if (!g.contract) return
  t.contracts++
  t.tricks += g.won[side]
  const d = g.contract.declarer % 2
  t.made += +(g.won[d] >= g.contract.target)
  t.declarer += +(side === d)
}
function summarize(t, n) {
  return {
    tables: n,
    score: round(t.raw / n),
    contracts: t.contracts,
    made: round(t.made / t.contracts),
    tricks: round(t.tricks / t.contracts),
    declared: t.declarer,
  }
}
function evaluate(seed, n, selected = roles) {
  const random = rng(seed)
  const results = Object.fromEntries(
    selected.map((role) => [
      role,
      {
        diff: empty(),
        base: table(),
        candidate: table(),
        tricks: empty(),
        policy: { ...model, enabled: { [role]: true } },
      },
    ]),
  )
  for (let j = 0; j < n; j++) {
    const board = deal(j + 1, 'club', j % 4, mixer(random))
    const base = finish(structuredClone(board))
    for (const role of selected) {
      if (role !== 'bid' && !base.contract) continue
      const r = results[role]
      const sides =
        role === 'bid' ? [0, 1] : [(base.contract.declarer % 2) ^ (role === 'defend' ? 1 : 0)]
      let delta = 0
      for (const side of sides) {
        const other = finish(structuredClone(board), side, r.policy)
        if (role !== 'bid') assert.deepEqual(other.contract, base.contract)
        collect(r.base, base, side)
        collect(r.candidate, other, side)
        delta += (other.score_ns - base.score_ns) * (side ? -1 : 1)
        if (role !== 'bid') add(r.tricks, other.won[side] - base.won[side])
      }
      add(r.diff, delta / sides.length)
    }
  }
  return Object.fromEntries(
    selected.map((role) => {
      const r = results[role],
        count = r.diff.n * (role === 'bid' ? 2 : 1)
      return [
        role,
        {
          delta: stats(r.diff, 2.576),
          base: summarize(r.base, count),
          candidate: summarize(r.candidate, count),
          ...(role === 'bid' ? {} : { trickDelta: stats(r.tricks, 2.576) }),
        },
      ]
    }),
  )
}
if (research) {
  assert.equal(frozen.version, model.version)
  model.weights = frozen.weights
  console.log(JSON.stringify(evaluate(385302, 1000, [research])))
} else {
  const validation = evaluate(seeds.validation, 1500)
  const test = evaluate(seeds.test, 6000)
  for (const role of roles)
    model.enabled[role] =
      validation[role].delta.mean > 0 &&
      test[role].delta.lo > 0 &&
      (role === 'bid' || test[role].trickDelta.mean > 0)
  console.log(JSON.stringify(model, null, 2))
  console.error(JSON.stringify({ validation, test }))
}
report(start)
