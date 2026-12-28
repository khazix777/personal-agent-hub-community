import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArcadeClock, STEP } from '../../src/modules/arcade/clock.ts'
import { beasts, chapters, levels, plants } from '../../src/modules/dew/catalog.ts'
import { campaign, fresh, parse, prices, reward } from '../../src/modules/dew/progress.ts'
import { collect, createBattle, plant, remove, step, tileHint } from '../../src/modules/dew/battle.ts'

const challenge = levels.length - 1
function advance(b, seconds) {
  for (let i=0; i<Math.round(seconds/STEP); i++) step(b,STEP)
}

test('露庭 · 章节、首领、首通解锁与推荐种子匹配', () => {
  assert.equal(challenge, 25)
  assert.equal(chapters.length, 5)
  assert.equal(new Set(levels.map(l => JSON.stringify(l.waves))).size, levels.length)
  assert.deepEqual(levels.slice(0,challenge).flatMap(l => l.boss === null ? [] : l.boss), [10,11,12,13,14])
  assert.equal(plants.filter(p => !p.unlock).length, 3)
  assert.equal(new Set(levels.flatMap(l => l.recommended)).size, plants.length)
  assert.equal(new Set(levels.flatMap(l => l.foes)).size, beasts.length)
  for (const [i,l] of levels.entries()) {
    assert.ok(l.recommended.length <= 6)
    assert.equal(new Set(l.recommended).size, l.recommended.length)
    assert.ok(l.recommended.every(id => plants[id].unlock <= i))
    assert.ok(l.water.every(row => l.rows.includes(row)))
    if (i < challenge) assert.equal(l.chapter,Math.floor(i/5))
    let previous = 0
    for (const w of l.waves) {
      for (const {id,row,delay} of w.spawns) {
        assert.ok(l.rows.includes(row))
        assert.ok(beasts[id])
        assert.ok(w.at + delay >= previous)
        previous = w.at + delay
      }
    }
  }
})

test('露庭 · 空格、冷却、开局露水、移除返还与手动采集', () => {
  const b = createBattle(0,[0,1,2],2)
  assert.equal(b.energy,190)
  assert.ok(!plant(b,1,0,0))
  assert.ok(!plant(b,1,1,8))
  assert.ok(!plant(b,1,2,-1))
  assert.ok(!plant(b,1,2,.5))
  assert.ok(!plant(b,7,2,1))
  assert.ok(plant(b,1,2,1))
  assert.ok(!plant(b,0,2,1))
  assert.ok(tileHint(b,1,3,1).includes('冷却'))
  assert.ok(remove(b,2,1))
  assert.ok(!remove(b,2,1))
  assert.equal(b.energy,165)
  assert.ok(!plant(b,1,2,1))
  assert.ok(plant(b,0,2,0))
  advance(b,8)
  assert.equal(b.energy,155)
  assert.equal(b.drops.length,1)
  assert.ok(!collect(b,2,2))
  assert.ok(collect(b,.5,2.5))
  assert.equal(b.energy,180)
  assert.ok(!collect(b,.5,2.5))
  advance(b,13)
  assert.equal(b.energy,250)
  assert.equal(b.drops.length,0)
  const short = createBattle(0,[15])
  assert.ok(!plant(short,15,2,1))
  assert.equal(short.energy,160)
})

test('露庭 · 夜间补给、风向、冻土与水道', () => {
  const night = createBattle(5,[1]), storm = createBattle(15,[1]), frost = createBattle(20,[1])
  const row = storm.stormRow
  advance(night,8)
  advance(storm,8.1)
  assert.equal(night.energy-levels[5].energy,15)
  assert.equal(storm.energy-levels[15].energy,30)
  assert.notEqual(storm.stormRow,row)
  assert.ok(plant(frost,1,0,1))
  assert.equal(frost.cd[1],1.25*plants[1].cd)
  for (const id of [1,7,11]) {
    const wet = createBattle(10,[id])
    advance(wet,6)
    assert.ok(plant(wet,id,2,2))
    step(wet,STEP)
    assert.equal(wet.units[0].wait,plants[id].interval * (id === 1 ? 1.25 : 1))
  }
})

// These small mechanic fixtures isolate target selection from the campaign.
// The complete runs below use the original unmodified stage schedules.
function encounter(deck, enemies) {
  const b = createBattle(24,deck,5)
  b.schedule = enemies.map(([id,row]) => ({id,row,wave:1,at:STEP}))
  return b
}

test('露庭 · 显隐、破甲、持续伤害与治疗', () => {
  const hidden = encounter([1,7],[[3,2]])
  assert.ok(plant(hidden,1,2,1))
  advance(hidden,2)
  assert.equal(hidden.enemies[0].hidden,true)
  assert.equal(hidden.shots.length,0)
  assert.ok(plant(hidden,7,1,0))
  advance(hidden,1.5)
  assert.equal(hidden.enemies[0].hidden,false)
  assert.ok(hidden.enemies[0].hp < hidden.enemies[0].maxHp)
  const armor = encounter([8,12],[[7,1],[7,2]])
  assert.ok(plant(armor,8,1,3))
  assert.ok(plant(armor,12,2,3))
  advance(armor,1)
  assert.equal(armor.enemies[0].armor,beasts[7].armor-3*plants[8].damage)
  assert.ok(armor.enemies[1].burn > 0 && armor.enemies[1].armor > 0)
  assert.ok(armor.enemies[1].hp < armor.enemies[1].maxHp)
  const heal = encounter([6,9,14],[[0,2]])
  assert.ok(plant(heal,9,2,7))
  assert.ok(plant(heal,6,2,6))
  assert.ok(plant(heal,14,1,6))
  step(heal,STEP)
  assert.equal(heal.units[0].hp,plants[9].hp)
  assert.equal(heal.units[1].wait,plants[6].interval*.7)
  assert.equal(heal.enemies[0].hp,heal.enemies[0].maxHp-38)
})

test('露庭 · 相邻三行、双果、范围攻击、缓速、连锁与全场追击', () => {
  for (const [id,count] of [[1,1],[5,3],[10,2],[15,5]]) {
    const b = encounter([id],[0,1,2,3,4].map(r => [0,r]))
    assert.ok(plant(b,id,2,2))
    step(b,STEP)
    assert.equal(b.shots.length,count)
  }
  for (const [id,count,slow] of [[3,1,1],[4,3,0],[11,3,3],[13,4,0]]) {
    const b = encounter([id],[0,1,2,3,4].map(r => [0,r]))
    assert.ok(plant(b,id,id === 13 ? 0 : 2,2))
    advance(b,1)
    assert.equal(b.enemies.filter(e => e.hp < e.maxHp).length,count)
    assert.equal(b.enemies.filter(e => e.slow > 0).length,slow)
  }
})

test('露庭 · 首领撞击、隐身增援、寒甲再生与突破即败', () => {
  const ram = encounter([2],[[10,2]])
  assert.ok(plant(ram,2,2,7))
  step(ram,STEP)
  assert.equal(ram.units[0].hp,plants[2].hp-2*beasts[10].damage)
  const owl = encounter([15],[[11,1]])
  assert.ok(plant(owl,15,1,1))
  advance(owl,6)
  assert.deepEqual(owl.enemies.map(e => e.id),[11,3])
  assert.ok(owl.enemies.every(e => e.hidden))
  assert.equal(owl.shots.length,0)
  const deer = encounter([],[[14,2]])
  advance(deer,7)
  assert.ok(deer.enemies[0].armor > beasts[14].armor)
  assert.ok(deer.enemies[1].hidden)
  const breach = encounter([],[[13,2]])
  advance(breach,50)
  assert.equal(breach.status,'lost')
  assert.equal(breach.kills,0)
  assert.equal(breach.hearts,0)
})

// A reproducible, player-legal build order: line up a producer column and
// match early lanes to their first wave, then reinforce water and boss lanes.
function buildOrder(index) {
  const l = levels[index], has = id => l.recommended.includes(id)
  const rows = Array.from(new Set(l.waves.flatMap(w => w.spawns.map(s => s.row))))
  const order = []
  function put(id,row,col) { if(has(id)) order.push([id,row,col]) }
  if (index === 0) {
    for (const row of rows) put(1,row,1)
    return order
  }
  const bossRows = l.waves.flatMap(w => w.spawns.filter(s => beasts[s.id].boss).map(s => s.row))
  const priority = Array.from(new Set([...bossRows,...l.water,...rows]))
  if (has(15)) {
    put(0,2,0)
    put(15,2,1)
    put(7,1,2)
    put(7,3,2)
    put(0,1,0)
    put(0,3,0)
    put(15,1,1)
    put(0,0,0)
    put(0,4,0)
    put(15,3,1)
    put(15,0,1)
    for (const row of bossRows) put(8,row,3)
    put(15,4,1)
    for (const row of bossRows) put(8,row,4)
    for (const row of priority) put(13,row,5)
    return order
  }
  const producerRows = [2,1]
  for (const [n,row] of rows.entries()) {
    if (n < 2) put(0,producerRows[n],0)
    put(1,row,1)
  }
  put(0,3,0)
  if (l.chapter >= 3) for (const row of [1,3]) put(7,row,2)
  if (index >= 2) {
    put(0,0,0)
    put(0,4,0)
  }
  if (l.chapter < 3 && l.foes.includes(3)) for (const row of [1,3]) put(7,row,2)
  for (const row of [1,3]) put(5,row,3)
  put(14,2,2)
  const attack = [11,13,12,8,10,4,5,3,1].find(has)
  for (const r of priority) {
    if (bossRows.includes(r)) {
      if (has(9)) put(9,r,6)
      else if (has(2)) put(2,r,6)
      put(has(12) ? 12 : attack,r,5)
    }
    put(attack,r,4)
  }
  for (const r of priority) {
    if (bossRows.includes(r)) continue
    if (has(9)) put(9,r,6)
    else if (has(2)) put(2,r,6)
    else put(attack,r,5)
  }
  return order
}
function pilot(b) {
  const order = buildOrder(b.level)
  let n = 0, tick = 0
  return dt => {
    if (tick % 120 === 0 && order[n] && plant(b,...order[n])) n++
    if (tick % 360 === 0) for (const d of [...b.drops]) collect(b,d.x,d.y)
    step(b,dt)
    tick++
  }
}

test('露庭 · 30/60/120/144 Hz 运行 40 秒的固定步长回放完全一致', () => {
  function replay(hz) {
    const b = createBattle(challenge,levels[challenge].recommended,5,117)
    const clock = new ArcadeClock()
    const move = pilot(b)
    for (let frame=0; frame<=40*hz; frame++) clock.advance(frame*1000/hz,move,() => b.status === 'playing')
    assert.ok(Math.abs(b.time-40) < 1e-8 && b.kills > 0)
    return b
  }
  const expected = replay(120)
  for (const hz of [30,60,144]) assert.deepEqual(replay(hz),expected)
})

for (const [i,l] of levels.entries()) {
  test('露庭 · ' + l.name + ' · 推荐卡组三次实战、空场失败与重试', t => {
    const rank = i === challenge ? 5 : 0
    const empty = createBattle(i,l.recommended,rank)
    advance(empty,120)
    assert.equal(empty.status,'lost')
    const frozen = empty.time
    advance(empty,1)
    assert.equal(empty.time,frozen)
    assert.ok(!plant(empty,0,2,1))
    for (const seed of [1,9,117]) {
      const b = createBattle(i,l.recommended,rank,seed)
      assert.equal(b.time,0)
      assert.equal(b.units.length,0)
      const move = pilot(b)
      let peak = 0, payload = 0, boss = false
      while (b.status === 'playing' && b.time < 220) {
        move(STEP)
        boss ||= b.enemies.some(e => beasts[e.id].boss)
        peak = Math.max(peak,b.enemies.length)
        payload = Math.max(payload,b.enemies.length+b.shots.length+b.drops.length+b.units.length+b.effects.length)
      }
      assert.equal(b.status,'won','seed ' + seed)
      assert.equal(boss,l.boss !== null)
      assert.equal(b.wave,l.waves.length)
      assert.equal(b.cursor,b.schedule.length)
      if (i === 0) assert.deepEqual(b.units.map(u => u.id),[1,1,1])
      if (i === challenge) {
        assert.ok(b.kills >= 160 && peak >= 12)
        t.diagnostic(JSON.stringify({seed,peak,payload,kills:b.kills,seconds:+b.time.toFixed(2)}))
      }
    }
  })
}

test('露庭 · 首胜解锁、重玩取最高星、挑战与琥珀边界', () => {
  const profile = fresh()
  assert.deepEqual(parse({...profile, deck:[0,0,1,15]}).deck,[0,1])
  const found = []
  for (let i=0; i<=campaign; i++) {
    const outcome = reward(profile,i,3)
    if (outcome.newSeed >= 0) found.push(outcome.newSeed)
    assert.equal(profile.cleared,Math.min(i+1,campaign))
    assert.equal(outcome.amber,levels[i].boss===null ? 35 : 60)
    assert.deepEqual(reward(profile,i,1),{amber:10,newSeed:-1})
    assert.equal(profile.stars[i],3)
  }
  assert.deepEqual(found,plants.map((_,i)=>i).slice(3))
  assert.ok(profile.amber-10*levels.length>=prices.reduce((a,b)=>a+b,0))
  assert.deepEqual(parse({...profile, deck:[15,0,1]}).deck,[15,0,1])
  profile.amber=999998
  assert.equal(reward(profile,0,2).amber,1)
  assert.equal(profile.amber,999999)
})
