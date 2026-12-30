import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Run,neutral} from '../../src/modules/frostline/run.ts'
import {Trail} from '../../src/modules/frostline/trail.ts'
import {controls} from '../../src/modules/frostline/inputs.ts'
import {challengeUnlocked,fresh,parse,settleChallenge,unlocked} from '../../src/modules/frostline/profile.ts'

const step=(r,changes={})=>r.step(1/120,{...neutral(),...changes})
const run=(mode='style')=>new Run(new Trail(0,mode),false,[0,0,0])
function approach(r,feature,error=0) {
  r.cursor=r.trail.features.indexOf(feature)
  r.s=feature.s-.05
  r.x=r.trail.center(feature.s)+feature.offset+error
  r.speed=20
  r.yaw=r.trail.yaw(feature.s)
}
function trick(r,{spin=1,pose,hold=46,flip=false,ramp=false}={}) {
  const f=r.trail.features.find(f=>f.kind===(ramp?'launch':'gate'))
  approach(r,f)
  if(!ramp) {
    r.s=0
    r.x=0
    r.yaw=r.trail.yaw(0)
  }
  step(r,ramp?{}:{action:true})
  assert.ok(r.air)
  const before=r.tricks.points
  for(let i=0;i<300 && r.air;i++) {
    step(r,{spin:!i?spin:undefined,action:flip && !i,pose:i<hold?pose:undefined})
    if(r.air) assert.equal(r.tricks.points,before,'do not bank an airborne trick')
  }
  assert.ok(!r.air)
  const gain=r.tricks.points-before
  for(let i=0;i<26;i++) step(r)
  return gain
}

test('repeated moves decay to zero and a new clean move restarts the chain',()=>{
  const r=run()
  const points=Array.from({length:5},()=>trick(r))
  assert.deepEqual(points,[340,153,51,0,0])
  assert.equal(r.tricks.combo,0)
  assert.equal(trick(r,{spin:-1}),340)
  assert.equal(r.tricks.combo,1)
  assert.ok(trick(r,{pose:'grab'})>600)
  assert.equal(r.tricks.combo,2)
  assert.ok(trick(r,{pose:'cross',flip:true})>1400)
  assert.equal(r.tricks.best,3)
  assert.equal(r.hits,0)
})

test('grabs and crossed skis take different hold times and require a safe release',()=>{
  assert.ok(trick(run(),{pose:'grab',hold:29})>340)
  assert.equal(trick(run(),{pose:'cross',hold:29}),340)
  for(const pose of ['grab','cross']) {
    const r=run()
    assert.equal(trick(r,{pose,hold:300}),0)
    assert.match(r.message,/松板太晚/)
    assert.equal(r.hits,1)
    assert.equal(r.tricks.clean,0)
  }
})

test('full crystal lines charge exactly one subsequent trick, and pro ramps multiply it',()=>{
  const r=run()
  const group=r.trail.features.filter(f=>f.kind==='thread').slice(0,3)
  for(const f of group) { approach(r,f); step(r) }
  assert.equal(r.tricks.gems,3)
  assert.equal(r.tricks.sets,1)
  assert.equal(r.tricks.bonusTime,5)
  assert.ok(r.tricks.chargeUntil>r.time)
  const gain=trick(r,{ramp:true})
  assert.equal(gain,Math.round(340*1.5*1.5))
  assert.equal(r.tricks.pro,1)
  assert.equal(r.tricks.chargeUntil,0)
})

test('open centre bypasses pillars and pro launch, rock contact and high clearances do not collect',()=>{
  for(const side of [-1,1]) {
    const r=run('hunt')
    const f=r.trail.features.find(f=>f.kind==='thread')
    approach(r,f,1.8*side)
    step(r)
    assert.equal(r.hits,1)
    assert.equal(r.tricks.gems,0)
    assert.equal(r.tricks.bonusTime,-2)
  }
  const r=run('hunt')
  for(const f of r.trail.features.filter(f=>['launch','thread'].includes(f.kind))) {
    approach(r,f,-f.offset)
    step(r)
    assert.equal(r.air,false)
  }
  assert.equal(r.hits+r.tricks.gems,0)
  const f=r.trail.features.find(f=>f.kind==='thread')
  approach(r,f)
  r.height=2.4
  step(r)
  assert.equal(r.tricks.gems,0)
})

test('a missed gate and a collision break combos and subtract only banked points',()=>{
  const r=run()
  trick(r)
  assert.equal(r.tricks.combo,1)
  const gate=r.trail.features.find(f=>f.kind==='gate')
  approach(r,gate,gate.radius+1)
  step(r)
  assert.equal(r.tricks.points,220)
  assert.equal(r.tricks.combo,0)
  assert.match(r.message,/断连.*120/)
  const rock=r.trail.features.find(f=>f.kind==='rock')
  approach(r,rock)
  step(r)
  assert.equal(r.tricks.points,0)
  assert.match(r.message,/220/)
})

test('hunt has a real deadline with no avalanche and a terminal state cannot farm bonuses',()=>{
  const r=run('hunt')
  r.time=r.trail.info.par+4-.004
  step(r)
  assert.equal(r.status,'timeout')
  assert.equal(r.gap,140)
  const snapshot=JSON.stringify(r)
  for(let i=0;i<300;i++) step(r,{action:true,spin:1,pose:'grab'})
  assert.equal(JSON.stringify(r),snapshot)
})

test('classic controls ignore new moves and the first launch accepts a buffered combination',()=>{
  const a=run('race'),b=run('race')
  for(let i=0;i<120;i++) {
    step(a,{spin:1,pose:'grab'})
    step(b)
  }
  assert.deepEqual(a.tricks,b.tricks)
  assert.equal(a.s,b.s)
  assert.equal(a.air,false)
  const r=run()
  const f=r.trail.features.find(f=>f.kind==='launch')
  approach(r,f)
  step(r,{action:true,spin:-1})
  assert.ok(r.rotating && r.air && r.tricks.isPro)
  assert.equal(r.tricks.direction,-1)
})

test('keyboard and touch can hold a pose and tuck while pulsing a spin without repeats',()=>{
  const c=controls()
  const key=(code,type='keydown',repeat=false)=>c.key({code,type,repeat,preventDefault(){}})
  const point=pointerId=>({button:0,pointerId,currentTarget:{setPointerCapture(){}}})
  key('KeyW')
  key('KeyZ')
  key('KeyQ')
  assert.deepEqual(c.value,{...neutral(),tuck:true,pose:'grab',spin:-1})
  c.consume()
  key('KeyQ','keydown',true)
  assert.equal(c.value.spin,undefined)
  key('KeyZ','keyup')
  c.down(point(2),'cross')
  c.down(point(3),'spinRight')
  assert.deepEqual(c.value,{...neutral(),tuck:true,pose:'cross',spin:1})
  c.consume()
  c.up(point(2))
  assert.equal(c.value.pose,undefined)
  c.reset()
  assert.deepEqual(c.value,neutral())
})

test('a pure collector can unlock all challenge mountains without changing race medals',()=>{
  let p=fresh()
  for(const id of [0,1]) {
    assert.ok(challengeUnlocked(p,id))
    assert.equal(challengeUnlocked(p,id+1),false)
    settleChallenge(p,id,false,'hunt',{win:true,time:60,points:0,combo:0,gems:6,stars:2})
    p=parse(JSON.parse(JSON.stringify(p)))
    assert.ok(challengeUnlocked(p,id+1))
    assert.equal(unlocked(p,id+1),false)
  }
})

test('gate and landing feedback uses the currency of the current event',()=>{
  for(const mode of ['race','style','hunt']) {
    const r=run(mode)
    approach(r,r.trail.features.find(f=>f.kind==='gate'))
    step(r)
    assert.equal(r.message,mode==='race'?'过门  +100':'过门')
    if(mode==='race') continue
    assert.equal(r.tricks.points,0)
    trick(r,{ramp:true})
    assert.match(r.message,mode==='hunt'?/干净 \+1\.5 秒$/:/干净 \+510$/)
  }
})
