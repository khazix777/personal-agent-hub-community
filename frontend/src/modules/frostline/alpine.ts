import * as THREE from 'three'
import { bakeColour, paint } from './pisteBatch.ts'

// Zenith, horizon, sunlight, stratified rock, frost, lit snow, mist.
const colours = [
  ['#286595', '#a5d6ee', '#ffe3b5', '#203850', '#8faec9', '#fff9ed', '#d1e6f1'],
  ['#163c6c', '#87b6de', '#d5f0ff', '#162d49', '#7a9fc5', '#f1fcff', '#b1d1e9'],
  ['#373568', '#e7928f', '#ffb458', '#292440', '#8c85ac', '#ffcfaa', '#eebea9'],
]

function skydome(palette: THREE.Color[], sun: THREE.Vector3, low: boolean) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: {
      zenith: { value: palette[0] }, horizon: { value: palette[1] },
      light: { value: palette[2] }, sun: { value: sun },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 zenith, horizon, light, sun;
      float hash(vec2 p) {
        vec2 q = fract(p * vec2(.1273, .3197));
        return fract(dot(q, vec2(q.y + 4., q.x - 3.)) * 17.87);
      }
      float vapour(vec2 uv) {
        vec2 p = floor(uv), f = fract(uv);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(p), hash(p+vec2(1,0)), f.x),
                   mix(hash(p+vec2(0,1)), hash(p+vec2(1)), f.x), f.y);
      }
      void main() {
        vec3 dir = normalize(direction);
        float d = distance(dir, sun);
        vec3 sky = mix(horizon, zenith, smoothstep(-.10, .32, dir.y));
        vec2 uv = vec2(dir.x * 6. + dir.z * 2., dir.y * 72. + dir.z * 7.);
        float streaks = vapour(uv)*.62 + vapour(uv*2.17)*.38;
        ${low ? '' : 'streaks += (vapour(uv*5.) - .5) * .23;'}
        sky = mix(sky, mix(light,vec3(1),.48), smoothstep(.52,.87,streaks)*.48);
        sky = mix(sky,light,.6*exp(-d*4.5)) + light*.42*exp(-d*18.);
        sky = mix(sky,vec3(1.),1.-smoothstep(.017,.019,d));
        gl_FragColor = vec4(sky, 1.);
        #include <colorspace_fragment>
      }
    `,
  })
  return new THREE.Mesh(new THREE.SphereGeometry(2230, 24, 16), material)
}

// Hand-shaped skylines. Each pair is azimuth in degrees and rise per 100 m.
// The central saddle leaves breathing room above the race line for the sun.
const ranges = [
  [-112,8,-79,19,-64,8,-47,18,-32,9,-26,13,-13,2,-4,5,3,2,6,5,14,-1,20,1,27,7,32,5,44,15,67,4,81,12,112,7],
  [-112,6,-85,16,-59,0,-42,10,-32,-1,-24,4,-19,6,-15,12,-12,4,-10,3,-7,-3,-5,-2,0,-7,8,-10,15,-6,23,-2,26,4,29,1,38,13,46,8,59,3,75,13,112,5],
  [-112,3,-64,14,-51,5,-41,10,-34,3,-25,-5,-18,-8,-5,-20,5,-25,17,-17,29,-13,35,-6,39,-8,46,3,52,4,58,11,66,2,112,10],
]

function crest(line: number[], x: number) {
  let i = 2
  while (i < line.length - 2 && x > line[i]) i += 2
  return THREE.MathUtils.lerp(line[i-1], line[i+1], (x-line[i-2])/(line[i]-line[i-2])) * .01
}

/** Camera-relative scenery, all distances beyond the playable mountain. */
export function createAlpine(course: number, low: boolean): THREE.Group {
  const palette = (colours[course] ?? colours[0]).map(hex => new THREE.Color(hex))
  const [, , light, rock, frost, snow, fog] = palette
  const sun = new THREE.Vector3(.28, [.061, .085, .042][course], -1).normalize()
  const group = new THREE.Group()
  const dome = skydome(palette, sun, low)
  dome.renderOrder = 101
  group.add(dome)

  const normal = new THREE.Vector3(), edge = new THREE.Vector3(), tint = new THREE.Color()
  const base = new THREE.Color()
  const columns = low ? 168 : 320
  const layers = low ? [4, 6, 7] : [8, 11, 14]
  const positions = new Float32Array(layers.reduce((a,b) => a+b) * columns * 18)
  const shades = new Float32Array(positions.length)
  let index = 0
  ranges.forEach((_, n) => {
    const band = low ? 2-n : n
    const profile = ranges[band]
    const radius = [1630, 1000, 575][band]
    const baseHaze = [.52, .21, .06][band]
    const rows = layers[band]
    const phase = 1.87 * band + course * 5.2
    const point = (i: number, j: number) => {
      const v = j / rows
      // Bias detail toward the forward view where most racing happens.
      const u = (i + .27 * Math.sin(i*4.07 + j*7.9)) / columns - .5
      const angle = u * (2.85 + 3.8*u*u)
      const a = angle + .11 * v * Math.sin(angle*6 + phase) + .067*v
      const x = angle * 180 / Math.PI + course * 2.8 * Math.sin(angle * 5 - .8)
      const waviness = Math.sin(93*angle + phase)*.005 + Math.sin(183*angle - phase)*.003
        + Math.cos(477*angle + phase)*.003 + Math.sin(34*angle + phase)*.009
      const ridge = crest(profile, x) + waviness
      const flutes = Math.sin(angle*32 + phase + v*4) * .021
        + Math.sin(angle*65 + v*3.3)*.008 + Math.sin(angle*163 + phase - v*9)*.004
        + Math.sin(angle*368 + j*1.6)*.002
      const r = radius * (1 - .435*v + flutes + .025*Math.sin(7*angle + phase))
      const drop = j === rows ? 1.52 : .53*v**1.3 + Math.sin(i*14.12 + j*5)*.004
      const position = new THREE.Vector3(r*Math.sin(a), r*(ridge*(1-v)-drop), -r*Math.cos(a))
      const bank = .018 * Math.sin(15*a + phase) + .009 * Math.sin(47*a)
      const mist = THREE.MathUtils.smoothstep(bank - position.y / r, .06, .35)
      return { position, haze: THREE.MathUtils.lerp(baseHaze, 1, mist) }
    }
    type Peak = ReturnType<typeof point>
    const vertex = ({ position, haze }: Peak) => {
      position.toArray(positions, index)
      tint.copy(base).lerp(fog, haze).toArray(shades, index)
      index += 3
    }
    // Bake light into each facet. Steep couloirs expose rock, ledges hold snow.
    const face = (p: Peak, q: Peak, r: Peak) => {
      const a = p.position, b = q.position, c = r.position
      normal.subVectors(b,a).cross(edge.subVectors(c,a)).normalize()
      const height = (a.y+b.y+c.y)/(radius*3)
      const side = (a.x+b.x+c.x)/(radius*3)
      const strata = Math.sin(height*185 + side*22 + phase)
      const cover = THREE.MathUtils.smoothstep(normal.y + height*.87 + strata*.10 - .097*band, .21, .59)
      const lit = THREE.MathUtils.clamp(.33 + normal.x*.62 + normal.y*.39, 0, 1)
      base.copy(rock).multiplyScalar(.7 + lit*1.4 + .18*strata)
        .lerp(frost, cover).lerp(snow, cover * lit**2)
      const glow = Math.exp(-5 * Math.hypot(side - sun.x, height - sun.y))
      base.lerp(light, glow*.76)
      vertex(p)
      vertex(q)
      vertex(r)
    }
    let last = Array.from({ length: rows+1 }, (_, j) => point(0,j))
    for (let i=1; i<=columns; i++) {
      const next = Array.from({ length: rows+1 }, (_, j) => point(i,j))
      for (let j=0; j<rows; j++) {
        face(last[j], last[j+1], next[j])
        face(next[j], last[j+1], next[j+1])
      }
      last = next
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions,3))
  geometry.setAttribute('color', new THREE.BufferAttribute(shades,3))
  const mountains = new THREE.Mesh(low ? bakeColour(geometry) : geometry, low ? paint(false) : new THREE.MeshBasicMaterial({
    vertexColors: true, fog: false, toneMapped: false, side: THREE.DoubleSide,
  }))
  mountains.renderOrder = 100
  group.add(mountains)
  return group
}
