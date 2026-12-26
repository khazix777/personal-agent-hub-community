import {
  BackSide, CanvasTexture, Color, DoubleSide, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, SphereGeometry, SRGBColorSpace, type Material, type Scene
} from 'three'
import { Batch, type Point } from './geometry'
import type { Point as PathPoint, Track } from './track'

const white = 0xfff9e8, red = 0xff4f36, navy = 0x173755, sky = 0x34c7ed, yellow = 0xffbd28
const tile = [0xffedcc, 0xffb258, 0xfffff8, 0xff937c, 0x8de5de]

function offset(p: PathPoint, side: number, y: number): Point {
  return [p.x + Math.cos(p.yaw) * side, y, p.z + Math.sin(p.yaw) * side]
}

function road(b: Batch, track: Track, index: number) {
  const { points, halfWidth: w } = track
  const p = points[index], q = points[(index+1) % points.length]
  const strip = (from: number, to: number, near: number, far: number, color: number) =>
    b.quad(offset(p,from,near), offset(p,to,far), offset(q,to,far), offset(q,from,near), color)
  const training = track.mode === 'practice'
  strip(-w,w,0,0, training ? 0x727c95 : 0x596682)
  const curb = index % 4 < 2 ? white : red
  const rail = index % 8 < 4 ? sky : 0x197dc5
  for (const s of [-1,1]) {
    // Alternating kerbs, runoff, barrier and a recessed ledge on the harbour side.
    strip(s*(w-2.1),s*(w-1.93),.009,.009,white)
    strip(s*(w-1.93),s*(w-1.4),.011,.011,0x26899b)
    strip(s*(w-1.4),s*w,.012,.033,curb)
    strip(s*w,s*w,0,.32,navy)
    strip(s*w,s*w,.32,.8,rail)
    strip(s*w,s*w,.8,.94,white)
    strip(s*w,s*(w+.62),.94,.94,navy)
    strip(s*(w+.62),s*(w+.62),.94,-2,0x385470)
    strip(s*(w+.62),s*(w+(s===1?19:3)),.02,.02,s===1?0x91ca69:0xe9d2ad)
    if (index % 5 < 2) strip(s*w*.33,s*w*.33+.14,.008,.008,0xc6dbe1)
    if (training && index % 6 < 3) strip(s*w*.65,s*w*.65+.16,.008,.008,yellow)
  }
}

function gate(scene: Scene, material: Material, w: number) {
  const b = new Batch()
  const span = w*1.76
  for (const s of [-1,1]) {
    b.box(navy, s*(w+.74),3.75,0,1.34,7.5,1.62)
    b.box(sky, s*(w+.74),3.6,-.04,1.44,5.05,1.86)
    b.box(white, s*(w+.74),4.46,0,1.49,.48,1.95)
    b.box(navy, s*(w-.9),6.55,0,6.04,.82,1.39,s*.68)
    b.box(yellow,s*(w-.9),6.65,.05,6.04,.42,1.51,s*.68)
    b.box(red, s*(w-1),8.71,0,4.5,1.25,1.65)
    b.box(white,s*(w-1),8.71,.04,.41,1.25,1.68,.38)
  }
  b.box(navy,0,7.61,0,2*w+3.1,1.76,1.65)
  b.box(sky,0,7.7,0,span+1.3,2.77,1.865)
  b.box(navy,0,7.71,0,span,2.23,1.927)
  if (w<20) {
    for (const [x,z] of [[0,11],[-3.6,3],[3.6,3],[-7.2,8],[7.2,8]]) {
      b.box(white,x,.015,z-1.65,2.75,.018,.115)
      for (const s of [-1,1]) b.box(white,x+s*1.32,.015,z-1.2,.115,.018,.89)
    }
  }
  const cell = (2*w-2)/Math.round(2*w-2)
  for (let j=0;j<Math.round(2*w-2);j++) {
    for(let i=0;i<2;i++) b.box((i+j)%2 ? white : navy, 1-w+(j+.5)*cell,.014,i-.5,cell,.022,1)
  }
  scene.add(b.mesh(material))

  const banner = document.createElement('canvas')
  banner.width = 1024
  banner.height = 128
  const ctx = banner.getContext('2d')!
  ctx.fillStyle = '#153255'
  ctx.fillRect(0,0,1024,128)
  ctx.fillStyle = '#fffef4'
  ctx.font = 'italic 900 88px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('WINDLINE',512,99)
  for (let i=0;i<4;i++) for (let j=0;j<4;j++) if ((i+j)%2===0) {
    ctx.fillRect(i*32,j*32,32,32)
    ctx.fillRect(896+i*32,j*32,32,32)
  }
  const map = new CanvasTexture(banner)
  map.colorSpace = SRGBColorSpace
  const sign = new Mesh(new PlaneGeometry(Math.min(span,17),2.13), new MeshBasicMaterial({map}))
  sign.position.set(0,7.71,.972)
  scene.add(sign)
}

function palm(b: Batch, height: number, detail: boolean) {
  b.taper(0xb97142,0,height/2,0,.67,height,.67,-.095)
  const count = detail ? 8 : 5
  for (let i=0;i<count;i++) {
    const a = i/count * 2*Math.PI
    const reach = height*.255
    b.rock(i%2 ? 0x39bb70 : 0x81d448, height*.047 + Math.sin(a)*reach, height+.14-(i%2)*.52,
      Math.cos(a)*reach, 1.44,.68,2.4*reach,0,i%2 ? .32 : -.22,a)
  }
  if (detail) b.rock(0xffb32d,height*.048,height-.48,0,1.15,.93,1.15)
}

function villa(b: Batch, i: number, detailed: boolean) {
  const h = 7+((i*7)%5)*1.5
  b.box(tile[i%tile.length],0,h/2,0,10,h,9)
  b.box(white,0,h,0,10.5,.52,9.5)
  b.box(i%2 ? red : 0x238fca,0,h+.53,0,9.64,.73,8.8)
  if (i%3===0) b.rock(0x239cd6,0,h+.42,0,8.54,8.8,8.54)
  for (let j=0;j<3;j++) {
    const z = (j-1)*2.6
    b.box(navy,-5.03,2.06,z,.15,3.96,1.53)
    for(let floor=0;floor<Math.floor((h-4)/3);floor++) {
      const y = h-2.21-floor*3
      b.box(0x2086b4,-5.065,y,z,.22,2.05,1.29)
      if (detailed) b.box(white,-5.18,y-1,z,.42,.18,1.76)
    }
  }
  for(let j=0;j<10;j++) b.box(j%2 ? red : white,-5.78,4.11,(j-4.5)*.87,1.93,.249,.87,.345)
}

function beacon(b: Batch) {
  b.taper(0x876753,0,-.9,0,18,4,19)
  b.taper(white,0,7,0,6.8,14,6.8)
  b.tube(red,0,5,0,6.02,2.32,6.02)
  b.tube(red,0,10.5,0,4.42,2.22,4.42)
  b.tube(navy,0,13.99,0,5.36,.66,5.36)
  b.tube(yellow,0,15.36,0,3.12,2.4,3.12)
  b.taper(red,0,17,0,5.36,1.92,5.36)
  b.tube(white,0,18.38,0,.23,1.42,.23)
}

function buoy(b: Batch, color: number, height: number) {
  b.oval(color,0,height,0,12.65,14.24,12.65)
  b.tube(white,0,height,0,12.82,2.59,12.82)
  b.taper(color,0,height-6.29,0,3.2,3.7,3.2,Math.PI)
  b.box(0x92664a,0,height-9.41,0,2,1.51,2)
}

function boat(b: Batch, color: number) {
  b.taper(white,0,-1.84,0,4,2,10,Math.PI)
  b.tube(navy,0,3.7,0,.24,11,.24)
  b.quad([0,.2,-.15],[0,.2,-4.65],[0,.51,-4.65],[0,9.03,-.15],color)
  b.quad([0,.2,.2],[0,7.89,.2],[0,.55,3.4],[0,.2,3.4],white)
}

function turnBoard(b: Batch, s: number) {
  b.box(navy,0,2.67,0,7.15,2.46,.25)
  b.box(yellow,0,2.67,0,6.97,2.21,.27)
  for (let i=-1;i<=1;i++) {
    for (const dir of [-1,1]) b.box(navy,i*2.2,2.67+dir*.43,0,.49,1.38,.32,-dir*s*.82)
  }
  for (const side of [-1,1]) b.box(navy,side*2,1.2,0,.235,1.5,.212)
}

function horizon(scene: Scene) {
  const geometry = new SphereGeometry(530,24,20)
  const { position } = geometry.attributes
  const rgb = position.clone()
  const a = new Color(0xc0edff), b = new Color(0x228af8), c = new Color()
  for(let i=0;i<position.count;i++) {
    c.lerpColors(a,b,Math.max(0,Math.min(1,position.getY(i)/193)))
    rgb.setXYZ(i,c.r,c.g,c.b)
  }
  geometry.setAttribute('color',rgb)
  const dome = new Mesh(geometry,new MeshBasicMaterial({
    vertexColors:true,side:BackSide,depthWrite:false,fog:false
  }))
  dome.renderOrder = 100
  scene.add(dome)
  return dome
}

export function scenery(scene: Scene, track: Track, detail: boolean, material: Material) {
  const dome = horizon(scene)
  const surface = detail ? new MeshLambertMaterial({vertexColors:true}) : material.clone()
  surface.side = DoubleSide
  const {points, halfWidth:w} = track
  const chunks: Mesh[] = []
  gate(scene,material,w)
  for (let start=0; start<points.length; start+=32) {
    const b = new Batch(!detail)
    for (let i=start; i<Math.min(points.length,start+32); i++) {
      const p = points[i]
      b.at(0,0)
      road(b,track,i)
      const side = (delta: number, angle = 0) => {
        const [x,,z] = offset(p,delta,0)
        return b.at(x,z,p.yaw+angle)
      }
      if (i % 10 === 4) {
        const bend = Math.sin(points[(i+8)%points.length].yaw-p.yaw)
        if (Math.abs(bend)>.045) {
          const s = -Math.sign(bend)
          turnBoard(side(s*(w+1.32),-s*.58),s)
        }
      }
      if (i % 14 === 6) palm(side(w+4.5), 6+i%5, detail)
      if (i % 27 === 10 && i > 14 && i%10 !== 4) palm(side(-w-2), 6+i%4, detail)
      if (i % 7 === 1 && i%120 < 72) villa(side(w+13),Math.floor(i/7),detail)
      if (i % 54 === 17) boat(side(-w-25-i%11,.6),i%2 ? red : yellow)
      if (i % 139 === 33) beacon(side(-w-18))
      if (i % 183 === 21) buoy(side(w+18),tile[i%tile.length],26+i%10)
      if (i % (detail ? 6 : 11) === 2) {
        side(w+2.49)
        b.rock(0x47b467,0,.46,0,3.9,1.84,4.87)
        b.rock(0x91d435,0,.51,2.3,3.13,1.36,3.26)
      }
      if (i % 14 === 12 && i > 14 && i%10 !== 4) {
        side(-w-2)
        b.box(navy,0,4.06,0,.196,8,.196)
        b.box(navy,1.01,7.63,0,2.54,.256,.256,-.28)
        b.box(white,2.21,7.29,0,1.1,.379,.615)
        b.box(i%3 ? sky : red,-.67,5.71,0,1.24,3.054,.11)
        b.box(white,-.67,5.4,.052,1.249,.45,.21,.46)
      }
    }
    const terrain = b.mesh(surface)
    terrain.geometry.computeBoundingSphere()
    chunks.push(terrain)
    scene.add(terrain)
  }

  const sea = new Batch()
  sea.box(0x13bcd5,170,-2.71,0,1400,1.49,1400)
  for (let i=0;i<180;i++) {
    sea.box(0x83eaf0, (i*157)%739-204,-1.927,(i*i*547)%551-301,3+i%6,.036,.54)
  }
  const water = sea.mesh(new MeshBasicMaterial({vertexColors:true}))
  water.renderOrder = 80
  scene.add(water)
  const skyline = new Batch(!detail)
  for (let i=0;i<23;i++) {
    const angle = i/23*Math.PI*2
    skyline.at(Math.sin(angle)*237,Math.cos(angle)*237,-angle)
    const y = 31 + i*47%64
    for(let j=0;j<4;j++) skyline.rock(0xffffff,j*8,y+(j%3)*4,0,25,9+(j%3)*4,14)
    skyline.rock(0x91d9ea,0,-27,32,156,85+i%3*11,103)
  }
  const distant = skyline.mesh(new MeshBasicMaterial({vertexColors:true,fog:false}))
  distant.renderOrder = 90
  scene.add(distant)
  return {dome,distant,chunks}
}
