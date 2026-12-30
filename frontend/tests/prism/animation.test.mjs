import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Animator, heightScale, separation, stagePositions } from '../../src/modules/prism/animation.ts'
import { createBattle, REACH, tick } from '../../src/modules/prism/battle.ts'

const asset=name=>readFileSync(new URL('../../src/modules/prism/'+name,import.meta.url))
const setup=()=>createBattle(1,{kind:0,core:1,gear:0,level:1})

test('each frame lands inside a WebP sheet and has a consistent floor anchor',()=>{
  const frames=JSON.parse(asset('frames.json'))
  assert.equal(frames.length,5)
  for(const [id,actor] of frames.entries()){
    const buf=asset('figure'+id+'.webp')
    assert.equal(buf.toString('ascii',8,16),'WEBPVP8X')
    const width=1+buf.readUIntLE(24,3), height=1+buf.readUIntLE(27,3)
    assert.equal(actor.length,70)
    for(const [x,y,w,h,ox,oy] of actor){
      assert.ok(x>=0 && x+w<=width && y>=0 && y+h<=height)
      assert.ok(ox>0 && ox<w && oy>0 && Math.abs(h-oy)<=4)
      assert.ok((w-ox)*heightScale(id)/180<310)
      assert.ok(ox*heightScale(id)/180<224)
      assert.ok(h*heightScale(id)/180<500)
    }
  }
})

test('frontline spacing is symmetric, monotone and preserves every range threshold',()=>{
  let previous=0
  for(let gap=154;gap<=1350;gap++){
    assert.ok(separation(gap)>previous)
    previous=separation(gap)
    for(const x of [125,800-gap/2,1475-gap]){
      const [left,right]=stagePositions(x,x+gap)
      assert.ok(left>=224 && right<=1376)
      assert.ok(right-left>=300)
      assert.equal(right-left,separation(gap))
      for(const r of REACH) assert.equal(gap<=r,right-left<=separation(r))
    }
  }
})

test('a retreat rewinds the planted foot and pushing against a wall does not cycle the legs',()=>{
  const f=setup().left[0], poses=new Animator()
  const move=x=>poses.frame(f,x,2,false,0)
  const stride=heightScale(0)*1.18
  f.action='move'
  move(300)
  assert.equal(move(300+stride/5),8)
  assert.equal(move(300+stride/10),7)
  assert.equal(move(300+stride/10),0)
  assert.equal(poses.frame(f,370,2,true,0),0)
})

test('casts reach contact at the damage tick and the defeat animation plays after combat stops',()=>{
  const poses=new Animator()
  const actor=setup().left[0]
  for (const [action,index] of [['attack',22],['skill',35]]){
    actor.action=action
    actor.progress=.58
    assert.equal(poses.frame(actor,240,2,false,0),index)
  }
  const b=setup()
  for(let n=0;n<10801 && b.result==='playing';n++)tick(b,{})
  const loser=b.left[0]
  assert.equal(loser.action,'down')
  const frames=[0,.12,.24,.42].map(s=>poses.frame(loser,250,b.time+s,false,s))
  assert.deepEqual(frames,[62,64,66,69])
})

test('the last pose and first pose of closed attacks are both sampled in the correct order',()=>{
  const poses=new Animator(), f=setup().left[0]
  for(const [action,first,last] of [['attack',16,27],['skill',28,41],['dash',46,54],['guard',42,45],['hurt',55,61]]){
    f.action=action
    const visited=new Set()
    for(let n=0;n<=120;n++){
      f.progress=n/120
      f.braced=action==='guard'?f.progress*.09:0
      visited.add(poses.frame(f,420,1,false,0))
    }
    assert.deepEqual([...visited],Array.from({length:last-first+1},(_,i)=>i+first))
  }
})
