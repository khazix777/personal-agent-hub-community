import assert from 'node:assert/strict'
import test from 'node:test'
import { baseline, createCar, drive, DT, impact } from '../../src/modules/kart/physics.ts'

// All timings below count fixed 120 Hz simulation ticks. Test real key edges,
// not calls into internal drift/boost state transitions.
function hold(car, keys, ticks = 1, tuning) {
  const input = {
    steer: Number(keys.includes('→')) - Number(keys.includes('←')),
    throttle: keys.includes('↑'), brake: keys.includes('↓'),
    drift: keys.includes('Shift'), nitro: keys.includes('Ctrl')
  }
  for (let i = 0; i < ticks; i++) drive(car, input, tuning)
  return car
}

const rolling = () => hold(createCar(0, 0, 0), '↑', 600)
const degrees = radians => radians * 180 / Math.PI

function near(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected} ± ${tolerance}`)
}

test('launch, Shift timing and minimum speed, braking and reversing', () => {
  assert.equal(DT, 1 / 120)
  const car = hold(createCar(0, 0, 0), '↑', 60)
  assert.ok(car.speed < baseline.driftMin)
  assert.equal(hold(car, '↑→Shift').drift, 0)
  hold(car, '↑', 100)
  assert.ok(car.speed > baseline.driftMin)
  assert.equal(hold(car, '↑Shift', 6).drift, 0)
  assert.equal(hold(car, '↑→Shift').drift, 1)
  assert.ok(car.yaw > car.slip && car.slip > 0)
  assert.equal(hold(hold(rolling(), '↑Shift', 15), '↑→Shift').drift, 0)
  assert.equal(hold(rolling(), '↑←Shift').drift, -1)
  const reverse = hold(rolling(), '↓', 360)
  near(reverse.speed, -10)
  assert.ok(reverse.vz > 0 && !reverse.drift)
  near(hold(reverse, '↑↓', 180).speed, 0)
})

// Estimate local turning radius from a chord and the actual change in
// velocity bearing (not body yaw) over ticks 120–144.
function radius(car, keys) {
  const next = hold({ ...car }, keys, 24)
  const angle = Math.atan2(next.vx, -next.vz) - Math.atan2(car.vx, -car.vz)
  return Math.hypot(next.x - car.x, next.z - car.z) / (2 * Math.sin(angle / 2))
}

test('one-second turn at top speed: radius, slip angle, loss and lateral charge', () => {
  const normal = hold(rolling(), '↑→', 120)
  const slide = hold(rolling(), '↑→Shift', 120)
  near(normal.speed, 52)
  near(normal.charge, 0)
  near(radius(normal, '↑→'), 48.15, 0.02)
  near(radius(slide, '↑→Shift'), 23.46, 0.02)
  near(degrees(slide.slip), 33.19, 0.02)
  near(slide.yaw - Math.atan2(slide.vx, -slide.vz), slide.slip)
  near(slide.speed, 45.04, 0.02)
  near(slide.tanks + slide.charge, 1.248, 0.002)
  const left = hold(rolling(), '↑←Shift', 120)
  near(left.x, -slide.x)
  near(left.z, slide.z)
  near(left.slip, -slide.slip)
})

test('grip responds to speed and local tuning does not mutate the baseline', () => {
  const slow = hold(createCar(0, 0, 0), '↑', 600, { topSpeed: 30 })
  near(slow.speed, 30)
  const fast = rolling()
  const softer = hold({ ...fast }, '↑→Shift', 60, { driftGrip: 2.2 })
  hold(slow, '↑→Shift', 60)
  hold(fast, '↑→Shift', 60)
  assert.ok(slow.slip < fast.slip && fast.slip < softer.slip)
  assert.ok(slow.charge < fast.charge)
  assert.equal(baseline.topSpeed, 52)
})

function entry() {
  return hold(hold(rolling(), '↑→Shift', 40), '↑')
}

function recover(keys) {
  const car = entry()
  let ticks = 0
  while (car.drift && ticks < 120) {
    hold(car, keys)
    ticks++
  }
  assert.equal(car.drift, 0)
  assert.ok(Math.abs(car.slip) < 0.055)
  return { ticks, car }
}

test('opposite Shift cuts sooner than countersteer or passive recovery', () => {
  const cut = recover('↑←Shift')
  const counter = recover('↑←')
  assert.equal(cut.ticks, 9)
  assert.equal(counter.ticks, 15)
  assert.equal(recover('↑').ticks, 49)
  assert.ok(cut.car.cut > 0 && counter.car.cut === 0)
  assert.ok(cut.car.yaw < counter.car.yaw && cut.car.speed > counter.car.speed)
  hold(cut.car, '', 4)
  assert.equal(hold(cut.car, '↑').combo, 1)
})

test('mini requires release and press, expires at 450 ms, tolerates 4 early ticks', () => {
  const { car } = recover('↑←')
  near(car.window, 0.45)
  assert.equal(hold({ ...car }, '↑', 60).combo, 0)
  const last = hold({ ...car }, '', 52)
  const late = hold({ ...car }, '', 53)
  const before = last.speed
  near(hold(last, '↑').mini, 0.32)
  assert.ok(last.speed > before)
  assert.equal(hold(late, '↑').combo, 0)
  assert.equal(hold(hold(last, '', 3), '↑').combo, 1)
  assert.equal(hold(hold(entry(), '←', 10), '↑←', 20).combo, 1)
  assert.equal(hold(hold(entry(), '←', 9), '↑←', 20).combo, 0)
  assert.equal(hold(hold(rolling(), '↑→Shift', 5), '↑←', 20).window, 0)
})

for (const count of [2, 3]) {
  test(`${count} linked minis: use the last window while sliding, earn another on exit`, () => {
    const car = hold(rolling(), '↑→', 6)
    hold(car, '↑→Shift', 24)
    hold(car, '↑←', 18)
    for (let i = 1; i < count; i++) {
      hold(car, '→Shift', 14)
      assert.ok(car.window > 0 && car.drift === 1)
      hold(car, '↑←')
      assert.ok(car.drift === 1 && car.mini > 0 && car.window === 0)
      assert.equal(car.combo, i)
      hold(car, '↑←', 17)
      assert.ok(car.window > 0)
    }
    hold(car, '', 4)
    hold(car, '↑', 10)
    assert.equal(car.combo, count)
    assert.ok(car.speed > baseline.topSpeed && car.mini > 0)
    assert.equal(hold(car, '↑', 140).combo, 0)
  })
}

test('a re-tap before recovery cannot manufacture a second mini', () => {
  const car = hold(rolling(), '↑→Shift', 24)
  hold(car, '↑←', 2)
  hold(car, '→Shift', 14)
  hold(car, '↑←', 18)
  assert.equal(car.combo, 0)
  hold(car, '', 4)
  assert.equal(hold(car, '↑').combo, 1)
})

test('earn tanks from slip, spend only with Up + Ctrl, no auto-repeat after 3.2 s', () => {
  const car = hold(rolling(), '↑→Shift', 100)
  assert.equal(car.tanks, 0)
  assert.equal(hold(car, '↑→Shift').tanks, 1)
  assert.equal(hold(car, '↑→Shift', 160).tanks, 2)
  hold(car, '↑←', 30)
  hold(car, 'Ctrl')
  assert.equal(car.tanks, 2)
  assert.equal(hold(car, '↑Ctrl').boost, 0)
  hold(car, '↑', 60)
  near(hold(car, '↑Ctrl').boost, 3.2)
  assert.equal(car.tanks, 1)
  near(hold(car, '↑Ctrl', 383).boost, DT)
  near(car.speed, 70)
  assert.equal(hold(car, '↑Ctrl').boost, 0)
  assert.equal(car.tanks, 1)
  hold(car, '↑')
  assert.equal(hold(car, '↑Ctrl').tanks, 0)
})

test('nitro drift carries a shallow slide and recharges while still boosting', () => {
  const car = hold(rolling(), '↑→Shift', 110)
  hold(car, '↑←', 30)
  hold(car, '↑Ctrl', 120)
  hold(car, '↑→Shift', 24)
  const before = car.tanks + car.charge
  const tight = hold({ ...car }, '↑→Shift', 120)
  hold(car, '↑', 120)
  assert.ok(car.drag && car.drift && car.boost > 0)
  near(degrees(car.slip), 17, 0.3)
  assert.ok(car.speed > tight.speed + 4 && car.slip < tight.slip)
  assert.ok(car.tanks + car.charge > before + 1)
  hold(car, '↑←', 20)
  assert.ok(!car.drag && !car.drift && car.boost > 0)
})

test('wall impulse separates, cancels hard-hit boosts and leaves stored tanks alone', () => {
  const car = hold(rolling(), '↑→Shift', 200)
  hold(car, '↑←', 36)
  hold(car, '↑Ctrl', 60)
  hold(car, '↑→Shift', 24)
  const { speed, tanks } = car
  const nx = -car.vx / speed, nz = -car.vz / speed
  impact(car, nx, nz)
  assert.equal(car.tanks, tanks)
  assert.ok(!car.drift && !car.boost && !car.mini && !car.window)
  near(car.vx * nx + car.vz * nz, speed * 0.12)
  const bounced = { ...car }
  impact(car, nx, nz)
  assert.deepEqual(car, bounced)
  const headOn = rolling()
  impact(headOn, 0, 1)
  near(headOn.speed, -6.24)
  near(hold(headOn, '↑', 60).x, 0)
})
