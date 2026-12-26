import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Material
} from 'three'
import type { Car } from './physics'
import { Batch } from './geometry'

export const paint = [0xff5426, 0x25b6ff, 0xffc124, 0x9158fc, 0x12c8a4]
const navy = 0x193151, rubber = 0x171d30, white = 0xfffdf1, blue = 0x6deeff, steel = 0x7891ab
const halfPi = Math.PI / 2

// A helmeted pit robot with a glass face, radio fins and a tail beacon.
function pilot(b: Batch, color: number) {
  b.round(navy, 0, .89, .33, .94, .86, .62, 0, -.13)
  b.oval(color, 0, 1.01, .03, .73, .84, .6)
  b.tube(white, 0, 1.24, .02, .62, .13, .58)
  b.tube(navy, 0, 1.02, -.49, .53, .08, .54, 0, -.99)
  b.oval(white, 0, 1.71, .05, 1.12, 1, 1.03)
  b.oval(color, 0, 1.73, .05, .43, 1.016, 1.086)
  b.oval(navy, 0, 1.69, -.203, 1.06, .765, .793)
  b.oval(0x122034, 0, 1.695, -.225, 1.034, .736, .78)
  b.oval(0x294263, 0, 1.846, -.215, .936, .449, .719)
  b.oval(0xaaddff, -.24, 1.94, -.444, .215, .053, .053, .36, 0, -.59)
  b.round(navy, 0, 1.64, .544, .59, .22, .099)
  b.round(blue, 0, 1.64, .597, .355, .053, .015)
  for (const s of [-1,1]) {
    b.oval(blue, s*.181, 1.69, -.589, .088, .202, .042, 0, 0, -.3*s)
    b.oval(white, s*.175, 1.738, -.608, .059, .074, .027)
    b.round(color, .354*s, 2.083, .071, .245, .39, .205, -.44*s, .19)
    b.round(white, .397*s, 2.168, .071, .247, .083, .212, -.44*s, .19)
    b.tube(navy, .516*s, 1.684, .059, .413, .127, .413, halfPi)
    b.tube(color, .592*s, 1.684, .059, .343, .053, .343, halfPi)
    b.tube(white, .624*s, 1.684, .059, .19, .019, .19, halfPi)
    b.tube(navy, .335*s, 1.019, -.204, .23, .547, .23, 0, -1.29)
    b.oval(white, .276*s, 1.026, -.464, .265, .244, .265)
  }
}

function kart(b: Batch, color: number, detailed: boolean) {
  b.round(rubber, 0, .317, 0, 1.49, .329, 2.383)
  b.round(color, 0, .545, .187, 1.292, .55, 1.93)
  b.round(navy, 0, .726, .059, 1.084, .342, 1.205)
  b.round(color, 0, .63, -.813, 1.249, .574, 1.224, 0, -.23)
  b.round(white, 0, .676, -.837, .337, .528, 1.234, 0, -.23)
  b.round(navy, 0, .316, -1.314, 1.844, .3, .481)
  b.round(color, 0, .445, -1.313, 1.842, .153, .493)
  b.round(white, 0, .267, -1.552, .827, .094, .037)
  b.round(white, 0, .516, 1.149, 1.284, .405, .278)
  b.round(navy, 0, .566, 1.265, 1.068, .34, .154)
  b.round(color, 0, 1.104, 1.053, 1.835, .155, .386, 0, -.144)
  b.round(white, 0, 1.106, 1.071, .343, .16, .39, 0, -.144)

  for (const s of [-1,1]) {
    b.round(navy, s*.374, .661, -1.309, .391, .244, .222, -.139*s, -.248)
    b.round(0xc4feff, s*.38, .655, -1.345, .29, .17, .204, -.139*s, -.248)
    b.round(color, s*.839, .446, .028, .368, .365, .903)
    b.round(white, s*.878, .567, .028, .34, .188, .892)
    b.round(navy, s*.551, .86, .986, .14, .495, .199, 0, .15)
    b.round(navy, s*.906, 1.112, 1.047, .116, .355, .528, 0, -.17)
    b.round(color, s*.921, 1.129, 1.047, .126, .22, .516, 0, -.17)
    b.round(0xff3a42, s*.461, .684, 1.316, .301, .151, .093)
    b.tube(steel, s*.324, .425, 1.31, .32, .38, .32, 0, halfPi)
    b.tube(navy, s*.324, .425, 1.506, .24, .04, .24, 0, halfPi)
    for (const front of [false,true]) {
      const z = front ? -.82 : .823
      const size = front ? .704 : .793
      b.tube(rubber, s*.815, size/2, z, size, .435, size, halfPi)
      b.tube(navy, s*1.025, size/2, z, size*.866, .085, size*.866, halfPi)
      b.tube(white, s*1.062, size/2, z, size*.65, .029, size*.65, halfPi)
      b.tube(steel, s*1.085, size/2, z, size*.529, .031, size*.529, halfPi)
      b.tube(color, s*1.107, size/2, z, size*.323, .027, size*.323, halfPi)
      if (detailed) {
        b.tube(navy, s*1.119, size/2, z, .109, .03, .109, halfPi)
        for (const offset of [-.095,.061]) {
          b.tube(0x283048, s*(.815+offset), size/2, z, size+.004, .054, size+.004, halfPi)
        }
      }
    }
  }
}

function shadow() {
  const layer = document.createElement('canvas')
  layer.width = layer.height = 64
  const ctx = layer.getContext('2d')!
  const edge = ctx.createRadialGradient(32,32,0,32,32,32)
  edge.addColorStop(0,'rgba(9,18,46,.91)')
  edge.addColorStop(.65,'rgba(9,18,46,.87)')
  edge.addColorStop(1,'rgba(9,18,46,0)')
  ctx.fillStyle = edge
  ctx.fillRect(0,0,64,64)
  ctx.fillStyle = 'rgba(8,16,41,.40)'
  ctx.beginPath()
  ctx.ellipse(33,32,19,22,0,0,Math.PI*2)
  ctx.fill()
  const mesh = new Mesh(new PlaneGeometry(4.31,4.85),new MeshBasicMaterial({
    map: new CanvasTexture(layer), transparent:true, depthWrite:false
  }))
  mesh.rotation.x = -halfPi
  mesh.position.set(.04,.045,.04)
  return mesh
}

export function vehicle(index: number, material: Material, economy: boolean) {
  const group = new Group()
  const coarse = economy && index > 0
  const body = new Batch(coarse), driver = new Batch(coarse), plume = new Batch(coarse)
  const color = paint[index % paint.length]
  kart(body, color, index === 0)
  pilot(driver, color)
  for (const s of [-1,1]) {
    plume.taper(0x03c9ff, s*.324, .425, .59, .376, 1.212, .38, 0, halfPi)
    plume.taper(0xfff2ac, s*.324, .425, .44, .42, .927, .42, 0, halfPi)
    plume.oval(0xe0faff, s*.324, .425, 1.34, .17, .165, .667)
  }
  const jets = plume.mesh(new MeshBasicMaterial({vertexColors:true}))
  jets.position.z = 1.483
  const rider = driver.mesh(material)
  group.add(shadow(), body.mesh(material), rider, jets)
  return {
    group,
    update(car: Car, t: number) {
      group.position.set(car.x,0,car.z)
      group.rotation.y = -car.yaw
      rider.rotation.z = car.slip*.16
      rider.position.y = Math.sin(t * (5 + car.speed*.51))*.015
      jets.visible = car.boost > 0 || car.mini > 0
      jets.scale.z = (car.boost > 0 ? 1.18 : .78) * (1+.16*Math.sin(t*47))
    }
  }
}
