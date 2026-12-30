import * as T from 'three'
import { createRider } from './rider.ts'
import { cacheAlpine, createAlpine } from './alpine.ts'
import { createPowder } from './powder.ts'
import { contact, terrain } from './terrain.ts'
import { createMotion } from './motion.ts'
import { type Trail } from './trail.ts'
import type { Run } from './run.ts'

export function createScene(canvas: HTMLCanvasElement, trail: Trail, low: boolean) {
  const renderer = new T.WebGLRenderer({canvas, antialias:false, alpha:false, powerPreference:'high-performance'})
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(61,1,.08,2400)
  const sky = createAlpine(trail.id,low)
  const backdrop = cacheAlpine(sky,renderer)
  const skier = createRider(low)
  const land = terrain(trail,low)
  const shade = contact()
  const powder = createPowder(low)
  const sun = new T.DirectionalLight(0xffebc6,2.3)
  sun.position.set(5,8,-4)
  scene.add(sky,land.root,skier.root,shade,powder.root,new T.HemisphereLight(0xfff9f2,0xc3e6ff,1.9),sun)
  scene.fog = new T.Fog([0xd1e6f1,0xb1d1e9,0xeebea9][trail.id],low ? 14 : 23,low ? 113 : 200)

  function resize() {
    const w = Math.max(1,canvas.clientWidth), h = Math.max(1,canvas.clientHeight)
    camera.aspect = w/h
    camera.fov = camera.aspect < .82 ? 78 : 61
    camera.updateProjectionMatrix()
    const scale = Math.min(low ? .78 : 1.5,window.devicePixelRatio || 1,
      Math.sqrt((low ? 460800 : 2073600)/(w*h)))
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false)
    backdrop.resize(camera,canvas.height)
  }
  resize()

  let clock = -1, yaw = 0, pitch = 0
  const target = new T.Vector3()
  const effects = {s:0,x:0,y:0,slope:0,time:0,speed:0,lean:0,brake:0,impact:0,height:0,gap:0,calm:false}
  const motion = createMotion()
  function draw(r:Run,calm:boolean) {
    const dt = r.time - clock
    const mix = clock < 0 || dt < 0 ? 1 : 1 - Math.exp(-dt*(calm ? 4.5 : 7))
    clock = r.time
    const {s,x,time,lean,tuck,brake,impact,crash,height,gap,speed} = r
    const lip = r.air ? 0 : r.lip
    const ground = trail.elevation(s)
    const slope = -Math.atan(trail.grade(s))
    const tangent = slope + .23*Math.sqrt(lip/1.28)
    const pose = motion(r)
    const air = pose.air
    skier.root.position.set(pose.x,ground + lip + height + .036,-s)
    skier.root.rotation.set(tangent*(1-air*.55),-r.yaw,0,'XYZ')
    skier.pose(pose)
    shade.position.set(pose.x,ground+lip+.04,-s)
    shade.rotation.x=tangent
    shade.material.opacity=.42-air*.25

    // Aim along the route rather than snapping to each change of ski edge.
    const preview = Math.atan((trail.center(s+22)-trail.center(s))/22)
    yaw += (preview*.76 + r.yaw*.24 - yaw) * mix
    pitch += (Math.atan((trail.elevation(s-4)-trail.elevation(s+10))/14) - pitch) * mix
    const distance = (camera.aspect < .82 ? 5.85 : 4.8) + (calm ? .24 : speed*.014)
    const lift = lip*.52 + height*.61
    const ahead = ground+lift
    camera.position.set(x-Math.sin(yaw)*distance,ahead+1.92+Math.tan(pitch)*distance,-s+Math.cos(yaw)*distance)
    target.set(x+Math.sin(yaw)*1.4,ahead+1.2+Math.max(0,height-1)*.16,-s-Math.cos(yaw)*1.4)
    camera.lookAt(target)
    if(!calm) camera.rotateZ(lean*.027+crash*.031*Math.sin(time*20))
    sky.position.copy(camera.position)
    land.update(s,camera)
    backdrop.update(camera)

    effects.s=s
    effects.x=pose.x
    effects.y=ground+lip
    effects.slope=tangent
    effects.time=time
    effects.speed=speed
    effects.lean=lean
    effects.brake=brake
    effects.impact=impact
    effects.height=height
    effects.gap=gap
    effects.calm=calm
    powder.update(effects,camera)
    renderer.render(scene,camera)
  }
  function dispose() {
    const disposed = new Set<T.Material|T.BufferGeometry|T.Texture>()
    scene.traverse(object => {
      if (object instanceof T.InstancedMesh) object.dispose()
      if (!(object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Sprite)) return
      disposed.add(object.geometry)
      for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
        disposed.add(mat)
        if(mat.map) disposed.add(mat.map)
      }
    })
    disposed.forEach(item=>item.dispose())
    renderer.dispose()
  }
  return { draw,resize,dispose, stats:renderer.info.render }
}
