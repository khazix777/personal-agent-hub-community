import test from 'node:test'
import assert from 'node:assert/strict'
import {neutral, Run} from '../../src/modules/frostline/run.ts'
import {routes, Trail} from '../../src/modules/frostline/trail.ts'

const dt = 1 / 120
const skier = (id = 0, hard = false, gear = [0, 0, 0], play) => new Run(new Trail(id), hard, gear, play)

function advance(r, ticks, overrides = {}) {
  const input = {...neutral(), ...overrides}
  for (let i = 0; i < ticks; i++) r.step(dt, input)
}

// Same controls on every route: look ahead 450 ms and choose a digital direction
// at 10 Hz. No obstacle lookup, route-specific lines or changes to the simulation.
function controls(r) {
  const end = r.s + Math.max(6, r.speed * .45)
  const bearing = Math.atan((r.trail.center(end) - r.x) / (end - r.s))
  const rad = (bearing - .19 * r.yaw) / .62
  return {steer: Math.abs(rad) > .23 ? Math.sign(rad) : 0,
    tuck: true, brake: false, action: r.air && r.vz > 4.7 && !r.rotating}
}

function descend(r, fps = 60, driver = controls) {
  // Integer accumulator groups identical simulation ticks into different frames.
  let accumulator = 0, tick = 0, input
  for (let frame = 0; frame < fps * 180 && r.status === 'race'; frame++) {
    accumulator += 120
    while (accumulator >= fps && r.status === 'race') {
      if (tick++ % 12 === 0) input = driver(r)
      r.step(dt, input)
      input.action = false
      accumulator -= fps
    }
  }
  assert.notEqual(r.status, 'race', 'timed out')
  return r
}

function checkFrozen(r, sounds) {
  const snapshot = JSON.stringify([r, sounds])
  advance(r, 240, {steer: 1, action: true, tuck: true})
  assert.equal(JSON.stringify([r, sounds]), snapshot)
}

for (const [id, route] of routes.entries()) {
  for (const hard of [false, true]) {
    test(route.code + (hard ? ' hard' : ' standard') + ' can earn every medal with stock equipment', () => {
      const sounds = []
      const r = descend(skier(id, hard, [0, 0, 0], sound => sounds.push(sound)))
      assert.equal(r.status, 'finish')
      assert.equal(r.win, true)
      assert.equal(r.s, route.length)
      assert.ok(r.time <= route.par + 15)
      assert.ok(r.gates >= .65 * r.trail.gates && r.gates <= r.trail.gates)
      assert.ok(r.flips >= 2 && r.score > 0 && r.gap > 0)
      assert.equal(sounds.filter(s => s === 'win').length, 1)
      checkFrozen(r, sounds)
    })
  }
}

test('identical controls batched at 24, 60, 90 and 144 Hz yield the same 120 Hz run', () => {
  const reference = JSON.stringify(descend(skier(2, true), 120))
  for (const fps of [24, 60, 90, 144]) {
    assert.equal(JSON.stringify(descend(skier(2, true), fps)), reference)
  }
})

test('coasting or tucking alone cannot earn the gate medal required to progress', () => {
  for (const id of [0, 1]) for (const tuck of [false, true]) {
    const r = descend(skier(id), 60, () => ({...neutral(), tuck}))
    assert.ok(!r.win || r.gates < .65 * r.trail.gates)
  }
})

test('lean builds progressively, moves continuously and has inertia on reversal', () => {
  const left = skier(0, true), right = skier(0, true)
  advance(left, 1, {steer: -1})
  assert.ok(left.lean < 0 && left.lean > -.1)
  advance(left, 59, {steer: -1})
  advance(right, 60, {steer: 1})
  assert.ok(left.x < 0 && right.x > 0)
  assert.ok(left.yaw < -.4 && right.yaw > .4)
  advance(right, 1, {steer: -1})
  assert.ok(right.lean > 0 && right.yaw > 0)
  advance(right, 60, {steer: -1})
  assert.ok(right.lean < 0 && right.yaw < 0)
})

test('ice costs turning grip, upgraded edges recover part of it', () => {
  function turn(station, edges) {
    const r = skier(1, true, [edges, 0, 0])
    r.s = station
    r.x = r.trail.center(station)
    r.yaw = 0
    r.cursor = r.trail.features.findIndex(f => f.s > station)
    advance(r, 30, {steer: 1})
    assert.equal(r.hits, 0)
    return r
  }
  const ice = turn(0, 0), edges = turn(0, 3), snow = turn(120, 0)
  assert.equal(ice.trail.icy(ice.s), true)
  assert.equal(snow.trail.icy(snow.s), false)
  assert.ok(ice.yaw < edges.yaw && edges.yaw < snow.yaw)
})

test('brake overrides tuck, while wax and tuck increase downhill speed', () => {
  const coast = skier(), tuck = skier(), brake = skier(), wax = skier(0, false, [0, 3, 0])
  advance(coast, 120)
  advance(tuck, 120, {tuck: true})
  advance(brake, 120, {tuck: true, brake: true})
  advance(wax, 120, {tuck: true})
  assert.ok(brake.tuck === 0 && brake.brake > .9)
  assert.ok(brake.speed < coast.speed && coast.speed < tuck.speed && tuck.speed < wax.speed)
  assert.ok(brake.s < coast.s && coast.s < tuck.s)
})

// Place the boots on the approach, then cross the real feature with Run.step.
function approach(r, kind, distance = .05) {
  r.cursor = r.trail.features.findIndex(f => f.kind === kind)
  const f = r.next
  r.s = f.s - distance
  r.x = r.trail.center(f.s) + f.offset
  r.yaw = 0
  r.speed = 18
}

function jump(flipTick) {
  const r = skier()
  approach(r, 'jump')
  assert.ok(r.lip > 1)
  advance(r, 1)
  assert.ok(r.air && r.vz > 0 && r.height >= 1)
  for (let tick = 1; tick <= 360 && r.air; tick++) {
    advance(r, 1, {action: tick === flipTick})
  }
  assert.ok(!r.air && !r.rotating && r.rotation === 0 && r.impact === 1)
  return r
}

test('early flip earns a landing bonus, late flip crashes without banking points', () => {
  const straight = jump(), early = jump(12), late = jump(130)
  assert.equal(early.flips, 1)
  assert.ok(early.score > straight.score && straight.score > 0)
  assert.equal(early.hits, 0)
  assert.equal(late.hits, 1)
  assert.equal(late.score, 0)
  assert.equal(late.flips, 0)
  assert.ok(late.speed < straight.speed)
  advance(early, 1, {action: true})
  assert.equal(early.air, false, 'no immediate relaunch during landing compression')
})

test('a manual hop clears a rock and aerial equipment accelerates rotation', () => {
  const base = skier(), upgraded = skier(0, false, [0, 0, 3])
  for (const r of [base, upgraded]) {
    approach(r, 'rock', 8)
    const rock = r.next
    advance(r, 1, {action: true})
    assert.ok(r.air)
    advance(r, 1, {action: true})
    advance(r, 52)
    assert.ok(r.s >= rock.s && r.height > 1.3)
    assert.ok(Math.abs(r.offset - rock.offset) < rock.radius)
    assert.equal(r.hits, 0)
  }
  assert.ok(upgraded.rotation > base.rotation && base.rotation > 0)
})

test('rock contact breaks a chain, snowbank cannot stack damage during recovery', () => {
  const sounds = [], r = skier(0, false, [0, 0, 0], sound => sounds.push(sound))
  approach(r, 'gate')
  advance(r, 1)
  assert.equal(r.chain, 1)
  approach(r, 'rock')
  advance(r, 1)
  assert.ok(r.speed < 15 && r.crash > 0)
  assert.equal(r.chain, 0)
  assert.equal(r.hits, 1)
  function hitBank() {
    r.x = r.trail.center(r.s) + r.trail.info.width
    advance(r, 1)
    assert.ok(Math.abs(r.offset) < r.trail.info.width)
  }
  hitBank()
  assert.equal(r.hits, 1)
  advance(r, 144)
  hitBank()
  assert.equal(r.hits, 2)
  assert.equal(sounds.filter(s => s === 'hurt').length, 2)
})

test('avalanche ramps up, catches sustained braking earlier on hard, freezes on defeat', () => {
  function caught(hard) {
    const sounds = [], r = skier(0, hard, [0, 0, 0], sound => sounds.push(sound))
    advance(r, 120, {brake: true})
    assert.ok(r.chase > 0 && r.chase < r.stormSpeed)
    advance(r, 1440, {brake: true})
    assert.equal(r.status, 'caught')
    assert.equal(r.win, false)
    assert.equal(r.gap, 0)
    assert.equal(sounds.filter(s => s === 'lose').length, 1)
    checkFrozen(r, sounds)
    return r
  }
  const normal = caught(false), hard = caught(true)
  assert.ok(hard.stormSpeed > normal.stormSpeed && hard.time < normal.time)
})
