import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CD, LIMIT, REACH, HEAVY, createBattle, roster, tick } from '../../src/modules/prism/battle.ts'

const starter = { kind: 0, core: 1, gear: -1, level: 0 }
function duel(stage = 1, overrides = {}, partner) {
  return createBattle(stage, { ...starter, ...overrides }, partner)
}
function frames(b, ticks, input = {}) {
  for (let t = 0; t < ticks; t++) tick(b, input)
}
function until(b, predicate, input = {}, limit = 360) {
  for (let i = 0; i < limit; i++) {
    tick(b, input)
    if (predicate()) return
  }
  assert.fail('event did not occur within ' + limit + ' ticks')
}
function strike(b, key) {
  tick(b, { [key]: true })
  assert.equal(b.left[0].casting, key)
  until(b, () => !b.left[0].casting)
}

test('target order, per-class reach and skill telegraphs', () => {
  assert.deepEqual(roster(1, false), [1])
  assert.deepEqual(roster(10, true), roster(1, true))
  for (const s of [3, 6, 9, 12]) assert.equal(roster(s, false)[0], 4)
  for (const kind of [0, 1, 2]) {
    for (const [key, range] of [['attack', REACH[kind]], ['skill', HEAVY[kind]]]) {
      const b = duel(1, { kind })
      const a = b.left[0], e = b.right[0]
      a.x = 125
      e.x = a.x + range + 1
      e.stun = 2
      tick(b, { [key]: true })
      assert.equal(a.cd[key], 0)
      e.x--
      tick(b, { [key]: true })
      assert.equal(a.cd[key], CD[key])
      assert.equal(a.range, range)
      assert.equal(a.casting, key)
      assert.ok(a.windup > 0)
      assert.equal(b.events[0].type, 'cast')
      until(b, () => !a.casting)
      assert.ok(b.stats.damage > 0)
      assert.equal(a.range, 0)
      assert.equal(e.element, key === 'attack' ? -1 : kind)
    }
  }
})

test('elemental reactions, same-element renewal and 5s expiration', () => {
  for (const [kind, core, extra, label] of [[0, 1, 48, '熔裂'], [0, 2, 64, '过载'], [1, 2, 24, '冻结'], [2, 2, 18, '共鸣']]) {
    const b = duel(1, { kind, core })
    const e = b.right[0]
    e.x = b.left[0].x + 200
    e.stun = 1
    strike(b, 'skill')
    assert.equal(e.element, kind)
    frames(b, 26)
    e.stun = 0
    const before = e.hp
    strike(b, 'core')
    assert.ok(b.events.some(effect => effect.text === label))
    assert.equal(b.stats.combos, Number(kind !== core))
    if (label === '过载') {
      assert.equal(e.burn, 2)
      frames(b, 240)
      assert.equal(e.burn, 0)
    }
    if (label === '冻结') assert.equal(e.stun, 0.8)
    assert.equal(before - e.hp, 56 + extra)
    assert.equal(e.element, kind === core ? kind : -1)
    if (kind === core) {
      frames(b, 600)
      assert.equal(e.element, -1)
      assert.equal(e.aura, 0)
    }
  }
})

test('opponent reads a sustained guard and switches from jab to breaker', () => {
  const open = duel(2), shield = duel(2)
  for (const b of [open, shield]) {
    b.right[0].x = b.left[0].x + 180
    until(b, () => b.right[0].casting, { guard: b === shield })
  }
  assert.equal(open.right[0].casting, 'attack')
  assert.equal(shield.right[0].casting, 'skill')
  assert.equal(shield.right[0].plan, '重击破防')
  until(shield, () => !shield.right[0].casting, { guard: true })
  assert.equal(shield.left[0].guard, 0)
  assert.ok(shield.left[0].stun > 0)
  assert.ok(shield.events.some(effect => effect.text === '破防'))
})

function telegraph(key, gear = -1) {
  const b = duel(2, { gear, level: gear < 0 ? 0 : 3 })
  if (key !== 'core') b.right[0].x = b.left[0].x + 180
  until(b, () => b.right[0].casting, { guard: key === 'skill' })
  assert.equal(b.right[0].casting, key)
  return b
}
test('early guard absorbs 80%, perfect guard returns damage and prevents status', () => {
  for (const key of ['attack', 'core']) {
    const early = telegraph(key)
    const parry = telegraph(key)
    const bare = telegraph(key)
    until(early, () => !early.right[0].casting, { guard: true })
    until(bare, () => !bare.right[0].casting)
    until(parry, () => parry.right[0].windup < 0.22)
    until(parry, () => !parry.right[0].casting, { guard: true })
    assert.equal(early.stats.taken, Math.round(0.2 * bare.stats.taken))
    assert.ok(early.left[0].guard < 100)
    assert.equal(early.left[0].element, -1)
    assert.equal(parry.stats.taken, 0)
    assert.equal(parry.stats.parries, 1)
    assert.ok(parry.stats.damage > 0)
  }
})

test('dash counters heavy attacks and re-arms only after release', () => {
  const b = telegraph('skill')
  until(b, () => b.right[0].windup < 0.24, { guard: true })
  until(b, () => !b.right[0].casting, { dash: true })
  assert.equal(b.stats.dodges, 1)
  assert.equal(b.stats.taken, 0)
  frames(b, 240, { dash: true })
  assert.equal(b.left[0].cd.dash, 0)
  tick(b, {})
  tick(b, { dash: true })
  assert.equal(b.left[0].cd.dash, CD.dash)
})

test('饮焰 and 灼羽 reward attacking after a spell', () => {
  for (const gear of [0, 5]) {
    const b = duel(1, { gear, level: 3 })
    const a = b.left[0], e = b.right[0]
    assert.equal(a.maxHp, Math.round(duel().left[0].maxHp * 1.21))
    a.hp -= 100
    e.stun = 4
    e.x = a.x + 200
    strike(b, 'core')
    assert.equal(a.charged, gear === 5)
    frames(b, 26)
    const before = e.hp
    strike(b, 'attack')
    assert.equal(a.charged, false)
    const loss = Math.round(30 * 1.21) + (gear === 5 ? 42 : 0)
    assert.equal(before - e.hp, loss)
    assert.equal(a.maxHp - a.hp, 100 - (gear === 0 ? Math.round(loss * 0.4) : 0))
    frames(b, 80)
    const followup = e.hp
    strike(b, 'attack')
    assert.equal(followup - e.hp, Math.round(30 * 1.21))
  }
})

test('逆潮 only heals on precision defense, 追霆 resets cooldown on a successful dodge', () => {
  const b = telegraph('attack', 1)
  const a = b.left[0]
  a.hp -= 200
  until(b, () => b.right[0].windup < 0.2)
  until(b, () => !b.right[0].casting, { guard: true })
  assert.equal(a.hp, a.maxHp - 200 + Math.round(a.maxHp * 0.05))

  const d = telegraph('attack', 2)
  const f = d.left[0]
  until(d, () => d.right[0].windup < 0.2)
  f.cd.core = 5
  f.cd.skill = 1
  const start = d.time
  until(d, () => !d.right[0].casting, { dash: true })
  assert.equal(f.cd.skill, 0)
  assert.ok(Math.abs(f.cd.core - (3 - d.time + start)) < 0.001)
})

test('双生 amplifies the reaction and 霜极 grants a shield and slows', () => {
  for (const gear of [3, 4]) {
    const b = duel(1, { gear, level: 3 })
    const a = b.left[0], e = b.right[0]
    e.x = a.x + 200
    e.stun = 4
    strike(b, 'skill')
    frames(b, 26)
    const before = e.hp
    strike(b, 'core')
    assert.equal(before - e.hp, Math.round((56 + 48 * (gear === 3 ? 1.9 : 1)) * 1.21))
    assert.equal(e.slow, gear === 4 ? 2 : 0)
    assert.equal(a.shield, gear === 4 ? 65 : 0)
  }
})

test('relay swaps preserve position, independent cooldowns and gear, knockout bypasses tag cooldown', () => {
  const b = duel(2, { gear: 2, level: 1 }, 2)
  const [a, reserve] = b.left
  a.cd.core = 3
  a.x = 490
  tick(b, { swap: true })
  assert.equal(b.left[0], reserve)
  assert.equal(reserve.x, 490)
  assert.equal(reserve.gear, 2)
  assert.equal(reserve.cd.swap, CD.swap)
  assert.equal(reserve.cd.core, 0)
  frames(b, 120, { swap: true })
  assert.equal(b.stats.swaps, 1)
  assert.ok(a.cd.core < 2 && a.cd.core > 1.9)
  reserve.hp = 0
  tick(b, {})
  assert.equal(b.left[0], a)
  assert.equal(b.result, 'playing')
  a.hp = 0
  tick(b, {})
  assert.equal(b.result, 'loss')
})

test('phase transition fires once, switches the core and resets the boss skill', () => {
  const b = duel(3)
  const boss = b.right[0]
  const core = boss.core
  boss.cd.skill = 3
  boss.hp = Math.floor(boss.hp / 2)
  tick(b, {})
  assert.equal(boss.phase, 2)
  assert.equal(boss.cd.skill, 0)
  assert.notEqual(boss.core, core)
  assert.equal(b.events.filter(e => e.type === 'phase').length, 1)
  tick(b, {})
  assert.equal(b.events.length, 0)
})

test('timeouts compare whole-team health ratio, ties lose and completed rounds stay final', () => {
  for (const win of [true, false]) {
    const b = duel(1, starter, 1)
    b.time = LIMIT - 1 / 120
    if (win) b.right[1].hp--
    tick(b, {})
    assert.equal(b.result, win ? 'win' : 'loss')
    const snapshot = structuredClone(b)
    frames(b, 120, { attack: true, core: true })
    assert.deepEqual(b, snapshot)
  }
})

function fight(stage, build, squad, strategy) {
  const b = duel(stage, build, squad ? (build.kind + 1) % 3 : undefined)
  let framesLeft = LIMIT * 120
  while (b.result === 'playing' && framesLeft--) {
    const a = b.left[0], e = b.right[0]
    const gap = e.x - a.x
    const held = { right: true, attack: true, skill: true, core: true }
    let input = strategy === 'idle' ? {} : held
    if (strategy === 'counter') {
      input.right = gap > REACH[a.kind] - 45
      if (e.casting && gap <= e.range) {
        if (e.casting === 'skill' && e.windup < 0.22 && !a.cd.dash) input = { dash: true, right: true }
        if (e.casting !== 'skill' && e.windup < 0.23 && !a.casting) input = { guard: true }
      }
      if (squad && b.left[1].hp && !a.cd.swap && !a.casting && !e.casting
        && a.cd.skill > 2 && a.cd.core > 2 && !b.left[1].cd.skill) input = { swap: true }
    }
    tick(b, input)
    assert.ok(a.x >= 125 && e.x <= 1475 && e.x - a.x >= 154 - 1e-8)
  }
  assert.notEqual(b.result, 'playing')
  return b
}
test('first duel is approachable, idle fails, replay is deterministic', () => {
  const b = fight(1, starter, false, 'hold')
  assert.equal(b.result, 'win')
  assert.ok(b.time >= 18 && b.time <= 35)
  assert.deepEqual(fight(1, starter, false, 'hold'), b)
  assert.equal(fight(1, starter, false, 'idle').result, 'loss')
})

test('nine rounds for three distinct builds in both formats; held offense alone fails against the final boss', () => {
  const timings = []
  const builds = [
    { kind: 0, core: 1, gear: 3, level: 2 },
    { kind: 1, core: 2, gear: 1, level: 2 },
    { kind: 2, core: 0, gear: 5, level: 2 },
  ]
  for (const squad of [false, true]) {
    for (const build of builds) {
      for (let stage = 1; stage <= 9; stage++) {
        const b = fight(stage, build, squad, 'counter')
        assert.equal(b.result, 'win')
        timings.push(b.time)
      }
      assert.equal(fight(9, { ...build, level: 3 }, squad, 'hold').result, 'loss')
      assert.equal(fight(999, { ...build, level: 3 }, squad, 'counter').result, 'win')
    }
  }
  const mean = timings.reduce((total, time) => total + time, 0) / timings.length
  assert.ok(mean >= 25 && mean <= 60)
  assert.ok(duel(18).right[0].hp > duel(9).right[0].hp)
  assert.ok(duel(999).right[0].hp < duel(9).right[0].hp * 1.3)
  console.log('54 counterplay runs, mean duration (s)', mean.toFixed(2))
})

test('an unseen key press and unobserved gear do not change an AI decision', () => {
  const a = duel(2), b = duel(2, { core: 2, gear: 4, level: 3 })
  for (const state of [a, b]) {
    const enemy = state.right[0]
    enemy.x = state.left[0].x + 190
    enemy.brain.next = 0
  }
  tick(a, {})
  tick(b, { guard: true })
  assert.equal(a.right[0].casting, 'attack')
  assert.deepEqual(a.right, b.right)
  frames(a, 360)
  frames(b, 360, { guard: true })
  assert.equal(a.right[0].brain.guardHabit, 0)
  assert.ok(b.right[0].brain.guardHabit > 2)
})

test('the boss cannot change the advertised core element mid-cast', () => {
  const b = duel(3)
  const boss = b.right[0]
  boss.cd.skill = 4
  until(b, () => boss.casting === 'core')
  const core = boss.core
  boss.hp = Math.floor(boss.hp / 2)
  until(b, () => !boss.casting)
  assert.equal(b.left[0].element, core)
  assert.equal(boss.phase, 1)
  tick(b, {})
  assert.equal(boss.phase, 2)
  assert.notEqual(boss.core, core)
})
