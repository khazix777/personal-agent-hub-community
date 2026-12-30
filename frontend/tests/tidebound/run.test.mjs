import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../../src/modules/tidebound/run.ts'

const dt = 1 / 120
const lanes = [-1.62, 0, 1.62]
const danger = item => ['vault', 'duck', 'pillar'].includes(item.kind)
const object = (kind, at, x = 0) => ({ kind, at, x, taken: false })

function until(run, condition) {
  for (let i = 0; i < 2000; i++) {
    if (condition()) return
    if (run.over) break
    run.step(dt)
  }
  assert.fail('Expected simulation state before ' + JSON.stringify([run.seg.index, run.along, run.reason]))
}

test('tutorial, chase distance, eventual loss, frozen result and restart', () => {
  const run = new Run(1)
  assert.equal(run.seg.length, 85.6)
  assert.deepEqual(run.seg.items.filter(danger).map(g => [g.at,g.kind]), [
    [18,'vault'], [37.5,'duck'], [56,'pillar']
  ])
  until(run, () => run.stumble)
  assert.equal(run.gap, 2.6)
  assert.equal(run.over, false)
  until(run, () => run.over)
  assert.equal(run.coins, 10)
  assert.equal(run.reason, '撞上海门')
  assert.equal(run.gap, 0)
  const snapshot = JSON.stringify(run)
  run.input('left')
  run.step(dt)
  assert.equal(JSON.stringify(run), snapshot)
  assert.equal(new Run(1).coins, 0)
})

test('jump and slide windows judge posture, not a latched command', () => {
  const run = new Run(2)
  until(run, () => run.along >= 14.5)
  run.input('up')
  run.input('down')
  until(run, () => run.along >= 18)
  assert.ok(run.height > 1.4 && !run.slide)
  until(run, () => run.along >= 34)
  run.input('down')
  until(run, () => run.along >= 37.5)
  assert.ok(run.slide && !run.jump)
  run.input('left')
  until(run, () => run.along >= 56)
  assert.equal(run.gap, 6)
  assert.equal(run.combo, 3)
  assert.equal(run.perfects, 3)
  assert.ok(run.score > Math.floor(run.distance * 10) + run.coins * 5)
  const early = new Run(2)
  until(early, () => early.along >= 9)
  early.input('up')
  until(early, () => early.along >= 18)
  assert.ok(!early.jump && early.gap < 6)
})

test('one lateral intent per input, wrong direction can be corrected until locked', () => {
  const run = new Run(3)
  run.seg.items = []
  run.input('left')
  until(run, () => run.inTurn)
  assert.equal(run.x, -1.62)
  assert.ok((run.seg.length - run.along - 4.5) / run.speed >= 1.54)
  run.input('left')
  assert.equal(run.planned, 0)
  assert.equal(run.lane, -1)
  run.input('right')
  run.input('left')
  assert.equal(run.planned, 1)
  assert.equal(run.lane, 0)
  const old = run.seg
  until(run, () => run.turns > 0)
  assert.equal(run.previous, old)
  assert.equal(run.lastTurn, 1)
  assert.equal(run.inTurn, false)
  assert.equal(run.planned, 0)
  assert.ok(run.along < run.speed * dt)
  assert.ok(Math.abs(run.distance - old.length - run.along) < 1e-8)
})

test('4.5m is the final lock point for rescue, defeat, shield and top-speed dash', () => {
  const run = new Run(4)
  run.seg.items = []
  until(run, () => run.planned)
  assert.ok(run.seg.length - run.along <= 4.5 && run.rescued)
  assert.equal(run.gap, 2.6)
  until(run, () => run.turns > 0)
  run.seg.items = []
  until(run, () => run.over)
  assert.ok(run.seg.length - run.along > 4.3)
  assert.equal(run.reason, '错过转弯')
  for (const power of ['dash','shield']) {
    const fast = new Run(5)
    fast.seg.items = []
    fast.distance = 2000
    fast[power] = 12
    fast.input('right')
    until(fast, () => fast.planned)
    assert.equal(fast.x, 1.62)
    assert.equal(fast.rescued, false)
    assert.equal(fast.shield, 0)
    assert.equal(fast.speed, power === 'dash' ? 20.7 : 15)
    until(fast, () => fast.seg.length - fast.along <= .5)
    assert.equal(fast.x, 0)
  }
})

test('double pillars judged once, power duration upgrades, post-dash grace', () => {
  const run = new Run(6, [3, 3, 3])
  run.seg.items = [
    object('magnet', .01), object('shield', .01), object('coin', .01, -1.62),
    object('pillar', 1), object('pillar', 1, 1.62), object('dash', 2)
  ]
  run.step(dt)
  assert.equal(run.magnet, 11.5)
  assert.equal(run.shield, 19.5)
  assert.equal(run.coins, 1)
  until(run, () => run.along > 1)
  assert.equal(run.shield, 0)
  assert.equal(run.gap, 6)
  assert.equal(run.events.filter(v => v === 'boom').length, 1)
  until(run, () => run.dash > 0)
  assert.equal(run.dash, 6.2)
  const end = new Run(7)
  end.seg.items = [object('vault', 4), object('duck', 14)]
  end.dash = .1
  until(end, () => end.along >= 4)
  assert.equal(end.gap, 6)
  until(end, () => end.along >= 14)
  assert.equal(end.gap, 2.6)
})

function fork(side) {
  const run = new Run(168)
  for (let i = 0; i < 3; i++) {
    run.seg.items = []
    until(run, () => run.inTurn)
    run.input(run.seg.exit === 0 ? side : run.seg.exit === 1 ? 'right' : 'left')
    until(run, () => run.turns === i + 1)
  }
  return run
}

test('fork selects a real heading, changes downstream course and grants a distinct reward', () => {
  const a = fork('left'), b = fork('right')
  assert.equal(a.lastTurn, -1)
  assert.equal(b.lastTurn, 1)
  assert.equal(a.seg.exit, 1)
  assert.equal(b.seg.exit, -1)
  assert.equal(a.bonus, true)
  assert.equal(b.bonus, false)
  assert.notDeepEqual(a.seg.items.filter(danger), b.seg.items.filter(danger))
  assert.deepEqual(a.seg, fork('left').seg)
  until(b, () => b.along >= 10)
  assert.ok(b.shield > 0)
  a.seg.items = [object('coin', 1)]
  until(a, () => a.along >= 1)
  assert.equal(a.coins, 2)
})

// Independently reconstruct the set of legal lateral choices per gate at
// worst-case unassisted speed. Check both time bounds and rendering budgets.
function inspect(run) {
  const { seg } = run
  const speed = Math.min(15, 8 + .005 * (run.distance - run.along + seg.length))
  assert.ok([69.6, 77.6, 85.6, 93.6, 101.6].includes(seg.length))
  const counts = {}
  const gates = []
  for (const item of seg.items) {
    assert.ok(lanes.includes(item.x) && item.at > 0 && item.at < seg.length)
    counts[item.kind] = (counts[item.kind] || 0) + 1
    assert.ok(counts[item.kind] <= (item.kind === 'coin' ? 64 : 8))
    if (!danger(item)) continue
    if (gates.at(-1)?.at === item.at) {
      const prev = gates.at(-1)
      assert.ok(item.kind === 'pillar' && prev.kind === 'pillar')
      prev.free = prev.free.filter(x => x !== item.x)
      assert.ok(prev.free.length)
    } else {
      const delay = (item.at - (gates.at(-1)?.at ?? 0)) / speed
      assert.ok(delay >= (gates.length ? 1.25 : 1.48) - 1e-8)
      const free = item.kind === 'pillar' ? lanes.filter(x => x !== item.x) : lanes
      gates.push({ at: item.at, kind: item.kind, free })
    }
  }
  assert.ok(gates.length)
  const last = gates.at(-1)
  assert.ok((seg.length - last.at - 4.5) / speed >= (seg.index ? 1.35 : 1.55) + .55 - 1e-8)
  return gates
}

// This bot only uses public inputs. Two lane changes require two gestures
// separated by 0.15s. It neither edits the race nor assumes a power is held.
function traverse(seed, direction, metres, takePowers = false) {
  const run = new Run(seed, [3,3,3])
  let index = -1, gates, next, lastSwipe = -1, gateCount = 0, boosts = 0
  let axis = 0
  while (!run.over && run.distance < metres) {
    if (index !== run.seg.index) {
      index = run.seg.index
      if (index) axis += run.lastTurn
      if (!(index % 2)) assert.equal(axis, 0)
      gates = inspect(run)
      gateCount += gates.length
      next = 0
    }
    const gate = gates[next]
    const eta = gate ? (gate.at - run.along) / run.speed : Infinity
    if (run.inTurn && !run.planned) {
      run.input((run.seg.exit || direction) === -1 ? 'left' : 'right')
    } else if (gate && eta <= .8 && gate.kind === 'pillar') {
      const lane = lanes.indexOf(gate.free[0]) - 1
      if (run.lane !== lane && run.time - lastSwipe >= .15) {
        run.input(run.lane < lane ? 'right' : 'left')
        lastSwipe = run.time
      }
    } else if (gate && eta <= .425 && gate.kind !== 'pillar' && !run.jump && !run.slide) {
      run.input(gate.kind === 'duck' ? 'down' : 'up')
    } else if (takePowers && run.along < .2 && !run.lane) {
      const p = run.seg.items.find(x => x.kind === 'dash')
      if (p) run.input(p.x < 0 ? 'left' : 'right')
    }
    run.step(dt)
    if (gate && run.along >= gate.at) next++
    if (run.events.includes('power') && run.dash) boosts++
    if (run.events.includes('hurt') || run.events.includes('boom') || run.rescued) {
      assert.fail('forced hit in seed ' + seed + ', segment ' + index + ', at ' + run.along)
    }
    run.events.length = 0
  }
  assert.ok(!run.over && run.distance >= metres)
  assert.ok(run.speed >= 15 && run.perfects > 0 && run.score > metres * 10)
  return { score: run.score, coins: run.coins, turns: run.turns, gateCount, boosts }
}

test('multiple seeds × both fork strategies, full simulation at 120 Hz', context => {
  let turns = 0, gates = 0, boosts = 0
  for (const seed of [0, 1, -1, 2026, 87123, 191991, 2147483647, 4294967294]) {
    for (const dir of [-1, 1]) {
      const stats = traverse(seed, dir, 15_000, dir === 1)
      turns += stats.turns
      gates += stats.gateCount
      boosts += stats.boosts
    }
  }
  assert.ok(boosts > 0)
  context.diagnostic('240 km, ' + turns + ' turns, ' + gates + ' gate groups inspected, ' + boosts + ' dash pickups')
  assert.deepEqual(traverse(111, 1, 3000), traverse(111, 1, 3000))
})
