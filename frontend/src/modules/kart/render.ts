import {
  BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, MeshPhongMaterial, ShaderMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer
} from 'three'
import type { Car } from './physics'
import type { Track } from './track'
import { scenery } from './scenery'
import { vehicle } from './vehicle'
import { Batch } from './geometry'

export type Quality = 'low' | 'medium' | 'high'
const levels = {
  low:    { pixels: 280_000, depth: 135, dpr: 1 },
  medium: { pixels: 1_150_000, depth: 209, dpr: 1.35 },
  high:   { pixels: 2_500_000, depth: 285, dpr: 2 }
}

// The economical tier moves sunlight, haze and colour conversion to vertices.
// Each model has unit scale, so modelMatrix is sufficient for normals here.
function economyPaint(depth: number) {
  return new ShaderMaterial({
    vertexColors:true,
    uniforms:{far:{value:depth}},
    vertexShader: `
      uniform float far;
      varying vec3 paint;
      void main() {
        vec3 n = mat3(modelMatrix)*normal;
        float sun = max(0.,dot(n,vec3(.45,.83,.32)));
        vec3 light = mix(vec3(.2,.25,.36),vec3(.54),.5+.5*n.y) + vec3(.72,.61,.51)*sun;
        vec4 p = modelViewMatrix * vec4(position,1.);
        paint = mix(pow(color*light,vec3(.4545)),vec3(.77,.93,1.),smoothstep(far*.29,far,-p.z));
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec3 paint;
      void main() { gl_FragColor = vec4(paint,1.); }
    `
  })
}

function slideEffects(scene: Scene) {
  const capacity = 60
  const points = new Float32Array(capacity*12)
  const geometry = new BufferGeometry()
  const position = new BufferAttribute(points,3)
  geometry.setAttribute('position',position)
  const indices: number[] = []
  for (let i=0;i<capacity-1;i++) {
    for (const v of [4*i,4*i+2]) indices.push(v,v+1,v+4,v+1,v+5,v+4)
  }
  geometry.setIndex(indices)
  const marks = new Mesh(geometry,new MeshBasicMaterial({
    color:0x24304b,transparent:true,opacity:.56,side:DoubleSide,depthWrite:false
  }))
  marks.frustumCulled = false
  const sparks = new Group()
  const b = new Batch()
  for (const s of [-1,1]) {
    for (let i=0;i<9;i++) {
      b.box(i%2 ? 0xfff098 : 0xff9838, s*(.83+(i*5)%7*.065),.152+(i%4)*.127,
        .97+(i*7)%9*.178,.047,.052,.41,i,-.32,s*.21)
    }
  }
  sparks.add(b.mesh(new MeshBasicMaterial({vertexColors:true})))
  scene.add(marks,sparks)
  let count = 0, last = -1
  return (car: Car, t: number, reset: boolean) => {
    if(reset) {
      count = 0
      last = -1
      sparks.visible = marks.visible = false
      return
    }
    const sliding = !!car.drift && Math.abs(car.slip)>.09
    sparks.visible = sliding
    if (sliding) {
      sparks.position.set(car.x,0,car.z)
      sparks.rotation.y = -car.yaw
      sparks.scale.y = .8+.36*Math.sin(63*t)
      if (t-last >= .012 || t<last) {
        if (t-last>.08 || t<last) count = 0
        last = t
        points.copyWithin(12,0,points.length-12)
        for(let i=0;i<4;i++) {
          const x = [-.963,-.693,.693,.963][i]
          position.setXYZ(i,car.x+Math.cos(car.yaw)*x-Math.sin(car.yaw)*.8,.036,
            car.z+Math.sin(car.yaw)*x+Math.cos(car.yaw)*.8)
        }
        count = Math.min(count+1,capacity)
        position.needsUpdate = true
        geometry.setDrawRange(0,(count-1)*12)
      }
    }
    marks.visible = count>1 && t-last<.56
    if(marks.visible) marks.material.opacity = Math.min(.56,.56-(t-last))
  }
}

export function createRenderer(canvas: HTMLCanvasElement, track: Track, quality: Quality) {
  const config = levels[quality]
  const renderer = new WebGLRenderer({canvas, antialias:quality==='high', alpha:false})
  const camera = new PerspectiveCamera(53,1,.22,650)
  const scene = new Scene()
  scene.fog = new Fog(0xc5eeff, config.depth*.29, config.depth)
  const daylight = new HemisphereLight(0xfffeff,0x9ca9d7,1.68)
  const sun = new DirectionalLight(0xffecd1,2.25)
  sun.position.set(58,105,41)
  scene.add(daylight,sun)
  const material = quality === 'low' ? economyPaint(config.depth) : new MeshPhongMaterial({vertexColors:true, shininess:31, specular:0x282c35})
  const {dome,distant,chunks} = scenery(scene,track,quality!=='low',material)
  const vehicles = Array.from({length:track.mode==='practice'?1:5},(_,i)=>vehicle(i,material,quality==='low'))
  for (const v of vehicles) scene.add(v.group)
  const slide = slideEffects(scene)
  const target = new Vector3()
  let heading = 0, lastTime = -1, previousShowroom = true

  function draw(cars: Car[], showroom: boolean, time: number) {
    const player = cars[0]
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || !player) return
    const pixels = showroom ? Math.max(900_000,config.pixels) : config.pixels
    const scale = Math.min(devicePixelRatio, config.dpr, Math.sqrt(pixels/(w*h)))
    const width = Math.max(1,Math.round(w*scale)), height = Math.max(1,Math.round(h*scale))
    if (canvas.width!==width || canvas.height!==height) renderer.setSize(width,height,false)
    camera.aspect = w/h
    for (const [i,v] of vehicles.entries()) {
      const car = cars[i]
      v.group.visible = Boolean(car && Number.isFinite(car.x) && !(showroom && i) &&
        !('finished' in car && car.finished))
      if(v.group.visible) v.update(car,time)
    }
    if (showroom) {
      const compact = camera.aspect <= 1
      const angle = .723
      const d = 5.1
      target.set(-1,1.09,-17)
      vehicles[0].group.position.set(target.x,0,target.z)
      vehicles[0].group.rotation.y = Math.PI
      camera.position.set(target.x+d*Math.sin(angle),2.01,target.z+d*Math.cos(angle))
      const span = compact ? Math.max(5,4.26/camera.aspect) : Math.max(4.65,7.79/camera.aspect)
      camera.fov = 360/Math.PI*Math.atan(span/(2*d))
      camera.lookAt(target)
      camera.updateProjectionMatrix()
      camera.projectionMatrix.elements[8] = compact ? 0 : -.4
      camera.projectionMatrix.elements[9] = compact ? -.37 : .087
    } else {
      const goal = player.yaw - player.slip*.72
      const dt = time-lastTime
      if (previousShowroom || dt<0 || dt>.3 || player.speed===0) heading = goal
      else heading += Math.atan2(Math.sin(goal-heading),Math.cos(goal-heading))*(1-Math.exp(-dt*12))
      const s = Math.sin(heading), c = Math.cos(heading)
      const pace = Math.min(1,Math.abs(player.speed)/70)
      const back = 8.3+.55*pace + (camera.aspect < .85 ? 1.5 : 0)
      camera.position.set(player.x-s*back,4.53+.25*pace,player.z+c*back)
      camera.lookAt(player.x+s*10,.66,player.z-c*10)
      camera.fov = 55 + pace*5 + (player.boost>0 ? 4 : 0)
      camera.updateProjectionMatrix()
      if (camera.aspect <= 1) camera.projectionMatrix.elements[9] = -.22
      else if (h < 520) camera.projectionMatrix.elements[9] = -.14
    }
    slide(player,time,showroom || previousShowroom || time<lastTime || player.speed===0)
    lastTime = time
    previousShowroom = showroom
    dome.position.copy(camera.position)
    distant.position.set(camera.position.x,0,camera.position.z)
    for(const m of chunks) {
      const bounds = m.geometry.boundingSphere!
      m.visible = bounds.center.distanceTo(camera.position) < config.depth+bounds.radius
    }
    renderer.render(scene,camera)
  }

  function dispose() {
    const materials = new Set<typeof material | MeshBasicMaterial>()
    scene.traverse(object => {
      if (!(object instanceof Mesh)) return
      object.geometry.dispose()
      materials.add(object.material)
    })
    for (const item of materials) {
      if ('map' in item) item.map?.dispose()
      item.dispose()
    }
    renderer.dispose()
  }

  return {draw,dispose}
}
