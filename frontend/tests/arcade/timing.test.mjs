import assert from 'node:assert/strict'
import test from 'node:test'
import { ArcadeClock, STEP } from '../../src/modules/arcade/clock.ts'
import { Wilds } from '../../src/modules/spark/world.ts'
import { freshProfile as camper } from '../../src/modules/spark/camp.ts'
import { Flight } from '../../src/modules/aero/flight.ts'
import { freshProfile as pilot } from '../../src/modules/aero/hangar.ts'

function play(hz) {
  const clock = new ArcadeClock()
  const ground = new Wilds(camper(), 0, 784)
  const sky = new Flight(pilot(), 0, 784)
  let ticks = 0
  function tick(dt) {
    ticks++
    // Immediate card picks emulate the same input stream in simulation time.
    if (ground.cards.length) ground.pick(ground.cards[0])
    ground.step(dt, { x: 0, y: 0 }, true)
    sky.step(dt, { dx: Math.cos(ticks / 120), dy: 0 })
  }
  for (let i = 0; i <= hz * 24; i++) {
    clock.advance(1000 * i / hz, tick, () => true)
  }
  assert.equal(ticks, 2880)
  assert.ok(Math.abs(ground.elapsed - 24) < 1e-8 && Math.abs(sky.time - 24) < 1e-8)
  assert.ok(ground.kills && sky.kills)
  return {
    ground: [ground.hero, ground.hp, ground.ranks, ground.enemies, ground.kills, ground.drops],
    sky: [sky.player, sky.shield, sky.power, sky.enemies, sky.barrage, sky.score]
  }
}

test('both simulations produce matching movement, enemies, rewards and damage across refresh rates', () => {
  const reference = play(60)
  for (const hz of [30, 120, 144]) assert.deepEqual(play(hz), reference)
})

test('limit stalls, stop mid-frame and exclude suspended time on resume', () => {
  const clock = new ArcadeClock()
  let ticks = 0
  const frame = (time, stop = Infinity) => clock.advance(time, dt => {
    assert.equal(dt, STEP)
    ticks++
  }, () => ticks < stop)
  frame(0)
  frame(10000)
  assert.equal(ticks, 12)
  frame(10100, 13)
  frame(35000)
  assert.equal(ticks, 13)
  frame(35025)
  assert.equal(ticks, 16)
  clock.reset()
  frame(90000)
  assert.equal(ticks, 16)
})

for (const region of [0, 4]) test(`Spark · chapter ${region + 1} across 60 and 120 Hz keeps all spawns, damage and rewards`, t => {
  function replay(hz) {
    const clock = new ArcadeClock()
    const game = new Wilds({ ...camper(), cleared: region }, region, 913)
    const playing = () => !game.result
    let steps = 0
    const waves = []
    const tick = dt => {
      steps++
      game.step(dt, { x: 0, y: 0 }, true)
      if (game.wave > waves.length) waves.push(steps)
      assert.equal(game.cards.length, 0)
      if (steps % 120 === 0 || game.result) {
        const alive = game.enemies.filter(e => e.hp > 0).length
        assert.equal(game.kills + alive, game.spawned)
      }
    }
    for (let frame = 0; playing() && frame <= 300 * hz; frame++) {
      clock.advance(1000 * frame / hz, tick, playing)
      if (playing()) assert.equal(steps, frame * 120 / hz)
    }
    assert.equal(game.result, 'won')
    assert.equal(waves.length, 4)
    assert.ok(Math.abs(game.elapsed - steps * STEP) < 1e-7)
    const { kills, spawned, level, coins, ranks, hp, bestCombo, bursts, packs, drained, seed } = game
    return { steps, waves, kills, spawned, level, coins, ranks, hp, bestCombo, bursts, packs, drained, seed }
  }
  const first = replay(60)
  assert.deepEqual(replay(120), first)
  t.diagnostic(JSON.stringify(first))
})
