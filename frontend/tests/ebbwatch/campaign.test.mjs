import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, bonus, execute, order } from '../../src/modules/ebbwatch/battle.ts'
import { chronicle } from '../../src/modules/ebbwatch/chronicle.ts'
import { cleared, fresh, parse, points, replay } from '../../src/modules/ebbwatch/progress.ts'
import { campaign } from './routes.mjs'

const restore = data => parse(JSON.parse(JSON.stringify(data)))

function checkObjective(battle, frames) {
  const { chapter, units, seals, held, round } = battle
  const foes = units.slice(3).filter(u => u.hp > 0)
  assert.equal(battle.result, 'won')
  assert.equal(round, [3, 3, 3, 6, 6, 11][chapter])
  assert.ok(round <= chronicle[chapter].turnLimit)
  assert.equal(bonus(battle), true)
  assert.ok(units.slice(0, 3).every(u => u.hp > 0))
  assert.ok(frames.some(({ motion }) => motion.id >= 3 && motion.path.length > 1))
  assert.ok(frames.some(({ motion }) => motion.id >= 3 && motion.value < 0 && motion.target < 3))
  switch (chapter) {
    case 0:
      assert.equal(foes.length, 0)
      assert.deepEqual(seals, [40])
      break
    case 1:
      assert.deepEqual(seals, [57, 15])
      assert.ok(round <= 4 && foes.length > 0)
      break
    case 2:
      assert.equal(held, 3)
      assert.ok(units.slice(0, 3).some(u => u.pos === 31))
      assert.equal(units.length, 9)
      assert.ok([7, 8].every(id => frames.some(f => f.motion.id === id)))
      break
    case 3:
      assert.equal(units[2].pos, 43)
      assert.ok(units[2].done)
      assert.equal(units.find(u => u.role === 'priest').hp, 0)
      break
    case 4:
      assert.deepEqual(seals, [16, 10])
      assert.ok(!foes.some(u => u.role === 'guard'))
      assert.ok(round <= 6 && foes.length > 0)
      break
    case 5: {
      const king = units.find(u => u.role === 'king')
      assert.equal(king.hp, 0)
      assert.deepEqual(seals, [4])
      assert.ok(frames.some(f => f.motion.id === king.id && f.motion.skill && f.motion.value < 0))
      break
    }
  }
}

function checkDefeat(start) {
  const b = replay(start)
  const orders = []
  while (b.result === 'playing' && orders.length < 144) {
    const u = b.units.slice(0, 3).find(u => u.hp && !u.done)
    const code = order(u.id, 'brace')
    orders.push(code)
    execute(b, code)
  }
  assert.equal(b.result, 'lost')
  if (b.chapter < 3) assert.equal(b.round, chronicle[b.chapter].turnLimit)
  else if (b.chapter === 3) {
    assert.equal(b.units[2].hp, 0)
    assert.ok(b.units[0].hp > 0)
  } else assert.ok(b.units.slice(0, 3).every(u => !u.hp))
  const lost = restore({ ...start, orders })
  assert.deepEqual(replay(lost), b)
  assert.throws(() => restore({ ...lost, orders: [...orders, order(0, 'brace')] }))
  assert.deepEqual(replay(restore({ ...lost, orders: [] })), begin(start.chapter, start))
}

test('从新档逐章出海，每章先败再重开，达成全部支线和全员生还', async t => {
  let profile = fresh()
  assert.equal(campaign.length, chronicle.length)
  for (const [chapter, { gear, talents, orders }] of campaign.entries()) {
    const start = restore({ ...profile, chapter, gear, talents, orders: [] })
    assert.equal(cleared(start), chapter)
    assert.equal(points(start), Math.min(3, chapter))
    const title = chronicle[chapter].title
    await t.test(title + ' · 全程防守导致失败，读档重开恢复初始状态', () => checkDefeat(start))
    await t.test(title + ' · 逐步操作与读档回放一致，主线支线均完成', () => {
      const b = replay(start)
      const frames = []
      for (const [i, code] of orders.entries()) {
        assert.equal(b.result, 'playing')
        const round = b.round
        execute(b, code, frames)
        // Include an unconfirmed move and every enemy phase in the save checks.
        if (i === 0 || b.round !== round || i === orders.length - 1) {
          const checkpoint = restore({ ...start, orders: orders.slice(0, i + 1) })
          assert.deepEqual(replay(checkpoint), b)
        }
      }
      checkObjective(b, frames)
      assert.throws(() => restore({ ...start, orders: [...orders, order(0, 'brace')] }))
      const medals = start.medals.slice()
      medals[chapter] = bonus(b) ? 2 : 1
      const settled = restore({ ...start, medals, orders })
      assert.deepEqual(replay(settled), b)
      profile = restore({ ...settled, chapter: -1, orders: [] })
    })
  }
  assert.deepEqual(profile.medals, [2, 2, 2, 2, 2, 2])
})
