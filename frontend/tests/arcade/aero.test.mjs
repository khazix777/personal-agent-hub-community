import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArcadeClock, STEP } from '../../src/modules/arcade/clock.ts'
import { Flight } from '../../src/modules/aero/flight.ts'
import { cost, freshProfile, parseProfile, parts, routes, settle, unlocked, upgrade } from '../../src/modules/aero/hangar.ts'

const idle = { dx:0, dy:0 }
const loadout = { hull:5, gun:5, wing:5, rocket:5, frame:1 }
function advance(g, frames, input = idle) {
  for (let i = 0; i < frames; i++) g.step(STEP, input)
}

test('Aero · fresh hangar, equipment pricing, capped levels and validated campaign progress', () => {
  const p = freshProfile()
  assert.deepEqual(parseProfile({ best:[0,1,1], credits:-7, frame:1, wing:8, sound:'no' }),p)
  assert.ok(upgrade(p,'hull'))
  assert.equal(p.credits,0)
  assert.ok(!upgrade(p,'hull'))
  settle(p,0,8000,0)
  assert.ok(!unlocked(p,1))
  settle(p,0,0,4321)
  settle(p,0,0,4000)
  assert.ok(unlocked(p,1))
  assert.equal(p.best[0],4321)
  for (const { id } of parts) {
    while (p[id] < 5) {
      const expected = p.credits - cost(p[id])
      assert.ok(upgrade(p,id))
      assert.equal(p.credits,expected)
    }
    assert.ok(!upgrade(p,id))
  }
  p.frame = 1
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(p))),p)
})

test('Aero · scatter covers four lanes, a laser pierces a column only once per target', () => {
  const scatter = new Flight(freshProfile(),0,7)
  advance(scatter,1)
  assert.equal(scatter.shots.length,4)
  assert.ok(scatter.shots.some(b => b.vx > 80))
  assert.ok(scatter.shots.some(b => b.vx < -80))
  const laser = new Flight({ ...freshProfile(), cannon:1 },0,7)
  laser.enemies.push(...[553,525].map((y,id) => ({
    kind:'scout', id, x:240, x0:240, y, age:0, dir:0, hp:25, max:25,
    cooldown:1, attack:0, radius:14, flash:0,
  })))
  advance(laser,9)
  for (const e of laser.enemies) assert.equal(e.hp,25 - 8.1)
})

test('Aero · permanent levels change hull and all three weapons, the light frame trades armor for speed', () => {
  function inspect(p) {
    const g = new Flight(p,0,27)
    const shots = {}
    for (let i = 0; i < 600; i++) {
      g.step(STEP, i < 30 ? {dx:1,dy:0} : idle)
      for (const b of g.shots) shots[b.kind] = b.damage
    }
    return { hp:g.maxHp, x:g.player.x, shots }
  }
  const base = inspect(freshProfile())
  const gear = inspect({ ...freshProfile(), ...loadout })
  assert.equal(gear.hp - base.hp,60)
  assert.ok(gear.x > base.x)
  for (const key of ['fan','wing','rocket']) assert.ok(gear.shots[key] > base.shots[key])
})

test('Aero · damage, pulse clears beams and bullets, cooldown, failure and replay', () => {
  const g = new Flight({ ...freshProfile(), hard:true },0,42)
  while ((!g.barrage.length || g.shield >= g.maxShield) && g.time < 7) g.step(STEP,idle)
  assert.ok(g.shield < g.maxShield)
  assert.ok(g.barrage.length)
  g.beams.push({ x:240, time:.25 })
  const shield = g.shield
  assert.ok(g.pulse())
  assert.equal(g.barrage.length + g.beams.length,0)
  assert.ok(g.shield > shield)
  assert.equal(g.pulse(),false)
  advance(g,120 * 120)
  assert.equal(g.status,'lost')
  assert.equal(g.hp,0)
  const frozen = g.time
  advance(g,300)
  assert.equal(g.time,frozen)
  assert.equal(new Flight(g.p,0,42).kills,0)
})

test('Aero · 60/120 Hz wall-time playback and both graphics options preserve combat', () => {
  function replay(hz,high) {
    const g = new Flight({ ...freshProfile(), high },0,399)
    const clock = new ArcadeClock()
    const step = dt => g.step(dt,{dx: Math.sin(g.time), dy:0})
    const running = () => g.status === 'playing'
    for (let i = 0; i <= 20 * hz; i++) clock.advance(i * 1000 / hz,step,running)
    assert.ok(Math.abs(20 - g.time) < 1e-8)
    return [g.time,g.score,g.player,g.kills,g.power,g.credits,g.shield,g.hp,g.barrage,g.shots]
  }
  assert.deepEqual(replay(60,true),replay(120,false))
})

// This pilot supplies ordinary movement and the same pulse as the player. It
// never bypasses waves, overwrites health, grants drops or skips the boss.
for (const [index,route] of routes.entries()) {
  test('Aero · ' + route.name + ' · both cannons and difficulties clear both flagship phases', t => {
    for (const hard of [false,true]) for (const cannon of [0,1]) {
      const p = { ...freshProfile(), hard, cannon, ...(hard ? loadout : {}) }
      const cues = new Set()
      const g = new Flight(p,index,42, cue => cues.add(cue))
      const phases = new Set(), kinds = new Set(), waves = new Set()
      let peak = 0, beams = 0, payload = 0
      const start = performance.now()
      while (g.status === 'playing' && g.time < 160) {
        const x = g.boss?.x ?? 240 + Math.sin(g.time * 1.5) * 164
        if (!g.charge) g.pulse()
        g.step(STEP,{ ...idle, target:{ x,y:610 } })
        waves.add(g.wave)
        phases.add(g.phase)
        for (const d of g.drops) kinds.add(d.kind)
        peak = Math.max(peak,g.barrage.length)
        beams = Math.max(beams,g.beams.length)
        payload = Math.max(payload,g.fx.length + g.barrage.length + g.shots.length + g.enemies.length + g.drops.length)
      }
      t.diagnostic(JSON.stringify({hard,cannon,peak,payload,kills:g.kills,seconds:g.time.toFixed(2),
        simulationMs:Math.round(performance.now()-start)}))
      assert.equal(g.status,'victory')
      assert.deepEqual([...waves],[1,2,3,4])
      assert.deepEqual([...phases],[0,1,2])
      assert.equal(kinds.size,5)
      assert.ok(cues.has('win') && cues.has('boom') && cues.has('loot'))
      assert.deepEqual(g.power,{ gun:4, wing:4, rocket:4 })
      assert.ok(g.credits > 100)
      if (index > 0) assert.ok(beams > 0)
      if (index === 2) {
        assert.ok(peak >= 150)
        assert.ok(g.kills >= 300)
      }
    }
  })
}
