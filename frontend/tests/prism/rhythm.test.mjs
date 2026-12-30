import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBattle, LIMIT, tick } from '../../src/modules/prism/battle.ts'
import { craft, exchange, fresh, settle } from '../../src/modules/prism/progress.ts'

// Keep the same boss in reach and defer its attacks to isolate defensive decisions.
function observe(stage, input) {
  const b = createBattle(stage, { kind: 1, core: 2, gear: 0, level: 2 })
  const boss = b.right[0]
  boss.x = b.left[0].x + 170
  boss.brain.next = 10
  let strikes = 0, firstBlock = 0, warned = false
  for (let i = 0; i < 780; i++) {
    tick(b, input(i))
    if (!firstBlock && boss.plan === '预判连击') warned = true
    for (const e of b.events) {
      if (e.type === 'cast' && e.side === 0) strikes++
      if (e.type === 'block' && !firstBlock) firstBlock = strikes
    }
  }
  return { strikes, firstBlock, taken: b.stats.taken, warned }
}

test('later bosses can intercept repeated attacks, but spacing or blocking breaks the pattern', () => {
  const held = () => ({ attack: true })
  assert.equal(observe(3, held).firstBlock, 0)
  for (const stage of [6, 9]) {
    const repeated = observe(stage, held)
    assert.ok(repeated.firstBlock >= 3 && repeated.taken > 0)
    assert.ok(repeated.warned)
    const spaced = observe(stage, i => ({ attack: i % 156 === 0 }))
    assert.ok(spaced.strikes >= 4 && !spaced.firstBlock)
    const defended = observe(stage, i => ({ attack: true, guard: i % 80 >= 40 && i % 80 < 60 }))
    assert.equal(defended.strikes, repeated.strikes)
    assert.equal(defended.firstBlock, 0)
  }
})

test('late-game reads still use only public windups, not hidden gear or same-tick input', () => {
  const a = createBattle(6, { kind: 1, core: 0, gear: 1, level: 2 })
  const b = createBattle(6, { kind: 1, core: 2, gear: 2, level: 2 })
  for (const game of [a, b]) {
    game.right[0].x = game.left[0].x + 170
    game.right[0].brain.next = 10
    for (let i = 0; i < 230; i++) tick(game, { attack: true })
    assert.ok(game.right[0].brain.chain >= 2)
  }
  tick(a, { guard: true })
  tick(b, {})
  assert.deepEqual(a.right[0], b.right[0])
  tick(a, { guard: true })
  tick(b, {})
  assert.equal(a.right[0].brain.chain, 0)
  assert.ok(b.right[0].brain.chain >= 2)
})

test('a fixed dash rhythm cannot sweep the campaign with crafted life steal', () => {
  // This exact fresh-save route used to win all nine stages without watching the duel.
  const p = { ...fresh(), kind: 1, partner: 0, core: 2 }
  assert.ok(craft(p, 0))
  for (let stage = 1; stage <= 9; stage++) {
    if (stage === 4 || stage === 8) {
      const count = stage === 4 ? 1 : 3
      for (let i = 0; i < count; i++) assert.ok(exchange(p, 0))
      assert.ok(craft(p, 0))
    }
    const b = createBattle(stage, { kind: p.kind, core: p.core, gear: p.gear, level: p.ranks[p.gear] })
    for (let i = 0; i < LIMIT * 120 && b.result === 'playing'; i++) {
      tick(b, { right: true, attack: true, skill: true, core: true, dash: i % 300 === 0 })
    }
    assert.notEqual(b.result, 'playing')
    settle(p, stage, b.result === 'win')
    if (b.result === 'loss') break
  }
  assert.ok(p.cleared[0] >= 3 && p.cleared[0] < 9)
  assert.equal(p.losses, 1)
})
