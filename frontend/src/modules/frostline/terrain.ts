import * as T from 'three'
import { Trail, launchHeight, launchLength, threadEdge, threadHeight, type Feature } from './trail.ts'
import { batchPiste, type Strip } from './pisteBatch.ts'

type V = [number, number, number]
const { sin, cos, PI } = Math
// Bake the little illustrated faces into one GPU buffer per sector.
class Faces {
  xyz: number[] = []
  rgb: number[] = []
  color = new T.Color()
  tri(a: V,b: V,c: V,tone: number,k=1) {
    this.xyz.push(...a,...b,...c)
    const {r,g,b:blue} = this.color.setHex(tone).multiplyScalar(k)
    for (let j = 0; j < 3; j++) this.rgb.push(r,g,blue)
  }
  quad(a: V,b: V,c: V,d: V,tone: number,k=1) {
    this.tri(a,b,c,tone,k)
    this.tri(c,d,a,tone,k)
  }
  geo() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
    return geo
  }
}

function fir(distant: boolean) {
  const g = new Faces()
  const branches = distant ? 5 : 7
  const levels = distant ? 4 : 6
  for (let i=0; i<levels; i++) {
    const h = .12 + i * .72/levels
    const r = .2 * (1 - i * .78 / levels)
    function tip(n: number, inset: number, lift: number): V {
      const a = n * PI * 2 / branches + i * 2.5
      const scale = r * inset * (.94 + .17 * sin(i * 73 + n * 33))
      return [sin(a) * scale, h + lift + .019 * sin(n*6+i), cos(a) * scale]
    }
    for (let j=0; j<branches; j++) {
      const a = tip(j,1,0), b = tip((j+1)%branches,1,0)
      const top: V = [0, Math.min(1,h+.32),0]
      const k = .62 + .23 * sin(j*2+i) + .19 * sin(j*6.28/branches+i*2.5)
      g.tri(a,b,top,0x284e65,k)
      g.tri(tip(j,.99,.016),tip((j+1)%branches,.97,.04),top, i%3===0 ? 0xd6e7f7 : 0xc8e3f2,k+.24)
      if (!distant) {
        const mid = tip(j+.5,1.1,-.03)
        g.tri(a,mid,top,0x305569,k)
        g.tri(mid,b,top,0x376076,k)
        g.tri(tip(j,.94,.054),tip(j+.5,1.14,-.025),top,0xdceeff,k+.14)
      }
    }
  }
  for (let i=0; i<4; i++) {
    const x = i%2 ? .018 : -.018, z = i<2 ? .018 : -.018
    g.quad([x,-.055,z],[z,-.055,-x],[z,.24,-x],[x,.24,z],0x243949)
  }
  return g.geo()
}
function stone() {
  const g = new Faces()
  const ring = (i: number, h: number): V => {
    const a = i * PI / 4, k = (1 + .12 * cos(a*3)) * (1-.44 * h)
    return [sin(a)*k+.15*h,h+.086*sin(a*2),cos(a)*k]
  }
  for(let i=0;i<8;i++) {
    const k = .63 + .23 * sin(i*1.48)
    g.quad(ring(i,-.4),ring(i+1,-.4),ring(i+1,.54),ring(i,.54),0x425e78,k)
    g.quad(ring(i,.54),ring(i+1,.54),ring(i+1,.73),ring(i,.73),0x60748b,k)
    g.tri(ring(i,.73),ring(i+1,.73),[-.21,1,.12],0xeaf4ff,k+.35)
  }
  return g.geo()
}

// Fine groomer ribs, wind streaks and granular glints. Generated once at load.
function groom() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0,0,256,256)
  for (let i=0;i<256;i+=4) {
    ctx.fillStyle = '#b1cbe02b'
    ctx.fillRect(i,0,1,256)
  }
  for (let i=0;i<3100;i++) {
    ctx.fillStyle = i % 6 ? '#83afcf28' : '#568cc519'
    ctx.fillRect(128+128*sin(i*32),128+128*cos(i*65.4),1,i%6?1:4+i%19)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

type Surface = (s:number, x:number, height?:number) => V

// A split arrow follows the local surface, including the changing slope of a lip.
function chevron(g:Faces, surface:Surface, s:number, width:number, colour:number) {
  for (const side of [-1,1]) {
    const x = side * width
    g.quad(surface(s,x,.028), surface(s+.48,x,.028),
      surface(s+1.5,0,.028), surface(s+1,0,.028), colour)
  }
}

function kicker(g:Faces, point:Surface, f:Feature) {
  const {s, offset:x, radius:r} = f
  const base = s-launchLength
  const rise:Surface = (j,dx,h=0) => point(base+j,x+dx,.055+launchHeight*(j/launchLength)**2+h)
  const approach:Surface = (j,dx,h=0) => point(base+j,x+dx,.055+h)
  for (const j of [-11,-7,-3]) chevron(g,approach,j,r*.77,0xb71c80)
  for (let j=0; j<launchLength; j++) {
    g.quad(rise(j,-r),rise(j,r),rise(j+1,r),rise(j+1,-r),0x8235bc,.67+j*.045)
    for (const side of [-1,1]) {
      const edge = side*r, rail = side*(r-.21)
      g.quad(rise(j,edge),rise(j+1,edge),point(base+j+1,x+edge),point(base+j,x+edge),0x512055)
      g.quad(rise(j,rail,.014),rise(j,edge,.014),rise(j+1,edge,.014),rise(j+1,rail,.014),
        j%4===0 ? 0xffebd3 : 0xff318c)
    }
  }
  for (const j of [1,5,9]) {
    chevron(g,rise,j,r*.78,0xff4b9e)
    chevron(g,rise,j+.8,r*.78,0xfff5ed)
  }
  const end = launchLength
  g.quad(rise(end-.32,-r,.027),rise(end-.32,r,.027),rise(end,r,.027),rise(end,-r,.027),0xffbd56)
  g.quad(rise(end,-r),rise(end,r),point(s,x+r),point(s,x-r),0xb21968)
}

function crystalPass(g:Faces, point:Surface, f:Feature, previous:Feature) {
  const {s, offset:x, radius:r} = f
  const entry = previous.kind !== 'thread'
  const start = entry ? Math.sign(x)*2.1 : previous.offset
  const length = entry ? 17 : 12
  const line:Surface = (j,dx,h=0) => point(s+j,x+(x-start)*j/length+dx,.064+h)
  // Painted rails start early on the first approach, then join each pair.
  for (const side of [-1,1]) {
    for (let j=-length; j<0; j++) {
      const edge = side*r, inner = side*(r-.105)
      g.quad(line(j,edge),line(j,inner),line(j+1,inner),line(j+1,edge),0x008fa6)
    }
  }
  for (let j=-length+1; j< -1.5; j+=4) chevron(g,line,j,.88,0x0e8398)

  // Both rock shoulders meet the exact lateral contact bounds at the crossing
  // plane. Their snow caps and the golden opening markers are visual details.
  const local:Surface = (z,dx,y=0) => point(s+z,x+dx,y)
  const ice = 0x61ffff, gold = 0xffbb38
  for (const side of [-1,1]) {
    const edge = side*r, rim = side*threadEdge
    const mid = (edge+rim)/2
    const shoulder = threadHeight-.31
    const foot = [local(0,edge), local(-.51,edge+side*.18), local(-.63,mid+side*.21),
      local(0,rim), local(.62,mid), local(.46,edge+side*.14)]
    const ridge = [local(0,edge,shoulder), local(-.4,mid-side*.45,shoulder-.22),
      local(-.41,mid+side*.22,shoulder+.21), local(0,rim,shoulder-.07),
      local(.57,mid,shoulder+.19), local(.26,mid-side*.4,shoulder)]
    const summit = local(.05,mid+side*.11,threadHeight+.36+.1*side)
    const tones = [0x1e3e56,0x3d6480,0x253951,0x475a74,0x41587c,0x324557]
    for (let i=0;i<foot.length;i++) {
      const n=(i+1)%foot.length
      g.quad(foot[i],foot[n],ridge[n],ridge[i],tones[i])
      g.tri(ridge[i],ridge[n],summit,i%2 ? 0xc4dbee : 0xeffbff)
    }
    for (let j=0;j<4;j++) {
      const y = .1+j*.32
      g.quad(local(-.05,edge,y),local(-.49,edge+side*.17,y+.16),
        local(-.49,edge+side*.17,y+.24),local(-.05,edge,y+.08),j===3?gold:ice)
    }
  }
  // Six cut faces around a floating prism with a separate gold outline.
  const bottom = local(0,0,.32), top = local(0,0,threadHeight-.15)
  const cut = (i:number) => local(.25*cos(i*PI/3),.43*sin(i*PI/3),1.08)
  for (let i=0; i<6; i++) {
    const a = cut(i), b = cut(i+1)
    g.tri(bottom,a,b,i%2 ? 0x0871ab : 0x09b7cf)
    g.tri(top,b,a,i%2 ? ice : 0xe2ffff)
  }
  for (const side of [-1,1]) {
    const a = local(0,side*.59,1.08), b = local(0,side*.51,1.08)
    g.quad(local(0,0,.16),a,b,local(0,0,.27),gold)
    g.quad(a,local(0,0,threadHeight),local(0,0,threadHeight-.1),b,gold)
  }
}

export function terrain(trail: Trail,low: boolean) {
  const strips: Strip[]=[]
  const tree = fir(low), far = low ? undefined : fir(true), rock = stone()
  const w = trail.info.width, id = trail.id
  const start = -48, size = 48
  const palette = [0xeaf6ff,0xe1efff,0xffede2][id]
  let seed = 91+id
  const rand = () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296)
  function point(s:number,x:number,h=0): V {
    const side = Math.max(0, Math.abs(x) - w)
    const bank = Math.min(5,side) * (.23 + .12 * sin(s*.12+x*.27))
    const wild = Math.max(0, side - 6) * (.24 + .25*cos(s*.05+x*.045))
    return [trail.center(s)+x,trail.elevation(s)+bank+wild+h,-s]
  }
  for(let from=start;from<trail.info.length+140;from+=size) {
    const g = new Faces()
    const vertices: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = []
    const xs = [-56,-29,-21,-16,-11,-5,-2,0].map(a=>a-w)
    xs.push(-w*.72,-w*.34,0,w*.34,w*.72,...xs.map(x=>-x).reverse())
    const color = new T.Color()
    for(let s=from;s<=from+size;s+=2) {
      for (const x of xs) {
        const i = vertices.length / 3
        vertices.push(...point(s,x))
        const d = Math.abs(x)-w
        const shade = d>0 ? .75+.14*sin(.24*s+.6*x) : .985+.025*sin(.35*x+.21*s)
        color.setHex(d>0 ? (id===2 ? 0xc9c5e6 : 0xc3dced) : trail.icy(s) ? 0x9ad6ed : palette)
          .multiplyScalar(shade - (d>0?.08:.018)*rand())
        colors.push(color.r,color.g,color.b)
        uv.push(x/6,s/9)
        if (s<from+size && x !== xs[xs.length-1]) {
          const b = i+xs.length
          indices.push(i,i+1,b+1,b+1,b,i)
        }
      }
    }
    const piste = new T.BufferGeometry()
    piste.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    piste.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    piste.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    piste.setIndex(indices)

    const trees: T.Matrix4[] = [], stones: T.Matrix4[] = []
    function place(list:T.Matrix4[],s:number,x:number,height:number,r=height) {
      const m = new T.Matrix4().makeRotationY(rand()*6.28)
      m.scale(new T.Vector3(r,height,r))
      m.setPosition(...point(s,x,-.08))
      list.push(m)
    }
    function post(s:number,x:number,h:number,tone:number,thickness=.06) {
      for(const [u,v] of [[0,thickness],[thickness,0]]) {
        g.quad(point(s-u,x-v),point(s+u,x+v),point(s+u,x+v,h),point(s-u,x-v,h),tone)
      }
    }
    for(const sign of [-1,1]) {
      for(let s=from;s<from+size;s+=2) {
        const x = (w-.4)*sign
        g.quad(point(s,x,.05),point(s+2,x,.05),point(s+2,x+.16,.05),point(s,x+.16,.05),0x5284a8)
        if(s%12===0) {
          post(s,sign*w,1.7,0x1c506a)
          g.quad(point(s-.012,sign*w-.09,1.02),point(s-.012,sign*w+.09,1.02),point(s-.012,sign*w+.09,1.7),point(s-.012,sign*w-.09,1.7),0xff5b30)
          if (s%36===0) {
            const x=sign*w
            for(let j=0;j<4;j++) {
              g.quad(point(s+3*j,x,.46),point(s+3*j,x,.62),point(s+3*j+3,x,.62),point(s+3*j+3,x,.46),0xf65530)
            }
          }
        }
        const cliff = (sign===1 ? sin(s*.018) : -sin(s*.018)) > [.75,-.38,.22][id]
        if (cliff && s%4===0) {
          const h=5+rand()*14
          place(stones,s,(w+8+rand()*3)*sign,h,4.7+rand()*2.2)
        }
        if ((!cliff || rand()>.64) && (s%4===0 || (!low && rand()<.22))) {
          for(let j=0;j<(low?2:3);j++) {
            const offset = 2.4+j*6+rand()*6
            const h = 3+rand()*(j?11:6)
            place(trees,s+rand()*2,(w+offset)*sign,h)
            if (j===0 && sign===1 && !trail.icy(s)) {
              // Long cool morning shadows swept across the snow.
              const left = w - h*1.37
              g.tri(point(s,w,.07),point(s+1.4,w,.07),point(s-h*.47,left,.065),id===2 ? 0xdbcbd0 : 0xb5d2e5)
              g.tri(point(s-1,w,.068),point(s+1,w,.07),point(s-h*.36,left+2,.066),id===2 ? 0xe0d4d9 : 0xc5daed)
            }
          }
        }
        if (s%6===0 && rand()<.6) place(stones,s,sign*(w+1.8+rand()*6),.7+rand()*3,1+rand())
      }
    }
    for(const [index,f] of trail.features.entries()) {
      const {s,offset:x,radius:r}=f
      if(s<from||s>=from+size) continue
      if(f.kind==='rock') {
        place(stones,s,x,1.52,r*.86)
        post(s+.1,x,2.2,0xd8392e)
        g.tri(point(s,x,2.2),point(s,x,1.68),point(s,x+.82,1.94),0xff4226)
      } else if(f.kind==='gate') {
        for(const sign of [-1,1]){
          const p = x+r*sign, q = p+1.05*sign
          post(s,p,3.18,0x123949,.09)
          g.quad(point(s,p,.8),point(s,p,3.15),point(s,q,3.15),point(s,q,.8),0xfb4a1a)
          for(const h of [1.42,2.05]) {
            g.quad(point(s-.02,p,h),point(s-.02,p,h+.26),point(s-.02,q,h+.8),point(s-.02,q,h+.54),0xfff6e2)
          }
        }
        g.quad(point(s,x-r,.053),point(s,x+r,.053),point(s+.35,x+r,.053),point(s+.35,x-r,.053),0xff9a31)
      } else if (f.kind==='launch') {
        kicker(g,point,f)
      } else if (f.kind==='thread') {
        crystalPass(g,point,f,trail.features[index-1])
      } else {
        const ramp = (j:number,dx:number,h=0) => point(s-11+j,x+dx,.055+1.28*(j/11)**2+h)
        for (let j=0;j<11;j++) {
          g.quad(ramp(j,-r),ramp(j,r),ramp(j+1,r),ramp(j+1,-r),0x1f8ea9,.8+j*.04)
          for (const a of [-1,1]) {
            g.quad(ramp(j,a*r),ramp(j+1,a*r),point(s-10+j,x+a*r),point(s-11+j,x+a*r),0x5381a7)
            if(j===1||j===5||j===9) g.quad(ramp(j,a*2.9,.025),ramp(j+1,a*2.9,.025),ramp(j+2,0,.025),ramp(j+1,0,.025),0xf2ffe1)
          }
        }
        g.quad(ramp(11,-r),ramp(11,r),point(s,x+r),point(s,x-r),0x41627f)
      }
    }
    const end = trail.info.length
    if(end>=from&&end<from+size) {
      for(const sign of [-1,1]) post(end,w*sign,5.5,0x042c4a,.32)
      for(let i=0;i<32;i++) {
        for(let j=0;j<2;j++) {
          const x=w*(i/16-1),r=x+w/16,h=4.3+j*.62
          g.quad(point(end,x,h),point(end,r,h),point(end,r,h+.62),point(end,x,h+.62),(i+j)%2===0?0x15394d:0xffffff)
        }
      }
    }
    strips.push({s:from,piste,markers:g.geo(),trees,stones})
  }
  return batchPiste(strips,size,tree,rock,groom(),far)
}

// Ground contact and an elongated, softer cast. The slope frame is shared
// with the skier, independent of edge angle or rotation while airborne.
export function contact() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  ctx.filter = 'blur(4px)'
  ctx.fillStyle = '#214674'
  ctx.beginPath()
  ctx.ellipse(66,64,14,34,0,0,Math.PI*2)
  ctx.ellipse(49,76,13,33,.84,0,Math.PI*2)
  ctx.fill()
  const m = new T.MeshBasicMaterial({transparent:true,opacity:.42,depthWrite:false,map:new T.CanvasTexture(c)})
  const shadow = new T.Mesh(new T.PlaneGeometry(3.6,3.6).rotateX(-Math.PI/2),m)
  return shadow
}
