import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3, Matrix4, PerspectiveCamera, Vector3} from 'three'
import {createRider} from '../../src/modules/frostline/rider.ts'
import {createAlpine} from '../../src/modules/frostline/alpine.ts'
import {createPowder} from '../../src/modules/frostline/powder.ts'
import {terrain} from '../../src/modules/frostline/terrain.ts'
import {Trail} from '../../src/modules/frostline/trail.ts'
import {controls} from '../../src/modules/frostline/inputs.ts'

test('an articulated skier retains finite transforms across tucks, braking and flips',()=>{
  const {root,pose}=createRider()
  const size=new Box3().setFromObject(root).getSize(new Vector3())
  assert.ok(size.y > 1.65 && size.y < 2)
  const meshes=[]
  root.traverse(m=>{if(m.isMesh) meshes.push(m)})
  assert.equal(meshes.length,1)
  const athlete=meshes[0]
  assert.ok(athlete.isSkinnedMesh)
  assert.equal(athlete.skeleton.bones.length,15)
  const {skinWeight}=athlete.geometry.attributes
  for(let i=0;i<skinWeight.count;i++){
    assert.ok(Math.abs(skinWeight.getX(i)+skinWeight.getY(i)-1)<1e-6)
  }
  const vertex=new Vector3()
  for (let i=0; i<128; i++) {
    const t=i*Math.PI/32
    pose({time:t,lean:Math.sin(t),tuck:i%2,air:(i>>1)&1,flip:t,
      brake:(i>>2)&1,impact:(i>>3)&1,crash:(i>>4)&1})
    root.updateMatrixWorld(true)
    assert.ok(athlete.skeleton.bones.every(m=>m.matrixWorld.elements.every(Number.isFinite)))
    for(let i=0;i<skinWeight.count;i+=31) {
      athlete.getVertexPosition(i,vertex)
      assert.ok(Number.isFinite(vertex.lengthSq()) && vertex.length()<4)
    }
  }
})

test('mountain ranges stay beyond the course and reduce geometry at low quality',()=>{
  for (const id of [0,1,2]) {
    let triangles=Infinity
    for (const low of [false,true]) {
      const sky=createAlpine(id,low)
      const v=new Vector3()
      let count=0
      sky.traverse(m=>{
        if(!m.isMesh) return
        const a=m.geometry.attributes.position
        count+=(m.geometry.index?.count||a.count)/3
        for(let i=0;i<a.count;i++) assert.ok(v.fromBufferAttribute(a,i).length()>260)
      })
      assert.ok(count>0 && count<triangles)
      triangles=count
    }
  }
})

test('powder history is bounded and stops drawing old tracks after restarting',()=>{
  const camera=new PerspectiveCamera(61,1,.08,2400)
  for(const low of [false,true]) for(const calm of [false,true]) {
    const powder=createPowder(low)
    const spray=powder.root.children.find(m=>m.geometry.isInstancedBufferGeometry)
    const marks=powder.root.children.find(m=>!m.geometry.isInstancedBufferGeometry)
    const frame=i=>powder.update({s:i*.26,x:0,y:-i*.06,slope:-.24,time:i/120,speed:31.2,lean:1,
      brake:1,impact:1,height:0,gap:Math.max(0,46-i*.5),calm},camera)
    for(let i=0;i<150;i++) {
      frame(i)
      assert.ok(spray.geometry.instanceCount<=spray.geometry.attributes.shape.count)
      assert.ok(marks.geometry.drawRange.count<=marks.geometry.index.count)
    }
    assert.ok(marks.visible && spray.visible)
    frame(0)
    assert.equal(marks.visible,false)
  }
})

test('two touch pointers, mouse dragging, keyboard repeat and reset are independent',()=>{
  const c=controls()
  const touch=pointerId=>({pointerId,button:0,clientX:80,currentTarget:{setPointerCapture(){}}})
  c.down(touch(1),'left')
  c.down(touch(2),'tuck')
  assert.deepEqual(c.value,{steer:-1,tuck:true,brake:false,action:false})
  c.up(touch(1))
  c.down(touch(3))
  c.move({...touch(3),clientX:116})
  assert.equal(c.value.steer,.5)
  assert.equal(c.value.tuck,true)
  c.key({code:'Space',type:'keydown',preventDefault(){}})
  assert.equal(c.value.action,true)
  c.reset()
  c.key({code:'Space',type:'keydown',repeat:true,preventDefault(){}})
  assert.deepEqual(c.value,{steer:0,tuck:false,brake:false,action:false})
})

test('four low and five high terrain batches retain sector windows, tree LOD and every in-view course rock',()=>{
  // Only the procedural texture needs the DOM. No WebGL context is required.
  const original=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({fillRect(){}})})}
  try {
    for(const low of [true,false]) for(const id of [0,1,2]){
      const trail=new Trail(id)
      const land=terrain(trail,low)
      const camera=new PerspectiveCamera(61,16/9,.08,2400)
      assert.equal(land.root.children.length,low?4:5)
      const [surface,signs,trees,rocks,distant]=land.root.children
      const matrix=new Matrix4(), coords=new Vector3()
      const strips=Math.ceil((trail.info.length+140+48)/48)
      const indicesPerStrip=surface.geometry.index.count/strips
      function repeat(station) {
        const batches=low?[trees,rocks]:[trees,rocks,distant]
        const snapshots=batches.map(({count,instanceMatrix:m})=>({
          count,version:m.version,values:m.array.slice(0,count*16)
        }))
        land.update(station,camera)
        batches.forEach(({count,instanceMatrix:m},i)=>{
          const saved=snapshots[i]
          assert.equal(count,saved.count)
          assert.equal(m.version,saved.version,'unchanged camera must not trigger another matrix upload')
          assert.deepEqual(m.array.subarray(0,count*16),saved.values)
        })
      }
      let checked=0
      for(const {s,offset,kind} of trail.features){
        if(kind!=='rock') continue
        const station=s-12
        const x=trail.center(s)+offset
        camera.position.set(trail.center(station),trail.elevation(station)+2,-station)
        camera.lookAt(x,trail.elevation(s),-s)
        land.update(station,camera)
        let found=false
        for(let i=0;i<rocks.count;i++){
          rocks.getMatrixAt(i,matrix)
          coords.setFromMatrixPosition(matrix)
          if(Math.abs(coords.x-x)<1e-4 && Math.abs(coords.z+s)<1e-4) found=true
        }
        assert.ok(found,`rock at ${s} on course ${id}, low=${low}`)
        assert.ok(trees.count<trees.instanceMatrix.count)
        assert.ok(signs.geometry.drawRange.count>0)
        const first=Math.floor((station-16+48)/48)
        const end=Math.min(strips,Math.ceil((station+(low?105:190)+48)/48))
        assert.deepEqual(surface.geometry.drawRange,{start:first*indicesPerStrip,count:(end-first)*indicesPerStrip})
        repeat(station)
        checked++
      }
      assert.ok(checked>0)
      if (!low) {
        assert.ok(trees.geometry.attributes.position.count>distant.geometry.attributes.position.count)
        // The former sector boundary (58 m) must no longer switch a whole
        // stand in one frame. Transforms stay present across the LOD change.
        camera.position.set(0,trail.elevation(96)+200,-112)
        camera.lookAt(0,trail.elevation(96),-120)
        const stand=mesh=>{
          const transforms=[]
          for(let i=0;i<mesh.count;i++){
            mesh.getMatrixAt(i,matrix)
            const s=-matrix.elements[14]
            if(s>=96 && s<144) transforms.push(matrix.toArray())
          }
          return transforms
        }
        const keys=()=>[...stand(trees),...stand(distant)].map(m=>m.join(',')).sort()
        land.update(20,camera)
        const horizon=keys()
        assert.ok(horizon.length>0)
        assert.equal(stand(trees).length,0)
        repeat(20)
        land.update(58,camera)
        const all=keys(), near=stand(trees).length
        assert.equal(new Set(all).size,all.length)
        assert.ok(horizon.every(key=>all.includes(key)))
        assert.ok(stand(distant).length>0)
        repeat(58)
        land.update(58.01,camera)
        assert.ok(stand(trees).length-near<3)
        assert.deepEqual(keys(),all)
        land.update(106,camera)
        assert.deepEqual(keys(),all)
        assert.equal(stand(distant).length,0)
        repeat(106)
        land.update(20,camera)
        assert.deepEqual(keys(),horizon)
      }
      land.update(0,camera)
      assert.equal(surface.geometry.drawRange.start,0)
    }
  } finally {
    if(original===undefined) delete globalThis.document
    else globalThis.document=original
  }
})
