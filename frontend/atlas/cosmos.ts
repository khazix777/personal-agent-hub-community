import {
  AdditiveBlending, BackSide, BoxGeometry, Color, DataTexture, DoubleSide, Euler, Float32BufferAttribute,
  BufferGeometry, InstancedMesh, LinearFilter, Matrix4, Mesh, NormalBlending, OctahedronGeometry,
  PlaneGeometry, Points, Quaternion, Ray, Raycaster, RepeatWrapping, RingGeometry, Scene, ShaderMaterial,
  Sphere, SphereGeometry, Vector2, Vector3, type Camera
} from 'three'
import type { Site } from './city'
import * as fx from './cosmosShaders'

const radius = { module: 1.32, file: .94, class: 1.08, function: .83 }
const palette = { module: '#598cff', file: '#55c9ff', class: '#65efa8', function: '#72acff' }
export function spaceRadius(site: Site) {
  return radius[site.node.kind] * (site.selected ? 1.13 : 1)
}

// A fixed random sequence keeps the sky invariant across imports and filters.
function sequence() {
  let seed = 18473
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Bake low-frequency astronomical haze once. Longitude repeats and the
// galactic band fades before either pole. One texture fetch per sky pixel
// avoids a full-screen noise shader and a second render pass.
function atmosphere() {
  const width = 640, height = 320
  const data = new Uint8Array(width * height * 4)
  const random = sequence()
  const lattice = Float32Array.from({ length: 256 * 256 }, random)
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  const ease = (x: number) => x * x * (3 - 2 * x)
  function noise(u: number, v: number, frequency: number) {
    const a = u * frequency, b = v * frequency, i = Math.floor(a), j = Math.floor(b)
    const x = ease(a - i), y = ease(b - j)
    const left = i & (frequency - 1), right = (i + 1) & (frequency - 1)
    const top = (j & 255) * 256, bottom = ((j + 1) & 255) * 256
    return mix(mix(lattice[top + left], lattice[top + right], x),
      mix(lattice[bottom + left], lattice[bottom + right], x), y)
  }
  const values = new Float32Array(width)
  for (let i = 0; i < width; i++) values[i] = Math.sin(i / width * Math.PI * 4)
  for (let j = 0; j < height; j++) {
    const v = j / height, latitude = Math.sin(v * Math.PI)
    for (let i = 0; i < width; i++) {
      const u = i / width, k = (j * width + i) * 4
      const swirl = noise(u, v, 8) - .5
      const w = v + swirl * .13
      const stripe = (w - .5 + .103 * values[i]) * 9
      const dust = noise(u, w, 16) * .49 + noise(u, w, 32) * .27 + noise(u, w, 64) * .14 + noise(u, w, 128) * .1
      const gas = (1 / (1 + stripe * stripe)) * (.09 + dust * dust) * latitude
      const veil = latitude * (.24 + noise(u, v, 4)) + gas * .36
      const tint = noise(u, w, 8)
      const grain = random() * 2
      data[k] = 4 + 8 * veil + (16 + 56 * tint) * gas + grain
      data[k + 1] = 12 + 18 * veil + (65 - 26 * tint) * gas + grain
      data[k + 2] = 28 + 31 * veil + 89 * gas + grain
      data[k + 3] = 255
    }
  }
  const texture = new DataTexture(data, width, height)
  texture.wrapS = RepeatWrapping
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

function field() {
  const geometry = new BufferGeometry()
  const random = sequence()
  const count = 5500, seeds = new Float32Array(count), points = new Float32Array(3 * count)
  const p = new Vector3()
  for (let i = 0; i < count; i++) {
    const near = i % 6 === 0
    if (near) p.set(random() * 56, random() * 56, random() * 56)
    else p.setFromSphericalCoords(1, Math.acos(random() * 2 - 1), random() * 2 * Math.PI)
    p.toArray(points, 3 * i)
    seeds[i] = (near ? -1 : 1) * random()
  }
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('seed', new Float32BufferAttribute(seeds, 1))
  return geometry
}

interface Uniforms {
  clock: { value: number }
  scan: { value: number }
  viewport: { value: Vector2 }
}

export function createCosmos(uniforms: Uniforms, maxSites: number) {
  const scene = new Scene()
  const haze = atmosphere()
  const sky = new Mesh(new SphereGeometry(1, 56, 32), new ShaderMaterial({
    uniforms: { haze: { value: haze } }, vertexShader: fx.skyVertex, fragmentShader: fx.skyFragment,
    depthWrite: false, side: BackSide
  }))
  sky.frustumCulled = false
  sky.renderOrder = -2
  const stars = new Points(field(), new ShaderMaterial({
    uniforms: { ...uniforms }, vertexShader: fx.dustVertex, fragmentShader: fx.dustFragment,
    depthWrite: false, transparent: true, blending: AdditiveBlending
  }))
  stars.frustumCulled = false
  stars.renderOrder = -1
  scene.add(sky, stars)

  const matrix = new Matrix4(), scale = new Vector3(), tint = new Color()
  const batches: InstancedMesh[] = []
  // At most 90 current + 90 outgoing sites. Refill existing instance buffers
  // only on structural edits. Camera-relative LOD and fading are in GLSL.
  function batch(shape: BufferGeometry, shader: string, order: number, instances = 1, vertex = fx.bodyVertex) {
    const glow = order > 2
    const material = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: shader, uniforms: { ...uniforms }, transparent: true,
      depthWrite: !glow, blending: glow ? AdditiveBlending : NormalBlending
    })
    if (shader === fx.orbit) {
      material.side = DoubleSide
      material.forceSinglePass = true
    }
    const mesh = new InstancedMesh(shape, material, maxSites * 2 * instances)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    mesh.count = 0
    batches.push(mesh)
    scene.add(mesh)
    return (position: Vector3, q: Quaternion, x: number, y = x, z = x) => {
      mesh.setMatrixAt(mesh.count, matrix.compose(position, q, scale.set(x, y, z)))
      mesh.setColorAt(mesh.count++, tint)
    }
  }
  const planet = batch(new SphereGeometry(1, 28, 18), fx.planet, 1)
  const distant = batch(new SphereGeometry(1, 12, 8), fx.planet, 1)
  const wafer = batch(new BoxGeometry(), fx.wafer, 1, 3)
  const prism = batch(new OctahedronGeometry(1), fx.prism, 1)
  const orbit = batch(new RingGeometry(.62, 1, 64), fx.orbit, 3, 3)
  const glow = batch(new PlaneGeometry(), fx.glowFragment, 4, 1, fx.glowVertex)
  const orientation = new Quaternion(), plane = new Quaternion(), local = new Vector3()
  const angles = new Euler()
  const rotation = (x: number, y: number, z: number) => new Quaternion().setFromEuler(angles.set(x, y, z))
  const rings = [rotation(.92, 0, .1), rotation(.55, -.73, .78), rotation(-.58, .77, -.5)]
  function build(site: Site, dense: boolean, lite: boolean) {
    if (site.size < .02) return
    const { node, position, selected, active } = site
    const detailed = !dense || active || selected || node.kind === 'module'
    const r = spaceRadius(site) * site.size
    const hot = site.alert && (selected || active)
    tint.set(selected ? '#ffb84e' : hot ? '#ff785c' : active ? '#49f2e2' : palette[node.kind]).convertLinearToSRGB()
    // Orientation is independent of selection, zoom and traversal order.
    const variant = parseInt(node.id.slice(1), 10) || 0
    const axis = variant * 2.39996
    orientation.setFromEuler(angles.set(.28 + .23 * Math.sin(axis), .54 * Math.cos(axis), .48 * Math.sin(axis * .62)))
    const ring = (n: number, d: number) => orbit(position, plane.copy(orientation).multiply(rings[n]), d * r)
    if (node.kind === 'file') {
      const count = detailed ? 3 : 2
      for (let i = 0; i < count; i++) {
        local.set(0, (i / (count - 1) - .5) * r * .88, 0).applyQuaternion(orientation).add(position)
        wafer(local, orientation, 1.58 * r, .135 * r, 1.22 * r)
      }
      if (selected) ring(0, 1.59)
    } else if (node.kind === 'class') {
      prism(position, orientation, r * .89, r * 1.12, r * .89)
      if (detailed) ring(0, 1.38)
    } else {
      const module = node.kind === 'module'
      const body = detailed && !lite ? planet : distant
      body(position, orientation, r * (module ? .79 : .72))
      if (detailed) {
        ring(module ? 0 : 1, module ? 1.53 : 1.34)
        if (!lite || selected || active) ring(module ? 1 : 2, module ? 1.06 : 1.08)
        if (selected && !lite) ring(module ? 2 : 0, 1.58)
      }
    }
    if (detailed) glow(position, orientation, (selected ? 6 : 4.6) * r)
  }

  const raycaster = new Raycaster(), pointer = new Vector2(), hit = new Vector3()
  const sphere = new Sphere()
  let targets: Site[] = []
  function intersect(ray: Ray, site: Site) {
    const r = spaceRadius(site) * site.size
    // Do not pick a faded core around (or behind) the camera.
    if (site.size < .1 || ray.origin.distanceToSquared(site.position) < r * r) return
    if (ray.intersectSphere(sphere.set(site.position, r), hit)) return hit.distanceToSquared(ray.origin)
  }
  return {
    scene,
    draw(sites: Site[], dense: boolean, lite: boolean, departing?: Site[]) {
      targets = sites
      stars.geometry.setDrawRange(0, lite ? 3600 : Infinity)
      for (const mesh of batches) mesh.count = 0
      departing?.forEach(s => build(s, true, true))
      for (const site of sites) build(site, dense, lite)
      for (const mesh of batches) {
        mesh.visible = mesh.count > 0
        if (!mesh.visible) continue
        for (const data of [mesh.instanceMatrix, mesh.instanceColor]) if (data) {
          data.clearUpdateRanges()
          data.addUpdateRange(0, mesh.count * data.itemSize)
          data.needsUpdate = true
        }
      }
    },
    pick(camera: Camera, x: number, y: number) {
      raycaster.setFromCamera(pointer.set(x, y), camera)
      let nearest = Infinity, id: string | undefined
      for (const site of targets) {
        const d = intersect(raycaster.ray, site)
        if (d !== undefined && d < nearest) { nearest = d; id = site.node.id }
      }
      return id
    },
    releaseTexture() { haze.dispose() }
  }
}
