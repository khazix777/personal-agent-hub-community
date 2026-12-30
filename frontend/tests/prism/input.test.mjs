import assert from 'node:assert/strict'
import test from 'node:test'
import { Atlas, lineup } from '../../src/modules/prism/atlas.ts'
import { createBattle, tick } from '../../src/modules/prism/battle.ts'
import { Commands } from '../../src/modules/prism/commands.ts'
import { Practice } from '../../src/modules/prism/practice.ts'

function game(partner) {
  const b = createBattle(1, { kind: 2, gear: -1, level: 0, core: 0 }, partner)
  const inputs = new Commands()
  const hero = b.left[0]
  const casts = []
  const tap = key => { inputs.press(key, key, b.left[0]); inputs.release(key) }
  function run(count) {
    for (let i = 0; i < count; i++) {
      tick(b, inputs.read(b), {})
      inputs.acknowledge(b)
      for (const e of b.events) if (e.type === 'cast') casts.push([e.strike, Math.round(b.time * 120)])
    }
  }
  return { b, inputs, hero, tap, casts, run }
}

test('two taps inside one render interval or during startup preserve order and hit-confirm', () => {
  for (const interval of [0, 1, 10, 22, 39]) {
    const { b, tap, casts, run } = game()
    tap('skill')
    run(interval)
    tap('core')
    run(100 - interval)
    assert.deepEqual(casts, [['skill', 1], ['core', 51]])
    assert.equal(b.stats.combos, 1)
  }
})

test('pause, a new defensive choice and a long cooldown discard obsolete attacks', () => {
  for (const interrupt of ['reset', 'dash', 'guard', 'swap']) {
    const { inputs, tap, run, casts } = game(0)
    tap('skill')
    run(9)
    tap('core')
    if (interrupt === 'reset') inputs.reset()
    else tap(interrupt)
    run(120)
    assert.deepEqual(casts, [['skill', 1]])
  }
  const { hero, tap, run, casts } = game()
  hero.cd.core = .75
  tap('core')
  run(120)
  assert.deepEqual(casts, [])
})

test('multi-source release, brief guard, and end-of-lock dash and tag edges', () => {
  const { b, inputs, hero, tap, run } = game(0)
  inputs.press('KeyD', 'right', hero)
  inputs.press(12, 'right', hero)
  inputs.release('KeyD')
  run(2)
  assert.equal(hero.action, 'move')
  inputs.release(12)
  tap('guard')
  run(15)
  assert.equal(hero.action, 'guard')
  run(4)
  assert.equal(hero.action, 'idle')
  hero.cd.dash = .1
  inputs.press(3, 'dash', hero)
  run(12)
  assert.equal(hero.action, 'dash')
  run(250)
  assert.equal(hero.action, 'idle')
  assert.equal(hero.cd.dash, 0)
  hero.cd.swap = .1
  tap('swap')
  run(12)
  assert.equal(b.left[0].kind, 0)
  assert.equal(b.stats.swaps, 1)
})

test('fixed input stream produces identical results across render groupings', () => {
  const schedule = new Map([[0,'skill'],[10,'core'],[200,'dash'],[480,'guard'],[601,'skill'],[800,'swap']])
  const replay = fps => {
    const { b, inputs, tap } = game(1)
    let frame = 0
    for (let draw = 1; draw <= 12 * fps; draw++) {
      const end = Math.floor(draw * 120 / fps)
      while (frame < end) {
        if (schedule.has(frame)) tap(schedule.get(frame))
        tick(b, inputs.read(b))
        inputs.acknowledge(b)
        frame++
      }
    }
    assert.ok(Math.abs(b.time - 12) < 1e-8)
    return b
  }
  const expected = replay(120)
  for (const fps of [30, 60, 90, 144]) assert.deepEqual(replay(fps), expected)
})

test('drill requires a connected attack, imprint, combo, guard and timed evade across builds', () => {
  for (const kind of [0, 1, 2]) {
    for (const core of [0, 1, 2]) {
      const b = createBattle(1, { kind, gear: -1, level: 0, core }, (kind+1)%3)
      const d = new Practice()
      let tooEarly = false
      for (let i = 0; i < 3600 && d.step < 7; i++) {
        const input = [{right:true}, {right:true,attack:true}, {right:true,skill:true},
          {core:true}, {guard:true}, {dash:!d.hint || !tooEarly}, {swap:!d.hint}][d.step]
        if (d.step === 5 && !tooEarly) tooEarly = true
        tick(b, input, d.instruction(b))
        d.advance(b, input)
        if (d.step === 6) assert.ok(tooEarly && b.stats.dodges > 0)
      }
      assert.equal(d.step, 7, 'class '+kind+', core '+core)
      assert.equal(b.stats.swaps, 1)
      assert.equal(b.result, 'playing')
    }
  }
})

test('only selected sheets decode, overlapping requests share work, eviction and errors are retryable', async () => {
  assert.deepEqual(lineup(1,0,1,false),[0,1])
  assert.deepEqual(lineup(1,2,0,true),[2,0,1])
  const calls = []
  const atlas = new Atlas(async kind => {
    calls.push(kind)
    if (kind === 4 && calls.filter(k => k === 4).length === 1) throw Error('network')
    return {kind}
  })
  const [a,b] = await Promise.all([atlas.prepare([2,1]), atlas.prepare([1,0])])
  assert.equal(a[1], b[1])
  assert.deepEqual(calls, [2,1,0])
  await atlas.prepare([3])
  await assert.rejects(atlas.prepare([4]), /network/)
  assert.equal((await atlas.prepare([4]))[4].kind, 4)
  assert.notEqual((await atlas.prepare([2]))[2], a[2])
})
