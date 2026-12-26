import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTrack, sample } from '../../src/modules/kart/track.ts'
import { createRace, resetPlayer, stepRace } from '../../src/modules/kart/race.ts'
import { pilot } from '../../src/modules/kart/ai.ts'
import { createCar, drive, DT } from '../../src/modules/kart/physics.ts'

const idle = { throttle: false, brake: false, steer: 0, drift: false, nitro: false }
const track = createTrack('race')
const practice = createTrack('practice')

test('closed sampling is continuous through the start, even in reverse', () => {
  for (const route of [track, practice]) {
    const { points, length } = route
    assert.deepEqual(sample(route, length), points[0])
    assert.ok(Math.abs(sample(route, -1).z - 1) < 1e-8)
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length]
      const distance = Math.hypot(a.x - b.x, a.z - b.z)
      assert.ok(Math.abs(distance - length / points.length) < 0.001)
      assert.ok(Math.cos(b.yaw - a.yaw) > 0.999)
    }
  }
})

test('wall contact slows the kart, reset cannot advance it or bank a free lap', () => {
  const race = createRace(practice, 0)
  const [p] = race.racers
  assert.equal(race.racers.length, 1)
  assert.equal(race.laps, Infinity)
  p.car.yaw = Math.PI / 2
  for (let i = 0; i < 250; i++) {
    const before = p.car.speed
    stepRace(race, { ...idle, throttle: true })
    if (p.car.speed < before - 5) break
  }
  assert.equal(p.car.x, practice.halfWidth - 1)
  assert.ok(p.car.speed < 5)
  const time = race.elapsed, progress = p.progress
  resetPlayer(race)
  assert.equal(race.elapsed, time)
  assert.ok(p.progress <= progress)
  assert.equal(p.car.speed, 0)
  for (const input of [{ ...idle, brake: true }, { ...idle, throttle: true }]) {
    for (let i = 0; i < 300; i++) stepRace(race, input)
  }
  assert.ok(p.progress > 0)
  assert.equal(p.lap, 1)
  assert.deepEqual(p.lapTimes, [])
})

test('a rear impact separates both karts and transfers momentum', () => {
  const race = createRace(track, 1)
  const [back, front] = race.racers
  Object.assign(back.car, createCar(0, 5, 0), { speed: 30, vz: -30 })
  back.progress = -5
  front.car.x = 0
  const free = { ...back.car }
  drive(free, idle)
  stepRace(race, idle)
  assert.ok(back.car.speed < free.speed && front.car.speed > 10)
  assert.ok(Math.hypot(front.car.x - back.car.x, front.car.z - back.car.z) >= 2 - 1e-9)
})

test('driver input alone reproduces an AI opening through the shared physics', () => {
  const race = createRace(track, 2)
  const clones = race.racers.map(r => ({ ...r.car }))
  for (let i = 0; i < 360; i++) {
    stepRace(race, idle)
    race.racers.forEach((r, j) => {
      drive(clones[j], r.input)
      assert.deepEqual(r.car, clones[j])
    })
  }
})

test('crossing again after reversing over a completed lap does not count twice', () => {
  const race = createRace(practice, 0)
  const [r] = race.racers
  for (let i = 0; i < 6000 && r.lap === 1; i++) {
    stepRace(race, pilot(practice, r.progress, r.car, 1))
  }
  assert.equal(r.lap, 2)
  assert.equal(r.finish, null)
  const first = r.lapTimes[0]
  resetPlayer(race)
  assert.ok(r.progress < practice.length)
  for (let i = 0; i < 180; i++) stepRace(race, { ...idle, throttle: true })
  assert.ok(r.progress > practice.length)
  assert.deepEqual(r.lapTimes, [first])
})

test('two timed laps using only digital keys, across all three driver levels', t => {
  // Sample a reference driver's keys at 10 Hz. The same sequence works in
  // the browser with one key update per 100 ms of unpaused simulation.
  const ranges = [[80, 96], [65, 78], [50, 65]]
  for (const difficulty of [0, 1, 2]) {
    const race = createRace(track, difficulty)
    const [me, ...others] = race.racers
    const boosted = new Set()
    const sprayed = new Set()
    while (race.elapsed < 105 && race.racers.some(r => r.finish === null)) {
      const keys = pilot(track, me.progress, me.car, 2)
      for (let i = 0; i < 12; i++) {
        stepRace(race, keys)
        for (const r of others) {
          assert.ok([-1, 0, 1].includes(r.input.steer))
          if (r.car.boost > 0) boosted.add(r)
          if (r.car.mini > 0) sprayed.add(r)
        }
      }
    }
    if (difficulty === 2) {
      assert.equal(boosted.size, 4)
      assert.equal(sprayed.size, 4)
    }
    const byTime = [...race.racers].sort((a, b) => a.finish - b.finish)
    byTime.forEach((r, i) => {
      assert.ok(r.finish !== null, r.name)
      assert.equal(r.rank, i + 1)
      assert.equal(r.lap, 2)
      assert.equal(r.lapTimes.length, 2)
      assert.ok(Math.abs(r.lapTimes[0] + r.lapTimes[1] - r.finish) < DT)
      if (r !== me) {
        const [min, max] = ranges[difficulty]
        assert.ok(r.finish > min && r.finish < max)
      }
      t.diagnostic([difficulty, r.name, ...r.lapTimes.map(s => s.toFixed(3)), r.finish.toFixed(3)].join(' '))
    })
    const finish = me.finish
    resetPlayer(race)
    stepRace(race, idle)
    assert.equal(me.finish, finish)
  }
})
