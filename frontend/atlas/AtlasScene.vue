<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { PerspectiveCamera, Vector3 } from 'three'
import { createCity, linkColor, trailAnchor, spaceAnchor, spaceRadius, colors, heights, detailScale, type Link, type Site } from './city'
import type { SceneProps, SceneControls, Viewpoint } from './types'
import { galaxy } from './galaxy'
import { basis, clamp, wrap, headings, directions, Pilot, safeInterior, travel, type Heading, type Direction } from './flight'
import FlightDeck from './FlightDeck.vue'
import { arrange } from './sceneLayout'
import { kinds, relations } from './view'

const props = defineProps<SceneProps>()
const emit = defineEmits<{
  select: [id: string], mode: [mode: '3d' | '2d'], performance: [quality: 'full' | 'lite']
}>()
const root = ref<HTMLDivElement>()
const canvas = ref<HTMLCanvasElement>()
const flat = ref(false), hovered = ref(''), dragging = ref(false)
const orbiting = ref(false), rebuilding = ref(false), scanning = ref(false), slowed = ref(false)
const moving = computed(() => orbiting.value || rebuilding.value)
const lite = computed(() => props.lite || slowed.value)
const motion = computed(() => props.motion && !props.lite && !flat.value)
const icons = { module: 'M', file: 'F', class: 'C', function: 'ƒ' }
let city: ReturnType<typeof createCity>
let observer: ResizeObserver
let visible: IntersectionObserver
let width = 1, height = 1, frame = 0, timer = 0
let sites: Site[] = [], links: Link[] = []
const captions = new Map<string, string>()
const camera = new PerspectiveCamera(32, 1, .05, 50000)
const worldUp = new Vector3(0, 1, 0)
const center = new Vector3()
const initial = { yaw: .54, pitch: .68 }
let { yaw, pitch } = initial
let scale = 1, spacing = 5, shiftX = 0, shiftY = 0
const offsets = new Map<string, Vector3>()
const spatial=computed(()=>props.universe && !flat.value)
const flying=ref(false)
const pilot=new Pilot()
const trip=shallowRef<Viewpoint[]>([])
const readout=shallowRef({yaw:0,pitch:0,x:0,y:0,z:0,distance:0,behind:false})
const metrics=ref('')
const coordinates=ref('')
let flightTick=0
let obstacles:{position:Vector3,radius:number}[]=[]
const defaultView=()=>spatial.value?{yaw:0,pitch:0}:initial
const focal = () => height / (2 * Math.tan(camera.fov * Math.PI / 360))
const gutter = () => width >= 600 ? 46 : 8

// A site has a stable ID throughout filtering. Only current sites can be
// picked. The old silhouettes are drawn briefly, without labels or links.
interface Rebuild {
  start: number
  scale: number
  tracks: { site: Site, from: Vector3, to: Vector3, size: number }[]
  departing: Site[]
  sizes: number[]
}
const rebuildDuration = 520
let rebuild: Rebuild | undefined
function settle() {
  if (!rebuild) return
  for (const { site, to } of rebuild.tracks) {
    site.position.copy(to)
    site.size = 1
  }
  rebuild = undefined
  rebuilding.value = false
  invalidate(true)
}
function rebuildAt(time: number) {
  if (!rebuild) return
  const t = clamp((time - rebuild.start) / rebuildDuration, 0, 1)
  if (t === 1) return settle()
  const smooth = (x: number) => x * x * (3 - 2 * x)
  // Weight by projected scale so zooming from the overview to a small
  // subset doesn't push its outer nodes off screen halfway through the move.
  const weight = smooth(t)
  const end = transition?.target.scale ?? scale
  const move = weight * end / (weight * end + (1 - weight) * rebuild.scale)
  const grow = smooth(clamp((t - .12) / .88, 0, 1))
  for (const { site, from, to, size } of rebuild.tracks) {
    site.position.lerpVectors(from, to, move)
    site.size = size + (1 - size) * grow
  }
  const shrink = 1 - smooth(Math.min(1, t / .62))
  for (const [i, site] of rebuild.departing.entries()) site.size = rebuild.sizes[i] * shrink
  dirty = viewDirty = true
}
function relink() {
  const byId = new Map(sites.map(site => [site.node.id, site]))
  // Group only the rendered ribbons. The inspector retains all occurrences.
  const grouped = new Map<string, Link>()
  for (const edge of props.edges) {
    const from = byId.get(edge.source), to = byId.get(edge.target)
    if (!from || !to || from === to) continue
    const key = [edge.source, edge.target, edge.kind, edge.confidence,edge.via].join('/')
    const link = grouped.get(key) ?? { edge, from, to, lines: [] as number[] }
    if (edge.line && !link.lines.includes(edge.line)) link.lines.push(edge.line)
    grouped.set(key, link)
  }
  links = [...grouped.values()]
  if(spatial.value) {
    // Render only existing edges. Keep the full list of occurrences in the inspector.
    const rank=(l:Link)=>(l.from.selected||l.to.selected?8:0)+(l.from.active&&l.to.active?4:0)+(l.edge.kind==='contains'?0:2)
    if(sites.length>24) links=links.filter(l=>rank(l)>0)
    links.sort((a,b)=>rank(b)-rank(a))
    links=links.slice(0,sites.length>36?40:64)
  }
  for (const link of links) link.lines.sort((a,b) => a-b)
  invalidate(true)
}
function layout(animate = false) {
  const previous = new Map(sites.map(site => [site.node.id, site]))
  const path = new Set(props.path)
  const { places, spacing: step } = spatial.value
    ? galaxy(props.nodes, props.edges, props.allNodes, path, width, height)
    : arrange(props.nodes, props.edges, width, height, path)
  const names = new Map<string, number>()
  for (const { node } of places) names.set(node.name, (names.get(node.name) ?? 0) + 1)
  captions.clear()
  spacing = step
  sites = places.map(place => {
    const {node,x,z}=place
    const position = spatial.value ? new Vector3(x,'y' in place ? Number(place.y) : 0,z)
      : new Vector3(x, 0, z).applyAxisAngle(worldUp, initial.yaw)
    const delta = offsets.get(node.id)
    if (delta) position.add(delta)
    if (!spatial.value) position.y=0
    const parts = node.path.split('/')
    const context = parts.at(node.kind === 'file' || node.kind === 'module' ? -2 : -1)
    captions.set(node.id, context && names.get(node.name)! > 1 ? node.name + ' · ' + context : node.name)
    return { node, position, alert:props.alerts?.has(node.id), selected: node.id === props.selected, active: path.has(node.id), size: 1 }
  })
  rebuild = undefined
  if (animate && motion.value && previous.size && sites.length && !dragging.value) {
    const tracks = sites.map(site => {
      const old = previous.get(site.node.id)
      previous.delete(site.node.id)
      return { site, from: old?.position ?? site.position.clone(), to: site.position.clone(), size: old?.size ?? 0 }
    })
    const departing = [...previous.values()]
    rebuild = { start: performance.now(), scale, tracks, departing, sizes: departing.map(s => s.size) }
  }
  obstacles=sites.map(site=>({position:site.position,radius:spaceRadius(site)+.48}))
  rebuilding.value = !!rebuild
  relink()
}

function updateCamera() {
  const angle = flat.value ? initial.yaw : yaw
  const elevation = flat.value ? Math.PI / 2 : pitch
  camera.position.setFromSphericalCoords(focal() / scale, Math.PI / 2 - elevation, angle).add(center)
  if (flat.value) camera.up.set(-Math.sin(angle), 0, -Math.cos(angle))
  else if(spatial.value) camera.up.copy(basis(yaw,pitch).up)
  else camera.up.copy(worldUp)
  camera.lookAt(center)
  camera.setViewOffset(width, height, -shiftX, -shiftY, width, height)
  camera.updateMatrixWorld()
}

function project(point: Vector3) {
  const p = point.clone().project(camera)
  return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, visible: p.z > -1 && p.z < 1 }
}

// A perspective ray has a different direction at every pointer coordinate.
// Drag labels in the plane of their own anchor to keep them under the cursor.
function floor(x: number, y: number, altitude = 0) {
  const ray = new Vector3(x * 2 / width - 1, 1 - y * 2 / height, 0).unproject(camera).sub(camera.position)
  return camera.position.clone().addScaledVector(ray, (altitude - camera.position.y) / Math.min(-.0001, ray.y))
}

interface Pose { center: Vector3, scale: number, yaw: number, pitch: number, shiftX: number, shiftY: number }
function pose(): Pose { return { center: center.clone(), scale, yaw, pitch, shiftX, shiftY } }
let transition: { start: number, origin: Pose, target: Pose } | undefined

function applyPose(target: Pose, t = 1, origin = target) {
  const mix = (a: number, b: number) => a + (b - a) * t
  center.lerpVectors(origin.center, target.center, t)
  yaw = mix(origin.yaw, target.yaw)
  pitch = mix(origin.pitch, target.pitch)
  scale = mix(origin.scale, target.scale)
  shiftX = mix(origin.shiftX, target.shiftX)
  shiftY = mix(origin.shiftY, target.shiftY)
}
function stopMove() {
  transition = undefined
  orbiting.value = false
}
function moveTo(target: Pose, animate = false) {
  stopMove()
  if (!motion.value || !animate) applyPose(target)
  else {
    // Never unwind multiple turns after the user has orbited the graph.
    yaw = target.yaw + Math.atan2(Math.sin(yaw - target.yaw), Math.cos(yaw - target.yaw))
    transition = { start: performance.now(), origin: pose(), target }
    orbiting.value = true
  }
  invalidate()
}

// Fit both the floor and the tower caps. Solve in camera space rather than
// assuming an orthographic scale, which clips nearer nodes on wide screens.
function spaceFrame(angle:number,elevation:number):Pose {
  const {right,up,back}=basis(angle,elevation)
  const pane={center:new Vector3(),yaw:angle,pitch:elevation,scale:1,shiftX:0,shiftY:0}
  if(!sites.length) return pane
  const points=sites.map((site,i)=>{
    const p=rebuild?.tracks[i].to??site.position
    return {x:p.dot(right),y:p.dot(up),z:p.dot(back),r:spaceRadius(site)}
  })
  const mid=(axis:'x'|'y'|'z')=>(Math.min(...points.map(p=>p[axis]))+Math.max(...points.map(p=>p[axis])))/2
  const x=mid('x'),y=mid('y'),z=mid('z')
  pane.center.addScaledVector(right,x).addScaledVector(up,y).addScaledVector(back,z)
  const marginX=width>640?78:40, marginY=height>380?68:49
  const w=Math.max(width/2-marginX,60),h=Math.max(height/2-marginY,44)
  // Each point has its own depth. Include the near hemisphere in the fit.
  let distance=6
  for (const p of points) {
    distance=Math.max(distance,p.z-z+p.r+focal()*Math.max((Math.abs(p.x-x)+p.r)/w,(Math.abs(p.y-y)+p.r)/h))
  }
  pane.scale=focal()/distance
  return pane
}
function framing(angle = yaw, elevation = pitch): Pose {
  if(spatial.value) return spaceFrame(angle,elevation)
  const pane = { ...pose(), center: new Vector3(), yaw: angle, pitch: elevation, shiftX: 0, shiftY: 0 }
  if (!sites.length) return pane
  const az = flat.value ? initial.yaw : angle
  const el = flat.value ? Math.PI / 2 : elevation
  const f = focal(), cos = Math.cos(el), sin = Math.sin(el)
  const points = sites.flatMap(({ node, position }, i) => {
    const p = (rebuild?.tracks[i].to ?? position).clone().applyAxisAngle(worldUp, -az)
    return (flat.value ? [0] : [0, heights[node.kind] + .3]).map(y =>
      ({ x: p.x, y: p.z * sin - y * cos, z: p.z * cos + y * sin }))
  })
  const inset = gutter()
  const widthBudget = Math.max(30, width - inset - 18)
  const heightBudget = Math.max(30, height - 54)
  const bounds = (s: number) => {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    for (const p of points) {
      const size = f / Math.max(.001, f / s - p.z)
      const limit = flat.value ? 15 : 1.42 * size
      const pad = Math.max(limit, width < 600 && sites.length > 6 ? 23 : Math.min(71, width * .15))
      left = Math.min(left, size * p.x - pad)
      right = Math.max(right, size * p.x + pad)
      top = Math.min(top, size * p.y)
      bottom = Math.max(bottom, size * p.y + limit)
    }
    return { left, right, top, bottom }
  }
  let lo = .1, hi = flat.value ? 82 : 102
  for (let i = 0; i < 17; i++) {
    const test = (lo + hi) / 2
    const b = bounds(test)
    if (b.right - b.left <= widthBudget && b.bottom - b.top <= heightBudget) lo = test
    else hi = test
  }
  const b = bounds(lo)
  pane.scale = lo
  pane.shiftX = (inset - 14 - b.left - b.right) / 2
  pane.shiftY = (24 - b.top - b.bottom) / 2
  return pane
}
function fit() {
  if(spatial.value){
    stopFlight()
    moveTo(framing(0,0),!!rebuild)
    return
  }
  const pose = rebuild ? transition?.target : undefined
  moveTo(framing(pose?.yaw, pose?.pitch), !!rebuild)
}
function reset() {
  stopFlight()
  cancelGesture()
  trip.value=[]
  offsets.clear()
  layout()
  moveTo(framing(defaultView().yaw,defaultView().pitch))
}
function focus(id: string) {
  const index = sites.findIndex(s => s.node.id === id)
  const site = sites[index]
  if (!site) return
  const target = (rebuild?.tracks[index].to ?? site.position).clone()
  if (spatial.value) {
    rememberView()
    stopFlight()
    const distance=clamp(spaceRadius(site)*6.1,5.9,9)
    moveTo({...pose(),center:target,scale:focal()/distance,shiftX:0,shiftY:0},true)
    return
  }
  if (!flat.value) target.y = heights[site.node.kind] / 2
  moveTo({ ...pose(), center: target, scale: Math.max(scale, Math.min(86, height / 6)), shiftX: 0, shiftY: 0 }, true)
}
function advance(id: string) {
  const index = sites.findIndex(s => s.node.id === id)
  if (index < 0) return fit()
  // Use the selected branch's actual direction, including manual offsets.
  // A small orbit on repeated steps keeps the entire path in frame.
  const point = rebuild?.tracks[index].to ?? sites[index].position
  if(spatial.value) {
    stopFlight()
    const phase=props.step*2.4
    moveTo(framing(.16*Math.sin(phase)+.12*Math.sign(point.x),.12*Math.cos(phase)),true)
    return
  }
  const weight = point.clone().applyAxisAngle(worldUp, -initial.yaw)
  const radius = Math.max(spacing, weight.length())
  const phase = props.step * 2.4
  const angle = initial.yaw + .16 * weight.x / radius + .065 * Math.sin(phase)
  const elevation = initial.pitch + .06 * weight.z / radius + .052 * Math.cos(phase)
  const target = framing(angle, elevation)
  target.shiftX -= clamp(weight.x * target.scale * .055, -12, 12)
  target.shiftY -= clamp(weight.z * target.scale * .045, -7, 7)
  moveTo(target, true)
}
function zoom(factor: number, x = width / 2, y = height / 2) {
  settle()
  stopMove()
  updateCamera()
  if(spatial.value) {
    if(flying.value){
      const delta=basis(yaw,pitch).back.multiplyScalar(-Math.log(factor)*8)
      center.add(travel(camera.position,delta,obstacles).sub(camera.position))
    } else {
      const distance=clamp(focal()/(scale*factor),2.7,Math.max(500,focal()/scale))
      const delta=basis(yaw,pitch).back.multiplyScalar(distance-focal()/scale)
      const eye=travel(camera.position,delta,obstacles)
      scale=focal()/Math.max(2.7,eye.distanceTo(center))
    }
    invalidate()
    return
  }
  const anchor = floor(x, y)
  scale = clamp(scale * factor, Math.min(1, scale), 155)
  updateCamera()
  center.add(anchor.sub(floor(x, y)))
  invalidate()
}
defineExpose<SceneControls>({ advance, focus, fit, reset, zoom, snapshot, recall })

// Camera history is numeric, in-memory and tied to one imported report.
function snapshot():Viewpoint {
  return {center:[center.x,center.y,center.z],yaw,pitch,distance:focal()/scale,shiftX,shiftY,
    flying:flying.value,mode:flat.value?'2d':spatial.value?'space':'map'}
}
function rememberView() {
  trip.value=[...trip.value.slice(-11),snapshot()]
}
function recall(view?:Viewpoint) {
  if(!view || snapshot().mode!==view.mode) return fit()
  cancelGesture()
  stopFlight()
  settle()
  flying.value=view.flying
  moveTo({...view,center:new Vector3(...view.center),scale:focal()/view.distance})
  if(flying.value) root.value?.focus({preventScroll:true})
}
function undoView() {
  const last=trip.value.at(-1)
  trip.value=trip.value.slice(0,-1)
  recall(last)
}
function stopInput() {
  pilot.stop()
  flightTick=0
}
function stopFlight() {
  stopInput()
  flying.value=false
}
function toggleFlight() {
  settle()
  cancelGesture()
  stopMove()
  if(flying.value) {
    stopFlight()
    fit()
  } else {
    rememberView()
    const aim=sites.find(s=>s.selected)?.position
    const eye=safeInterior(obstacles,aim)
    flying.value=true
    const back=aim?eye.clone().sub(aim).normalize():new Vector3(0,0,1)
    const yaw=Math.atan2(back.x,back.z)
    const pitch=Math.asin(clamp(back.y,-1,1))
    // The pilot's eye is fixed during a turn. A short virtual pivot keeps
    // the existing orbit and flight math in one coordinate system.
    moveTo({center:eye.addScaledVector(back,-4),yaw,pitch,scale:focal()/4,shiftX:0,shiftY:0})
  }
  root.value?.focus({preventScroll:true})
}
function turnTo(angle:number,elevation:number) {
  updateCamera()
  yaw=wrap(angle)
  pitch=clamp(elevation,-Math.PI/2,Math.PI/2)
  if(flying.value) center.copy(camera.position).addScaledVector(basis(yaw,pitch).back,-focal()/scale)
  invalidate()
}
function align(side:Heading) {
  settle()
  stopMove()
  stopInput()
  // In-flight heading changes are like mouse turns. A single return
  // must still get back to the point from which the pilot took off.
  if(!flying.value) rememberView()
  const [,angle,elevation]=headings[side]
  if(flying.value) {
    // In free flight "上" looks up. In orbit it views the graph from above.
    turnTo(-angle,-elevation)
  } else moveTo(framing(angle,elevation),true)
  root.value?.focus({preventScroll:true})
}
function hold(key:Direction,pressed:boolean) {
  if(!flying.value || !spatial.value) return
  if(pressed){
    if(!pilot.moving) flightTick=performance.now()
    pilot.held.add(key)
  } else pilot.held.delete(key)
  invalidate()
}
function keyboard(event:KeyboardEvent) {
  if(event.type==='keyup' && pilot.held.has(event.code as Direction)) {
    hold(event.code as Direction,false)
    return
  }
  if(event.ctrlKey||event.metaKey||event.altKey||event.isComposing||!spatial.value) return
  const down=event.type==='keydown'
  if(event.code==='Escape' && down) {
    cancelGesture()
    stopInput()
    if(flying.value) toggleFlight()
    else if(trip.value.length) undoView()
    return
  }
  if(event.target!==root.value) return
  pilot.boost=event.shiftKey
  if(Object.hasOwn(directions,event.code) && flying.value) {
    event.preventDefault()
    hold(event.code as Direction,down)
  }
  if(down && /^Arrow(Up|Down|Left|Right)$/.test(event.code)){
    event.preventDefault()
    stopMove()
    const sign=flying.value?-1:1
    turnTo(yaw+sign*(Number(event.code==='ArrowRight')-Number(event.code==='ArrowLeft'))*.14,
      pitch+sign*(Number(event.code==='ArrowUp')-Number(event.code==='ArrowDown'))*.14)
  }
}
function flightFrame(time:number) {
  if(!flying.value || !pilot.moving) return
  updateCamera()
  const eye=pilot.step(camera.position,yaw,pitch,obstacles,Math.max(.001,(time-flightTick)/1000),motion.value)
  flightTick=time
  center.add(eye.sub(camera.position))
  viewDirty=true
}
function track() {
  if(!spatial.value) return
  const target=sites.find(s=>s.selected)?.position
  const point=target?project(target):undefined
  const degrees=(angle:number)=>Math.round(angle*180/Math.PI)
  const eye=camera.position
  readout.value={yaw:degrees(wrap(yaw)),pitch:degrees(pitch),x:eye.x,y:eye.y,z:eye.z,
    distance:target?eye.distanceTo(target):0,
    behind:!!point && (!point.visible || point.x<0 || point.x>width || point.y<0 || point.y>height)}
}


interface Label {
  site: Site
  caption: string
  left: number
  top: number
  width: number
  x: number
  y: number
}
const labels = shallowRef<Label[]>([])
const dots = shallowRef<Array<{ site: Site, x: number, y: number }>>([])
const paths = shallowRef<Array<{ link: Link, x: number, y: number, d: string }>>([])
interface Note { x: number, y: number, width: number, text: string, color: string }
const notes = shallowRef<Note[]>([])
const cameraState = ref('')
function annotateLinks(labels: Label[]) {
  const result: Note[] = []
  if (rebuild || width < 600 || sites.length > 12 || !sites.every(s => s.active)) return result
  const centers = new Map(sites.map(s => [s, project(spatial.value?s.position:s.position.clone().setY(flat.value ? 0 : heights[s.node.kind] / 2))]))
  const points = [...centers.values()]
  for (const [i, link] of links.entries()) {
    if (link.edge.kind === 'contains' || !link.lines.length) continue
    if (sites.length>6 && !(link.from.selected || link.to.selected || link.edge.via)) continue
    const pin = flat.value ? paths.value[i] : project(spatial.value?spaceAnchor(link):trailAnchor(link, spacing))
    if ('visible' in pin && !pin.visible) continue
    const kind = link.edge.via==='api'?'API 候选':(link.edge.confidence === 'inferred' ? '推断' : '') + relations[link.edge.kind]
    const source = link.lines.slice(0, 2).map(n => 'L' + n).join('、') + (link.lines.length > 2 ? '…' : '')
    const text = kind + ' · ' + source
    const w = kind.length * 12 + source.length * 7.5 + 32
    // Offset normal to the projected trail so the note clears its arrow.
    const a = centers.get(link.from)!, b = centers.get(link.to)!
    const dx = b.x - a.x, dy = b.y - a.y
    const length = Math.max(1, Math.hypot(dx, dy))
    const gap = (Math.abs(dx) * 10 + Math.abs(dy) * w / 2) / length + 8
    for (const sign of [-1, 1]) {
      const x = pin.x - w / 2 - sign * dy * gap / length
      const y = pin.y - 10 + sign * dx * gap / length
      if (spatial.value && (y+24>height-48 || x+w>width-104 && y<73 || flying.value && x<(width<620?200:170) && y>height-156)) continue
      if (x < 84 || x + w > width - 8 || y < 5 || y + 25 > height) continue
      const padding = flat.value ? 18 : Math.max(18, scale * .95)
      if (points.some(c => c.x > x - padding && c.x < x + w + padding && c.y > y - padding && c.y < y + 20 + padding)) continue
      if (labels.some(b => b.left < x + w + 4 && b.left + b.width + 4 > x && b.top < y + 24 && b.top + 28 > y)) continue
      if (result.some(b => b.x < x + w + 6 && b.x + b.width + 6 > x && Math.abs(b.y - y) < 24)) continue
      result.push({ x, y, width: w, text, color: linkColor(link) })
      break
    }
  }
  return result
}
function annotate() {
  const result: Label[] = []
  const markers = sites.map(site => ({ site, ...project(site.position) }))
  const priority = (s: Site) => s.node.id === hovered.value ? 4 : s.selected ? 3 : s.active ? 2 : s.alert ? 1.5 : s.node.kind === 'module' ? 1 : 0
  const selection=spatial.value?markers.find(m=>m.site.selected&&m.visible):undefined
  const radius=selection?spaceRadius(selection.site)*focal()/Math.max(.1,camera.position.distanceTo(selection.site.position)):0
  for (const site of [...sites].sort((a, b) => priority(b) - priority(a))) {
    if (site.size < .1 && !site.selected) continue
    const p = site.position.clone()
    if (spatial.value) p.addScaledVector(camera.up,spaceRadius(site)*site.size)
    else if (!flat.value) p.y = heights[site.node.kind] * site.size
    const { x, y, visible } = project(p)
    if (!visible || x < -5 || x > width + 5 || y < -5 || y > height + 5) continue
    const prominent = site.selected || site.node.id === hovered.value
    const nearScale=spatial.value?focal()/Math.max(.1,-p.clone().applyMatrix4(camera.matrixWorldInverse).z):scale
    if (spatial.value && !prominent && !site.active && result.length>=(width<600?8:20)) continue
    if (!prominent && nearScale < (spatial.value?(sites.length>36?21:9):detailScale) && !site.active && !site.alert && site.node.kind !== 'module') continue
    const narrow = width < 600
    const caption = captions.get(site.node.id) ?? site.node.name
    const maxWidth = !narrow && (prominent || site.active && sites.length <= 12) ? 242 : 155
    const w = Math.min(prominent || site.active || site.node.kind === 'module' ? maxWidth : clamp(spacing * nearScale - 5, 69, 155),
      (narrow ? 34 : 41) + caption.replace(/[^\x20-\x7e]/g, 'xx').length * 7.4)
    if(spatial.value && !prominent && !site.active && site.node.kind!=='module' &&
      sites.length>36 && w<Math.min(124,40+caption.length*7)) continue
    const top = y - (flat.value ? 41 : 27 + Math.min(19, scale * .28))
    // Give the selection and hovered mesh first choice, then only draw non-overlapping labels.
    const shift = narrow ? 0 : -9
    const candidates = [[0, 0], [-w * .2, shift], [w * .2, shift], [-w * .38, -12], [w * .38, -12], [0, -29]]
    // Short laptop screens can leave no gap above a function. Prefer the
    // task label to an unrelated file's base, but never cover another label.
    if(spatial.value && (site.active || prominent || site.node.kind==='module')) {
      candidates.push([0,50],[-w*.6,28],[w*.6,28],[-w*.75,52],[w*.75,52])
    }
    if(spatial.value && !narrow && !site.active) candidates.push([w*.68,10],[w*.8,37],[-w*.68,10],[-w*.8,37])
    if (site.active) candidates.push([0, 6], [-w * .3, 6], [w * .3, 6], [w * .6, 6], [-w * .6, 6])
    for (const [dx, dy] of candidates) {
      const t = clamp(top + dy, 4, height - (spatial.value?74:29))
      const besideTools = Math.abs(t + 12 - height / 2) < (narrow ? 86 : 98)
      const safeLeft = besideTools ? (narrow ? 48 : 83) : gutter()
      const l = clamp(x + dx - w / 2, safeLeft, width - w - 4)
      if(spatial.value && (l+w>width-104 && t<73 || flying.value && l<(width<620?200:170) && t>height-156)) continue
      if (!prominent && markers.some(m => m.site !== site && m.visible && (dy <= 0 || m.site.active) &&
        m.x > l - 9 && m.x < l + w + 9 && m.y > t - (narrow && site.active ? 3 : 9) &&
        m.y < t + 24 + (flat.value ? 13 : scale * (site.active ? .33 : .76)))) continue
      if (selection && !prominent && selection.x>l-radius && selection.x<l+w+radius &&
        selection.y>t-radius && selection.y<t+24+radius) continue
      if (result.some(b => b.left < l + w + 4 && b.left + b.width + 4 > l && b.top < t + 27 && b.top + 27 > t)) continue
      result.push({ site, caption, left: l, top: t, width: w, x, y })
      break
    }
  }
  labels.value = result
  if (flat.value) {
    dots.value = markers
    paths.value = links.map(link => {
      const a = project(link.from.position), b = project(link.to.position)
      const dx = b.x - a.x, dy = b.y - a.y
      // Split the curve at its midpoint so the SVG arrow follows the tangent.
      const distance = Math.max(1, Math.hypot(dx, dy))
      const bend = link.edge.kind === 'contains' ? 0 : clamp(.5 - spacing * .48 * scale / distance, .02, Math.min(.18, 2 * scale / distance))
      const x = (a.x + b.x) / 2 - dy * bend, y = clamp((a.y + b.y) / 2 + dx * bend, 19, height - 19)
      return { link, x, y, d: `M${a.x},${a.y} Q${x - dx/4},${y - dy/4} ${x},${y} T${b.x},${b.y}` }
    })
  }
  notes.value = annotateLinks(result)
}
function title({ node }: Site) {
  const span = node.after ?? node.before
  return node.name + '\n' + node.path + (span ? ' · L' + span.line + '–' + span.end : '')
}

let dirty = true, viewDirty = true, inView = true, detailed = false
let scanStart = 0, lastFrame = 0, elapsed = 0, slowFrames = 0
function request() {
  if (!frame && !document.hidden && inView) frame = requestAnimationFrame(render)
}
function invalidate(geometry = false) {
  dirty ||= geometry
  viewDirty = true
  clearTimeout(timer)
  request()
}
function scan() {
  scanning.value = motion.value
  scanStart = 0
  invalidate()
}
function render(time: number) {
  frame = 0
  if (document.hidden || !inView) return
  const delta = lastFrame ? time - lastFrame : 0
  if (motion.value) {
    elapsed += Math.min(115, delta) / 1000
    lastFrame = time
    if (scanning.value && !scanStart) scanStart = time
    // Sustained slow frames trigger a smaller GPU budget. Do not confuse a
    // background tab or a single shader compilation with a slow device.
    if (!slowed.value && !scanning.value && delta > 0) {
      slowFrames = delta > 53 && delta < 1000 ? slowFrames + 1 : 0
      if (slowFrames >= 6) {
        slowed.value = true
        dirty=true
        emit('performance', 'lite')
      }
    }
  }
  const progress = scanning.value ? clamp((time - scanStart) / 1350, 0, 1) : 1
  if (progress === 1) scanning.value = false
  if (rebuild) rebuildAt(time)
  flightFrame(time)
  if (transition) {
    const { start, origin, target } = transition
    const t = clamp((time - start) / (rebuild ? rebuildDuration : 460), 0, 1)
    applyPose(target, t * t * (3 - 2 * t), origin)
    if (t === 1) stopMove()
    viewDirty = true
  }
  if (viewDirty) {
    updateCamera()
    track()
    cameraState.value = [center.x,center.y,center.z,yaw,pitch,camera.position.x,camera.position.y,camera.position.z,scale].map(n => n.toFixed(3)).join(',')
    annotate()
  }
  if (!flat.value && city) {
    // Automatic throttling lowers pixel cost while preserving the grid.
    // Orbit and camera motion only need new buffers when crossing a detail threshold.
    if (dirty || detailed !== (scale >= detailScale)) {
      detailed = scale >= detailScale
      city.draw(sites, links, scale, spacing, spatial.value?lite.value:props.lite, rebuild?.departing)
      coordinates.value=sites.map(({node,position:p})=>[node.id,p.x.toFixed(3),p.y.toFixed(3),p.z.toFixed(3)].join(',')).join(';')
    }
    city.render(camera, width, height, motion.value ? elapsed : 0, progress, lite.value)
    const perf=city.metrics()
    metrics.value=[perf.calls,perf.geometries,perf.materials,perf.triangles,perf.points,perf.textures].join(',')
  }
  dirty = viewDirty = false
  if (transition || rebuild || scanning.value || pilot.moving) request()
  else if (motion.value) {
    // Ambient motion avoids rebuilding buffers, labels or camera matrices.
    // Pointer changes always invalidate immediately, bypassing this timer.
    timer = window.setTimeout(request, lite.value ? 54 : 18)
  }
}

function visibility() {
  if (document.hidden || !inView) {
    cancelGesture()
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    lastFrame = frame = 0
  } else invalidate()
}

type Point = { x: number, y: number }
const pointers = new Map<number, Point>()
let gesture: { start: Point, anchor?: Point & { height: number }, id?: string, pan: boolean, group: Set<string> } | undefined
function point(event: MouseEvent) {
  const rect = root.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}
function pick(event: PointerEvent, p: Point) {
  const target = (event.target as Element)?.closest('[data-node-id]')
  return target?.getAttribute('data-node-id') ??
    (!flat.value ? city?.pick(camera, 2 * p.x / width - 1, 1 - 2 * p.y / height) : undefined)
}
function descendants(id?: string) {
  const group = new Set<string>()
  if (!id) return group
  const children = new Map<string, string[]>()
  for (const node of props.allNodes) {
    if (!node.parent) continue
    if (!children.has(node.parent)) children.set(node.parent, [])
    children.get(node.parent)!.push(node.id)
  }
  group.add(id)
  // Set iteration includes entries appended during traversal, without repeating a malformed cycle.
  for (const current of group) for (const child of children.get(current) ?? []) group.add(child)
  return group
}
function cancelGesture(){
  stopInput()
  gesture=undefined
  dragging.value=false
  for(const id of pointers.keys()) if(root.value?.hasPointerCapture(id)) root.value.releasePointerCapture(id)
  pointers.clear()
}
function down(event: PointerEvent) {
  if(event.button!==0) return
  if(spatial.value) {
    event.preventDefault()
    root.value?.focus({preventScroll:true})
  }
  const p = point(event)
  const pan = event.shiftKey && !flying.value
  const id = pan ? undefined : pick(event, p)
  settle()
  stopMove()
  pointers.set(event.pointerId, p)
  root.value!.setPointerCapture(event.pointerId)
  if (pointers.size !== 1) {
    gesture = undefined
    return
  }
  const site = sites.find(s => s.node.id === id)
  let anchor
  if (site && spatial.value) {
    updateCamera()
    anchor={x:0,y:0,height:Math.max(.1,-site.position.clone().applyMatrix4(camera.matrixWorldInverse).z)}
  } else if (site) {
    const h = flat.value ? 0 : Math.min(heights[site.node.kind], camera.position.y * .9)
    const hit = project(site.position.clone().setY(h))
    anchor = { x: hit.x - p.x, y: hit.y - p.y, height: h }
  }
  gesture = { start: p, anchor, id, pan, group: descendants(id) }
}
function move(event: PointerEvent) {
  const p = point(event), prev = pointers.get(event.pointerId)
  if (!prev) {
    if(event.buttons) return
    const id = pick(event, p) ?? ''
    if (hovered.value !== id) {
      hovered.value = id
      annotate()
    }
    return
  }
  pointers.set(event.pointerId, p)
  if (pointers.size === 2) {
    const other = [...pointers].find(([key]) => key !== event.pointerId)![1]
    const distance = (q: Point) => Math.max(1, Math.hypot(q.x - other.x, q.y - other.y))
    zoom(distance(p) / distance(prev), (p.x + other.x) / 2, (p.y + other.y) / 2)
    return
  }
  if (!gesture) return
  const { start, id, pan, group } = gesture
  if (!dragging.value && Math.hypot(p.x - start.x, p.y - start.y) < 4) return
  const base = dragging.value ? prev : start
  dragging.value = true
  updateCamera()
  const { anchor } = gesture
  const intersect = (q: Point) => anchor
    ? floor(q.x + anchor.x, q.y + anchor.y, anchor.height)
    : floor(q.x, q.y)
  const {right,up}=basis(yaw,pitch)
  const delta = spatial.value ? right.multiplyScalar(p.x-base.x).addScaledVector(up,base.y-p.y)
    .multiplyScalar((anchor?.height??focal()/scale)/focal()) : intersect(p).sub(intersect(base))
  if (id) {
    for (const key of group) offsets.set(key, (offsets.get(key) ?? new Vector3()).add(delta))
    for (const site of sites) if (group.has(site.node.id)) site.position.add(delta)
  } else if (pan || flat.value) {
    center.sub(delta)
  } else if(spatial.value) {
    const sensitivity=clamp(3.6/height,.005,.011)
    turnTo(yaw-(p.x-base.x)*sensitivity,pitch+(p.y-base.y)*sensitivity)
  } else {
    yaw -= (p.x - base.x) * .007
    pitch = clamp(pitch + (p.y - base.y) * .006, .48, 1.43)
  }
  invalidate(Boolean(id))
}
function leave() {
  if (!hovered.value) return
  hovered.value = ''
  annotate()
}
let lastPick = { id: '', time: 0 }
function up(event: PointerEvent) {
  if(!pointers.has(event.pointerId)) return
  if(event.type!=='pointerup') return cancelGesture()
  const id = gesture?.id
  if (id && !dragging.value) {
    emit('select', id)
    const time = performance.now()
    if (lastPick.id === id && time - lastPick.time < 360) focus(id)
    lastPick = { id, time }
  }
  pointers.delete(event.pointerId)
  gesture = undefined
  dragging.value = false
}
function wheel(event: WheelEvent) {
  const p = point(event)
  zoom(Math.exp(-clamp(event.deltaY, -150, 150) * .0025), p.x, p.y)
}
function mode() {
  cancelGesture()
  stopMove()
  stopFlight()
  trip.value=[]
  settle()
  if (!props.flat && !city) {
    try { city = createCity(canvas.value!) } catch { city = undefined }
  }
  flat.value = props.flat || !city
  emit('mode', flat.value ? '2d' : '3d')
  city?.space(spatial.value)
  camera.fov=spatial.value?55:32
  yaw=defaultView().yaw
  pitch=defaultView().pitch
  if(width>1) layout()
  dirty = true
  fit()
}
function lost() {
  settle()
  city?.dispose()
  city = undefined
  cancelGesture()
  stopFlight()
  trip.value=[]
  flat.value = true
  camera.fov=32
  yaw=initial.yaw
  pitch=initial.pitch
  layout()
  emit('mode', '2d')
  fit()
}
function resize() {
  const w=Math.max(1, root.value!.clientWidth), h=Math.max(1,root.value!.clientHeight)
  if(width===w && height===h) return
  cancelGesture()
  stopFlight()
  width=w
  height=h
  layout()
  fit()
}
onMounted(() => {
  mode()
  resize()
  scan()
  emit('performance', 'full')
  observer = new ResizeObserver(resize)
  observer.observe(root.value!)
  visible = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; visibility() })
  visible.observe(root.value!)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('blur',cancelGesture)
})
watch(() => [props.flat,props.universe], mode)
watch(() => props.revision, scan)
watch(() => props.lite, () => {stopInput();invalidate(true)})
watch(motion, enabled => {
  lastFrame = 0
  if (!enabled) {
    scanning.value = false
    settle()
    if (transition) applyPose(transition.target)
    stopMove()
  }
  invalidate()
})
watch(() => [props.nodes, props.edges, props.selected, props.path, props.alerts], () => {
  const ids = new Set(sites.map(s => s.node.id))
  const changed = props.nodes.length !== sites.length || props.nodes.some(n => !ids.has(n.id))
  const active = new Set(props.path)
  if (changed || sites.some(site => site.active !== active.has(site.node.id))) {
    const leavingPath = sites.every(s => s.active) && props.nodes.some(n => !active.has(n.id))
    hovered.value = ''
    cancelGesture()
    stopFlight()
    trip.value=[]
    stopMove()
    layout(changed)
    if (leavingPath) moveTo(framing(defaultView().yaw, defaultView().pitch), !!rebuild)
    else if (changed) fit()
  } else {
    // Picking a node must not restart an in-flight layout transition.
    for (const site of sites) {
      site.selected = site.node.id === props.selected
      site.alert=props.alerts?.has(site.node.id)
    }
    relink()
  }
})
onBeforeUnmount(() => {
  observer.disconnect()
  visible.disconnect()
  window.removeEventListener('blur',cancelGesture)
  cancelGesture()
  document.removeEventListener('visibilitychange', visibility)
  clearTimeout(timer)
  cancelAnimationFrame(frame)
  city?.dispose()
})
</script>

<template>
  <div ref="root" class="atlas-scene" :class="{ dragging, hit: hovered }"
       :tabindex="spatial?0:undefined" aria-label="工程空间" :data-space="spatial" :data-flight="flying"
       :data-world="coordinates" :data-render="metrics" @keydown="keyboard" @keyup="keyboard" @blur="cancelGesture"
       :data-mode="flat ? '2d' : '3d'" :data-camera="cameraState"
       :data-motion="motion ? 'on' : 'off'" :data-quality="lite ? 'lite' : 'full'"
       :data-scanning="scanning" :data-moving="moving" :data-rebuilding="rebuilding"
       @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up"
       @pointerleave="leave" @wheel.prevent="wheel">
    <canvas v-show="!flat" ref="canvas" aria-label="三维代码结构，拖动空白旋转，滚轮缩放"
            @webglcontextlost.prevent="lost"/>
    <svg class="guides" width="100%" height="100%" aria-hidden="true">
      <template v-if="flat">
        <defs>
          <marker v-for="kind in ['call','reference']" :id="'to-' + kind" :key="kind" markerWidth="6" markerHeight="6"
                  refX="3" refY="3" orient="auto"><path d="M0,0L6,3L0,6Z" :fill="kind === 'call' ? colors.call : colors.reference"/></marker>
        </defs>
        <path v-for="({link, d}, i) in paths" :key="i" :d="d" :stroke="linkColor(link)" fill="none"
              :stroke-width="link.edge.kind === 'contains' ? 1.5 : 2.5" :stroke-dasharray="link.edge.confidence === 'inferred' ? '6 4' : undefined"
              :marker-mid="link.edge.kind === 'contains' ? undefined : 'url(#to-' + link.edge.kind + ')'"/>
        <g v-for="dot in dots" :key="dot.site.node.id" class="dot" :data-node-id="dot.site.node.id"
           :transform="'translate(' + dot.x + ' ' + dot.y + ')'">
          <circle r="13" fill="#06213c" stroke-width="2" :stroke="dot.site.selected ? '#ffae52' : dot.site.active ? colors.call : '#74a4c3'"/>
          <text text-anchor="middle" y="4" fill="#cef7ff">{{ icons[dot.site.node.kind] }}</text>
        </g>
      </template>
      <line v-for="label in labels" :key="label.site.node.id" :x1="label.left + label.width/2" :y1="label.top + 23"
            :x2="label.x" :y2="label.y - (flat ? 13 : 2)" :stroke="label.site.selected ? '#ffc264' : '#79c9f7a3'" stroke-width="1"/>
      <g v-for="(note,i) in notes" :key="i" class="arc-note" :transform="'translate(' + note.x + ' ' + note.y + ')'">
        <rect :width="note.width" height="20" rx="5" fill="#05182ddd" :stroke="note.color" stroke-opacity=".32"/>
        <text :x="note.width / 2" y="14" text-anchor="middle" :fill="note.color">{{ note.text }}</text>
      </g>
    </svg>
    <button v-for="label in labels" :key="label.site.node.id" type="button"
            :data-node-id="label.site.node.id" :aria-pressed="label.site.selected"
            :aria-label="kinds[label.site.node.kind] + ' ' + label.site.node.name"
            :class="{ active: label.site.active, selected: label.site.selected, alert:label.site.active && label.site.alert }"
            :title="title(label.site)" @click="($event.detail === 0) && emit('select', label.site.node.id)"
            :style="{ transform: 'translate(' + label.left + 'px,' + label.top + 'px)', width: label.width + 'px' }">
      <b>{{ label.site.active && label.site.alert?'!':icons[label.site.node.kind] }}</b><span>{{ label.caption }}</span>
    </button>
  </div>
  <FlightDeck v-if="spatial" :flying="flying" :can-back="!!trip.length" :readout="readout"
              @flight="toggleFlight" @undo="undoView" @align="align" @hold="hold" @target="focus(props.selected)"
              @stop="stopInput" @escape="flying ? toggleFlight() : stopInput()"/>
</template>

<style scoped>
.atlas-scene {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  cursor: grab;
  outline-offset:-3px;
}
.atlas-scene[data-mode="2d"] {
  background: radial-gradient(#75b8db43 1px, transparent 1px) 0 0/19px 19px;
}
.atlas-scene canvas, .guides { position: absolute; inset: 0; width: 100%; height: 100% }
.guides { pointer-events: none }
.arc-note { font: 12px var(--mono) }
.dot { pointer-events: all; font: 700 13px monospace }
.atlas-scene button {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 5px;
  position: absolute;
  left: 0;
  top: 0;
  border-radius: 3px;
  box-sizing: border-box;
  border: 1px solid #76d3ff47;
  color: #c6e8ff;
  background: linear-gradient(110deg,#0d2a46ed,#061931db);
  padding: 3px 7px;
  min-height: 0;
  height: 24px;
  box-shadow: 0 2px 7px #010e2080;
  font: 550 12px/15px Consolas,'SFMono-Regular',monospace;
}
.atlas-scene button span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden }
.atlas-scene button b { font: 700 11px/15px monospace; color: #63c6ff; min-width: 13px; background: #55c6ff22; border-radius: 2px }
.atlas-scene button.active { background: linear-gradient(125deg,#0a435b,#061a32ed); border-color: #3adff8ab; color: #b0fbff }
.atlas-scene button.active b { color: #63f5ff; background: #1ee9ff22 }
.atlas-scene button.alert { border-color:#ff9887; color:#ffddd3; background:linear-gradient(125deg,#552532,#190e23ee) }
.atlas-scene button.alert b { background:#ef715744; color:#ffb49f }
.atlas-scene button.selected { background: linear-gradient(125deg,#51331e,#201e28); border-color: #ffb452; color: #ffdfa4; box-shadow: 0 0 16px #ff8e282f; font-weight: 700 }
.atlas-scene button.selected:before { content:''; position:absolute; inset:-4px; border-radius:6px; border:1px solid #ffc05e88; pointer-events:none }
.atlas-scene button.selected b { color: #ffc869; background: #ffab333b }
.atlas-scene button:hover, .atlas-scene button:focus-visible { outline: 1px solid #bcf4ff; outline-offset: 2px }
.hit, .dot, .atlas-scene button { cursor: pointer }
.atlas-scene.dragging, .atlas-scene.dragging :is(.dot,button) { cursor: grabbing }
@media (max-width: 620px) {
  .atlas-scene button { padding-inline: 4px; gap: 4px }
}
</style>
