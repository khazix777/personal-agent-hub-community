import {
  Box3, BufferGeometry, Color, DirectionalLight, DoubleSide, Float32BufferAttribute, Fog, Frustum, Group, Matrix4,
  HemisphereLight, Mesh, RawShaderMaterial, type PerspectiveCamera, type Scene, type Texture
} from 'three'
import { circle, crowns, horizon, pigment, shale } from './landscapeArt'

type Point = [number, number, number]
function polar(angle: number, distance: number, height: number, across = 0): Point {
  return [
    distance * Math.sin(angle) + across * Math.cos(angle),
    height,
    -distance * Math.cos(angle) + across * Math.sin(angle)
  ]
}

// Batch by surface, never by island. The third UV component holds a phase
// or a shade, independent of the artwork's UV.
class Layer {
  positions: number[] = []
  ink: number[] = []
  quad(a: Point, b: Point, c: Point, d: Point, z = 0, left = 0, right = 1) {
    this.positions.push(...a, ...b, ...c, ...a, ...c, ...d)
    this.ink.push(left,0,z, right,0,z, right,1,z, left,0,z, right,1,z, left,1,z)
  }
  geometry() {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('ink', new Float32BufferAttribute(this.ink, 3))
    return geo
  }
}

function headlands() {
  const r = pigment(8821)
  const cliffs = new Layer(), trees = new Layer(), falls = new Layer()
  const layers = [cliffs, trees, falls]
  const bounds: Box3[] = []
  const offsets: number[][] = []
  // Keep a channel clear on each compass heading for the bridges.
  for (let k = 0; k < 4; k++) {
    for (const offset of [-.59, -.34, .32, .59, .79]) {
      offsets.push(layers.map(l => l.positions.length / 3))
      const angle = k * circle / 4 + offset
      const distance = (Math.abs(offset) < .45 ? 84 : 61) + r() * 7
      const h = (Math.abs(offset) < .45 ? 8 : 17) + r() * 11
      const width = 18 + r() * 7
      const p = (x: number, y: number, depth: number) => polar(angle, distance + depth, y, x)
      for (let j = 0; j < 13; j++) {
        const x = width * (j / 13 - .5)
        const y = h - Math.abs(x) * (.32 + .55 * r()) + r() * 3
        const d = r() * 6 + .5 * Math.abs(x)
        const w = 1.7 + r() * 2
        const shade = r() * .4 + d * .056
        const ledge = p(x - w, y, d)
        const point = p(x + .3, y + .4, d - 1)
        const corner = p(x + w, y - .4, d + .7)
        const bottom = p(x + 1, -22, d + 1)
        cliffs.quad(ledge, point, bottom, p(x - w - 3, -22, d + 3), shade)
        cliffs.quad(point, corner, p(x + w + 3, -22, d + 4), bottom, shade + .41)
        cliffs.quad(ledge, point, p(x, y - 1 - 4 * r(), d - 1.1), p(x - w, y - r() * 4, d - .1), 2)
        for (let t = 0; t < 6; t++) {
          const u = x + r() * 3 - 1.5, v = y - (t > 2 ? 4 + r() * 17 : .35 + t * 1.5)
          const size = t > 2 ? 1 + r() : 1.65 + r() * 2
          const z = d - 2.2 - t * .38
          const tile = Math.floor(r() * 4) / 4
          trees.quad(p(u-size,v+(t ? 1.16 : 1.95)*size,z), p(u+size,v+(t ? 1.16 : 1.95)*size,z), p(u+size,v,z), p(u-size,v,z), r(), tile, tile+.25)
        }
      }
      if (offset === .79 || (k % 2 ? offset === .32 : offset === -.59)) continue
      // Silk-like streams flare towards the base and split at the edges.
      const w = 2.3 + r() * 2.5
      const x = (r() - .5) * 3
      for (let i = 0; i < 10; i++) {
        const y = h - 2.4 - .38 * r()
        const u = i ? x + (r() - .5) * w * 2 : x
        const s = i ? .04 + r() * .45 : .5 * w
        const d = -3.5 - i * .15
        if (!i) falls.quad(p(u-s*.9,y-.1,d+4), p(u+s*.9,y-.1,d+4), p(u+s,y,d), p(u-s,y,d), r())
        falls.quad(p(u-s,y,d), p(u+s,y,d), p(u+s*1.25,-16,d-1.8), p(u-s*1.25,-16,d-1.8), r())
        const foam = d - 1.92 - .05*i
        const spread = .75 + r() * 3.4
        falls.quad(p(u-spread*1.4, -15.95+i*.009,foam), p(u+spread*1.4, -15.95+i*.009,foam), p(u+spread*1.4, -15.95+i*.009,foam-spread*1.7),p(u-spread*1.4, -15.95+i*.009,foam-spread*1.7), 4+i*.01)
        falls.quad(p(u-spread,-16+spread,foam),p(u+spread,-16+spread,foam), p(u+spread,-16,foam),p(u-spread,-16,foam), 2+r())
      }
    }
  }
  offsets.push(layers.map(l => l.positions.length / 3))
  for (let k = 0; k < offsets.length - 1; k++) {
    const box = new Box3()
    layers.forEach((layer, i) => {
      const start = offsets[k][i] * 3, end = offsets[k + 1][i] * 3
      if (start !== end) box.union(new Box3().setFromArray(layer.positions.slice(start, end)))
    })
    bounds.push(box.expandByScalar(.16)) // includes animated canopy sway
  }
  return { cliffs, trees, falls, bounds, offsets }
}

// These layers already write display RGB in both the offscreen bake and
// the live view. Explicit shader inputs let Three reuse the same program
// when a turn switches render targets, without five first-bank links.
const common = `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  varying vec3 brush;
  varying vec3 pos;
  uniform float time;
  uniform vec2 season;
`
// The matte, gradients and vertex palette are authored in display sRGB.
// Apply the same color grade to every background layer before presentation.
export const grade = `
  vec3 dusk = mat3(0.62,0.40,0.17, 0.88,0.39,0.14, -0.35,0.05,0.43) * color;
  dusk += vec3(0.05,0.04,0.10);
  vec3 dawn = mat3(.47,.21,.09, .17,.38,.35, .10,.20,.56) * color;
  dawn += vec3(0.13,0.04,0.08);
  gl_FragColor = vec4(color + (dusk-color)*season.x + (dawn-color)*season.y, 1.);
`
export function createLandscape(scene: Scene) {
  const land = new Group()
  const sky = new HemisphereLight(0xd8f6ff, 0xf4d9bc, 1.8)
  const sun = new DirectionalLight(0xffe4ad, 2.45)
  sun.position.set(7, 11, -4)
  const fog = new Fog(0xc0e8e4, 19, 113)
  scene.fog = fog
  scene.add(sky, sun, land)
  const time = { value: 0 }, season = { value: [0, 0] }
  function paint(label: string, layer: Layer, fragment: string, vertex = '', texture?: Texture) {
    const material = new RawShaderMaterial({
      side: DoubleSide,
      uniforms: { time, season, paper: { value: texture } },
      vertexShader: common + `
        attribute vec3 position, ink;
        uniform mat4 projectionMatrix, modelViewMatrix;
        void main() {
          brush = ink;
          pos = position;
          ${vertex}
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
        }`,
      fragmentShader: common + `
        uniform vec3 cameraPosition;
        uniform sampler2D paper;
        void main() {
          ${fragment}
          ${grade}
        }`
    })
    const mesh = new Mesh(layer.geometry(), material)
    mesh.name = 'Tidebound · ' + label
    mesh.frustumCulled = false
    mesh.renderOrder = label === '日轮' ? 12 : label === '潮池' ? 11 : 10
    land.add(mesh)
    return mesh
  }
  const dome = new Layer()
  function arc(u: number, row: number) {
    return polar((u - .125) * circle, 179, (512 - row) * circle * 179 / 4096 + 3)
  }
  for (let i = 0; i < 128; i++) {
    const a = i / 128, b = (i + 1) / 128
    dome.quad(arc(a,0), arc(b,0), arc(b,768), arc(a,768), 0, a, b)
  }
  paint('日轮', dome, 'vec3 color = texture2D(paper, brush.xy).rgb;', '', horizon())
  const sea = new Layer()
  sea.quad([-185,-16,-185], [185,-16,-185], [185,-16,185], [-185,-16,185])
  paint('潮池', sea, `
    vec2 p = pos.xz + cameraPosition.xz;
    float d = length(pos.xz);
    vec3 color = mix(vec3(.04,.47,.54), vec3(.22,.80,.80), smoothstep(21.,74.,d));
    color = mix(color, vec3(.52,.82,.83), smoothstep(54.,194.,d));
    float swell = sin(p.y*1.4 + p.x*.45 + time + sin(p.x*.6-time*.6)*1.7);
    float chop = sin(p.y*4.3 + p.x*.63 + time*1.9 + sin(p.x*1.4+p.y*.41));
    float sparkle = smoothstep(1.42,2.,swell+chop);
    float light = 1.-smoothstep(.0, .53, abs(pos.x/d-.14));
    color += (.047*swell + sparkle*(.1+light*.52)) * (1.-smoothstep(35.,85.,d));
  `)
  const { cliffs, trees, falls, bounds, offsets } = headlands()
  const rockMesh = paint('海崖', cliffs, `
    float moss = step(1.7,brush.z);
    vec3 rock = mix(vec3(.085,.19,.24),vec3(.53,.56,.47),min(1.,brush.z));
    vec3 stain = texture2D(paper,vec2(brush.x,brush.y*(.83+.14*brush.z))).rgb;
    rock *= stain * 1.23;
    rock += max(0.,stain.g-stain.r)*vec3(.04,.29,.0);
    vec3 color = mix(rock,rock * vec3(.76,1.04,.57),moss);
    float mist = .092 + .3*smoothstep(60.,90.,length(pos.xz)) + .43*smoothstep(.45,1.,brush.y);
    color = mix(color,vec3(.67,.86,.82),mist);
  `, '', shale())
  const canopyMesh = paint('林冠', trees, `
    vec4 leaf = texture2D(paper,brush.xy);
    if (leaf.a < .45) discard;
    vec3 color = leaf.rgb * (.66+brush.z*.51);
    color = mix(color,vec3(.76,.90,.81),.15+.25*smoothstep(59.,90.,length(pos.xz)));
  `, 'pos.x += .15*(1.-ink.y)*sin(time*1.4+pos.z);', crowns())
  const streamMesh = paint('白瀑', falls, `
    float uv = brush.x*9.+brush.z*18.;
    float pulse = sin(uv + sin(brush.y*14.-time*4.)) + sin(uv*2.4+brush.y*6.-time*3.);
    if (brush.z > 3.) {
      vec2 v = vec2(2.*brush.x - 1.,brush.y);
      if (dot(v,v) > .72+.09*pulse) discard;
    } else if (brush.z > 1.) {
      vec2 v = vec2(2.*brush.x - 1.,1. - brush.y);
      if (dot(v,v) > .66 + .07*pulse) discard;
    }
    vec3 color = mix(vec3(.48,.82,.85), vec3(.95,1.,1.), .55+.17*pulse);
    color += .09*smoothstep(.74,1.,brush.y);
    if (brush.z > 3.) color = mix(color,vec3(.25,.77,.81),brush.y*.78);
  `)
  // Islands are authored in azimuth order. Duplicate indices, never vertex
  // buffers, so a single draw can wrap past north. Omit only the longest
  // contiguous run of fully off-screen bounds, including during camera banks.
  const terrain = [rockMesh, canopyMesh, streamMesh]
  for (const mesh of terrain) {
    const n = mesh.geometry.attributes.position.count
    mesh.geometry.setIndex(Array.from({length:2*n}, (_,i)=>i%n))
  }
  const clip = new Matrix4(), translation = new Matrix4(), view = new Frustum()
  const count = bounds.length
  const visible = new Uint8Array(count)
  function cull(camera:PerspectiveCamera) {
    translation.makeTranslation(land.position.x,0,land.position.z)
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(translation)
    view.setFromProjectionMatrix(clip)
    for(let i=0;i<count;i++) visible[i]=Number(view.intersectsBox(bounds[i]))
    let gap=0, largest=0, first=0
    for(let i=0;i<count*2;i++) {
      gap=visible[i%count]?0:Math.min(count,gap+1)
      if(gap>largest) { largest=gap; first=(i+1)%count }
    }
    const last=first+count-largest
    for(let i=0;i<terrain.length;i++) {
      const start=offsets[first][i]
      const end=last<=count?offsets[last][i]:offsets[count][i]+offsets[last-count][i]
      terrain[i].geometry.setDrawRange(start,end-start)
    }
  }
  const birds = new Layer(), leaves = new Layer()
  const r = pigment(623)
  for (let i = 0; i < 24; i++) {
    const x = r() * 28, y = 6 + r() * 5 + (i % 3) * 2, z = -46 - 7 * r()
    for (const dir of [-1, 1]) {
      birds.quad([x,y,z],[x+.42*dir,y+.17,z],[x+.81*dir,y+.02,z],[x+.23*dir,y+.016,z], i)
    }
  }
  const flock = paint('海燕', birds, 'vec3 color = vec3(.18,.33,.4);', `
    pos.y += .21 * sin(6.*time+ink.z) * (ink.x + ink.y);
    float a = floor(ink.z/6.)*1.57 + time*.0565;
    pos.xz = mat2(cos(a),-sin(a),sin(a),cos(a))*pos.xz;
  `)
  for (let i = 0; i < 180; i++) {
    const p = polar(r()*circle, 3+r()*22, r()*9-2)
    leaves.quad(p,p,p,p,r())
  }
  const wind = paint('风叶', leaves, `
    if (abs(brush.x-.5) + abs(brush.y-.5) > .58) discard;
    vec3 color = mix(vec3(.73,.84,.37), vec3(1.,.74,.21),brush.z);
  `, `
    pos.x += 1.6*sin(time*.78+ink.z*51.);
    pos.y = mod(pos.y - time*(.7+ink.z),9.)-2.;
    float u = ink.x-.5, v = ink.y-.5;
    float a = time*2.3+ink.z*36.;
    pos += .11*vec3(u*cos(a),.6*v+u*sin(a),u*sin(a*2.));
  `)
  const mists = [0xc0e8e4,0xffc797,0xb7bfe6].map(v => new Color(v))
  const beams = [0xffe4ad,0xffb568,0xffd5dc].map(v => new Color(v))
  const blues = [0xd8f6ff,0xffe6de,0xbfc9ff].map(v => new Color(v))
  return {
    land, sun, sky, fog, season, cull,
    update(camera: PerspectiveCamera, t: number, zone: number, quality: number) {
      land.position.set(camera.position.x, 0, camera.position.z)
      const a = Math.floor(zone) % 3, b = (a + 1) % 3, w = zone % 1
      season.value[0] = a === 1 ? 1 - w : b === 1 ? w : 0
      season.value[1] = a === 2 ? 1 - w : b === 2 ? w : 0
      fog.color.copy(mists[a]).lerp(mists[b], w)
      sun.color.copy(beams[a]).lerp(beams[b], w)
      sky.color.copy(blues[a]).lerp(blues[b], w)
      time.value = t
      wind.visible = quality > 0
      flock.visible = quality > 0
    }
  }
}
