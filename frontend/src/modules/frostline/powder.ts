import * as T from 'three'

interface Motion {
  s: number
  x: number
  y: number
  slope: number
  time: number
  speed: number
  lean: number
  brake: number
  impact: number
  height: number
  gap: number
  calm: boolean
}

const { cos, sin, max, min } = Math
const { clamp } = T.MathUtils

// One billboard batch for thrown snow, soft billows and windblown crystals.
// Unlike point sprites their apparent diameter is independent of buffer size.
function sprayBatch(capacity: number) {
  const geometry = new T.InstancedBufferGeometry()
  // Circumscribe both the circle and crystal. The four transparent
  // corners of every large avalanche billboard never reach the shader.
  const k = .415
  geometry.setAttribute('position', new T.Float32BufferAttribute([
    -k,-1,0, k,-1,0, 1,-k,0, 1,k,0, k,1,0, -k,1,0, -1,k,0, -1,-k,0
  ], 3))
  geometry.setIndex([0,1,2, 0,2,3, 0,3,4, 0,4,5, 0,5,6, 0,6,7])
  const shape = new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4)
    .setUsage(T.DynamicDrawUsage)
  const style = new T.InstancedBufferAttribute(new Float32Array(capacity*3), 3)
    .setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('shape', shape)
  geometry.setAttribute('style', style)
  geometry.instanceCount = 0
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute vec4 shape;
      attribute vec3 style;
      varying vec3 detail;
      varying vec2 local;
      void main() {
        detail = style;
        local = position.xy;
        vec4 centre = modelViewMatrix * vec4(shape.xyz,1.);
        centre.xy += local*shape.w;
        gl_Position = projectionMatrix * centre;
      }
    `,
    fragmentShader: `
      varying vec3 detail;
      varying vec2 local;
      void main() {
        float r = max(0., 1. - dot(local, local));
        float crystal = 1. - abs(local.x)*.96 - abs(local.y)*.78;
        float a = mix(r*r, smoothstep(0., .32, crystal), detail.z);
        float light = clamp(detail.y + .36*local.y, 0., 1.);
        vec3 ice = mix(vec3(.29,.49,.69), vec3(1.), light);
        // Bright snow only (linear .29 ... 1). Approximate the transfer
        // curve here to within 1.13 8-bit levels, without three pow calls.
        vec3 display = sqrt(ice + (.217-.06*ice)*ice*(1.-ice));
        gl_FragColor = vec4(display, a*detail.x);
      }
    `,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  function add(x: number, y: number, z: number, radius: number, alpha: number, light: number, crisp: number) {
    if (alpha < 1/255) return
    const i = geometry.instanceCount++
    shape.setXYZW(i, x, y, z, radius)
    style.setXYZ(i, alpha, light, crisp)
  }
  function finish() {
    mesh.visible = geometry.instanceCount > 0
    if (!mesh.visible) return
    for (const buffer of [shape,style]) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,geometry.instanceCount*buffer.itemSize)
      buffer.needsUpdate=true
    }
  }
  return { mesh, add, finish }
}

// Two shallow grooves with a bright lip at each outer edge.
function grooves(count: number) {
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array(count*18), 3).setUsage(T.DynamicDrawUsage)
  const indices: number[] = [], colors: number[] = []
  const tint = new T.Color()
  for (let i=0; i<count; i++) {
    for (const side of [0, 3]) {
      for (const hex of [0x84a7c3, 0x648aac, 0xffffff]) {
        tint.setHex(hex)
        colors.push(tint.r, tint.g, tint.b)
      }
      if (!i) continue
      for (let j=0; j<2; j++) {
        const v = i*6 + side + j
        indices.push(v-6,v-5,v, v,v-5,v+1)
      }
    }
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setDrawRange(0, 0)
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: .47, side: T.DoubleSide,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }))
  mesh.material.forceSinglePass = true
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  return { mesh, position }
}

export function createPowder(low: boolean) {
  const root = new T.Group()
  const count = low ? 17 : 32, spacing = low ? .34 : .18
  const flecks = low ? 1 : 3
  const billows = low ? 10 : 15, wind = low ? 14 : 42
  const spray = sprayBatch(count*2*(flecks+1) + billows*3 + wind + 2)
  const tracks = grooves(count)
  root.add(tracks.mesh, spray.mesh)
  // A spatial ring keeps spray density stable across display refresh rates.
  const history = Array.from({ length: count }, () => ({
    x: 0, y: 0, s: 0, born: 0, lean: 0, force: 0, stance: 0, tangent: 0, grade: 0,
  }))
  let head = 0, size = 0, inAir = false, lastTime = -1
  const world = new T.Vector3()

  function update(p: Motion, camera: T.PerspectiveCamera) {
    spray.mesh.geometry.instanceCount = 0
    const ds = p.s - history[head].s
    const air = p.height > .045
    if (p.time < lastTime || ds < -.05 || ds > 6 || (inAir && !air)) size = 0
    lastTime = p.time
    inAir = air
    if (!air && (!size || ds >= spacing)) {
      const prev = history[head]
      const steps = size ? min(count, max(1, Math.round(ds/spacing))) : 1
      const tangent = size ? clamp((p.x - prev.x)/ds, -1, 1) : 0
      for (let i=1; i<=steps; i++) {
        head = (head+1)%count
        const t = i/steps, v = history[head]
        v.x = prev.x*(1-t) + p.x*t
        v.s = prev.s*(1-t) + p.s*t
        v.y = prev.y*(1-t) + p.y*t
        v.born = prev.born*(1-t) + p.time*t
        v.tangent = tangent
        v.grade = -Math.tan(p.slope)
        v.lean = p.lean
        v.stance = .174 + p.brake*.115
        v.force = (p.calm ? .45 : 1) * min(1.6, p.speed*.009 + Math.abs(p.lean)*.59 + p.brake*.78 + p.impact*1.35)
      }
      size = min(count, size + steps)
    }

    for (let i=0; i<size; i++) {
      const v = history[(head-i+count)%count]
      const age = max(0, p.time-v.born)
      const fade = max(0, 1-age*1.85)
      for (let side=-1; side<=1; side+=2) {
        const start = i*6 + (side===1 ? 3 : 0)
        for (let j=0; j<3; j++) {
          const offset = side*(v.stance + (j-1)*.066)
          const dz = v.tangent*offset
          tracks.position.setXYZ(start+j, v.x+offset, v.y+.013+dz*v.grade, -v.s+dz)
        }
        if (fade <= 0 || v.force < .015) continue
        const power = v.force*(1-side*v.lean*.5)
        const seed = v.s*67.17 + side
        const x = v.x + side*v.stance - v.tangent*.42
        const z = -v.s + .42 + age
        const y = v.y + .045 + (age+.42)*v.grade
        const drift = side*power*age
        spray.add(x+drift*2, y+power*age, z, .10+power*(.10+age*1.4),
          fade*min(.94, .24+.38*power), .71+.24*sin(seed), 0)
        if (p.calm && Math.floor(v.s/spacing)%2) continue
        for (let j=0; j<flecks; j++) {
          const a = seed+j*5.4
          const dy = age*(power*(2.9+sin(a)*1.5) - age*4.9)
          if (dy > -.04) spray.add(x+drift*(2.7+cos(a)*1.7), y+dy, z+age*sin(a*3),
            .006 + .009*power*(1+.4*sin(a*6)), fade*.94, .83+.25*cos(a), 1)
        }
      }
    }
    tracks.mesh.visible = size >= 2
    tracks.mesh.geometry.setDrawRange(0, max(0,size-1)*24)
    if (tracks.mesh.visible) {
      tracks.position.clearUpdateRanges()
      tracks.position.addUpdateRange(0,size*18)
      tracks.position.needsUpdate=true
    }

    // Roll the approaching cloud up the sides of the chase camera. Use
    // camera space to keep the race line unobstructed on portrait screens.
    if (p.gap < 35) {
      const danger = clamp(1-p.gap/35, 0, 1)
      const clock = p.time*(p.calm ? .23 : 1)
      const h = 2 / camera.projectionMatrix.elements[5]
      const w = h*camera.aspect
      const radius = min(w,h)
      for (let i=0; i<billows; i++) {
        for (let sign=-1; sign<=1; sign+=2) {
          const u = (i/billows + clock*.32 + sign*.07 + 1)%1
          const pulse = sin(Math.PI*u)
          const phase = i*7.4 + clock*3.1 + sign
          const x = sign*w*(1.12 - .27*danger + .09*cos(phase))
          const y = h*(-1.4 + u*2.8)
          world.set(x,y,-2).applyQuaternion(camera.quaternion).add(camera.position)
          spray.add(world.x,world.y,world.z, radius*(.41+.33*danger+.12*sin(phase)),
            danger*pulse*(p.calm ? .48 : .9), .44+.4*cos(phase), 0)
          if (!p.calm && i%2 === 0) {
            world.set(x-sign*radius*.16, y+radius*.17*sin(phase), -2)
              .applyQuaternion(camera.quaternion).add(camera.position)
            spray.add(world.x,world.y,world.z, radius*(.28+.11*cos(phase)),
              danger*pulse*.77, .94, 0)
          }
        }
      }
      if (!p.calm) {
        for (let i=0; i<wind; i++) {
          const u = (i*.647 + clock*(.77+.26*sin(i)))%1
          const x = (i%2 ? -1 : 1)*w*(.65+.4*sin(i*35+u*2))
          world.set(x,h*(u*2-1),-2).applyQuaternion(camera.quaternion).add(camera.position)
          spray.add(world.x,world.y,world.z, radius*(.004+.006*u), danger*.88, .96, 1)
        }
      }
      if (p.gap <= 0) {
        world.set(0,0,-2).applyQuaternion(camera.quaternion).add(camera.position)
        spray.add(world.x,world.y,world.z, 2.5*max(w,h), .94, .91, 0)
      }
    }
    spray.finish()
  }
  return { root, update }
}
