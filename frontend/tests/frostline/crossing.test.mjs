import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, settle } from '../../src/modules/frostline/profile.ts'
import { neutral, Run } from '../../src/modules/frostline/run.ts'
import { routes, Trail } from '../../src/modules/frostline/trail.ts'

const dt = 1 / 120
const step = (r, action = false) => r.step(dt, { ...neutral(), action })

function approach(kind, distance, speed, station) {
  const r = new Run(new Trail(0), false, [0, 0, 0])
  r.cursor = r.trail.features.findIndex(f => f.kind === kind && (station == null || f.s === station))
  r.s = r.next.s - distance
  r.x = r.trail.center(r.next.s) + r.next.offset
  r.yaw = 0
  r.speed = speed
  return r
}

function land(r) {
  for (let i = 0; i < 360 && r.air; i++) step(r)
  assert.equal(r.air, false)
  assert.equal(r.status, 'race')
}

for (const side of [-1, 1]) {
  for (const inside of [true, false]) {
    const label = (side < 0 ? 'left' : 'right') + ' post, ' + (inside ? 'inside' : 'outside')
    test('gate scoring samples the crossing plane: ' + label, () => {
      const r = approach('gate', .01, 24)
      const gate = r.next
      const centre = r.x
      r.x += side * (inside ? 3.86 : 3.94)
      r.yaw = side * (inside ? .75 : -.75)
      const { s, x } = r
      step(r)
      assert.ok(r.s > gate.s)
      const atGate = x + (r.x - x) * (gate.s - s) / (r.s - s)
      assert.equal(Math.abs(atGate - centre) <= gate.radius, inside)
      assert.equal(Math.abs(r.offset - gate.offset) <= gate.radius, !inside)
      assert.equal(r.gates, Number(inside))
      assert.equal(r.chain, Number(inside))
      assert.equal(r.score, inside ? 100 : 0)
    })
  }
}

test('a finish and a possible catch in one tick are resolved in crossing order', () => {
  function finish(speed, gap) {
    const r = new Run(new Trail(0), false, [0, 0, 0])
    r.s = r.trail.info.length - .01
    r.x = r.trail.center(r.s)
    r.cursor = r.trail.features.length
    r.yaw = 0
    r.time = 60
    r.speed = speed
    r.gap = gap
    step(r)
    return r
  }
  // At 10 m/s the avalanche closes a 1 mm lead before the final centimetre.
  assert.equal(finish(10, .001).status, 'caught')
  // At 24 m/s the lead is growing. The storm must stop at the skier's finish time.
  const winner = finish(24, .06)
  assert.equal(winner.status, 'finish')
  assert.ok(winner.gap > 0)
})

test('a rock strike on takeoff invalidates the trick without a second landing penalty', () => {
  const r = approach('rock', .01, 18)
  step(r, true)
  assert.equal(r.hits, 1)
  step(r, true)
  land(r)
  assert.equal(r.hits, 1)
  assert.equal(r.flips, 0)
  assert.equal(r.score, 0)
})

test('a flip press on the takeoff tick survives the automatic ramp launch', () => {
  const r = approach('jump', .25, 18)
  step(r)
  assert.ok(!r.air && r.lip > 1)
  step(r, true)
  assert.ok(r.air && r.height >= 1)
  land(r)
  assert.equal(r.hits, 0)
  assert.equal(r.flips, 1)
  assert.equal(r.score, 600)
})

test('flip hints are available on the opening hop and early in a ramp flight', () => {
  const hop = new Run(new Trail(0), false, [0, 0, 0])
  step(hop, true)
  assert.equal(hop.canFlip, true)
  const ramp = approach('jump', .05, 24, 458)
  step(ramp)
  for (let i = 0; i < 12; i++) step(ramp)
  assert.equal(ramp.canFlip, true)
})

for (const [station, wait] of [[60, 19], [458, 67]]) {
  test('no unsafe flip hint as the terrain rises after ' + station + ' m', () => {
    const r = station === 60 ? approach('rock', 87 - station, 24) : approach('jump', .05, 24, station)
    if (station === 60) r.x = r.trail.center(r.s)
    step(r, station === 60)
    for (let i = 0; i < wait; i++) step(r)
    // Both flights have only 88 ticks left, despite the flat-ground estimate.
    assert.ok(r.air && !r.rotating)
    assert.equal(r.canFlip, false)
  })
}

test('a collision cannot accelerate a skier braking at minimum speed', () => {
  const r = approach('rock', .01, 4)
  r.brake = 1
  r.step(dt, { ...neutral(), brake: true })
  assert.equal(r.hits, 1)
  assert.ok(r.speed <= 4)
})

for (const [id, route] of routes.entries()) {
  test(route.code + ' timed medal compares the same rounded milliseconds as the board', () => {
    const limit = route.par + 15
    let elapsed = 0
    for (let i = 0; i < limit * 120; i++) elapsed += dt
    for (const extra of [0, 1]) {
      const p = fresh()
      settle(p, id, false, { win: true, time: elapsed + extra / 1000, score: 1000, gates: 0, flips: 2 })
      assert.equal(p.times[id][0], limit * 1000 + extra)
      assert.equal(!!(p.medals[id] & 4), extra === 0)
    }
  })
}

test('a ramp accepts a last-moment press but never carries a stale tap into flight', () => {
  for (const [distance,expected] of [[1,1],[6,0]]) {
    const r = approach('jump', distance, 18)
    assert.ok(r.lip > 0)
    step(r, true)
    for (let t = 0; t < 80 && !r.air; t++) step(r)
    assert.ok(r.air)
    land(r)
    assert.equal(r.flips, expected)
    assert.equal(r.hits, 0)
  }
})

test('a small avalanche gap can be opening or closing during the same run', () => {
  const r = new Run(new Trail(0), true, [0, 0, 0])
  r.gap = 16
  r.speed = 27
  r.time = 4
  step(r)
  assert.ok(r.gap > 16 && r.closing < 0)
  const lead = r.gap
  r.yaw = .95
  step(r)
  assert.ok(r.gap < lead && r.closing > 0)
})

test('a rock on the landing tick cancels the trick before points or speed are banked', () => {
  const r = new Run(new Trail(0),true,[0,0,0])
  r.cursor = r.trail.features.findIndex(f=>f.kind==='rock')
  const rock = r.next
  r.s = rock.s-18.9
  r.x = r.trail.center(rock.s)+rock.offset
  r.yaw = 0
  r.speed = 18
  step(r,true)
  step(r,true)
  while (r.air && r.s<rock.s && r.status==='race') step(r)
  assert.ok(r.s>=rock.s && !r.air)
  assert.equal(r.hits,1)
  assert.equal(r.flips,0)
  assert.equal(r.score,0)
})
