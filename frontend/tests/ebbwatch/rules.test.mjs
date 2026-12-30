import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, execute, order, bonus } from '../../src/modules/ebbwatch/battle.ts'
import { charts, at, terrain, label } from '../../src/modules/ebbwatch/terrain.ts'
import { chronicle } from '../../src/modules/ebbwatch/chronicle.ts'
import { deployment, recruit } from '../../src/modules/ebbwatch/company.ts'
import { space, routes, occupied, passable, zone, reach, sight } from '../../src/modules/ebbwatch/grid.ts'
import { blockReason, forecast, decide } from '../../src/modules/ebbwatch/combat.ts'
import { fresh, parse, legalTree, points, replay } from '../../src/modules/ebbwatch/progress.ts'

const scenario = (chapter = 0) => begin(chapter, fresh())
const move = (id, to) => order(id, 'move', to)
const brace = id => order(id, 'brace')
const skill = (id, target) => order(id, 'skill', target)
const attack = (id, target) => order(id, 'attack', target)

// Independent grid relaxation, without the pathfinder's neighbour, cost or queue logic.
function costs(map, source, blocked = new Set()) {
  const dist = Array(72).fill(Infinity)
  dist[source] = 0
  let changed = true
  while (changed) {
    changed = false
    for (const [y, row] of map.entries()) for (let x = 0; x < row.length; x++) {
      const to = y * 9 + x, tile = row[x]
      if (blocked.has(to) || tile === '~' || tile === '#') continue
      for (const [a, b] of [[x+1,y], [x-1,y], [x,y+1], [x,y-1]]) {
        const from = map[b]?.[a]
        if (!from) continue
        const price = 1 + Number(tile === ':' || (tile === '^' && from !== '^'))
        const next = dist[b * 9 + a] + price
        if (next < dist[to]) {
          dist[to] = next
          changed = true
        }
      }
    }
  }
  return dist
}

test('六章 · 敌我出生点无重叠、钟印与剧情一致，每个出生点都能抵达全部可走地块', () => {
  const seals = [['E5'], ['G2','D7'], ['E4'], ['H5'], ['B2','H2'], ['E1']]
  assert.equal(charts.length, 6)
  assert.equal(new Set(charts.map(rows => rows.join(''))).size, 6)
  assert.equal(chronicle.length, charts.length)
  assert.equal(deployment.length, charts.length)
  for (const [chapter,map] of charts.entries()) {
    const b = scenario(chapter)
    assert.equal(map.length, 8)
    assert.ok(map.every(row => row.length === 9 && [...row].every(t => t in terrain)))
    assert.equal(new Set(b.units.map(u => u.pos)).size, b.units.length)
    assert.deepEqual(space.filter(p => at(chapter,p) === '*').map(label), seals[chapter])
    for (const name of seals[chapter]) {
      assert.ok([chronicle[chapter].goal, chronicle[chapter].bonus].some(text => text.includes(name)))
    }
    for (const u of b.units) {
      assert.ok(passable(chapter,u.pos))
      const travel = costs(map,u.pos)
      assert.deepEqual(space.filter(p => Number.isFinite(travel[p])), space.filter(p => passable(chapter,p)))
    }
  }
})

test('六章 · 每名角色所有可选落点都是预算内的最小代价路线，不可跨行或穿人', () => {
  for (const [chapter,map] of charts.entries()) {
    const b = scenario(chapter)
    for (const actor of b.units) {
      const blocked = new Set(b.units.filter(v => v !== actor).map(v => v.pos))
      const expected = costs(map, actor.pos, blocked)
      const legal = routes(b,actor)
      assert.deepEqual([...legal.keys()].sort((a,b) => a-b), space.filter(p => expected[p] <= actor.stride))
      for (const [dest,{cost,path}] of legal) {
        assert.equal(path[0], actor.pos)
        assert.equal(path.at(-1), dest)
        assert.equal(cost, expected[dest])
        for (const [i,p] of path.entries()) {
          assert.ok(!blocked.has(p) && passable(chapter,p))
          if (!i) continue
          const prev = path[i-1]
          assert.equal(Math.abs(prev%9-p%9) + Math.abs(Math.floor(prev/9)-Math.floor(p/9)), 1)
          const uphill = at(chapter,p) === '^' && at(chapter,prev) !== '^'
          assert.equal(expected[p]-expected[prev], uphill || at(chapter,p) === ':' ? 2 : 1)
        }
      }
    }
  }
})

test('上坡、泥滩各耗两点，同高换位和下坡耗一点，倒下的单位让出位置', () => {
  const b = scenario(), [lin,yan] = b.units
  lin.pos = 3
  assert.equal(routes(b,lin).get(5).cost, 3)
  lin.pos = 4
  assert.equal(routes(b,lin).get(3).cost, 1)
  lin.pos = 30
  assert.equal(routes(b,lin).get(31).cost, 2)
  assert.ok(!routes(b,lin).has(38))
  yan.hp = 0
  assert.equal(occupied(b,38), undefined)
  assert.ok(routes(b,lin).has(38))
  lin.root = true
  assert.deepEqual([...routes(b,lin).keys()], [lin.pos])
})

test('视线不能穿柱或擦角，所有地图可站格之间视线对称', () => {
  for (const chapter of charts.keys()) {
    const tiles = space.filter(p => passable(chapter,p))
    for (const p of tiles) for (const q of tiles) assert.equal(sight(chapter,p,q), sight(chapter,q,p))
  }
  const b = scenario(), yan = b.units[1], foe = b.units[3]
  yan.pos = 19
  for (const pos of [21,29]) {
    foe.pos = pos
    assert.equal(blockReason(b,yan,foe,false), '石柱遮挡')
    assert.equal(forecast(b,yan,foe,false), undefined)
    assert.ok(!zone(b,yan,false).includes(foe.pos))
  }
  assert.ok(zone(b,yan,false).includes(27))
})

test('高台扩展远射但不扩展近战或还灯，矮墙只减远伤，防护可叠加且至少伤害一点', () => {
  const b = scenario(), [lin,yan,su,foe] = b.units
  assert.equal(reach(b,yan,false), 4)
  assert.equal(reach(b,{...yan,pos:28},false), 5)
  assert.equal(reach(b,{...lin,pos:28},false), 1)
  assert.equal(reach(b,{...su,pos:28},true), 3)
  const hit = (a,z,brace = false) => forecast(b,{...yan,pos:a},{...foe,pos:z,brace},false)
  assert.equal(hit(28,37).value, -8)
  assert.equal(hit(37,28).value, -5)
  assert.equal(hit(4,5).value, -6)
  assert.equal(hit(37,38).value, -6)
  assert.equal(hit(36,38).value, -3)
  assert.equal(hit(36,38,true).value, -1)
  assert.match(hit(28,38,true).detail, /高差\+2.*掩体-3.*防护-3/)
  assert.equal(hit(28,38,true).value, -2)
})

test('英雄非法行动不改变战场，移动后只能由本人执行一次合法操作', () => {
  const b = scenario()
  function illegal(...codes) {
    const before = structuredClone(b)
    for (const code of codes) {
      assert.throws(() => execute(b,code))
      assert.deepEqual(b,before)
    }
  }
  illegal(-1, NaN, 1.5, 0, 5000, 4001, brace(3), move(0,48), move(0,47), move(0,38),
    move(0,99), attack(0,3), attack(0,0), skill(2,3), skill(0,42))
  execute(b,move(0,39))
  assert.equal(b.pending, 0)
  illegal(move(0,40), brace(2), attack(1,3), attack(0,3))
  execute(b,skill(0,3))
  assert.equal(b.pending, -1)
  illegal(brace(0), move(0,40))
  b.units[1].hp = 0
  illegal(brace(1))
})

test('移到钟印还未点亮，回放可撤销待确认的移动，行动落定才记支线', () => {
  const p = {...fresh(), chapter:0, orders:[move(0,40)]}
  const moved = replay(parse(p))
  assert.equal(moved.pending, 0)
  assert.equal(bonus(moved), false)
  assert.deepEqual(replay({...p,orders:[]}),scenario())
  execute(moved,brace(0))
  assert.equal(bonus(moved), true)
  assert.deepEqual(moved.seals,[40])
  assert.deepEqual(replay({...p,orders:[...p.orders,brace(0)]}),moved)
})

test('预览与实际扣血、战斗回放帧一致，过量伤害和治疗按生命上下限截断', () => {
  const b = scenario(), [,yan,su,foe] = b.units
  const frames = []
  foe.hp = 2
  const before = structuredClone(b)
  const hit = forecast(b,yan,foe,false)
  assert.deepEqual(b,before)
  assert.equal(hit.value,-2)
  execute(b,attack(1,3),frames)
  assert.equal(foe.hp,0)
  assert.equal(frames[0].motion.value,hit.value)
  assert.deepEqual(frames[0].units,before.units)
  assert.ok(b.events.at(-1).includes(hit.detail))
  su.hp -= 3
  assert.ok(zone(b,su,true).includes(su.pos))
  assert.equal(forecast(b,su,su,true).value,3)
  execute(b,skill(2,2),frames)
  assert.equal(su.hp,su.max)
  assert.equal(su.brace,true)
  assert.equal(frames[1].motion.value,3)
  assert.equal(forecast(b,yan,foe,false),undefined)
})

test('碎甲枪标记追加三点，缚潮箭限制移动一轮，英雄技能隔一轮恢复', () => {
  const b = scenario()
  const guard = b.units[3] = recruit(3,'guard',41,0)
  const [lin,yan,su] = b.units
  execute(b,move(0,39))
  assert.equal(forecast(b,yan,guard,true).value,-6)
  execute(b,skill(0,3))
  assert.equal(guard.mark,true)
  assert.equal(forecast(b,yan,guard,true).value,-9)
  execute(b,skill(1,3))
  assert.equal(guard.root,true)
  assert.deepEqual(decide(b,3).path,[41])
  assert.equal(guard.hp,4)
  assert.equal(lin.cool,2)
  assert.equal(b.round,1)
  execute(b,skill(2,0))
  assert.equal(b.round,2)
  assert.equal(guard.pos,41)
  assert.ok(!guard.root && !guard.mark && !lin.brace)
  for (const u of [lin,yan,su]) assert.ok(u.cool === 1 && !u.done)
  assert.equal(blockReason(b,yan,guard,true),'技能仍在冷却')
  assert.throws(() => execute(b,skill(1,3)))
  for (const id of [0,1,2]) execute(b,brace(id))
  assert.equal(b.round,3)
  for (const u of [lin,yan,su]) assert.equal(u.cool,0)
  assert.ok(forecast(b,su,su,true))
})

test('敌方阶段仅在全部存活英雄完成行动后结算，轮限后不可再操作', () => {
  const b = scenario()
  b.round = chronicle[0].turnLimit
  b.units[1].hp = 0
  execute(b,brace(2))
  assert.equal(b.result,'playing')
  const frames = []
  execute(b,brace(0),frames)
  assert.ok(frames.some(f => f.motion.id >= 3))
  assert.equal(b.result,'lost')
  assert.throws(() => execute(b,brace(0)))
})

test('成长点封顶三点，技能树有前置，错误配装、越章及非法回放不接受', () => {
  const p = fresh()
  assert.equal(points(p),0)
  assert.ok(!legalTree(p,1))
  p.medals[0] = 2
  assert.equal(points(p),1)
  assert.ok(legalTree(p,1) && !legalTree(p,3))
  p.medals[1] = 1
  assert.equal(points(p),2)
  assert.ok(legalTree(p,5) && legalTree(p,10))
  assert.ok(!legalTree(p,6) && !legalTree(p,9))
  p.medals.fill(2)
  assert.equal(points(p),3)
  assert.ok(legalTree(p,7) && legalTree(p,11) && !legalTree(p,15))
  for (const bad of [
    {gear:[3,1,2]}, {talents:[1,0,0]}, {medals:[0,1,0,0,0,0]}, {chapter:1},
    {chapter:0,orders:[brace(0),brace(0)]}, {chapter:0,orders:[move(0,39),brace(1)]},
  ]) assert.throws(() => parse({...fresh(),...bad}))
})

test('装备与技能树加成独立，进阶枪、穿甲、回春和长明的预览及结算生效', () => {
  const b = scenario()
  const p = parse({...fresh(), medals:[2,2,1,0,0,0], gear:[0,1,2], talents:[7,7,7]})
  const built = begin(0,p), [lin,yan,su] = built.units
  assert.deepEqual([lin.max,lin.atk,lin.armor],[35,8,3])
  assert.deepEqual([yan.stride,yan.atk],[6,7])
  assert.deepEqual([su.max,su.atk],[27,6])
  assert.equal(begin(2,p).units[0].max,lin.max+4)
  const guard = built.units[3] = recruit(3,'guard',41,0)
  assert.equal(forecast(built,{...lin,pos:39},guard,true).value,-11)
  assert.equal(forecast(built,yan,guard,true).value,-9)
  assert.equal(forecast(b,b.units[1],guard,true).value,-6)
  lin.hp = 1
  execute(built,skill(2,0))
  assert.equal(lin.hp,14)
  assert.equal(su.cool,0)
  const alt = begin(0,parse({...p,talents:[11,11,11]}))
  assert.equal(alt.units[1].reach,5)
  assert.equal(alt.units[2].atk,8)
  alt.units[0].hp -= 8
  execute(alt,brace(0))
  assert.equal(alt.units[0].hp,alt.units[0].max-3)
})

test('敌方仅访问当前公开战场，不读未来指令或存档，不修改输入，所有计划都能合法移动及命中', () => {
  for (const chapter of charts.keys()) {
    const b = scenario(chapter)
    for (const round of [1,2]) {
      const board = {chapter,round,units:b.units}
      const before = structuredClone(board)
      const visible = new Proxy(board, {get(obj,key) {
        assert.ok(['chapter','round','units'].includes(key),String(key))
        return obj[key]
      }})
      for (const u of b.units.slice(3)) {
        const plan = decide(visible,u.id)
        assert.deepEqual(plan,decide({...board,orders:[123],talents:[3,3,3]},u.id))
        assert.deepEqual(board,before)
        const pos = plan.path.at(-1)
        assert.deepEqual(plan.path,routes(board,u).get(pos)?.path)
        if (plan.target !== undefined) {
          const target = b.units[plan.target]
          assert.ok(forecast(board,{...u,pos},target,plan.skill))
          assert.equal(plan.target >= 3,u.role === 'priest' && plan.skill)
        }
      }
    }
  }
})

test('定身不禁止反击，石柱挡住射手，诵潮师优先治疗，沉钟王偶数轮使用震潮', () => {
  const b = scenario()
  b.units = b.units.slice(0,4)
  b.units[0].pos = 40
  b.units[3].root = true
  assert.deepEqual(decide(b,3),{path:[41],target:0,skill:false})
  b.units[0].pos = 21
  b.units[1].hp = b.units[2].hp = 0
  b.units[3] = {...recruit(3,'bolt',19,0),root:true}
  assert.equal(decide(b,3).target,undefined)
  b.units[3] = {...recruit(3,'priest',22,0),root:true}
  b.units.push(recruit(4,'guard',23,0))
  assert.equal(decide(b,3).target,0)
  b.units[4].hp -= 8
  assert.deepEqual(decide(b,3),{path:[22],target:4,skill:true})
  assert.equal(forecast(b,b.units[3],b.units[4],true).value,7)
  b.units[3] = {...recruit(3,'king',24,0),root:true}
  assert.equal(decide(b,3).target,undefined)
  b.round = 2
  assert.deepEqual(decide(b,3),{path:[24],target:0,skill:true})
  assert.equal(forecast(b,b.units[3],b.units[0],true).value,-11)
  assert.throws(() => decide(b,0))
  assert.throws(() => decide(b,99))
})
