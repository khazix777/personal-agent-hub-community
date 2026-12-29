import {
  AdditiveBlending, Box3, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry,
  DoubleSide, Euler, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Matrix4, Mesh, NormalBlending, PlaneGeometry, Points, Quaternion, Raycaster,
  Scene, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
  type Camera
} from 'three'
import type { AtlasEdge, AtlasNode } from './types'
import * as fx from './cityShaders'
import { createCosmos } from './cosmos'
export { spaceRadius } from './cosmos'

export interface Site {
  node: AtlasNode
  position: Vector3
  active: boolean
  alert?:boolean
  selected: boolean
  size: number
}
export interface Link {
  edge: AtlasEdge
  from: Site
  to: Site
  lines: number[]
}
export const heights = { module: 2.85, file: 1.55, class: 2.15, function: 1.66 }
export const colors = { call: '#53eeff', reference: '#b495ff', contains: '#5085ba' }

export function linkColor({ edge, from, to }: Link) {
  if (edge.via==='api') return '#b3a0ff'
  if (from.selected || to.selected || (from.active && to.active)) return colors[edge.kind]
  return { call: '#52c8f3', reference: '#aa8cff', contains: '#5091cf' }[edge.kind]
}

export const detailScale = 18
const maxSites = 90
const maxLinks = 220
const baseColors = { module: '#4daeff', file: '#50d7ff', function: '#60baff', class: '#68f8e2' }
const gold = '#ffac38'
const identity = new Quaternion()
const tilt = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z))

// The label anchor and the GPU ribbon use the same quadratic arc.
function arc({ edge, from, to }: Link, spacing: number, space = false) {
  const length = from.position.distanceTo(to.position)
  const contains = edge.kind === 'contains'
  const direct = from.selected || to.selected
  const hot = direct || (from.active && to.active)
  const wide = hot && length > 1.65 * spacing
  const bend = contains ? 0 : Math.min((wide ? 3.5 : 2.8) / Math.max(.01, length), Math.max(0, (length - spacing) / 13))
  const lift = contains ? .15 : wide ? .55 : Math.min(1.55, .32 + length * .16)
  const level = (site: Site) => space ? site.position.y : contains ? .12 : heights[site.node.kind] * .52 * site.size
  // Large depth changes can otherwise push a link across an unrelated
  // neighbour in the front view. Bound the transverse deflection in space.
  return { length, direct, hot, bend: space ? Math.min(.075, bend) : bend, lift, first: level(from), last: level(to) }
}

export function trailAnchor(link: Link, spacing: number, space = false) {
  const { bend, lift, first, last } = arc(link, spacing, space)
  const a = link.from.position, b = link.to.position
  return new Vector3((a.x + b.x) / 2 - (b.z - a.z) * bend, (first + last) / 2 + lift,
    (a.z + b.z) / 2 + (b.x - a.x) * bend)
}

// Keep both endpoint altitudes. Match the GPU path exactly so original-line notes stay pinned.
const cosmicSpacing = 5
export function spaceAnchor(link: Link) {
  return trailAnchor(link, cosmicSpacing, true)
}

/** One instanced strip per dependency with one shader for the entire graph. */
function trails(scene: Scene, material: ShaderMaterial, space = false) {
  const geometry = new InstancedBufferGeometry()
  const plane = new PlaneGeometry(1, 1, 36, 1)
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.getAttribute('position'))
  geometry.setAttribute('uv', plane.getAttribute('uv'))
  const attribute = (name: string, size: number) => {
    const data = new InstancedBufferAttribute(new Float32Array(size * maxLinks), size)
    geometry.setAttribute(name, data)
    return data
  }
  const first = attribute('first', 3), last = attribute('last', 3)
  const hue = attribute('hue', 3), style = attribute('style', 4)
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  scene.add(mesh)
  const color = new Color()
  return (links: Link[], spacing: number, dense: boolean) => {
    let count = 0
    for (const link of links) {
      const { edge, from, to } = link
      const { length, direct, hot, bend, lift, first: startY, last: endY } = arc(link, spacing, space)
      if (length < .01) continue
      const contains = edge.kind === 'contains'
      // In space, de-emphasize incidental arcs crossing a foreground task.
      const strength = contains ? (direct ? .68 : .34) : direct ? 1 : hot ? .82 : space ? .39 : .61
      const weight = strength * (dense && !hot ? .58 : 1) * Math.min(from.size, to.size)
      if (weight < .025) continue
      first.setXYZ(count, from.position.x, startY, from.position.z)
      last.setXYZ(count, to.position.x, endY, to.position.z)
      color.set(linkColor(link)).convertLinearToSRGB()
      hue.setXYZ(count, color.r, color.g, color.b)
      style.setXYZW(count, bend, lift, edge.confidence === 'inferred' ? -weight : weight, contains ? 0 : 1)
      count++
    }
    geometry.instanceCount = count
    for (const data of [first, last, hue, style]) data.needsUpdate = true
  }
}

// Stable star positions avoid flashes on selection changes and resizes.
function stars() {
  const data = new Float32Array(960 * 3)
  for (let i = 0; i < data.length / 3; i++) {
    const radius = Math.sqrt(i) * .8
    data[i * 3] = radius * Math.cos(i * 2.4)
    data[i * 3 + 1] = 2.25 + Math.sin(i * 674.7) * 2.2
    data[i * 3 + 2] = radius * Math.sin(i * 2.4)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(data, 3))
  return geometry
}

function strand() {
  const path = Array.from({ length: 37 }, (_, index) => {
    const t = index / 36
    return new Vector3(.5 * Math.cos(t * 8), t - .5, .5 * Math.sin(t * 8))
  })
  return new TubeGeometry(new CatmullRomCurve3(path), 48, .029, 5, false)
}

/** Geometry is uploaded only on graph, layout or quality changes. Animation
 * advances using two shared uniforms instead of rebuilding individual meshes. */
export function createCity(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true })
  if (!context) return
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true })
  const scene = new Scene()
  const uniforms = {
    spaceMode: { value: false }, clock: { value: 0 }, scan: { value: 4 }, viewport: { value: new Vector2() }
  }
  function material(fragment: string, vertex = fx.structureVertex, additive = false, both = false) {
    const shader = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, uniforms,
      transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending
    })
    if (both) {
      shader.side = DoubleSide
      shader.forceSinglePass = true
    }
    return shader
  }

  const matrix = new Matrix4(), tint = new Color(), size = new Vector3()
  let anchor: Site | undefined
  const batches: InstancedMesh[] = []
  function batch(geometry: BufferGeometry, capacity: number, shader: ShaderMaterial, order: number) {
    // Reserve room for the outgoing layer, but only upload populated ranges.
    const mesh = new InstancedMesh(geometry, shader, capacity * 2)
    mesh.renderOrder = order
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    batches.push(mesh)
    return (p: Vector3, w: number, h: number, d: number, color: string, rotation = identity) => {
      const index = mesh.count++
      const reveal = anchor?.size ?? 1
      if (anchor && reveal !== 1) p.lerp(anchor.position, 1 - reveal)
      mesh.setMatrixAt(index, matrix.compose(p, rotation, size.set(w, h, d).multiplyScalar(reveal)))
      mesh.setColorAt(index, tint.set(color).convertLinearToSRGB())
    }
  }

  const grid = batch(new PlaneGeometry(170, 170).rotateX(-Math.PI / 2), 1, material(fx.ground), 0)
  const platform = batch(new PlaneGeometry().rotateX(-Math.PI / 2), maxSites, material(fx.platform, undefined, true), 1)
  const connect = trails(scene, material(fx.trailFragment, fx.trailVertex, true, true))
  const mist = batch(new PlaneGeometry(), maxSites * 2, material(fx.glowFragment, fx.glowVertex(), true), 3)
  const beam = batch(new CylinderGeometry(.5, .5, 1, 32, 1, true), maxSites, material(fx.beacon, undefined, true), 4)
  const tower = batch(new BoxGeometry(), maxSites * 5, material(fx.tower), 5)
  const sheet = batch(new BoxGeometry(), maxSites * 4, material(fx.sheet), 5)
  const core = batch(new SphereGeometry(.5, 32, 20), maxSites, material(fx.nucleus), 5)
  const compact = batch(new SphereGeometry(.5, 12, 8), maxSites, material(fx.nucleus), 5)
  const helix = batch(strand(), maxSites * 2, material(fx.orbit, undefined, true), 6)
  const orbit = batch(new TorusGeometry(1, .013, 5, 64), maxSites * 3, material(fx.orbit, undefined, true), 6)
  const flash = batch(new PlaneGeometry(), maxSites * 2, material(fx.glowFragment, fx.glowVertex(), true), 7)
  const glint = batch(new PlaneGeometry(), maxSites * 3, material(fx.glowFragment, fx.glowVertex(true), true), 8)
  const dust = new Points(stars(), material(fx.starsFragment, fx.starsVertex, true))
  scene.add(dust)

  const planeA = tilt(1.7, .06, .3), planeB = tilt(.46, -.82, .54), planeC = tilt(.56, .96, -.7)
  const flip = tilt(0, Math.PI, 0)
  const point = new Vector3()
  const hitBoxes = Array.from({ length: maxSites }, () => new Box3())
  let targets: Site[] = []

  function building(site: Site, index: number, dense: boolean, lite: boolean) {
    const { node, position, selected, active } = site
    anchor = site
    const kind = node.kind
    const hue = selected ? gold : active && site.alert ? '#ff836f' : active ? '#36f3ee' : baseColors[kind]
    const height = heights[kind] + (selected ? .26 : 0)
    const detailed = !dense || active || selected
    const pad = selected ? 3.6 : kind === 'module' ? 3.35 : 2.76
    const at = (y: number, x = 0, z = 0) => point.set(position.x + x, y, position.z + z)
    const width = selected || kind === 'module' ? 2.36 : 1.82
    if (index >= 0) {
      hitBoxes[index].setFromCenterAndSize(at(height * site.size / 2), size.set(width, height, width).multiplyScalar(site.size))
    }
    if (site.size < .02) return

    if (detailed) {
      platform(at(.01), pad, 1, pad, hue)
      mist(at(height * .48), pad * 1.36, height * 2.2, 1, hue)
      if (!lite) beam(at(height * .61), pad * .52, height * 1.22, pad * .52, hue)
    }
    if (selected) {
      flash(at(.09), 3.8, .34, 1, hue)
      if (!lite) mist(at(height * .63), .17, height * 2., 1, '#fff6cb')
    }

    if (kind === 'function') {
      const diameter = selected ? 1.42 : active ? 1.18 : 1.02
      const y = height * .52
      const radius = diameter * .88
      const orb = detailed ? core : compact
      orb(at(y), diameter, diameter, diameter, hue)
      if (detailed) {
        for (const plane of lite ? [planeA, planeB] : [planeA, planeB, planeC]) {
          orbit(at(y), radius, radius, radius, hue, plane)
          if (!lite) glint(at(y), radius, radius, radius, hue, plane)
        }
        flash(at(y), diameter * .82, diameter * .82, 1, selected ? '#fff2b3' : '#bfffff')
      }
    } else if (kind === 'class') {
      helix(at(height * .5), 1.44, height * .89, 1.44, hue)
      helix(at(height * .5), 1.44, height * .89, 1.44, hue, flip)
      if (!detailed) return
      for (let i = 0; i < 3; i++) orbit(at(height * (.15 + .35 * i)), .84, .84, .84, hue, planeA)
    } else if (kind === 'file') {
      const count = detailed ? 4 : 2
      for (let i = 0; i < count; i++) {
        sheet(at(height * (.19 + .77 * i / (count - 1))), 1.54, .042, 1.23, hue)
      }
    } else {
      tower(at(height * .5, -.21, -.19), .72, height, .83, hue)
      if (!detailed) return
      tower(at(height * .34, .57, .08), .58, height * .68, .7, hue)
      tower(at(height * .23, -.21, .61), .79, height * .46, .45, hue)
      tower(at(height * .29, -.82, -.1), .3, height * .58, .44, hue)
      tower(at(height * .42, .46, -.57), .3, height * .84, .35, hue)
      flash(at(height, -.21, -.19), 1.74, .32, 1, hue)
    }
  }

  const ray = new Raycaster()
  const cursor = new Vector2()
  const intersection = new Vector3()
  let cosmos: ReturnType<typeof createCosmos> | undefined
  let streams: ReturnType<typeof trails> | undefined
  return {
    space(enabled: boolean) {
      if (enabled && !cosmos) {
        cosmos = createCosmos(uniforms, maxSites)
        streams = trails(cosmos.scene, material(fx.trailFragment, fx.trailVertex, true, true), true)
      }
      uniforms.spaceMode.value = enabled
    },
    metrics() {
      const { calls, triangles, points } = renderer.info.render
      const { geometries, textures } = renderer.info.memory
      // Each batch and particle cloud owns exactly one distinct material.
      const materials = scene.children.length + (cosmos?.scene.children.length ?? 0)
      return { calls, geometries, materials, triangles, points, textures }
    },
    draw(sites: Site[], links: Link[], scale: number, spacing: number, lite = false, departing?: Site[]) {
      const dense = scale < detailScale || sites.length > 36
      if (uniforms.spaceMode.value && cosmos && streams) {
        cosmos.draw(sites, dense, lite, departing)
        streams(links, cosmicSpacing, dense)
        return
      }
      for (const mesh of batches) mesh.count = 0
      targets = sites
      anchor = undefined
      if (!lite) grid(point.set(0, -.02, 0), 1, 1, 1, '#62beff')
      departing?.forEach(site => building(site, -1, dense || departing.length > 36, lite))
      sites.forEach((site, i) => building(site, i, dense, lite))
      connect(links, spacing, dense)
      for (const mesh of batches) {
        mesh.visible = !!mesh.count
        if (!mesh.count) continue
        for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
          if (!attribute) continue
          attribute.clearUpdateRanges()
          attribute.addUpdateRange(0, mesh.count * attribute.itemSize)
          attribute.needsUpdate = true
        }
      }
    },
    render(camera: Camera, width: number, height: number, timeSeconds = 0, scanProgress = 1, lite = false) {
      const ratio = Math.min(window.devicePixelRatio, lite ? 1 : 1.65, Math.sqrt((lite ? 520_000 : 1_750_000) / (width * height)))
      const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio))
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false)
      uniforms.viewport.value.set(width, height)
      uniforms.clock.value = timeSeconds
      uniforms.scan.value = scanProgress * 4.
      dust.visible = !lite
      renderer.render(uniforms.spaceMode.value && cosmos ? cosmos.scene : scene, camera)
    },
    pick(camera: Camera, x: number, y: number) {
      if (uniforms.spaceMode.value && cosmos) return cosmos.pick(camera, x, y)
      ray.setFromCamera(cursor.set(x, y), camera)
      let nearest = Infinity, id: string | undefined
      // A single bounding volume per site keeps thin orbit lines and floating
      // plates easy to grab and avoids raycasting thousands of triangles.
      for (let i = 0; i < targets.length; i++) {
        if (targets[i].size < .1) continue
        if (!ray.ray.intersectBox(hitBoxes[i], intersection)) continue
        const distance = intersection.distanceToSquared(ray.ray.origin)
        if (distance < nearest) {
          nearest = distance
          id = targets[i].node.id
        }
      }
      return id
    },
    dispose() {
      cosmos?.releaseTexture()
      for (const object of [...scene.children, ...(cosmos?.scene.children ?? [])]) {
        if (object instanceof Mesh || object instanceof Points) {
          object.geometry.dispose()
          object.material.dispose()
        }
        if (object instanceof InstancedMesh) object.dispose()
      }
      renderer.dispose()
    }
  }
}
