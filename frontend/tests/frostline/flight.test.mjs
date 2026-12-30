import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler, Matrix4, Vector3 } from 'three'
import { createMotion, skiTangent } from '../../src/modules/frostline/motion.ts'
import { createRider } from '../../src/modules/frostline/rider.ts'
import { Run, neutral } from '../../src/modules/frostline/run.ts'
import { Trail, launchHeight } from '../../src/modules/frostline/trail.ts'

const dt = 1/120

// Match the scene transform, including the launch pitch and airborne fade.
function placement(r,frame) {
  const pitch=skiTangent(r)*(1-frame.air*.55)
  const y=r.trail.elevation(r.s)+r.height+(r.air ? 0 : r.lip)+.036
  return new Matrix4().makeRotationFromEuler(new Euler(pitch,-r.yaw,0,'XYZ'))
    .setPosition(frame.x,y,-r.s)
}

function start(ramp) {
  const trail = new Trail(0,'style')
  const r = new Run(trail,false,[0,0,0])
  if (ramp) {
    r.cursor=trail.features.findIndex(f => f.kind==='launch')
    r.s=r.next.s-.05
    r.x=trail.center(r.next.s)+r.next.offset
    r.yaw=0
    r.speed=18
    assert.ok(r.lip > 2)
  }
  return r
}

// One input pulse per rotation, hold the chosen pose until release. Track
// physically simulated flight and rendered landmarks through landing compression.
function fly(ramp, trick) {
  const r = start(ramp)
  const {trail} = r
  const index = trail.features.findIndex(f => f.kind==='launch')
  const kicker = trail.features[index]
  const motion = createMotion()
  const {pose,rig} = createRider(true)
  const late = trick==='late'
  const direction = trick==='cross' ? -1 : 1
  const bounds={crown:.13, skiTipL:.24, skiTipR:.24, skiTailL:.24, skiTailR:.24,
    poleTipL:.28, poleTipR:.28}
  const last = new Map()
  let pressed=false, landed=-1, spin=0, flip=0, together=false
  for (let tick=-1; tick<320; tick++) {
    if (tick>=0) {
      const cmd=neutral()
      cmd.action=(!ramp && tick===0) || (trick==='grab' && tick===6)
      if (!pressed && r.air && (late ? r.airtime < .28 : tick===6)) {
        cmd.spin=direction
        pressed=true
      }
      if (!late && tick>=8 && tick<70) cmd.pose=trick
      r.step(dt,cmd)
    }
    const frame=motion(r)
    pose(frame)
    if (tick===0) assert.equal(r.height,ramp ? launchHeight : .02)
    if (r.air) {
      assert.equal(r.tricks.points,0)
      spin=Math.max(spin,-direction*frame.spin)
      flip=Math.max(flip,frame.flip)
      if (!late && frame[trick]>.95 && Math.abs(frame.spin)>1 &&
          (trick!=='grab' || frame.flip>1)) together=true
    } else if (tick>0) {
      if (landed<0) landed=tick
      assert.ok(!frame.spin && !frame.flip && !frame.cross && !frame.grab)
    }
    const transform=placement(r,frame)
    for (const [key,limit] of Object.entries(bounds)) {
      const q=rig[key]
      if (!last.has(key)) last.set(key,new Vector3().copy(q))
      const before=last.get(key)
      assert.ok(before.distanceTo(q) < limit,key+' jumped at tick '+tick)
      before.copy(q)
      // A tail still behind the takeoff plane must clear the marked ramp.
      const p=q.clone().applyMatrix4(transform), s=-p.z
      const lip=s<=kicker.s ? trail.lip(s,p.x-trail.center(s),index) : 0
      const snow=trail.elevation(s)+(lip ? lip+.055 : 0)
      assert.ok(p.y>=snow-.01,key+' below snow at tick '+tick)
    }
    if (landed>=0 && tick>=landed+20) break
  }
  assert.ok(landed>0 && pressed)
  if (late) {
    assert.ok(spin>.25 && spin<Math.PI)
    assert.equal(r.hits,1)
    assert.equal(r.tricks.points,0)
    assert.match(r.message,/旋转未收稳/)
  } else {
    assert.ok(together && spin>6.2)
    assert.equal(flip>6.2,trick==='grab')
    assert.equal(r.flips,Number(trick==='grab'))
    assert.equal(r.hits,0)
    assert.equal(r.tricks.clean,1)
    assert.equal(r.tricks.pro,Number(ramp))
    assert.ok(r.tricks.points>0)
  }
}

for (const ramp of [false,true]) {
  const takeoff = ramp ? 'elevated kicker' : 'manual jump'
  test(takeoff+' banks a right spin, flip and grab together',()=>fly(ramp,'grab'))
  test(takeoff+' banks a left spin and crossed skis together',()=>fly(ramp,'cross'))
  test(takeoff+' aborts a late spin continuously without points',()=>fly(ramp,'late'))
}

test('launch pitch clears the lip without snapping the helmet at takeoff or landing', () => {
  const r=start(true), motion=createMotion(), rider=createRider(true)
  const previous=new Vector3()
  let landed=-1
  for (let tick=-1;tick<320;tick++) {
    if (tick>=0) r.step(dt,neutral())
    const frame=motion(r)
    rider.pose(frame)
    const head=rider.rig.crown.clone().applyMatrix4(placement(r,frame))
    if (tick>=0) assert.ok(previous.distanceTo(head)<.30,'helmet snapped at tick '+tick)
    previous.copy(head)
    if (tick===0) assert.ok(r.air && skiTangent(r)+Math.atan(r.trail.grade(r.s))>.27)
    if (tick>0 && !r.air && landed<0) landed=tick
    if (landed>=0 && tick>=landed+20) break
  }
  assert.ok(landed>0 && r.hits===0)
})

test('classic steering and jumps need no challenge state or duplicate approach survey', () => {
  const trail=new Trail(0), run=new Run(trail,false,[0,0,0]), motion=createMotion()
  Object.defineProperty(run,'tricks',{get(){assert.fail('classic accessed a challenge scorecard')}})
  const survey=trail.lip.bind(trail)
  let reads=0
  trail.lip=(...args)=>{ reads++; return survey(...args) }
  for(let i=0;i<160;i++) {
    run.step(dt,{...neutral(),action:i===0 || i===6})
    motion(run)
    skiTangent(run)
  }
  assert.equal(run.flips,1)
  assert.equal(reads,0)
  run.cursor=trail.features.findIndex(f=>f.kind==='jump')
  run.s=run.next.s-3
  run.x=trail.center(run.s)+run.next.offset
  const lip=run.lip
  assert.ok(lip>0)
  assert.equal(skiTangent(run,lip),-Math.atan(trail.grade(run.s))+.23*Math.sqrt(lip/1.28))
  assert.equal(reads,1)
})
