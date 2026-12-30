import test from 'node:test'
import assert from 'node:assert/strict'
import {
  equip, fresh, missions, parse, settle, skinCosts, upgrade, upgradeCost
} from '../../src/modules/tidebound/progress.ts'

const run = { coins: 25, distance: 100.99, turns: 10, score: 909 }
const restore = profile => parse(JSON.parse(JSON.stringify(profile)))

test('personal preferences survive reload and fresh accounts respect system motion settings', t => {
  const p = fresh()
  assert.deepEqual(p, {
    coins: 0, best: 0, distance: 0, runs: 0, total: 0, turns: 0, collected: 0,
    skin: 0, owned: 1, levels: [0, 0, 0], sound: true, reduced: false, quality: 0, target: 120
  })
  globalThis.matchMedia = query => ({ matches: query === '(prefers-reduced-motion: reduce)' })
  t.after(() => { delete globalThis.matchMedia })
  assert.equal(fresh().reduced, true)
  Object.assign(p, { sound: false, quality: 1, target: 60 })
  assert.deepEqual(restore(p), p)
  parse(p).levels[0]++
  assert.deepEqual(p.levels, [0, 0, 0])
})

test('thresholds pay once, even across restarts and after spending', () => {
  const p = fresh()
  assert.equal(settle(p, run), 20 + 15 + 25)
  assert.equal(p.coins, 85)
  assert.equal(p.collected, 25)
  assert.equal(p.distance, 100)
  assert.equal(p.best, run.score)
  assert.equal(missions(p).filter(m => m.value >= m.goal).length, 3)
  assert.equal(equip(p, 1), true)
  const next = restore(p)
  assert.equal(settle(next, { ...run, distance: 82, score: 424 }), 0)
  assert.equal(next.coins, 80)
  assert.equal(next.collected, 50)
  assert.equal(next.best, run.score)
  assert.equal(next.total, 182)
  assert.equal(next.turns, 20)
  assert.equal(next.runs, 2)
  assert.equal(settle(next, { ...run, distance: 3000 }), 35 + 50 + 80)
  assert.equal(settle(restore(next), { ...run, distance: 5000 }), 0)
})

test('unlock either outfit first, equip again for free and cap all three powers', () => {
  const p = fresh()
  assert.equal(equip(p, 1), false)
  assert.equal(upgrade(p, 0), false)
  assert.deepEqual(skinCosts, [0, 30, 120])
  p.coins = 150
  assert.equal(equip(p, 2), true)
  assert.equal(restore(p).owned, 5)
  assert.equal(equip(p, 1), true)
  for (const i of [0, 1, 2, 2]) {
    assert.equal(equip(p, i), true)
    assert.equal(p.skin, i)
    assert.equal(p.owned, 7)
    assert.equal(p.coins, 0)
  }
  for (const i of [0, 1, 2]) {
    for (const price of [20, 45, 90]) {
      assert.equal(upgradeCost(p.levels[i]), price)
      p.coins = price - 1
      assert.equal(upgrade(p, i), false)
      assert.equal(p.coins, price - 1)
      p.coins++
      assert.equal(upgrade(p, i), true)
      assert.equal(p.coins, 0)
    }
    p.coins = 2000
    assert.equal(upgrade(p, i), false)
    assert.equal(p.coins, 2000)
  }
  assert.deepEqual(restore(p).levels, [3, 3, 3])
})

test('invalid records, actions and results cannot partially change progress', () => {
  const p = fresh()
  for (const raw of [null, [], 1, {}, { ...p, extra: 0 }, { ...p, sound: 1 }, { ...p, reduced: 0 },
    { ...p, levels: [1, 0, 4] }, { ...p, levels: [1, 2] }, { ...p, levels: Array(3) },
    { ...p, owned: 2 }, { ...p, skin: 1 }, { ...p, quality: -1 }, { ...p, target: '60' },
    { ...p, best: 0.5 }, { ...p, coins: 1e10 }, { ...p, distance: 30 }]) {
    assert.throws(() => parse(raw), /incompatible/)
  }
  for (const key of Object.keys(p)) {
    const copy = { ...p }
    delete copy[key]
    assert.throws(() => parse(copy), /incompatible/)
  }
  p.coins = 1_000
  const copy = restore(p)
  for (const i of [-1, 3, NaN, 1.5, '1', Infinity, undefined]) {
    assert.equal(equip(p, i), false)
    assert.equal(upgrade(p, i), false)
    assert.equal(upgradeCost(i), Infinity)
  }
  for (const invalid of [{ score: 0.3 }, { coins: -5 }, { turns: Infinity }, { distance: NaN }]) {
    assert.throws(() => settle(p, { ...run, ...invalid }), RangeError)
  }
  assert.deepEqual(p, copy)
})

test('long-lived profiles saturate within the wire format', () => {
  const p = fresh()
  const cap = 9_999_999_999
  for (const key of ['coins', 'runs', 'turns', 'total', 'collected']) p[key] = cap - 1
  assert.equal(settle(p, run), 0)
  assert.equal(settle(p, run), 0)
  assert.deepEqual(restore(p), p)
  for (const key of ['coins', 'runs', 'turns', 'total', 'collected']) assert.equal(p[key], cap)
})
