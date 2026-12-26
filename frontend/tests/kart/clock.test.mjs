import assert from 'node:assert/strict'
import test from 'node:test'
import { FixedClock, interpolate } from '../../src/modules/kart/clock.ts'
import { createCar, drive } from '../../src/modules/kart/physics.ts'

function run(hz) {
  const car = createCar(0, 0, 0)
  const input = { steer: 0, throttle: true, brake: false, drift: false, nitro: false }
  const events = [
    [3010, { steer: 1, drift: true }], [3100, { drift: false }],
    [3370, { steer: -1 }], [3510, { steer: 0, throttle: false }],
    [3550, { throttle: true }]
  ]
  let steps = 0
  const clock = new FixedClock()
  const tick = () => { steps++; drive(car, input) }
  for (let frame = 1; frame <= hz * 4; frame++) {
    const now = frame * 1000 / hz
    while (events[0]?.[0] <= now) {
      const [stamp, change] = events.shift()
      clock.advance(stamp, tick)
      Object.assign(input, change)
    }
    const alpha = clock.advance(now, tick)
    assert.ok(alpha >= 0 && alpha < 1)
  }
  assert.equal(steps, 480)
  assert.equal(car.combo, 1)
  return car
}

test('timestamped steering, drift, countersteer and mini at 15, 30, 60 and 144 Hz', () => {
  const reference = run(60)
  for (const hz of [15, 30, 144]) assert.deepEqual(run(hz), reference)
})

test('interpolation follows the shortest arc, reset discards suspended time', () => {
  const first = createCar(0, 2, Math.PI - .2)
  const last = createCar(4, 6, -Math.PI + .2)
  const mid = interpolate(first, last, .5)
  assert.equal(mid.x, 2)
  assert.equal(mid.z, 4)
  assert.ok(Math.abs(Math.PI - mid.yaw) < 1e-10)
  const clock = new FixedClock()
  clock.reset(20000)
  let n = 0
  clock.advance(20025, () => n++)
  assert.equal(n, 3)
})
