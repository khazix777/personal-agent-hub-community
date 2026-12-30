import test from 'node:test'
import assert from 'node:assert/strict'
import {challengeRecord, fresh, parse, settle, settleChallenge} from '../../src/modules/frostline/profile.ts'

const empty = {points: 0, combo: 0, styleStars: 0, gems: 0, ms: 0, huntStars: 0}
const finish = {win: true, time: 55.6784, points: 700, combo: 4, gems: 9, stars: 2}
const reload = p => parse(JSON.parse(JSON.stringify(p)))

function legacy() {
  const p = fresh()
  p.scores = [123, 88, 9012, 444, 5, 9_999_999]
  p.times[3] = [50000, 51000]
  p.medals = [7, 3, 1]
  p.gear = [1, 0, 3]
  return p
}

test('reading legacy records, losing challenges and replaying races do not expand saves', () => {
  const p = reload(legacy())
  for (const mode of ['style', 'hunt']) {
    assert.deepEqual(challengeRecord(p, 1, true), empty)
    const result = settleChallenge(p, 1, true, mode, {...finish, win: false})
    assert.deepEqual(result, {xp: 0, medals: 0, best: false})
    assert.deepEqual(p, legacy())
  }
  settle(p, 0, false, {win: true, time: 62, score: 145, gates: 10, flips: 1})
  assert.equal(p.scores.length, 6)
  assert.deepEqual(reload(p), p)
})

test('first challenge finish appends six blocks without touching legacy race data', () => {
  const p = legacy()
  const reward = settleChallenge(p, 1, true, 'style', finish)
  assert.deepEqual(reward, {xp: 75, medals: 3, best: true})
  assert.deepEqual(Object.keys(p), Object.keys(legacy()))
  assert.deepEqual({...p, xp: 0, scores: p.scores.slice(0, 6)}, legacy())
  const expected = legacy().scores.concat(Array(36).fill(0))
  expected[6 + 4] = finish.points
  expected[12 + 4] = finish.combo
  expected[18 + 4] = finish.stars
  assert.deepEqual(p.scores, expected)
  const saved = reload(p)
  settle(saved, 1, true, {win: true, time: 73, score: 888, gates: 10, flips: 0})
  assert.equal(saved.scores[4], 888)
  assert.deepEqual(saved.scores.slice(6), p.scores.slice(6))
  assert.deepEqual(p.scores, expected)
})

test('style keeps separate best points, combo and stars and awards only newly earned bits', () => {
  const p = fresh()
  settleChallenge(p, 0, false, 'style', {...finish, stars: 1})
  const second = settleChallenge(p, 0, false, 'style', {...finish, points: 500, combo: 12, stars: 3})
  assert.deepEqual(second, {xp: 95, medals: 6, best: false})
  const third = settleChallenge(p, 0, false, 'style', {...finish, points: 900, combo: 1})
  assert.deepEqual(third, {xp: 75, medals: 0, best: true})
  assert.deepEqual(challengeRecord(reload(p), 0, false), {...empty, points: 900, combo: 12, styleStars: 3})
})

test('hunt time belongs to highest gem count, using milliseconds as tie-breaker', () => {
  const p = fresh()
  const hunt = (gems, time, stars) => settleChallenge(p, 2, true, 'hunt', {...finish, gems, time, stars})
  assert.ok(hunt(0, 44, 0).best)
  assert.ok(hunt(9, 66, 2).best)
  assert.ok(!hunt(8, 50, 1).best)
  assert.ok(!hunt(9, 66.0001, 2).best)
  assert.ok(hunt(9, 65.1236, 2).best)
  assert.deepEqual(challengeRecord(reload(p), 2, true), {...empty, gems: 9, ms: 65124, huntStars: 2})
  assert.ok(hunt(15, 92, 3).best)
  assert.deepEqual(challengeRecord(reload(p), 2, true), {...empty, gems: 15, ms: 92000, huntStars: 3})
})

test('records are isolated by mode, course and difficulty, and XP is capped', () => {
  const p = fresh()
  p.xp = 9_999_990
  for (let i = 0; i < 6; i++) {
    const style = settleChallenge(p, i % 3, i >= 3, 'style', {...finish, points: 100 + i})
    assert.equal(style.xp, i ? 0 : 9)
    settleChallenge(p, i % 3, i >= 3, 'hunt', {...finish, gems: i + 1, stars: 1})
  }
  const saved = reload(p)
  assert.equal(saved.xp, 9_999_999)
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(challengeRecord(saved, i % 3, i >= 3),
      {points: 100 + i, combo: 4, styleStars: 2, gems: i + 1, ms: 55678, huntStars: 1})
  }
  settleChallenge(p, 1, false, 'hunt', {...finish, win: false})
  assert.deepEqual(p, saved)
})

test('validation accepts only complete layouts and correct cell ranges', () => {
  const p = legacy()
  p.scores.push(...Array(6).fill(9_999_999), ...Array(6).fill(999), ...Array(6).fill(3),
    12, 15, 15, 12, 15, 15, 1000, 999_999, 0, 1000, 999_999, 0, ...Array(6).fill(3))
  assert.deepEqual(reload(p), p)
  for (const length of [7, 12, 24, 36, 41, 43]) {
    assert.throws(() => parse({...p, scores: Array(length).fill(0)}))
  }
  for (const [index, invalid] of [
    [0, 10_000_000], [6, 10_000_000], [11, 1.1], [12, 1000], [17, true],
    [18, 4], [23, -1], [24, 13], [25, 16], [26, 16], [27, 13], [28, 16],
    [29, 16], [30, 1], [31, 999], [35, 1_000_000], [36, 4], [41, '1']
  ]) {
    const scores = p.scores.slice()
    scores[index] = invalid
    assert.throws(() => parse({...p, scores}))
  }
})

test('invalid finishes cannot partially migrate a profile or grant XP', () => {
  const p = legacy()
  for (const bad of [{time: 0}, {time: NaN}, {points: 1.5}, {combo: 1000}, {gems: 13}, {stars: 4}]) {
    assert.throws(() => settleChallenge(p, 0, false, 'hunt', {...finish, ...bad}))
  }
  assert.throws(() => settleChallenge(p, 3, false, 'style', finish))
  assert.throws(() => settleChallenge(p, 1, true, 'unknown', finish))
  assert.deepEqual(p, legacy())
})
