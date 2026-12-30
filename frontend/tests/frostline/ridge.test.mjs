import test from 'node:test'
import assert from 'node:assert/strict'
import {Frustum, Matrix4, PerspectiveCamera, Scene, Vector3, WebGLCoordinateSystem} from 'three'
import {cacheAlpine, createAlpine} from '../../src/modules/frostline/alpine.ts'

// Independent reference: clip the original triangles against the six view
// planes. A triangle can cover a corner even when every vertex is outside.
function intersects(a, b, c, planes) {
  for (const p of planes) {
    if (p.distanceToPoint(a)<0 && p.distanceToPoint(b)<0 && p.distanceToPoint(c)<0) return false
  }
  let polygon = [a,b,c]
  for (const p of planes) {
    const next = []
    let prev = polygon.at(-1)
    for (const point of polygon) {
      const d = p.distanceToPoint(point), last = p.distanceToPoint(prev)
      if ((d<0)!==(last<0)) next.push(prev.clone().lerp(point,last/(last-d)))
      if (d>=0) next.push(point)
      prev = point
    }
    if (!next.length) return false
    polygon = next
  }
  return true
}

for (const low of [false,true]) {
  test((low?'low':'high')+' ridge draw window preserves every visible face in desktop and portrait turns', () => {
    const a = new Vector3(), b = new Vector3(), c = new Vector3()
    for (const course of [0,1,2]) {
      const sky = createAlpine(course,low)
      const geometry = sky.children.find(m => m.geometry.attributes.color).geometry
      const positions = geometry.attributes.position
      const total = positions.count
      assert.equal(total / 3, low ? 5712 : 21120)
      const camera = new PerspectiveCamera(61,16/9,.08,2400)
      camera.position.set(8,-307,-1048)
      sky.position.copy(camera.position)
      for (const [aspect,yaw,pitch,roll] of [
        [16/9,0,-.35,0], [16/9,.52,-.44,-.035], [21/9,-.48,-.56,.02],
        [390/844,0,-.32,0], [390/844,-.56,-.5,.04], [390/844,.61,-.18,-.025],
      ]) {
        camera.aspect = aspect
        camera.fov = aspect < .82 ? 78 : 61
        camera.updateProjectionMatrix()
        camera.rotation.set(pitch,yaw,roll,'YXZ')
        sky.update(camera)
        const {start,count} = geometry.drawRange
        assert.ok(start%3===0 && count%3===0 && count>0 && start+count<=total)
        assert.ok(count<total, 'view should skip off-screen sectors')
        const clip = new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
          .multiply(sky.matrixWorld)
        const {planes} = new Frustum().setFromProjectionMatrix(clip)
        for (let i=0; i<total; i+=3) {
          if (i>=start && i<start+count) continue
          a.fromBufferAttribute(positions,i)
          b.fromBufferAttribute(positions,i+1)
          c.fromBufferAttribute(positions,i+2)
          if (intersects(a,b,c,planes)) {
            assert.fail('culled visible face '+JSON.stringify({course,aspect,yaw,pitch,roll,triangle:i/3}))
          }
        }
      }
      camera.position.x += 10
      sky.update(camera)
      assert.deepEqual(geometry.drawRange,{start:0,count:total},'displaced camera must retain all sectors')
    }
  })
}

test('a single full cube is captured once, bypassed on larger displays and disposed with the scene', () => {
  const sky=createAlpine(1,false)
  const scene=new Scene()
  scene.add(sky)
  const [dome,ridge]=sky.children
  const camera=new PerspectiveCamera(61,16/9,.08,2400)
  const faces=[]
  let target,active,disposed=0
  const renderer={
    coordinateSystem:WebGLCoordinateSystem,
    xr:{enabled:false},
    getRenderTarget:()=>null,
    getActiveCubeFace:()=>0,
    getActiveMipmapLevel:()=>0,
    setRenderTarget(t,face) {if(t) target=t; active=face},
    render(s) {
      assert.ok(s.children.includes(sky))
      assert.equal(ridge.geometry.drawRange.start,0)
      assert.equal(ridge.geometry.drawRange.count,Infinity)
      faces.push(active)
    },
  }
  const cache=cacheAlpine(sky,renderer)
  cache.resize(camera,360)
  const box=sky.children[2]
  assert.ok(target.width>=360*camera.projectionMatrix.elements[5])
  assert.ok(target.width<=896)
  assert.equal(sky.parent,scene)
  assert.ok(box.visible && !dome.visible && !ridge.visible)
  for(const h of [360,1080,720,360]) {
    cache.resize(camera,h)
    cache.update(camera)
    assert.equal(box.visible,h===360)
    assert.equal(dome.visible,h>360)
    assert.equal(ridge.visible,h>360)
  }
  assert.deepEqual(faces,[0,1,2,3,4,5])
  target.addEventListener('dispose',()=>disposed++)
  box.material.dispose()
  assert.equal(disposed,1)
})
