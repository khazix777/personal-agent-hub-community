import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArcadeClock, STEP } from '../../src/modules/arcade/clock.ts'
import { BEAM_ACTIVE, DIVE_WARNING, Flight, MAX_RANK, PULSE_COOLDOWN } from '../../src/modules/aero/flight.ts'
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

test('Aero · a single shot grows into seven lanes, a laser pierces a column only once per target', () => {
  const scatter = new Flight(freshProfile(),0,7)
  advance(scatter,1)
  assert.equal(scatter.shots.length,1)
  assert.ok(Math.abs(scatter.shots[0].vx) < 1)
  scatter.power.gun = MAX_RANK
  scatter.shots.length = 0
  advance(scatter,21)
  assert.equal(scatter.shots.length,7)
  assert.ok(scatter.shots.some(b => b.vx > 80))
  assert.ok(scatter.shots.some(b => b.vx < -80))
  const laser = new Flight({ ...freshProfile(), cannon:1 },0,7)
  laser.enemies.push(...[553,525].map((y,id) => ({
    kind:'scout', id, x:240, x0:240, y, age:0, dir:0, hp:25, max:25,
    cooldown:1, attack:0, radius:14, flash:0,
  })))
  advance(laser,9)
  for (const e of laser.enemies) assert.equal(e.hp,25 - 5.6)
})

test('Aero · permanent levels change hull and all three weapons, the light frame trades armor for speed', () => {
  function inspect(p) {
    const g = new Flight(p,0,27)
    const shots = {}
    for (let i = 0; i < 600; i++) {
      g.step(STEP, i < 30 ? {dx:1,dy:0} : idle)
      for (const b of g.shots) shots[b.kind] = b.damage
    }
    return { hp:g.maxHp, shield:g.maxShield, x:g.player.x, shots }
  }
  const base = inspect(freshProfile())
  const gear = inspect({ ...freshProfile(), ...loadout })
  assert.equal(gear.hp - base.hp,36)
  assert.equal(gear.shield - base.shield,16)
  const light = inspect({ ...freshProfile(), frame:1 })
  assert.equal(light.hp,base.hp-20)
  assert.equal(light.shots.fan,base.shots.fan*1.12)
  assert.equal(light.shots.wing,base.shots.wing)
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

test('Aero · 30/60/120/144 Hz complete replay and both graphics options preserve combat', t => {
  function replay(hz,high) {
    const g = new Flight({ ...freshProfile(), high },0,399)
    const clock = new ArcadeClock()
    let ticks = 0
    const step = dt => {
      ticks++
      if (ticks % 20 === 1) target = steer(g)
      g.step(dt, { ...idle, target })
    }
    let target
    const running = () => g.status === 'playing'
    for (let i = 0; running() && i <= 220 * hz; i++) clock.advance(i * 1000 / hz,step,running)
    assert.equal(g.status,'victory')
    assert.ok(Math.abs(ticks * STEP - g.time) < 1e-8)
    t.diagnostic(JSON.stringify({ hz, ticks, seconds:g.time, kills:g.kills }))
    return [ticks,g.time,g.score,g.player,g.kills,g.power,g.credits,g.shield,g.hp,
      g.barrage,g.shots,g.drops,g.enemies,g.combo,g.bestCombo,g.boss,g.wave,g.phase]
  }
  const base = replay(60,true)
  for (const hz of [30,120,144]) assert.deepEqual(base,replay(hz,false))
})

test('Aero · an old pilot keeps equipment, scores and access to the new fourth route', () => {
  const legacy = { ...freshProfile(), ...loadout, cannon:1, best:[300,200,100], hard:true, credits:74 }
  const p = parseProfile(legacy)
  assert.deepEqual(p,{ ...legacy, best:[300,200,100,0,0,0,0] })
  assert.ok(unlocked(p,3) && !unlocked(p,4))
  settle(p,3,5,300)
  assert.ok(unlocked(p,4))
  assert.deepEqual(parseProfile(p),p)
})

test('Aero · pickups can be redirected without stopping combat and overflow becomes chips', () => {
  const g = new Flight(freshProfile(),0,42)
  function drop(kind) {
    g.drops.push({ ...g.player, age:0, kind, locked:true })
    g.step(STEP,{ dx:1, dy:0 })
  }
  g.prioritize('rocket')
  for (let i = 0; i < 4; i++) drop('gun')
  assert.deepEqual(g.power,{ gun:1, wing:1, rocket:5 })
  assert.equal(g.focus,undefined)
  assert.ok(g.player.x > 240 && g.time === 4*STEP)
  g.prioritize('wing')
  g.prioritize('wing')
  assert.equal(g.focus,undefined)
  for (let i = 0; i < 8; i++) drop('rocket')
  assert.deepEqual(g.power,{ gun:5, wing:5, rocket:5 })
  drop('wing')
  assert.equal(g.credits,3)
})

test('Aero · real drops support three builds while the same movement and clock continue', () => {
  const outcomes = new Set()
  for (const focus of ['gun','wing','rocket']) {
    const g = new Flight(freshProfile(),0,42)
    g.prioritize(focus)
    for (let tick = 0; tick < 42 * 120; tick++) {
      if (!g.charge) g.pulse()
      g.step(STEP,{ ...idle, target:{ x:240 + 164 * Math.sin(g.time * 1.5), y:610 } })
    }
    assert.equal(g.power[focus],MAX_RANK)
    assert.equal(g.focus,undefined)
    assert.ok(g.time > 41.99 && g.status === 'playing')
    outcomes.add([g.kills,g.bestCombo,g.shield].join('/'))
  }
  assert.equal(outcomes.size,3)
})

test('Aero · launch stall cannot farm a win, shield recharge, chain and pulse have limits', () => {
  const g = new Flight(freshProfile(),0,42)
  advance(g,120*180)
  assert.equal(g.status,'lost')
  assert.ok(g.time < g.length)
  const p = new Flight(freshProfile(),0,42)
  p.shield = 0
  advance(p,60)
  assert.ok(p.shield > 0)
  p.combo = 14
  p.comboTime = 1
  const e = p.spawn('scout',240,160,1)
  const hidden = p.spawn('scout',240,40,1)
  p.pulse()
  advance(p,1)
  assert.ok(e.hp <= 0 && hidden.hp === hidden.max)
  assert.equal(p.bestCombo,15)
  assert.ok(p.charge <= PULSE_COOLDOWN - 1.5)
})

test('Aero · an escaped dive gives no rewards, the flagship still earns a fifth-kill chip', () => {
  const g = new Flight(freshProfile(),3,42)
  const escaped = g.spawn('lancer',-50,190,1)
  g.pulse()
  assert.equal(escaped.hp,escaped.max)
  advance(g,1)
  assert.equal(g.kills,0)
  assert.equal(g.enemies.length,0)
  const h = new Flight(freshProfile(),0,42)
  h.kills = 4
  h.phase = 2
  h.boss = h.spawn('boss',240,160,1)
  h.boss.hp = 1
  h.pulse()
  advance(h,120)
  assert.equal(h.status,'victory')
  assert.equal(h.credits,56)
})

test('Aero · live warnings lock a safe path, beams cannot fire early or stack on top of one another', () => {
  const g = new Flight(freshProfile(),3,42)
  const e = g.spawn('lancer',75,160,1)
  e.hp = 1000
  advance(g,1)
  const { x,y } = e.dive
  assert.ok(e.dive.t > DIVE_WARNING - .01)
  advance(g,90,{ dx:1,dy:0 })
  assert.equal(e.x,75)
  assert.equal(e.dive.x,x)
  assert.equal(e.dive.y,y)
  advance(g,40)
  assert.ok(e.x > 75 && e.y > 160)
  const h = new Flight(freshProfile(),4,7)
  const prism = h.spawn('prism',100,200,1)
  h.enemyFire(prism)
  h.enemyFire(prism)
  assert.equal(h.beams.length,1)
  assert.ok(h.beams[0].time - BEAM_ACTIVE > 1)
  advance(h,120)
  assert.equal(h.shield,h.maxShield)
  advance(h,16)
  assert.ok(h.shield < h.maxShield)
})

// Reconsider the next lateral step using only current positions and velocities.
function steer(g) {
  const aim = g.boss ? g.boss.x + 32 * Math.sin(g.time * 3) : 240 + 159 * Math.sin(1.5 * g.time)
  let x = aim, risk = Infinity
  for (let dx = -48; dx <= 48; dx += 12) {
    const candidate = Math.max(35, Math.min(445, g.player.x + dx))
    let danger = Math.abs(aim - candidate) * .36
    for (const b of g.barrage) {
      const future = (g.player.y - b.y) / (b.vy || .001)
      if (future < 0 || future > .37) continue
      const dist = Math.abs(candidate - b.x - b.vx * future)
      danger += Math.max(0, 25 - dist) * 6
    }
    for (const b of g.beams) {
      if (b.time < .92 && Math.abs(b.x - candidate) < 35) danger += 300
    }
    for (const e of g.enemies) {
      if (Math.abs(g.player.y - e.y) < 65 && Math.abs(e.x - candidate) < e.radius + 27) danger += 180
    }
    if (danger < risk) { risk = danger; x = candidate }
  }
  if (!g.charge && (risk > 65 || g.barrage.length >= 14 || g.enemies.length >= 14)) g.pulse()
  return { x, y:610 }
}

// One campaign per difficulty and cannon. The pilot only steers and uses the
// same pulse as the player, reconsidering the visible threats six times a second.
// No stage retries, free equipment or grants of drops, HP or invulnerability.
for (const hard of [false,true]) for (const cannon of [0,1]) {
  test('Aero · seven routes with earned equipment · hard=' + hard + ' cannon=' + cannon, t => {
    const p = { ...freshProfile(), hard, cannon }
    assert.equal(routes.length,7)
    for (const [index,route] of routes.entries()) {
      assert.ok(unlocked(p,index))
      if (index) {
        const order = ['gun','hull','wing','rocket']
        while (upgrade(p, order.sort((a,b) => p[a]-p[b])[0])) { /* spend earned credits */ }
      }
      const cues = new Set()
      const g = new Flight(p,index,42, cue => cues.add(cue))
      const phases = new Set(), kinds = new Set(), waves = new Set(), enemies = new Set()
      let peak = 0, beams = 0, payload = 0, ticks = 0, target
      while (g.status === 'playing' && g.time < g.length + 160) {
        if (ticks++ % 20 === 0) target = steer(g)
        g.step(STEP,{ ...idle, target })
        waves.add(g.wave)
        phases.add(g.phase)
        for (const d of g.drops) kinds.add(d.kind)
        for (const e of g.enemies) enemies.add(e.kind)
        peak = Math.max(peak,g.barrage.length)
        beams = Math.max(beams,g.beams.length)
        payload = Math.max(payload,g.fx.length + g.barrage.length + g.shots.length + g.enemies.length + g.drops.length)
      }
      t.diagnostic(JSON.stringify({route:route.name, peak, payload, kills:g.kills,
        credits:g.credits, combo:g.bestCombo, seconds:g.time.toFixed(2)}))
      assert.equal(g.status,'victory')
      assert.deepEqual([...waves],[1,2,3,4,5])
      assert.deepEqual([...phases],index < 3 ? [0,1,2] : [0,1,2,3])
      assert.equal(kinds.size,5)
      assert.ok(enemies.has('carrier') && enemies.has('boss'))
      if (route.order.includes('lance')) assert.ok(enemies.has('lancer'))
      if (route.order.includes('prism')) assert.ok(enemies.has('prism'))
      assert.ok(cues.has('win') && cues.has('boom') && cues.has('loot'))
      assert.deepEqual(g.power,{ gun:5, wing:5, rocket:5 })
      assert.ok(g.credits > 100)
      if ([1,2,4,5,6].includes(index)) assert.ok(beams > 0)
      if (index === 2) assert.ok(peak >= 80)
      if (index === 6) assert.ok(g.kills >= 1200)
      settle(p,index,g.credits,g.score)
    }
    assert.ok(p.best.every(n => n > 0))
  })
}
