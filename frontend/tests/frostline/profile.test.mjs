import test from 'node:test'
import assert from 'node:assert/strict'
import {fresh, parse, settle, unlocked, cost, upgrade} from '../../src/modules/frostline/profile.ts'
import {routes, Trail} from '../../src/modules/frostline/trail.ts'

const finish = {win: true, time: 70, gates: 0, flips: 0, score: 500}

test('fresh saves and parsed copies have independent boards and equipment', () => {
  const p = fresh()
  assert.deepEqual([p.sound, p.high, p.hard, p.calm], [true, true, false, false])
  const other = parse(p)
  settle(other, 0, false, finish)
  upgrade(other, 0)
  assert.deepEqual(p, fresh())
  assert.deepEqual(other.times.slice(1), [[], [], [], [], []])
  assert.deepEqual(parse(JSON.parse(JSON.stringify(other))), other)
})

test('reject unknown formats, missing settings and invalid progress', () => {
  for (const value of [null, [], 'bad', {}, {...fresh(), extra: 1}]) assert.throws(() => parse(value))
  const {hard, ...missing} = fresh()
  assert.throws(() => parse(missing))
  for (const key of ['sound', 'high', 'hard', 'calm']) {
    assert.throws(() => parse({...fresh(), [key]: 1}))
  }
  for (const bad of [
    {xp: -1}, {xp: 1.2}, {xp: 10_000_000}, {gear: [1, 2, 4]}, {gear: [1, 1]},
    {medals: [0, 8, 1]}, {medals: [0, 0, null]}, {scores: Array(6)}, {scores: [0]},
    {scores: [0, 0, 1, 2, 3, 10_000_000]}, {times: Array(6)}, {times: [[], []]}
  ]) assert.throws(() => parse({...fresh(), ...bad}))
})

test('boards must be dense, bounded integer millisecond lists in ascending order', () => {
  for (const row of [null, 'bad', Array(3), [999], [10_000_000], [1000.5], [NaN],
    [1200, 1100], Array(6).fill(1000)]) {
    assert.throws(() => parse({...fresh(), times: [[], [], [], [], [], row]}))
  }
  const p = fresh()
  p.times[5] = [1000, 1000, 999_999]
  assert.deepEqual(parse(p), p)
})

for (const [id, route] of routes.entries()) {
  test(route.code + ' gate and freestyle medals honor both boundaries and persist across difficulty', () => {
    const p = fresh()
    const gates = Math.ceil(new Trail(id).gates * .65)
    const time = route.par + 15
    assert.equal(settle(p, id, false, {...finish, gates: gates - 1, time: time + .01, flips: 2}).medals, 1)
    assert.equal(settle(p, id, true, {...finish, gates, time, flips: 1}).medals, 2)
    assert.equal(settle(p, id, true, {...finish, time, flips: 2}).medals, 4)
    assert.equal(settle(p, id, false, {...finish, gates, time, flips: 2}).medals, 0)
    assert.equal(p.medals[id], 7)
  })
}

test('unlocking requires prior gate medals and eventually a freestyle medal from an earlier course', () => {
  const p = fresh()
  const states = () => routes.map((_, id) => unlocked(p, id))
  assert.deepEqual(states(), [true, false, false])
  settle(p, 0, false, finish)
  assert.deepEqual(states(), [true, false, false])
  settle(p, 0, true, {...finish, gates: new Trail(0).gates})
  assert.deepEqual(states(), [true, true, false])
  settle(p, 1, true, finish)
  assert.deepEqual(states(), [true, true, false])
  settle(p, 1, false, {...finish, gates: new Trail(1).gates})
  assert.deepEqual(states(), [true, true, false])
  const alternative = parse(p)
  settle(alternative, 1, true, {...finish, flips: 2})
  assert.equal(unlocked(alternative, 2), true)
  p.medals[2] = 5
  assert.deepEqual(states(), [true, true, false])
  settle(p, 0, true, {...finish, flips: 2})
  assert.deepEqual(states(), [true, true, true])
  assert.equal(unlocked(p, 3), false)
})

test('time and score records are independent, top five kept per route and difficulty', () => {
  const p = fresh()
  for (const [i, time] of [65, 62.1234, 80, 62.123, 70, 72, 90].entries()) {
    assert.equal(settle(p, 2, true, {...finish, time, score: 1000 + i}).best, i < 2)
  }
  assert.deepEqual(p.times, [[], [], [], [], [], [62123, 62123, 65000, 70000, 72000]])
  assert.deepEqual(p.scores, [0, 0, 0, 0, 0, 1006])
  settle(p, 2, false, {...finish, score: 2000})
  assert.equal(p.scores[2], 2000)
  assert.equal(p.scores[5], 1006)
})

test('a failed run grants gate XP only, without leaderboard or medal changes', () => {
  const p = fresh()
  const result = settle(p, 1, true, {...finish, win: false, gates: 20, flips: 3})
  assert.ok(result.xp > 0 && result.xp < cost(p, 0))
  assert.deepEqual(result, {xp: p.xp, medals: 0, best: false})
  assert.deepEqual(p, {...fresh(), xp: result.xp})
})

test('one finish funds an upgrade, hard mode pays more, max level and XP limits hold', () => {
  const p = fresh()
  assert.equal(upgrade(p, 0), false)
  const base = settle(p, 0, false, finish).xp
  assert.ok(settle(fresh(), 0, true, finish).xp > base)
  assert.ok(upgrade(p, 1))
  assert.deepEqual(p.gear, [0, 1, 0])
  p.xp = 9_999_990
  assert.equal(settle(p, 1, true, {...finish, score: 1e8}).xp, 9)
  assert.equal(p.xp, 9_999_999)
  assert.equal(p.scores[4], 9_999_999)
  for (let i = 0; i < 2; i++) {
    const before = p.xp, amount = cost(p, 1)
    assert.ok(upgrade(p, 1))
    assert.equal(p.xp, before - amount)
  }
  assert.equal(cost(p, 1), 0)
  assert.equal(upgrade(p, 1), false)
  assert.equal(upgrade(p, 4), false)
  assert.deepEqual(p.gear, [0, 3, 0])
  assert.deepEqual(parse(p), p)
})

test('malformed race results cannot poison an existing save', () => {
  const p = fresh()
  for (const bad of [{time: 0}, {time: Infinity}, {score: NaN}, {gates: -1}]) {
    assert.throws(() => settle(p, 0, true, {...finish, ...bad}))
  }
  assert.deepEqual(p, fresh())
})
