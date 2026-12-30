import assert from 'node:assert/strict'
import test from 'node:test'
import { HEAVY, LINK_DELAY, RECOVERY, REACH, createBattle, tick } from '../../src/modules/prism/battle.ts'

const loadout = { kind: 0, core: 1, gear: 2, level: 3 }
function pair(gap = 180, stage = 1, partner) {
  const b = createBattle(stage, loadout, partner)
  b.right[0].x = b.left[0].x + gap
  return b
}

// Supplying {} for the instructor keeps these timing checks independent of
// changes to the campaign's opponent policy.
function stepUntil(b, done, command = {}, coach = {}) {
  for (let count = 1; count <= 180; ++count) {
    tick(b, command, coach)
    if (done()) return count
  }
  assert.fail('Timed out waiting for the expected action')
}

function cast(b, key, coach = {}) {
  tick(b, { [key]: true }, coach)
  assert.equal(b.events.find(e => !e.side && e.type === 'cast')?.strike, key)
  stepUntil(b, () => !b.left[0].casting, {}, coach)
}

test('追霆 distinguishes walking clear first from escaping a live swing', () => {
  for (const wasThreatened of [false, true]) {
    const b = pair(200)
    const me = b.left[0], foe = b.right[0]
    me.cd.core = 5
    me.cd.skill = 3
    tick(b, {}, { attack: true })
    stepUntil(b, () => foe.windup <= .12, { left: !wasThreatened })
    assert.equal(foe.x - me.x <= foe.range, wasThreatened)
    tick(b, { left: true, dash: true }, {})
    stepUntil(b, () => !foe.casting)
    const event = b.events.find(e => e.type === 'miss')
    assert.equal(event?.strike, 'attack')
    assert.equal(event.text, wasThreatened ? '闪避' : '落空')
    assert.ok(foe.x - me.x > REACH[foe.kind])
    assert.equal(b.stats.dodges, Number(wasThreatened))
    for (const [move, start] of [['core', 5], ['skill', 3]]) {
      assert.ok(Math.abs(me.cd[move] - (start - b.time - (wasThreatened ? 2 : 0))) < 1e-7)
    }
  }
})

test('dashing back into an already avoided attack keeps invulnerability but gives no reward', () => {
  const b = pair(200)
  const me = b.left[0], foe = b.right[0]
  me.cd.core = 5
  tick(b, {}, { attack: true })
  stepUntil(b, () => foe.windup <= .12, { left: true })
  const range = foe.range
  assert.ok(foe.x - me.x > range)
  tick(b, { right: true, dash: true }, {})
  stepUntil(b, () => !foe.casting)
  assert.ok(foe.x - me.x <= range)
  assert.equal(b.stats.dodges, 0)
  assert.equal(b.stats.taken, 0)
  assert.ok(Math.abs(me.cd.core - (5 - b.time)) < 1e-7)
})

test('a guard tap cannot erase recovery or reopen normal attack, but slow movement is allowed', () => {
  const b = pair()
  const me = b.left[0]
  cast(b, 'core')
  const hit = b.time
  const initial = me.progress
  assert.equal(me.recovery, RECOVERY)
  tick(b, { guard: true }, {})
  assert.equal(me.action, 'guard')
  assert.ok(me.recovery > RECOVERY - .01)
  const x = me.x
  tick(b, { attack: true, right: true }, {})
  assert.equal(me.casting, '')
  assert.equal(me.action, 'skill')
  assert.ok(me.progress > initial && me.progress < 1)
  assert.ok(me.x > x && me.x - x < 350 / 120)
  stepUntil(b, () => me.casting === 'attack', { attack: true })
  assert.ok(b.time - hit >= RECOVERY && b.time - hit < RECOVERY + 1 / 120)
})

test('precision defense is immediate during recovery and reports the opposing strike', () => {
  const b = pair()
  tick(b, { core: true }, { attack: true })
  stepUntil(b, () => !b.left[0].casting)
  stepUntil(b, () => !b.right[0].casting, { guard: true })
  assert.equal(b.stats.parries, 1)
  assert.equal(b.stats.taken, 0)
  assert.ok(b.left[0].recovery > 0)
  assert.ok(b.events.some(e => e.type === 'block' && e.strike === 'attack' && e.side === 0))
})

for (const [opener, follow] of [['skill', 'core'], ['core', 'skill']]) {
  test(opener + ' links into ' + follow + ' on contact after the brief lock', () => {
    const b = pair()
    const me = b.left[0]
    cast(b, opener)
    assert.equal(me.link, follow)
    assert.ok(b.events.some(e => e.type === 'hit' && e.strike === opener))
    const ticks = stepUntil(b, () => me.casting, { [follow]: true, attack: true })
    assert.equal(ticks, Math.ceil(LINK_DELAY * 120))
    assert.equal(me.casting, follow)
    assert.equal(me.link, '')
    stepUntil(b, () => !me.casting)
    assert.ok(b.events.some(e => e.type === 'combo' && e.strike === follow))
    assert.equal(me.link, '') // the opener is still cooling down
  })
}

test('a block, dodge, fully absorbed hit or whiff never grants an early link', () => {
  for (const reason of ['block', 'dodge', 'absorb', 'whiff']) {
    const b = pair(reason === 'whiff' ? HEAVY[0] : 180)
    if (reason === 'absorb') b.right[0].shield = 100
    const opener = reason === 'whiff' ? 'skill' : 'core'
    cast(b, opener, { guard: reason === 'block', dash: reason === 'dodge', right: reason === 'whiff' })
    assert.ok(b.events.some(e => e.strike === opener))
    assert.equal(b.left[0].link, '')
    for (let i = 0; i < 20; ++i) tick(b, { skill: true, core: true }, {})
    assert.equal(b.left[0].casting, '')
  }
})

test('swap, dash and normal recovery expiration clear the link', () => {
  for (const end of ['swap', 'dash', 'wait']) {
    const b = pair(180, 1, 2)
    const me = b.left[0]
    cast(b, 'skill')
    assert.equal(me.link, 'core')
    if (end === 'wait') stepUntil(b, () => !me.recovery)
    else tick(b, { [end]: true }, {})
    assert.equal(me.link, '')
    assert.equal(b.left[0].link, '')
  }
})

test('blade and sickle advance gradually, preserve the telegraph and arrive on the hit frame', () => {
  for (const side of [0, 1]) {
    const kind = side ? 3 : 0
    const b = pair(HEAVY[kind], 5)
    const f = side ? b.right[0] : b.left[0]
    const target = side ? b.left[0] : b.right[0]
    const sign = side ? -1 : 1
    assert.equal(f.kind, kind)
    tick(b, { skill: !side }, { skill: !!side })
    let moving = 0
    const endpoint = target.x
    while (f.casting) {
      assert.ok(b.time < 1)
      assert.ok(Math.abs(f.x + sign * f.range - endpoint) < 1e-6)
      const x = f.x
      tick(b, {}, {})
      const delta = sign * (f.x - x)
      assert.ok(delta >= 0 && delta < 23)
      if (delta) moving++
    }
    assert.ok(moving > 20)
    assert.ok(b.events.some(e => e.type === 'hit' && e.side === side && e.strike === 'skill'))
    assert.equal(f.progress, .58)
    assert.ok(Math.abs(Math.abs(f.x - target.x) - REACH[kind]) < 1e-6)
  }
})
