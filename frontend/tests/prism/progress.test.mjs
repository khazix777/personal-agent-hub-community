import assert from 'node:assert/strict'
import test from 'node:test'
import {
  RECIPES, PRICE, fresh, parse, craft, cost, equip, exchange, settle,
} from '../../src/modules/prism/progress.ts'
import { createBattle } from '../../src/modules/prism/battle.ts'

const combinations = [[0, 0], [1, 1], [2, 2], [0, 1], [1, 2], [2, 0]]
const titles = ['饮焰', '逆潮', '追霆', '双生', '霜极', '灼羽']

test('a new profile can afford its choice of first relic and is independent', () => {
  const a = fresh(), b = fresh()
  assert.deepEqual(a, b)
  assert.deepEqual([a.kind, a.partner, a.core, a.gear], [0, 1, 1, -1])
  assert.equal(a.sound, false)
  assert.equal(a.squad, false)
  assert.equal(craft(a, 2), true)
  settle(a, 1, true)
  assert.deepEqual(b, fresh())
})

for (const [gear, pair] of combinations.entries()) {
  test(titles[gear] + ' charges both ingredients exactly and stops at rank three', () => {
    assert.deepEqual(RECIPES[gear].pair, pair)
    assert.equal(RECIPES[gear].name, titles[gear])
    const p = fresh()
    assert.equal(equip(p, gear), false)
    for (const [index, dust] of [12, 20, 32].entries()) {
      const shards = [0, 0, 0]
      for (const ingredient of pair) shards[ingredient] += index + 1
      assert.deepEqual(cost(p, gear), { shards, dust })
      if (index) {
        p.shards = shards.slice()
        p.dust = dust
      }
      const before = structuredClone(p)
      assert.equal(craft(p, gear), true)
      assert.equal(p.ranks[gear], index + 1)
      assert.equal(p.gear, gear)
      assert.deepEqual(p.shards, before.shards.map((n, i) => n - shards[i]))
      assert.equal(p.dust, 0)
      assert.equal(equip(p, -1), true)
      assert.equal(p.gear, -1)
      assert.equal(equip(p, gear), true)
    }
    p.shards = [999, 999, 999]
    p.dust = 9999
    const full = structuredClone(p)
    assert.deepEqual(cost(p, gear), { shards: [0, 0, 0], dust: 0 })
    assert.equal(craft(p, gear), false)
    assert.deepEqual(p, full)
  })
}

test('strategic core selection gives mixed recipes rank three in four wins and pure in five', () => {
  for (const squad of [false, true]) for (const [gear, [a, b]] of combinations.entries()) {
    const p = fresh()
    p.squad = squad
    p.core = a
    assert.ok(craft(p, gear))
    const winsNeeded = a === b ? 5 : 4
    for (let stage = 1; stage <= winsNeeded; stage++) {
      settle(p, stage, true)
      craft(p, gear)
      assert.equal(p.ranks[gear], stage === 1 ? 1 : stage < winsNeeded ? 2 : 3)
    }
  }
})

test('crafting and switching relics changes active fighter and relay partner', () => {
  const p = fresh()
  const deploy = () => createBattle(1, {
    kind: p.kind, core: p.core, gear: p.gear, level: p.ranks[p.gear] ?? 0,
  }, p.partner).left
  const base = deploy()
  assert.ok(craft(p, 3))
  for (const [i, f] of deploy().entries()) {
    assert.equal(f.gear, 3)
    assert.equal(f.level, 1)
    assert.ok(f.maxHp > base[i].maxHp && f.power > base[i].power)
  }
  settle(p, 1, true)
  assert.ok(craft(p, 2))
  assert.equal(deploy()[0].gear, 2)
  assert.ok(equip(p, 3))
  assert.equal(deploy()[1].gear, 3)
  assert.ok(equip(p, -1))
  assert.deepEqual(deploy(), base)
})

test('shortages, invalid selections and failed upgrades do not alter inventory', () => {
  for (const patch of [{ dust: 11 }, { shards: [1, 2, 2] }]) {
    const p = { ...fresh(), ...patch }
    const before = structuredClone(p)
    assert.equal(craft(p, 0), false)
    assert.deepEqual(p, before)
  }
  for (const id of [6, -2, 1.25, NaN, Infinity, '1', true, null, undefined]) {
    const p = fresh()
    assert.equal(craft(p, id), false)
    assert.equal(equip(p, id), false)
    assert.equal(exchange(p, id), false)
    assert.throws(() => cost(p, id), RangeError)
    assert.deepEqual(p, fresh())
  }
})

test('exchange buys only the selected shard and never spends at capacity', () => {
  for (let i = 0; i < 3; i++) {
    const p = fresh()
    p.dust = PRICE
    assert.ok(exchange(p, i))
    assert.equal(p.dust, 0)
    assert.deepEqual(p.shards, [0, 1, 2].map(k => k === i ? 3 : 2))
    assert.equal(exchange(p, i), false)
    p.shards[i] = 999
    p.dust = PRICE
    const before = structuredClone(p)
    assert.equal(exchange(p, i), false)
    assert.deepEqual(p, before)
  }
})

test('campaign tracks first clears per mode, bonus bosses and deterministic replay rewards', () => {
  const p = fresh()
  p.core = 2
  assert.deepEqual(settle(p, 1, true), { dust: 12, shards: [1, 1, 2], first: true })
  settle(p, 2, true)
  assert.equal(settle(p, 3, true).dust, 16)
  assert.deepEqual(settle(p, 1, true), { dust: 7, shards: [0, 0, 1], first: false })
  assert.deepEqual(p.cleared, [3, 0])
  p.squad = true
  assert.deepEqual(settle(p, 1, true), { dust: 13, shards: [1, 1, 2], first: true })
  assert.deepEqual(p.cleared, [3, 1])
  assert.equal(p.streak, 5)
  assert.equal(p.best, 5)
  assert.equal(p.wins, 5)
  assert.equal(p.losses, 0)
  assert.deepEqual(settle(p, 2, false), { dust: 0, shards: [0, 0, 0], first: false })
  assert.deepEqual(p.cleared, [3, 1])
  assert.equal(p.streak, 0)
  assert.equal(p.best, 5)
  assert.equal(p.losses, 1)
  assert.equal(settle(p, 2, true).first, true)
  assert.equal(p.streak, 1)
  assert.equal(p.best, 5)
})

test('a long losing run cannot advance or farm dust and materials', () => {
  const p = fresh()
  craft(p, 0)
  for (let n = 0; n < 100; n++) {
    const r = settle(p, 1, false)
    assert.deepEqual(r, { first: false, shards: [0, 0, 0], dust: n < 3 ? 1 : 0 })
  }
  assert.equal(p.dust, 3)
  assert.deepEqual(p.cleared, [0, 0])
  assert.equal(p.wins, 0)
  assert.equal(p.losses, 100)
  assert.equal(exchange(p, 0), false)
  assert.equal(settle(p, 1, true).first, true)
})

test('invalid outcomes, stage skips and out-of-range challenges are rejected atomically', () => {
  const p = fresh()
  for (const stage of [-1, 0, 1.5, 2, 1000, NaN, true, '1']) {
    assert.throws(() => settle(p, stage, true), RangeError)
    assert.throws(() => settle(p, stage, false), RangeError)
  }
  assert.throws(() => settle(p, 1, 1), RangeError)
  assert.deepEqual(p, fresh())
})

test('the next cycle follows stage nine and caps report actual gains', () => {
  const p = fresh()
  for (let stage = 1; stage <= 999; stage++) {
    assert.equal(settle(p, stage, true).first, true)
    assert.equal(p.cleared[0], stage)
  }
  assert.throws(() => settle(p, 1000, true), RangeError)
  p.wins = p.best = p.streak = p.losses = 999999
  p.shards = [999, 998, 999]
  p.dust = 9998
  assert.deepEqual(settle(p, 999, true), { first: false, shards: [0, 1, 0], dust: 1 })
  assert.deepEqual(settle(p, 999, true), { first: false, shards: [0, 0, 0], dust: 0 })
  settle(p, 999, false)
  assert.deepEqual(parse(p), p)
})

test('round trip keeps every field and does not share mutable arrays', () => {
  const p = fresh()
  Object.assign(p, { kind: 2, partner: 0, squad: true, sound: true, reduced: true })
  craft(p, 4)
  settle(p, 1, true)
  const raw = JSON.parse(JSON.stringify(p))
  const loaded = parse(raw)
  assert.deepEqual(loaded, p)
  settle(loaded, 2, true)
  craft(loaded, 4)
  assert.deepEqual(raw, p)
  assert.deepEqual(parse(JSON.parse(JSON.stringify(loaded))), loaded)
})

test('parser rejects mismatched revisions, unknown fields, holes, invalid ranges and loadouts', () => {
  for (const raw of [null, '', 'null', 42, [], true, {}, { revision: 1, profile: fresh() }]) {
    assert.throws(() => parse(raw))
  }
  for (const key of Object.keys(fresh())) {
    const missing = fresh()
    delete missing[key]
    assert.throws(() => parse(missing))
    assert.throws(() => parse({ ...fresh(), [key]: null }))
  }
  for (const patch of [
    { revision: 3 }, { [Symbol()]: true }, { kind: -1 }, { kind: 1 }, { partner: 0 },
    { partner: 3 }, { core: '1' }, { core: 1.4 }, { core: 3 }, { squad: 1 },
    { sound: 'false' }, { reduced: 0 }, { gear: 3 }, { gear: -2 }, { gear: 6 },
    { ranks: [0, 0, 0, 0, 0] }, { ranks: [0, 0, 0, 0, 0, 4] },
    { shards: [0, 0, 1000] }, { shards: [1, , 1] }, { shards: [0, true, 1] },
    { dust: 10000 }, { dust: -1 }, { cleared: [1000, 0] }, { cleared: [1, 2, 3] },
    { wins: NaN }, { losses: -1 }, { best: Infinity }, { streak: 1000000 },
  ]) {
    assert.throws(() => parse({ ...fresh(), ...patch }))
  }
})
