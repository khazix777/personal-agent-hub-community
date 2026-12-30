import test from 'node:test'
import assert from 'node:assert/strict'
import { Line3, Ray, Vector3 } from 'three'
import { createRider } from '../../src/modules/frostline/rider.ts'

const air = {time:.43, lean:.5, tuck:0, brake:0, air:1, flip:0, impact:0, crash:0}
const up = new Vector3(0,1,0), right = new Vector3(1,0,0)
const pivot = new Vector3(0,.845,0)
const ray = new Ray(), nearest = new Vector3(), segment = new Line3()
const delta = new Vector3()

// Closest separation of finite segments. A ray's minimum beyond the shaft
// belongs to its endpoint when we clip the ray back to the actual pole length.
function gap(a,b,c,d) {
  ray.origin.copy(a)
  ray.direction.subVectors(b,a).normalize()
  const distanceSq = ray.distanceSqToSegment(c,d,nearest)
  if (a.distanceToSquared(nearest) <= a.distanceToSquared(b)) return Math.sqrt(distanceSq)
  return segment.set(c,d).closestPointToPoint(b,true,nearest).distanceTo(b)
}

function onBone(root,name,x,y,z) {
  return new Vector3(x,y,z).applyMatrix4(root.getObjectByName(name).matrixWorld)
}

for (const low of [false,true]) {
  const detail = low ? 'lite' : 'full'
  test(detail+' arm reaches the outer edge of the raised right ski behind the binding', () => {
    const {root,pose,rig} = createRider(low)
    pose({...air, grab:1, spin:2.2, flip:1.7})
    root.updateMatrixWorld(true)
    const boot = root.getObjectByName('bootR')
    const inverse = boot.matrixWorld.clone().invert()
    const offset = rig.handR.clone().applyMatrix4(inverse)
    assert.ok(offset.distanceTo(new Vector3(.100,.033,.224)) < .001)
    // Check contact on the actual skinned glove, independent of the hand marker.
    const mesh = root.children.find(node => node.isSkinnedMesh)
    const index = mesh.skeleton.bones.findIndex(b => b.name === 'handR')
    const {position,skinIndex} = mesh.geometry.attributes
    let closest = Infinity
    for (let i=0;i<position.count;i++) {
      if (skinIndex.getX(i)!==index) continue
      const p = mesh.applyBoneTransform(i,delta.fromBufferAttribute(position,i)).applyMatrix4(inverse)
      if (p.z < .16 || p.z > .29) continue
      // Linear sidecut between the waist (-.040) and the tail shoulder (.345).
      const edge = .046 + .007*(p.z+.040)/.385
      closest = Math.min(closest, Math.hypot(p.x-edge,p.y-.021))
      assert.ok(p.x > edge-.002 || p.y >= .019 || p.y <= .002, 'hand penetrated the plate')
    }
    assert.ok(closest < .004, 'glove to ski edge: '+closest+' m')
  })

  test(detail+' scissor crosses forward of the boots with vertical separation', () => {
    const {root,pose,rig} = createRider(low)
    pose({...air,cross:1})
    root.updateMatrixWorld(true)
    const [l,r] = ['L','R'].map(s => new Line3(onBone(root,'boot'+s,0,.021,0),
      onBone(root,'boot'+s,0,.021,-.90)))
    assert.ok(l.start.x < r.start.x && l.end.x > r.end.x)
    const t = (r.start.x-l.start.x) / (l.end.x-l.start.x-r.end.x+r.start.x)
    const a = l.at(t,new Vector3()), b = r.at(t,new Vector3())
    assert.ok(Math.abs(a.z-b.z) < .01 && b.y-a.y > .18)
    assert.ok(gap(rig.skiTailL,rig.skiTipL,rig.skiTailR,rig.skiTipR) > .18)
  })

  test(detail+' trick transitions preserve joints, bindings, grip and pole clearance', () => {
    const {pose,root,rig} = createRider(low)
    const segments = [['hip','knee',.445],['knee','ankle',.435],
      ['shoulder','elbow',.314],['elbow','hand',.345],['hand','poleTip',1.14]]
    for (const trick of ['grab','cross']) for (const lean of [-1,0,1]) {
      for (let i=0;i<=32;i++) {
        const t = i/32
        const p = {...air, lean, time:t, [trick]:t, flip:t*Math.PI*2, spin:-t*Math.PI*2}
        pose(p)
        root.updateMatrixWorld(true)
        for (const s of ['L','R']) {
          for (const [a,b,length] of segments) {
            assert.ok(Math.abs(rig[a+s].distanceTo(rig[b+s])-length)<.001, a+s+' length')
          }
          const hand = rig['hand'+s], tip = rig['poleTip'+s]
          for (const [bone,y,point] of [['boot',.15,rig['ankle'+s]],['hand',0,hand],['hand',-1.14,tip]]) {
            assert.ok(onBone(root,bone+s,0,y,0).distanceTo(point)<1e-5)
          }
          for (const other of ['L','R']) {
            assert.ok(gap(hand,tip,rig['skiTip'+other],rig['skiTail'+other])>.065)
            assert.ok(gap(hand,tip,rig['knee'+other],rig['ankle'+other])>.065)
            assert.ok(gap(hand,tip,rig['hip'+other],rig['knee'+other])>.079)
            const shaft = delta.lerpVectors(hand,tip,.12/1.14)
            assert.ok(gap(shaft,tip,rig['elbow'+other],rig['hand'+other])>.053)
          }
        }
        assert.ok(gap(rig.skiTailL,rig.skiTipL,rig.skiTailR,rig.skiTipR)>.13)
      }
    }
  })
}

test('world yaw rotates the flipping rig around the original centre of mass', () => {
  const {pose,rig} = createRider()
  const p = {...air,grab:1}
  pose(p)
  const original = Object.entries(rig).map(([name,v])=>[name,v.clone()])
  pose({...p,cross:1,flip:1.3,spin:-.7})
  for (const [name,v] of original) {
    const expected = v.sub(pivot).applyAxisAngle(right,1.3).applyAxisAngle(up,-.7).add(pivot)
    assert.ok(expected.distanceTo(rig[name])<1e-6,name)
  }
})

test('returning to a classic pose clears all trick transforms', () => {
  const {pose,root} = createRider()
  const snapshot = () => {
    root.updateMatrixWorld(true)
    return root.children.filter(node=>node.isBone).flatMap(node=>node.matrixWorld.toArray())
  }
  pose(air)
  const reference=snapshot()
  pose({...air,grab:1,spin:-1.5,flip:.8})
  pose({...air,cross:.7,spin:.25})
  pose(air)
  assert.deepEqual(snapshot(),reference)
})
