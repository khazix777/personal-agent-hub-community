import { corner } from './guide'
import * as T from 'three'
import { castings, lighterCastings, sandstone, type Casting } from './art'
import { createRunner, createHunter, type Pose } from './figures'
import { createLandscape, grade } from './landscape'
import type { Run } from './run'
import type { Profile } from './progress'

const halfPi = Math.PI / 2
const smooth = (x:number) => x * x * (3 - 2 * x)
const clamp = (x:number) => Math.min(1, Math.max(0,x))
export const regions = ['碧潮崖','枫照津','星雾海']
export const regionLength = 180

function silhouettes() {
  const image=document.createElement('canvas')
  image.width=image.height=64
  const g=image.getContext('2d')!
  const pen=g.createRadialGradient(32,32,0,32,32,32)
  pen.addColorStop(0,'#0e1d28de');pen.addColorStop(.45,'#10242f8a');pen.addColorStop(1,'#13263100')
  g.fillStyle=pen
  g.fillRect(0,0,64,64)
  const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:new T.CanvasTexture(image)})
  return new T.InstancedMesh(new T.PlaneGeometry().rotateX(-halfPi),mat,92)
}

function release(root:T.Object3D) {
  const used = new Set<T.Material>()
  root.traverse(object=>{
    if (!(object instanceof T.Mesh)) return
    if (object instanceof T.InstancedMesh) object.dispose()
    object.geometry.dispose()
    const material = object.material
    if (used.has(material)) return
    used.add(material)
    material.uniforms?.paper?.value?.dispose()
    material.map?.dispose()
    material.dispose()
  })
}

// The course instances are rigid transforms. Move their Lambert lighting,
// display transfer and fog to the vertices on low. Only the deck samples
// the painted atlas. Other geometry has UV (0,0), the reserved white chip.
function coursePaint({sky,sun,fog}: ReturnType<typeof createLandscape>, map:T.Texture) {
  const paper=map.clone()
  paper.colorSpace=T.NoColorSpace
  return new T.ShaderMaterial({
    vertexColors:true,
    uniforms:{
      paper:{value:paper}, zenith:{value:sky.color}, earth:{value:sky.groundColor},
      direct:{value:sun.color}, beam:{value:sun.position.clone().normalize()},
      mist:{value:fog.color}, range:{value:new T.Vector2(fog.near,fog.far)},
      power:{value:new T.Vector2(sky.intensity/Math.PI,sun.intensity/Math.PI)}
    },
    vertexShader:`
      uniform vec3 zenith, earth, direct, beam, mist;
      uniform vec2 range, power;
      varying vec3 tint, fogTint;
      varying vec2 atlas;
      varying float haze;
      #include <colorspace_pars_fragment>
      void main() {
        vec4 view = modelViewMatrix * (instanceMatrix * vec4(position, 1.));
        vec3 n = mat3(modelMatrix) * (mat3(instanceMatrix) * normal);
        vec3 light = mix(earth, zenith, .5 + .5 * n.y) * power.x
                   + direct * max(dot(n, beam), 0.) * power.y;
        tint = sRGBTransferOETF(vec4(color * light,1.)).rgb;
        haze = smoothstep(range.x,range.y,-view.z);
        fogTint = sRGBTransferOETF(vec4(mist,1.)).rgb;
        atlas = uv;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader:`
      uniform sampler2D paper;
      varying vec3 tint, fogTint;
      varying vec2 atlas;
      varying float haze;
      void main() {
        vec3 paint = atlas.x > 0. ? texture2D(paper,atlas).rgb : vec3(1.);
        gl_FragColor = vec4(mix(tint * paint, fogTint, haze), 1.);
      }`
  })
}

export function createView(canvas:HTMLCanvasElement) {
  const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance'})
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(55,1,.09,270)
  const landscape=createLandscape(scene)
  renderer.info.autoReset=false
  const backdrop=new T.WebGLRenderTarget(1,1,{depthBuffer:true})
  // Keep one ungraded distant pass on straight bridges in economy mode.
  // Apply the live season and the distant parallax on the existing blit.
  const ground = new T.PerspectiveCamera()
  const lift = {value:0}
  const matte=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{frame:{value:backdrop.texture},season:landscape.season,lift},
    vertexShader:'uniform float lift; varying vec2 at; void main(){at=uv+vec2(0.,lift);gl_Position=vec4(position.xy,1.,1.);}',
    fragmentShader:`uniform sampler2D frame; uniform vec2 season; varying vec2 at;
      void main(){
        vec3 color=texture2D(frame,at).rgb;
        ${grade}
      }`,
    depthWrite:false
  }))
  matte.frustumCulled=false
  matte.renderOrder=13
  scene.add(matte)
  let baked=''
  const stage=new T.Group()
  scene.add(stage)
  const hunter=createHunter()
  let skin=0, runner=createRunner()
  // Keep one pair for the active outfit. No skeleton churn as auto quality
  // changes, and never draw or animate both levels in the same frame.
  const models=[runner]
  const shadow=silhouettes()
  const aura=new T.Mesh(new T.SphereGeometry(1,18,12),
    new T.MeshBasicMaterial({transparent:true,opacity:.2,depthWrite:false,side:T.BackSide,color:0x25e2ff}))
  const wake=new T.InstancedMesh(new T.OctahedronGeometry(.036),new T.MeshBasicMaterial({color:0xffdb89}),36)
  const shapes=castings()
  const texture=sandstone()
  texture.anisotropy=1
  const stone=new T.MeshLambertMaterial({vertexColors:true,map:texture})
  const enamel=new T.MeshLambertMaterial({vertexColors:true})
  const simple=coursePaint(landscape,texture)
  let lighter: ReturnType<typeof lighterCastings> | undefined
  const keys=Object.keys(shapes) as Casting[]
  const pool={} as Record<Casting,T.InstancedMesh>
  for(const key of keys) {
    const material=paintFor(key)
    const batch=new T.InstancedMesh(shapes[key],material,key==='coin'?64:48)
    pool[key]=batch
    stage.add(batch)
  }
  function paintFor(key:Casting) {
    return (key==='span'||key==='distant'||key==='moss'||key==='plaza')?stone:enamel
  }
  function switchDetail(low:boolean) {
    if(low) lighter ??= lighterCastings()
    for(const key of keys) {
      const batch=pool[key]
      batch.geometry=(low && lighter?.[key]) || shapes[key]
      batch.material=low?simple:paintFor(key)
    }
  }
  const batches=[...Object.values(pool),shadow,wake]
  for(const mesh of batches) {
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }
  stage.add(runner.root,hunter.root,aura,shadow,wake)
  const matrix=new T.Matrix4()
  const frustum=new T.Frustum()
  const box=new T.Box3()
  for(const g of Object.values(shapes)) g.computeBoundingBox()
  function put(key:Casting,x:number,z:number,angle=0,y=0) {
    const mesh = pool[key]
    matrix.makeRotationY(angle).setPosition(x,y,z)
    box.copy(shapes[key].boundingBox!).applyMatrix4(matrix)
    if (!frustum.intersectsBox(box)) return
    if (angle && mesh.geometry.userData.deckIndices) mesh.geometry.setDrawRange(0,Infinity)
    mesh.setMatrixAt(mesh.count++,matrix)
  }
  function shade(x:number,z:number,w:number,d:number) {
    matrix.makeScale(w,1,d).setPosition(x,.019,z)
    shadow.setMatrixAt(shadow.count++,matrix)
  }

  let width=0,height=0,tier=2,quality=-1,samples=0,totalMs=0,stable=0,frame=0
  let current=-1,heading=0,lastCoins=0,flash=-1
  const eye=new T.Vector3()
  const aim=new T.Vector3()

  function resize() {
    width=canvas.clientWidth || 1
    height=canvas.clientHeight || 1
    camera.aspect=width/height
    const budget=[190000,470000,1650000][tier]
    const ratio=Math.min(devicePixelRatio,Math.sqrt(budget/(width*height)),1.7)
    renderer.setSize(Math.round(width*ratio),Math.round(height*ratio),false)
  }

  // Only resize between sustained batches of slow or fast display frames.
  // A 60 Hz screen running the 120 target need not drop its quality.
  function resolution(p:Profile,ms:number) {
    if (quality!==p.quality) {
      quality=p.quality
      tier=quality===1?0:2
      switchDetail(tier===0)
      stable=samples=totalMs=0
      resize()
    } else if (quality===0 && ms>0) {
      totalMs+=ms
      if (++samples<(ms>55?5:24)) return
      const mean=totalMs/samples
      // A brief easy stretch after a bank should not resize two render
      // targets and reload a skinned LOD. Downshift promptly, promote only
      // after three seconds at a sustainable rate (also on 60 Hz displays).
      stable=mean<17.2 ? stable+totalMs : 0
      const next=mean>23 ? Math.max(0,tier-1) : stable>=3000 ? Math.min(2,tier+1) : tier
      if (tier!==next) { stable=0; tier=next; switchDetail(tier===0); resize() }
      samples=totalMs=0
    }
  }

  function course(run:Run,seconds:number) {
    const {seg,along,previous,lastTurn}=run
    const end=seg.length
    const detail=tier===0?13:tier===1?24:40
    const limit=tier===0?61:94
    put('plaza',0,0)
    if (previous) {
      if (along<11) {
        for(let i=0;i<5;i++) put('distant',lastTurn*(6.8+i*8),0,halfPi)
        if (previous.exit===0) for(let i=0;i<4;i++) put('distant',0,6.8+i*8)
      }
    } else put('moss',0,6.8)
    for(let i=0,z=6.8;z<end;z+=8,i++) {
      const d=z-along
      if(d < -11 || d>limit) continue
      put(d>detail?'distant':i%3===1?'span':'moss',0,-z)
    }
    if (seg.index%3!==1 && along<end*.53+9) {
      const n=tier===0?1:2
      for(let i=-n;i<=n;i++) put('aqueduct',i*20,-end*.53,halfPi,10.4)
    }
    if (end-along<limit) {
      put('plaza',0,-end)
      for(const s of [-1,1]) {
        if (seg.exit && s!==seg.exit) continue
        for(let i=0;i<7;i++) put(i===0 && end-along<17?'moss':'distant',s*(6.8+i*8),-end,halfPi)
        if(end-along>3.2) put(s===1?'right':'left',seg.exit?0:1.23*s,-end-1.8)
      }
    }
    for (const item of seg.items) {
      const {at,kind,x,taken}=item
      const d=at-along
      if (d<-.95 || d>limit) continue
      if(kind==='vault'||kind==='duck'||kind==='pillar') {
        put(kind,x,-at)
        shade(x,-at,kind==='pillar'?2.2:6.2,1.5)
      } else {
        if (taken) continue
        const coin=kind==='coin'
        if(coin && d>detail+14) continue
        const a=coin?Math.sin(seconds*3.8+at*.16)*1.03:Math.sin(seconds*3)*.49
        const y=(coin?.87:1.24)+.08*Math.sin(3*seconds+at)
        const pickup=run.routeShield(item)?x+(run.x-x)*smooth(clamp(1-d/6)):x
        put(kind,pickup,-at,a,y)
        if(tier>0 && d<detail) shade(pickup,-at,coin?.51:1,.47)
      }
    }
  }

  function draw(run:Run,p:Profile,ms:number,defeat=0) {
    const cpu=performance.now()
    resolution(p,ms)
    const lod=tier===0?1:0
    if (p.skin!==skin || models[lod]!==runner) {
      stage.remove(runner.root)
      if(p.skin!==skin) {
        for(const model of models) if(model) release(model.root)
        skin=p.skin
        models.length=0
      }
      runner=models[lod] ??= createRunner(skin,lod===1)
      stage.add(runner.root)
    }
    if (run.seg.index!==current) {
      if (!run.seg.index) heading=0
      else heading-=run.lastTurn*halfPi
      current=run.seg.index
      stage.rotation.y=heading
    }
    // Build the alternate meshes before the first simulation tick. A slow
    // device can otherwise have to loft the entire alternate skin and bridge
    // at the exact moment auto quality is trying to recover from a stall.
    if (p.quality===0 && tier!==0 && !models[1]) {
      lighter ??= lighterCastings()
      models[1]=createRunner(skin,true)
    }
    for (const mesh of batches) mesh.count=0
    const t=run.time+defeat
    const time=p.reduced?0:t
    const {x,z,yaw,sign,t:phase}=corner(run)
    const f=Math.sin(yaw),b=Math.cos(yaw)
    const hero=runner.root
    hero.position.set(x,run.height,z)
    hero.rotation.y=yaw
    let action:Pose='run',u=0
    if (run.over) {action='caught';u=defeat}
    else if (run.stumble) {action='stumble';u=run.stumble}
    else if (run.jump) {action='jump';u=run.jump}
    else if (run.slide) {action='slide';u=run.slide}
    else if (sign) {action='turn';u=phase}
    runner.pose(.72*t+.035*run.distance,action,u,sign || (run.lane*1.62-run.x)*.44)
    shade(x-.13,z+.08,1.42+run.height*.2,1.03+run.height*.26)

    // The ray swoops up from below, then drifts back behind the lens.
    const threat=clamp((4.3-run.gap)/3)
    const gap=run.over?2.1-defeat*.9:Math.max(1.85,run.gap)
    const ray=hunter.root
    ray.visible=run.over || gap<4.45
    if (ray.visible) {
      ray.position.set(x+f*gap,.46+.44*threat+.07*Math.sin(time*5)+defeat,z+b*gap)
      ray.rotation.set(.09+defeat*.4,yaw,.07*Math.sin(time*4),'YXZ')
      hunter.pose(time,run.over?1:threat)
      shade(x+f*gap,z+b*gap,3.1,1.48)
    }
    aura.visible=run.shield>0 || run.dash>0
    if(aura.visible) {
      aura.material.color.setHex(run.dash?0xae8dff:0x29edff)
      aura.material.opacity=.18+.05*Math.sin(time*6)
      aura.position.set(x,run.height+.98,z)
      aura.scale.set(.78,1.1,.78)
    }
    if (lastCoins!==run.coins) {lastCoins=run.coins;flash=t}
    if(!p.reduced && tier>0) {
      const burst=(t-flash>=0 && t-flash<.28) || run.stumble
      const count=run.dash?36:burst?16:7
      wake.material.color.setHex(run.stumble?0xff5e33:run.dash?0xbabaff:0xffdf85)
      for(let i=0;i<count;i++) {
        const a=i*2.4
        const age=(time*2.9+i*.3819)%1
        const across=Math.cos(a)*(.27+age*(burst?.68:.16))
        const behind=age*(run.dash?3:1.12)
        matrix.makeScale(1-age,1-age,run.dash?9:1-age)
          .setPosition(x+b*across+f*behind,.13+Math.sin(age*Math.PI)*(burst?1.18:.22)+run.height,z-f*across+b*behind)
        wake.setMatrixAt(wake.count++,matrix)
      }
    }
    const portrait=clamp((1-camera.aspect)*2)
    const focus=1+run.height*.23
    const pivot=p.reduced?0:Math.sin(phase*Math.PI)*sign
    const bounce=p.reduced?0:Math.sin(time*51)*run.stumble*.105
    const zoom=p.reduced || tier===0?0:(run.dash?4:Math.max(0,run.speed-8)*.39)
    const back=5.52+portrait*.81+defeat*.8
    camera.fov=54+portrait*13+zoom
    camera.updateProjectionMatrix()
    eye.set(x+f*back+b*bounce,2.93+portrait*.47+run.height*.22+bounce,z+b*back)
    aim.set(x-f*2.55,focus+.25,z-b*2.55)
    stage.localToWorld(eye)
    stage.localToWorld(aim)
    camera.position.copy(eye)
    camera.lookAt(aim)
    camera.rotateZ(-.041*pivot)
    camera.updateMatrixWorld()
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(stage.matrixWorld)
    frustum.setFromProjectionMatrix(matrix)
    // From above this straight span the entire supporting arch projects
    // through the solid 5.6 m deck. A cross bridge sharing the batch
    // restores the full draw range in put(), as does every corner.
    const above=!sign && run.along>7 && !defeat
    for(const mesh of [pool.moss,pool.span,pool.distant]) {
      const g=mesh.geometry
      g.setDrawRange(0,above?g.userData.deckIndices:Infinity)
    }
    course(run,time)
    for(const mesh of batches) {
      mesh.visible=mesh.count>0
      if(mesh.visible) {
        mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
        mesh.instanceMatrix.needsUpdate=true
      }
    }
    renderer.info.reset()
    const zone=run.distance/regionLength
    landscape.update(camera,time, Math.floor(zone)%3+smooth(clamp((zone%1-.72)/.28)),p.reduced?0:tier)
    matte.visible=false
    landscape.land.visible=true
    if(tier===0 && !sign && !bounce && !defeat) {
      const key=[heading,canvas.width,canvas.height,camera.aspect].join('/')
      // The ground-level camera for the bake is invariant even when the
      // first draw on a new heading occurs mid-jump. Gameplay stays in 3D.
      const pitch=Math.atan2(eye.y-aim.y,back+2.55)-Math.atan2(eye.y-aim.y+.01*run.height,back+2.55)
      if(key!==baked) {
        ground.copy(camera)
        ground.position.y-=run.height*.22
        ground.rotateX(pitch)
        ground.updateMatrixWorld()
        landscape.cull(ground)
        const season=landscape.season.value
        landscape.season.value=[0,0]
        stage.visible=false
        backdrop.setSize(canvas.width,canvas.height)
        renderer.setRenderTarget(backdrop)
        renderer.render(scene,ground)
        renderer.setRenderTarget(null)
        stage.visible=true
        landscape.season.value=season
        baked=key
      }
      lift.value=(run.height*.22/80-pitch)*camera.projectionMatrix.elements[5]*.5
      matte.visible=true
      landscape.land.visible=false
    } else landscape.cull(camera)
    renderer.render(scene,camera)
    const info=renderer.info.render
    canvas.dataset.calls=String(info.calls)
    canvas.dataset.triangles=String(info.triangles)
    canvas.dataset.tier=String(tier)
    canvas.dataset.frame=String(++frame)
    canvas.dataset.cpu=(performance.now()-cpu).toFixed(2)
  }

  return {
    resize,draw,
    dispose() {
      // Restore the full meshes before release so both LODs are freed.
      switchDetail(false)
      if(lighter) for(const g of Object.values(lighter)) g.dispose()
      simple.uniforms.paper.value.dispose()
      simple.dispose()
      for(const model of models) if(model && model!==runner) release(model.root)
      backdrop.dispose()
      release(scene)
      renderer.dispose()
    }
  }
}
