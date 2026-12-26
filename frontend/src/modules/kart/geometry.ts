import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute,
  Matrix3, Matrix4, Mesh, SphereGeometry, Vector3, type Material
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Point = [number, number, number]
const cube = new BoxGeometry()
const pill = new RoundedBoxGeometry(1, 1, 1, 1, .22)
const sphere = new SphereGeometry(.5, 14, 10)
const pebble = new SphereGeometry(.5, 7, 5)
const compactBall = new SphereGeometry(.5,5,3)
const lowPipe = new CylinderGeometry(.5,.5,1,8)
const pipe = new CylinderGeometry(.5, .5, 1, 16)
const taper = new CylinderGeometry(.22, .5, 1, 10)

// Bake transforms and paint into a single indexed buffer per cullable section.
// No per-window, per-wheel or per-tree draw calls.
export class Batch {
  constructor(coarse = false) {
    if (coarse) {
      this.rock = this.part.bind(this, compactBall)
      this.round = this.box
      this.oval = this.rock
      this.tube = this.part.bind(this, lowPipe)
    }
  }

  private positions: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private indices: number[] = []
  private origin = new Matrix4()
  private model = new Matrix4()
  private normal = new Matrix3()
  private point = new Vector3()
  private color = new Color()
  private rotation = new Euler(0, 0, 0, 'YXZ')

  at(x: number, z: number, yaw = 0) {
    this.origin.makeRotationY(-yaw).setPosition(x, 0, z)
    return this
  }

  private part(shape: BufferGeometry, paint: number, x: number, y: number, z: number,
               w: number, h: number, d: number, roll = 0, pitch = 0, turn = 0) {
    const { position, normal } = shape.attributes
    const base = this.positions.length / 3
    const model = this.model.makeRotationFromEuler(this.rotation.set(pitch, turn, roll))
      .scale(this.point.set(w, h, d)).setPosition(x, y, z).premultiply(this.origin)
    const transform = this.normal.getNormalMatrix(model)
    const c = this.color.setHex(paint)
    for (let i = 0; i < position.count; i++) {
      const v = this.point.fromBufferAttribute(position, i).applyMatrix4(model)
      this.positions.push(v.x, v.y, v.z)
      v.fromBufferAttribute(normal, i).applyNormalMatrix(transform)
      this.normals.push(v.x, v.y, v.z)
      this.colors.push(c.r, c.g, c.b)
    }
    const index = shape.index
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      this.indices.push(base + (index ? index.getX(i) : i))
    }
  }

  box = this.part.bind(this, cube)
  round = this.part.bind(this, pill)
  oval = this.part.bind(this, sphere)
  rock = this.part.bind(this, pebble)
  tube = this.part.bind(this, pipe)
  taper = this.part.bind(this, taper)

  quad(a: Point, b: Point, c: Point, d: Point, paint: number) {
    const first = this.positions.length / 3
    const n = new Vector3(...b).sub(new Vector3(...a))
      .cross(new Vector3(...c).sub(new Vector3(...a))).normalize()
    n.transformDirection(this.origin)
    // Both sides of the road use the same upward shading, regardless of winding.
    const reverse = n.y < -.9
    if (reverse) n.negate()
    const rgb = this.color.setHex(paint)
    for (const p of [a,b,c,d]) {
      const v = this.point.fromArray(p).applyMatrix4(this.origin)
      this.positions.push(v.x,v.y,v.z)
      this.normals.push(n.x, n.y, n.z)
      this.colors.push(rgb.r, rgb.g, rgb.b)
    }
    if (reverse) this.indices.push(first, first+3, first+2, first, first+2, first+1)
    else this.indices.push(first, first+1, first+2, first, first+2, first+3)
  }

  mesh(material: Material) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    return new Mesh(geometry, material)
  }
}
