import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4, Vector3} from 'three'
import {createRider} from '../../src/modules/frostline/rider.ts'
import { Run,neutral } from '../../src/modules/frostline/run.ts'
import { Trail } from '../../src/modules/frostline/trail.ts'
import { createMotion } from '../../src/modules/frostline/motion.ts'

// Closest points on finite segments, including parallel shafts and point ends.
// The axes can cross between both pairs of endpoints, so joint distances alone
// do not bound intersections of a pole and a leg.
const u = new Vector3(), v = new Vector3(), w = new Vector3()
const unit = t => Math.max(0, Math.min(1, t))
function distance(a, b, c, d) {
  u.subVectors(b, a)
  v.subVectors(d, c)
  w.subVectors(a, c)
  const uu = u.lengthSq(), uv = u.dot(v), vv = v.lengthSq()
  const uw = u.dot(w), vw = v.dot(w)
  const det = uu*vv - uv*uv
  let s = det > 1e-14 ? unit((uv*vw - vv*uw) / det) : 0
  const t = vv ? unit((s*uv + vw) / vv) : 0
  if (uu) s = unit((t*uv - uw) / uu)
  return w.addScaledVector(u, s).addScaledVector(v, -t).length()
}

test('capsule distance resolves crossings, parallel overlap and disjoint endpoints', () => {
  const a = new Vector3(-1,0,0), b = new Vector3(1,0,0)
  const c = new Vector3(0,-2,0), d = new Vector3(0,1,0)
  assert.ok(distance(a,b,c,d) < 1e-10)
  assert.equal(distance(a,b,c.set(3,2,0),d.set(0,2,0)), 2)
  assert.equal(distance(a,b,c.set(4,4,0),d.set(4,6,0)), 5)
  assert.equal(distance(a,a,c,c), Math.sqrt(41))
})

const sides = ['L','R']
const lengths = [
  ['hip','knee',.445], ['knee','ankle',.435],
  ['shoulder','elbow',.314], ['elbow','hand',.345], ['hand','poleTip',1.14],
]

// Metres, conservative inner volumes for the clothed body and equipment.
// These detect substantial clipping, not every intersection of fabric folds.
const segments = [
  ['trunk','hip','neck',.125], ['head','neck','crown',.085],
  ...sides.flatMap(side => [
    ['upper','shoulder','elbow',.052], ['fore','elbow','hand',.046],
    ['thigh','hip','knee',.072], ['shin','knee','ankle',.058],
    ['boot','toe','heel',.060], ['ski','skiTail','skiTip',.045],
    ['pole','hand','poleTip',.007],
  ].map(([name, a, b, radius]) => [name,a+side,b+side,radius,side])),
]
const landmarks = new Set(segments.flatMap(([,a,b]) => [a,b]))
const pairs = []
for (let i=0; i<segments.length; i++) {
  const [name,a,b,r,side] = segments[i]
  for (const [other,c,d,r2,side2] of segments.slice(i+1)) {
    // Adjacent bones meet at a joint. Boots, bindings and shins share an ankle.
    if (name === 'trunk' && other === 'thigh') continue
    if (side === side2 && ['shin:boot','shin:ski','boot:ski'].includes(name+':'+other)) continue
    const grip = name === 'fore' && other === 'pole' && side === side2
    if (!grip && (a===c || a===d || b===c || b===d)) continue
    pairs.push({a,b,c,d,grip, label:name+(side??'')+' / '+other+(side2??''),
      min: name === 'ski' && other === 'ski' ? .11 : r+r2})
  }
}

// Sample both extremes of the stride, partial weight transfers, steady controls
// and both directions of the tuck/brake transition. The two controls decay at
// 8/s and 10/s respectively. Neither is held at full strength with the other.
function* poses() {
  const ground = [[0,0],[.5,0],[1,0],[0,.5],[0,1],
    [Math.exp(-.8),1-Math.exp(-1)], [1-Math.exp(-.8),Math.exp(-1)]]
  const recovery = [[0,0],[1,0],[.4,0],[0,1],[0,.45],[1,1],[.4,.66]]
  for (const time of [0, Math.PI/14, 3*Math.PI/14, 2.37]) {
    for (const lean of [-1,-.55,0,.55,1]) {
      for (const [tuck,brake] of ground) for (const [impact,crash] of recovery) {
        yield {time,lean,tuck,brake,air:0,flip:0,impact,crash}
      }
      // Residual tuck or braking after launch; air fades near landing even
      // when a late flip is still in progress. A bank strike can occur in air.
      for (const [air,tuck,brake] of [[.06,.92,0],[.25,0,.75],[.65,.5,0],[1,0,0],[.25,0,0]]) {
        for (const crash of [0,.6]) for (let i=0; i<8; i++) {
          yield {time,lean,tuck,brake,air,flip:i*Math.PI/4,impact:0,crash}
        }
      }
    }
  }
}

for (const low of [false,true]) {
  test((low?'low':'high')+' detail skier keeps joint lengths and clearance across the pose matrix', t => {
    const {root,pose,rig} = createRider(low)
    const shaft = new Vector3(), axis = new Vector3(), unflip = new Matrix4()
    const failures = new Map()
    let cases = 0
    function bound(label, actual, min, max, p) {
      const miss = Math.max(min-actual, actual-max)
      if (miss > 1e-7 && miss > (failures.get(label)?.miss ?? 0)) {
        failures.set(label,{label,miss,actual,min,max,p})
      }
    }
    for (const p of poses()) {
      pose(p)
      root.updateMatrixWorld(true)
      cases++
      for (const name of landmarks) {
        const q = rig?.[name]
        if (!q?.isVector3 || !Number.isFinite(q.lengthSq())) {
          assert.fail('missing or invalid rig.'+name+' in '+JSON.stringify(p))
        }
      }
      // Landmarks are root-local after rotation. Undo the flip on a direction
      // vector to check that head and pelvis follow the rotating hierarchy.
      unflip.makeRotationX(-p.flip)
      axis.subVectors(rig.crown,rig.hip).applyMatrix4(unflip)
      bound('crown above hip in skier frame',axis.y,.12,1.1,p)
      bound('knee lateral order',rig.kneeR.x-rig.kneeL.x,.12,Infinity,p)
      for (const side of sides) {
        for (const [a,b,length] of lengths) {
          bound(a+side+' to '+b+side,rig[a+side].distanceTo(rig[b+side]),length-.008,length+.008,p)
        }
        // Local snow is y=0 on the ground. Allow a centimetre for edge bite.
        if (p.air===0) for (const part of ['toe','heel','poleTip']) {
          bound(part+side+' snow clearance',rig[part+side].y,-.01,Infinity,p)
        }
      }
      for (const {a,b,c,d,grip,label,min} of pairs) {
        // The pole must touch its own glove. Exempt just the first 12 cm.
        const start = grip ? shaft.lerpVectors(rig[c],rig[d],.12/1.14) : rig[c]
        bound(label,distance(rig[a],rig[b],start,rig[d]),min,Infinity,p)
      }
    }
    t.diagnostic(cases+' poses, '+pairs.length+' capsule pairs per pose')
    if (failures.size) {
      const worst = [...failures.values()].sort((a,b) => b.miss-a.miss)
      assert.fail(worst.map(({label,actual,min,max,p}) => {
        const limit = actual < min ? '>= '+min.toFixed(4) : '<= '+max.toFixed(4)
        return label+': '+actual.toFixed(4)+' m (expected '+limit+') '+JSON.stringify(p)
      }).join('\n'))
    }
  })
}


function approach(kind,distance) {
  const run=new Run(new Trail(0),false,[0,0,0])
  run.cursor=run.trail.features.findIndex(f=>f.kind===kind)
  run.s=run.next.s-distance
  run.x=run.trail.center(run.next.s)+run.next.offset
  run.yaw=0
  run.speed=18
  return run
}

test('both skis stay attached throughout an early flip and a late aborted attempt',()=>{
  const rider=createRider()
  for(const tick of [12,130]) {
    const run=approach('jump',.05)
    const sample=createMotion()
    const previous=new Vector3(), foot=new Vector3()
    for(let frame=0;frame<208;frame++) {
      run.step(1/120,{...neutral(),action:frame===tick})
      const p=sample(run)
      rider.pose(p)
      rider.root.updateMatrixWorld(true)
      const {rig}=rider
      if(frame) assert.ok(previous.distanceTo(rig.crown)<.15,'helmet discontinuity at '+frame)
      previous.copy(rig.crown)
      for(const suffix of sides) {
        const boot=rider.root.getObjectByName('boot'+suffix)
        foot.set(0,.15,0).applyMatrix4(boot.matrixWorld)
        assert.ok(foot.distanceTo(rig['ankle'+suffix])<1e-5)
        for(const part of ['skiTip','skiTail','poleTip']) {
          assert.ok(rig[part+suffix].y+run.height>-.01,part+' contacts ground at '+frame)
        }
      }
    }
    assert.equal(run.flips,tick===12?1:0)
    assert.equal(run.hits,tick===12?0:1)
  }
})

test('a centred rock collision deflects the rendered body without moving the hit test',()=>{
  const run=approach('rock',3.3)
  const sample=createMotion()
  const rock=run.next
  const centre=run.x
  let previous=run.x
  while (run.s < rock.s+3.1) {
    run.step(1/120,neutral())
    const before=run.x, p=sample(run)
    assert.equal(run.x,before)
    if(Math.abs(rock.s-run.s)<.7) assert.ok(Math.abs(p.x-centre)>1.18)
    assert.ok(Math.abs(p.x-previous)<.2)
    previous=p.x
  }
  assert.equal(run.hits,1)
  assert.equal(previous,run.x)
})
