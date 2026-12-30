import assert from 'node:assert/strict'
import test from 'node:test'
import { bind, solve, lane } from '../../src/modules/ebbwatch/rig.ts'
import { names } from '../../src/modules/ebbwatch/company.ts'
import { begin, execute } from '../../src/modules/ebbwatch/battle.ts'
import { project } from '../../src/modules/ebbwatch/terrain.ts'
import { passable } from '../../src/modules/ebbwatch/grid.ts'
import { campaign } from './routes.mjs'

const roles = Object.keys(names)
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y)
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' ≠ '+b)
const axisGap = ({face,weapon:{hand},angle}) =>
  Math.abs((hand.x-face.x)*Math.cos(angle)+(hand.y-face.y)*Math.sin(angle))

function limbs(r) {
  for (const {hip,knee,ankle} of [r.near,r.far]) {
    assert.ok(distance(hip,knee)<=bind.thigh+.001)
    assert.ok(distance(knee,ankle)<=bind.shin+.001)
  }
  for (const {shoulder,elbow,hand} of [r.weapon,r.off]) {
    assert.ok(distance(shoulder,elbow)<=bind.arm+.001)
    assert.ok(distance(elbow,hand)<=bind.forearm+9.001)
    assert.ok(distance(elbow,r.face)>34 && distance(hand,r.face)>34)
  }
}

test('八名角色 · 攻击、防守起收势和手肘连续，握点、兵器轴线避开面部', () => {
  for (const role of roles) for (const guard of [false,true]) {
    const rest = solve(role)
    let prev = rest
    for (let i=0;i<=120;i++) {
      const r = solve(role,{attack:i/120,guard})
      limbs(r)
      assert.ok(axisGap(r)>42)
      assert.ok(distance(r.off.elbow,prev.off.elbow)<5)
      assert.ok(distance(r.weapon.elbow,prev.weapon.elbow)<5)
      assert.ok(Math.abs(r.angle-prev.angle)<.09)
      prev = r
    }
    assert.deepEqual(prev,rest)
  }
})

test('八名角色 · 双向行军与六种坡度，支撑足世界坐标不滑移，长柄末端高于地面', () => {
  for (const role of roles) for (const width of [29,42,55,68,81]) for (const sign of [-1,1]) {
    for (const rise of [-47,-29,-11,11,29,47]) {
      const dx=sign*width*300/91, dy=rise*300/91
      let prev
      for (let i=0;i<=100;i++) {
        const r=solve(role,{dx,dy,step:i/100,phase:.1})
        limbs(r)
        assert.ok(r.weapon.hand.y+138*Math.cos(r.angle)<299)
        assert.ok(axisGap(r)>42)
        for (const key of ['near','far']) {
          const foot=r[key].ankle
          if (i===0||i===100) near(foot.y,bind.ankle)
          if (!prev) continue
          const before=prev[key].ankle
          assert.ok(distance(r[key].knee,prev[key].knee)<5)
          if (!foot.lift && !before.lift) {
            near(foot.x+dx/100,before.x)
            near(foot.y+dy/100,before.y)
          }
        }
        prev=r
      }
    }
  }
})

test('六章真实行动 · 所有经过的格子可通行，落脚点在格内，邻格站姿躯干留有间隙', () => {
  let frames=0
  for (const [chapter,kit] of campaign.entries()) {
    const b=begin(chapter,kit)
    const points=Array.from({length:72},(_,i)=>project(chapter,i))
    for (const code of kit.orders) {
      const queue=[]
      execute(b,code,queue)
      for (const {units,motion} of queue) {
        frames++
        for (const dest of motion.path) {
          const occupied=units.filter(u=>u.hp).map(u=>u.id===motion.id?dest:u.pos)
          assert.equal(new Set(occupied).size,occupied.length)
          const bodies=occupied.map(pos=>{
            assert.ok(passable(chapter,pos))
            const dx=lane(pos,occupied,points)
            assert.ok(Math.abs(dx)+16<55)
            return {x:points[pos].x+dx,y:points[pos].y}
          })
          for (const [i,a] of bodies.entries()) for (const b of bodies.slice(i+1)) {
            assert.ok(Math.abs(a.x-b.x)>=26 || Math.abs(a.y-b.y)>=94)
          }
        }
      }
    }
  }
  assert.ok(frames>200)
})
