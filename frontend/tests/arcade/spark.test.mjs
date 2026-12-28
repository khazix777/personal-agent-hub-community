import test from 'node:test'
import assert from 'node:assert/strict'
import { STEP } from '../../src/modules/arcade/clock.ts'
import { comboGoal, Wilds } from '../../src/modules/spark/world.ts'
import { bossAttack, terrain, threatens } from '../../src/modules/spark/encounters.ts'
import { drainRate, drainLimit, packChance, packHeal, freshProfile, parseProfile, regions, settle, upgrade } from '../../src/modules/spark/camp.ts'

const still = { x: 0, y: 0 }

for (const [region, info] of regions.entries()) {
  test(info.name + ' · complete three waves, defeat the enraged boss and cash out', t => {
    const p = freshProfile()
    p.starter = region % 4
    p.cleared = region
    const w = new Wilds(p, region, 913)
    const waves = new Set(), phases = new Set(), loot = new Set()
    const arrivals = [0, 0, 0, 0]
    const elites = new Set()
    let warning = false, attacks = false, peak = 0, strikes = 0
    const moves = new Set(), natives = new Set()
    for (let tick = 0; tick < (info.seconds + 75) * 120 && !w.result; tick++) {
      const before = w.spawned
      w.step(STEP, still, true)
      arrivals[w.wave - 1] += w.spawned - before
      peak = Math.max(peak, w.enemies.length)
      waves.add(w.wave)
      if (!elites.has(w.wave) && w.enemies.some(e => e.kind === 'elite')) elites.add(w.wave)
      if (tick % 120 === 0) for (const e of w.enemies) natives.add(e.kind)
      warning ||= w.warnings.length > 0
      if (w.strikes.length) strikes++
      if (w.bossMove) moves.add(w.bossMove)
      for (const d of w.drops) loot.add(d.kind)
      if (w.boss?.hp > 0) {
        phases.add(w.bossPhase)
        attacks ||= w.shots.some(s => s.kind === 'orb')
      }
      assert.equal(w.cards.length, 0, 'auto never waits for a pick')
    }
    assert.ok(arrivals[0] < arrivals[1] && arrivals[1] < arrivals[2])
    assert.ok(peak >= 100 && w.kills >= 2000)
    assert.ok(w.bursts >= 10 && w.bestCombo >= comboGoal)
    assert.equal(w.history.length, 3)
    assert.ok(w.spawned > w.kills)
    assert.ok([1, 2, 3].every(i => elites.has(i)))
    assert.equal(w.result, 'won')
    assert.deepEqual([...waves], [1, 2, 3, 4])
    assert.deepEqual([...phases], [1, 2, 3])
    assert.equal(moves.size, 3)
    if (region >= 4) assert.ok(natives.has(['drone', 'skate', 'scarab', 'wisp'][region - 4]))
    if (region === 7) assert.equal(natives.size, 10)
    assert.deepEqual(loot, new Set(['xp', 'chest', 'coin', 'heart']))
    assert.ok(attacks && w.level > 15 && w.coins > 35)
    assert.ok(warning && strikes)
    assert.ok(w.elapsed > info.seconds)
    assert.ok(w.ranks.slice(0, 4).every(n => n > 0 && n <= 5))
    assert.deepEqual(p.forge, [0, 0, 0, 0, 0])
    settle(p, region, true, w.coins, w.kills)
    assert.equal(p.cleared, region + 1)
    assert.equal(p.best[region], w.kills)
    assert.equal(p.coins, w.coins + 40)
    t.diagnostic(JSON.stringify({ seconds: +w.elapsed.toFixed(2), arrivals, peak, level: w.level,
      kills: w.kills, spawned: w.spawned, combo: w.bestCombo, bursts: w.bursts, coins: w.coins }))
  })
}

test('a normal loadout can clear the fourth storm without overrides', () => {
  const p = { ...freshProfile(), mode: 2, starter: 2, cleared: 3, forge: [2, 2, 2, 2, 2] }
  const w = new Wilds(p, 3, 6)
  for (let tick = 0; tick < 300 * 120 && !w.result; tick++) {
    w.step(STEP, still, true, w.cooldown <= 0)
  }
  assert.equal(w.result, 'won')
  assert.ok(w.hp > 0 && w.elapsed > regions[3].seconds)
})

function stationary(x, y) {
  return { x, y, kind: 'bug', r: 14, hp: 90, max: 90, hit: 0, ice: 0, speed: 0,
    phase: 0, delay: 0, rush: 0, dx: 0, dy: 0 }
}

function weapon(starter) {
  const w = new Wilds({ ...freshProfile(), starter }, 0, 84)
  const targets = [stationary(450, 350), stationary(490, 350), stationary(400, 270), stationary(400, 475)]
  w.enemies.push(...targets)
  for (let i = 0; i < 25; i++) w.step(STEP, still, false)
  return targets
}

test('single target, piercing, chain and shockwave have distinct collision rules', () => {
  const [bolt, ice, arc, ring] = [0, 1, 2, 3].map(weapon)
  const hits = list => list.filter(e => e.hp < e.max).length
  assert.deepEqual([bolt, ice, arc, ring].map(hits), [1, 2, 3, 4])
  assert.ok(ice[0].ice > 0 && ice[1].ice > 0 && bolt[0].ice <= 0)
  assert.equal(ice[0].hp, ice[1].hp)
  assert.ok(ring[0].x > 450 && ring[2].y < 270)
})

function reward(w, kind, value = 1) {
  w.drops.push({ ...w.hero, kind, value, moving: false })
  w.step(STEP, still, false)
}

test('automatic preferences resolve the same offer differently and record the most recent rewards first', () => {
  for (const [strategy, expected] of [[0, 4], [1, 3], [2, 0]]) {
    const w = new Wilds({ ...freshProfile(), strategy: 3 }, 0, 31)
    w.ranks.fill(1)
    w.cards = [0, 3, 4]
    w.setStrategy(strategy)
    assert.equal(w.ranks[expected], 2)
    assert.equal(w.cards.length, 0)
    assert.match(w.history[0], /升级/)
    reward(w, 'chest')
    assert.match(w.history[0], /宝箱/)
    assert.match(w.history[1], /升级/)
    reward(w, 'xp', 1000)
    assert.equal(w.history.length, 3)
    assert.ok(w.history.every(s => s.startsWith('升级')))
  }
})

test('manual offers stay stable through movement, combat, XP banking and repeated input', () => {
  const w = new Wilds({ ...freshProfile(), strategy: 3 }, 0, 311)
  reward(w, 'xp', w.nextXP)
  const offer = w.cards.slice()
  assert.equal(new Set(offer).size, 3)
  const bank = w.nextXP * 3
  reward(w, 'xp', bank)
  for (let i = 0; i < 240; i++) w.step(STEP, { x: 1, y: 0 }, false)
  assert.ok(w.elapsed > 2 && w.hero.x > 400 && w.spawned > 18)
  assert.ok(w.xp >= bank)
  assert.equal(w.level, 2)
  assert.deepEqual(w.cards, offer)
  w.pick(-1)
  assert.deepEqual(w.cards, offer)
  const before = w.ranks[offer[0]]
  w.pick(offer[0])
  w.pick(offer[0])
  assert.equal(w.ranks[offer[0]], before + 1)
  assert.deepEqual(w.cards, [])
  for (let i = 0; i < 50; i++) w.step(STEP, still, false)
  assert.equal(w.level, 3)
  assert.equal(w.cards.length, 3)
})

test('switching to auto consumes a pending manual card once, then drains saved XP', () => {
  const w = new Wilds({ ...freshProfile(), strategy: 3 }, 0, 82)
  reward(w, 'xp', 60) // 13, 20, 27
  assert.equal(w.level, 2)
  assert.equal(w.xp, 47)
  const offered = w.cards.slice()
  w.setStrategy(3)
  w.setStrategy(7)
  assert.deepEqual(w.cards, offered)
  w.setStrategy(1)
  assert.equal(w.cards.length, 0)
  assert.equal(w.level, 4)
  assert.equal(w.xp, 0)
  const snapshot = w.ranks.slice()
  assert.equal(snapshot.reduce((a, b) => a + b), 4)
  w.pick(offered[0])
  w.setStrategy(0)
  w.setStrategy(1)
  w.setStrategy(3)
  assert.deepEqual(w.ranks, snapshot)
  assert.equal(w.history.length, 3)
})

test('chests cannot consume reserved manual ranks, even at the cap', () => {
  const w = new Wilds({ ...freshProfile(), strategy: 3 }, 0, 42)
  w.ranks.fill(5)
  w.ranks[0] = 3
  reward(w, 'xp', w.nextXP)
  assert.deepEqual(w.cards, [0])
  reward(w, 'chest')
  assert.equal(w.ranks[0], 4)
  reward(w, 'chest')
  assert.ok(w.coins > 0)
  assert.equal(w.ranks[0], 4)
  assert.deepEqual(w.cards, [0])
  w.pick(0)
  reward(w, 'xp', 10000)
  assert.ok(w.maxed)
  assert.ok(w.ranks.every(n => n === 5))
  assert.equal(w.cards.length, 0)
  assert.equal(w.level, 2)
  assert.ok(w.xp <= w.nextXP)
})

test('a mass kill unleashes a visible surge, hits outside pulse range and gathers distant loot', () => {
  const w = new Wilds(freshProfile(), 0, 38)
  for (let i = 0; i < comboGoal; i++) w.enemies.push(stationary(450, 350))
  const distant = stationary(650, 350)
  w.enemies.push(distant)
  const coin = { x: 20, y: 20, kind: 'coin', value: 10, moving: false }
  w.drops.push(coin)
  w.step(STEP, still, false, true)
  assert.equal(w.bursts, 1)
  assert.ok(w.combo > comboGoal && distant.hp <= 0)
  assert.equal(coin.moving, true)
  assert.ok(w.fx.some(f => f.kind === 'surge'))
  const peak = w.combo
  w.ranks.fill(0)
  for (let i = 0; i < 252; i++) {
    w.step(STEP, still, false)
    w.ranks.fill(0)
  }
  assert.ok(w.coins >= 10)
  assert.equal(w.combo, 0)
  assert.equal(w.bestCombo, peak)
})

test('movement overrides assistance, pulse clears enemy shots once and has a cooldown', () => {
  const w = new Wilds(freshProfile(), 0, 45)
  const orb = { ...w.hero, kind: 'orb', damage: 20, dx: 80, dy: 0 }
  w.shots.push(orb)
  w.step(STEP, { x: 1, y: 0 }, true, true)
  assert.ok(w.hero.x > 400 && w.cooldown > 0 && w.invulnerable > 0)
  assert.equal(w.shots.includes(orb), false)
  const time = w.cooldown
  w.step(STEP, still, false, true)
  assert.ok(w.cooldown < time)
})

test('defeat is terminal and saves collected coins without unlocking a region', () => {
  const p = { ...freshProfile(), mode: 2 }
  const w = new Wilds(p, 0, 622)
  w.hp = 1
  w.enemies.push(stationary(410, 350))
  w.coins = 4
  w.step(STEP, still, false)
  assert.equal(w.result, 'lost')
  w.step(STEP, still, false)
  assert.equal(w.elapsed, STEP)
  settle(p, 0, false, w.coins, w.kills)
  assert.equal(p.cleared, 0)
  assert.equal(p.coins, 44)
  const retry = new Wilds(p, 0, 622)
  assert.equal(retry.hp, retry.max)
  assert.equal(retry.coins, 0)
})

test('forge purchases affect future runs only and cap at five', () => {
  const p = freshProfile()
  const initial = new Wilds(p, 0, 333)
  assert.ok(upgrade(p, 0))
  assert.equal(upgrade(p, 0), false)
  assert.equal(p.coins, 5)
  p.coins = 1000
  for (let i = 0; i < 5; i++) assert.ok(upgrade(p, 4))
  assert.equal(upgrade(p, 4), false)
  const next = new Wilds(p, 0, 333)
  assert.equal(next.hp, initial.hp + 75)
  for (const w of [initial, next]) {
    w.enemies.push(stationary(450, 350))
    for (let i = 0; i < 15; i++) w.step(STEP, still, false)
  }
  assert.ok(next.enemies[0].hp < initial.enemies[0].hp)
})

test('profile parsing restores valid settings and rejects locked skins and invalid levels', () => {
  const p = { ...freshProfile(), strategy: 2, skin: 3, cleared: 2, sound: false, forge: [4, 3, 2, 1, 0] }
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(p))), p)
  const bad = parseProfile({ ...p, cleared: 1, forge: [99, null, -1], coins: -12, starter: 5 })
  assert.equal(bad.skin, 0)
  assert.deepEqual(bad.forge, freshProfile().forge)
  assert.equal(bad.coins, freshProfile().coins)
  assert.equal(bad.starter, 0)
})

test('stress · keep the weak starter through a packed final wave and boss summons', t => {
  const w = new Wilds({ ...freshProfile(), mode: 2 }, regions.length - 1, 913)
  let crowd = 0, bullets = 0, occupied = 0
  for (let tick = 0; tick < 120 * (regions.at(-1).seconds + 15); tick++) {
    // Artificial stress fixture only. No profile mutations or live game hooks.
    w.invulnerable = 1
    w.ranks.fill(0)
    w.ranks[0] = 1
    w.step(STEP, still, true)
    crowd = Math.max(crowd, w.enemies.length)
    bullets = Math.max(bullets, w.shots.length)
    assert.ok(w.fx.length <= 120)
    if (tick % 120 === 0 && w.boss) {
      const cells = new Set(w.enemies.map(e => Math.floor(e.x / 24) + Math.floor(e.y / 24) * 40))
      occupied = Math.max(occupied, cells.size)
    }
  }
  assert.ok(w.boss && w.boss.hp > 0)
  assert.ok(crowd >= 350 && crowd <= 361)
  assert.ok(occupied >= 100, 'the packed swarm must not collapse into a few points')
  assert.ok(bullets > 20 && bullets < 255)
  assert.ok(w.enemies.every(e => Number.isFinite(e.x + e.y + e.hp)))
  t.diagnostic('peak enemies = ' + crowd + ', peak shots = ' + bullets)
})

test('four-chapter saves extend with zeros, then keep later records across another run', () => {
  const old = { ...freshProfile(), cleared: 4, best: [21, 22, 23, 24], strategy: 2, coins: 101 }
  const next = parseProfile(old)
  assert.deepEqual(next, { ...old, best: [21, 22, 23, 24, 0, 0, 0, 0] })
  settle(next, 4, true, 17, 6200)
  settle(next, 4, false, 1, 50)
  assert.equal(next.cleared, 5)
  assert.equal(next.best[4], 6200)
  assert.deepEqual(parseProfile(next), next)
  assert.deepEqual(old.best, [21, 22, 23, 24])
})

test('drain counts actual damage once, is reduced against bosses and never gives free HP', () => {
  const w = new Wilds(freshProfile(), 0, 50)
  const hit = (hp, damage, kind = 'bug') => {
    const enemy = { ...stationary(100, 200), kind, hp }
    w.damage(enemy, damage)
    return enemy
  }
  w.hp = 100
  hit(100, 50)
  assert.equal(w.hp, 100)
  w.cards = [6]
  w.pick(6)
  assert.equal(w.max, 175)
  assert.equal(w.hp, 100)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(drainRate), [0, .05, .06, .07, .08, .09])
  hit(200, 50)
  assert.equal(w.hp, 102.5)
  const dead = hit(10, 6000)
  assert.equal(w.hp, 103)
  w.damage(dead, 6000)
  hit(300, 0)
  assert.equal(w.hp, 103)
  hit(300, 80, 'boss')
  assert.equal(w.hp, 104)
  for (let i = 0; i < 200; i++) hit(1000, 500)
  assert.equal(w.hp, 100 + drainLimit(1) * 4)
  const before = w.hp
  w.ranks[0] = 0
  for (let i = 0; i < 120; i++) w.step(STEP, still, false)
  hit(1000, 500)
  assert.ok(Math.abs(w.hp - before - drainLimit(1)) < 1e-8)
  const capped = new Wilds(freshProfile(), 0, 37)
  capped.ranks[6] = 5
  capped.damage(stationary(500, 200), 10)
  assert.equal(capped.drained, 0)
  capped.hp -= .3
  capped.damage(stationary(500, 200), 10)
  assert.equal(capped.hp, capped.max)
  assert.ok(Math.abs(capped.drained - .3) < 1e-8)
})

test('actual kills roll health packs by difficulty and pickups respect missing health', t => {
  const counts = []
  const trials = 100000
  for (const mode of [0, 1, 2]) {
    const w = new Wilds({ ...freshProfile(), mode }, 0, 937)
    let last = -1, count = 0
    const gaps = new Set()
    for (let i = 0; i < trials; i++) {
      w.damage(stationary(400, 350), 100)
      const drop = w.drops.find(d => d.kind === 'heart')
      if (drop) {
        assert.equal(drop.value, packHeal)
        if (last !== -1) gaps.add(i - last)
        last = i
        count++
      }
      w.drops.length = 0
    }
    assert.equal(count, w.packs)
    assert.ok(gaps.size > 10)
    const expected = packChance[mode] * trials
    assert.ok(Math.abs(expected - count) < 4 * Math.sqrt(expected))
    counts.push(count)
  }
  assert.ok(counts[0] > counts[1] && counts[1] > counts[2])
  t.diagnostic(JSON.stringify({ trials, counts }))
  const w = new Wilds(freshProfile(), 0, 9)
  w.hp -= 20
  reward(w, 'heart', packHeal)
  assert.equal(w.hp, w.max - 2)
  assert.ok(w.fx.some(f => f.kind === 'heal' && f.x2 === packHeal))
  reward(w, 'heart', packHeal)
  assert.equal(w.hp, w.max)
})

test('later regions and harder modes raise enemy and boss pressure', () => {
  const sample = (region, mode) => {
    const w = new Wilds({ ...freshProfile(), mode, cleared: region }, region, 913)
    w.summon('bug', 0)
    w.summon('boss', Math.PI)
    const bug = w.enemies[0]
    return [bug.max, bug.speed, w.boss.max, w.boss.speed]
  }
  const stronger = (before, after) => assert.ok(after.every((value, i) => value > before[i]))
  for (const mode of [0, 1, 2]) {
    for (let i = 0; i < regions.length; i++) {
      if (i) stronger(sample(i - 1, mode), sample(i, mode))
      if (mode) stronger(sample(i, mode - 1), sample(i, mode))
    }
  }
})

test('the four new enemy families have different attacks and movement', () => {
  const duel = (region, kind) => {
    const w = new Wilds(freshProfile(), region, 913)
    const enemy = { ...stationary(550, 350), speed: 80, kind }
    w.enemies.push(enemy)
    w.chase(STEP)
    return { w, enemy }
  }
  const drone = duel(4, 'drone')
  assert.equal(drone.w.shots.length, 2)
  assert.equal(drone.enemy.x, 550)
  assert.ok(drone.enemy.y < 350)

  const skate = duel(5, 'skate')
  assert.ok(skate.enemy.rush > 0)
  for (let t = 0; t < 60; t++) skate.w.chase(STEP)
  assert.equal(skate.enemy.x, 550)
  for (let t = 0; t < 24; t++) skate.w.chase(STEP)
  assert.ok(skate.enemy.x < 520)

  const scarab = duel(6, 'scarab')
  assert.equal(scarab.w.shots.length, 0)
  scarab.w.damage(scarab.enemy, 100)
  scarab.w.damage(scarab.enemy, 100)
  assert.equal(scarab.w.shots.length, 2)
  assert.ok(scarab.w.shots[0].dy * scarab.w.shots[1].dy < 0)

  const wisp = duel(7, 'wisp')
  const [target] = wisp.w.warnings
  assert.ok(target.x < wisp.w.hero.x)
  for (let t = 0; t < 120; t++) wisp.w.chase(STEP)
  assert.equal(wisp.enemy.x, 550)
  for (let t = 0; t < 14; t++) wisp.w.chase(STEP)
  assert.ok(Math.abs(wisp.enemy.x - target.x) < 2)
  assert.equal(wisp.enemy.blink, undefined)
})

test('every boss changes moves twice, with finite preview times and aligned safe zones', () => {
  const names = new Set()
  const player = { x: 330, y: 195 }
  const beam = { x: 10, y: 10, x2: 110, y2: 10, r: 12 }
  assert.ok(threatens(beam, { x: 50, y: 21 }))
  assert.ok(!threatens(beam, { x: 50, y: 23 }))
  assert.ok(!threatens(beam, { x: 125, y: 10 }))
  const ring = { x: 10, y: 10, r: 100, inner: 50 }
  assert.ok(!threatens(ring, { x: 55, y: 10 }))
  assert.ok(threatens(ring, { x: 75, y: 10 }))
  assert.ok(!threatens(ring, { x: 115, y: 10 }))
  for (let i = 0; i < regions.length; i++) {
    for (const phase of [1, 2, 3]) {
      const move = bossAttack(i, phase, 1, stationary(270, 150), player)
      names.add(move.name)
      const zones = [...terrain(i, 0, player), ...move.warnings]
      for (const w of zones) assert.ok(w.duration >= .9 && w.wait === w.duration)
      assert.ok(move.volleys.every(v => v.every(Number.isFinite)))
      assert.ok(move.volleys.length)
      const grid = Array.from({ length: 56 }, (_, n) => ({ x: 50 + n % 8 * 100, y: 50 + Math.floor(n / 8) * 100 }))
      assert.ok(grid.some(p => zones.every(w => !threatens(w, p, 12))))
    }
  }
  assert.equal(names.size, 3 * regions.length)
})

test('marked targets only take one hit on impact, with a safe ring centre and pulse defence', () => {
  for (const [inner, pulse, damage] of [[0, false, 14], [0, true, 0], [90, false, 0]]) {
    const game = new Wilds(freshProfile(), 0, 913)
    game.warnings.push({ ...game.hero, r: 130, inner, wait: 1, duration: 1 })
    for (let tick = 0; tick < 119; tick++) game.step(STEP, still, false)
    assert.equal(game.hp, game.max)
    assert.equal(game.warnings.length, 1)
    game.step(STEP, still, false, pulse)
    game.step(STEP, still, false)
    assert.equal(game.hp, game.max - damage)
    assert.equal(game.strikes.length, 1)
    assert.equal(game.warnings.length, 0)
    for (let tick = 0; tick < 32; tick++) game.step(STEP, still, false)
    assert.equal(game.strikes.length, 0)
    assert.equal(game.hp, game.max - damage)
  }
})

test('the finale punishes standing still or entering storm unprepared, but gear and movement can win', t => {
  for (const [mode, forge, starter, auto, pulse, outcome] of [
    [0, 0, 3, false, false, 'lost'],
    [2, 0, 2, true, true, 'lost'],
    [1, 2, 3, true, false, 'won'],
    [2, 5, 2, true, true, 'won'],
  ]) {
    const player = { ...freshProfile(), mode, starter, forge: Array(5).fill(forge), cleared: 7 }
    const w = new Wilds(player, 7, 913)
    let min = w.hp
    for (let i = 0; i < 360 * 120 && !w.result; i++) {
      w.step(STEP, still, auto, pulse && w.cooldown <= 0)
      min = Math.min(min, w.hp)
      assert.ok(w.hp >= 0 && w.hp <= w.max)
      assert.ok(w.warnings.length < 100 && w.strikes.length < 100)
    }
    assert.equal(w.result, outcome)
    assert.ok(min < w.max)
    if (outcome === 'won') assert.equal(w.bossPhase, 3)
    t.diagnostic(JSON.stringify({ mode, forge, auto, outcome, min, kills: w.kills }))
  }
})
