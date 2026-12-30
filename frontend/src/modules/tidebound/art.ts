import * as T from 'three'

// One indexed, vertex-painted mesh per design. The untextured pieces sample
// a reserved white chip on the same atlas as the weathered bridge surface.
class Bronze {
  constructor(readonly light=false) {}
  xyz: number[] = []
  rgb: number[] = []
  normals: number[] = []
  uv: number[] = []
  indices: number[] = []

  part(g: T.BufferGeometry, color: string, x: number, y: number, z: number, ax=0, ay=0, az=0, paint=false) {
    const c = new T.Color(color)
    const offset = this.xyz.length / 3
    g.rotateZ(az).rotateX(ax).rotateY(ay).translate(x,y,z)
    const {position,normal,uv} = g.attributes
    for (let i=0; i<position.count; i++) {
      this.xyz.push(position.getX(i), position.getY(i), position.getZ(i))
      this.normals.push(normal.getX(i),normal.getY(i),normal.getZ(i))
      this.rgb.push(c.r,c.g,c.b)
      if (paint) this.uv.push(uv.getX(i)*.98+.01,uv.getY(i)*.98+.01)
      else this.uv.push(0,0)
    }
    if (g.index) for (const i of g.index.array) this.indices.push(offset+i)
    else for (let i=0;i<position.count;i++) this.indices.push(offset+i)
    g.dispose()
  }

  stone(x:number,y:number,z:number,w:number,h:number,d:number,c:string,tilt=0) {
    this.part(new T.BoxGeometry(w,h,d),c,x,y,z,0,0,tilt)
  }

  column(x:number,y:number,z:number,bottom:number,top:number,h:number,c:string,tilt=0,sides=8) {
    this.part(new T.CylinderGeometry(top,bottom,h,this.light?Math.min(6,sides):sides),c,x,y,z,0,0,tilt)
  }

  ring(x:number,y:number,z:number,r:number,w:number,c:string,arc=Math.PI*2,tilt=0) {
    this.part(new T.TorusGeometry(r,w,5,24,arc),c,x,y,z,0,0,tilt)
  }

  gem(x:number,y:number,z:number,w:number,h:number,d:number,c:string,tilt=0) {
    this.part(new T.OctahedronGeometry(1).scale(w,h,d),c,x,y,z,0,0,tilt)
  }

  mesh() {
    const g = new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    return g
  }
}

const brass = '#c57a34', sun = '#ffcb59', milk = '#fff0ac', patina = '#25565b', ink = '#163743', flame = '#de3c24'

function random(seed:number) {
  return () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296)
}

export function sandstone() {
  const map = document.createElement('canvas')
  map.width = 720; map.height = 1024
  const c = map.getContext('2d')!, roll = random(915)
  c.fillStyle='#405256'; c.fillRect(0,0,720,1024)
  c.save()
  c.translate(7,10); c.scale(706/700,1004/1000)
  for (let row=0;row<10;row++) {
    for(let x=(row%2)*-90;x<700;x+=175) {
      const y=row*100
      c.fillStyle=['#bcb49d','#d7c7a6','#c8c0aa','#c6b797','#c7bca2'][Math.floor(roll()*5)]
      c.beginPath()
      c.moveTo(x+roll()*9,y+1); c.lineTo(x+167,y+roll()*3)
      c.lineTo(x+174,y+roll()*11); c.lineTo(x+174,y+91)
      c.lineTo(x+161+roll()*10,y+99); c.lineTo(x+5,y+99)
      c.lineTo(x+1,y+90); c.closePath(); c.fill()
      c.strokeStyle='#7d806b'; c.lineWidth=1.6; c.stroke()
      c.fillStyle='#fce8bc'; c.fillRect(x+9,y+2,155,2)
      if (roll()>.45) {
        c.strokeStyle='#45473a66'; c.beginPath()
        let u=x+roll()*150
        c.moveTo(u,y); for(let i=0;i<5;i++) c.lineTo(u+=roll()*30-15,y+roll()*8+i*13)
        c.stroke()
      }
    }
  }
  for(let i=0;i<18000;i++) {
    c.fillStyle=i%2?'#ffefce39':'#584f3c22'
    c.fillRect(roll()*700,roll()*1000,roll()*6,roll()*3)
  }
  for(const x of [60,640]) {
    for (const w of [19,11,6]) {
      c.fillStyle=w===19?'#555748':w===11?'#bb863e':'#e4bb73'
      c.fillRect(x-w/2,0,w,1000)
    }
    for(let y=125;y<1000;y+=250) {
      c.save(); c.translate(x,y); c.rotate(Math.PI/4)
      for(const s of [40,34,27,14]) {
        c.fillStyle=s===40||s===27?'#225961':'#eec678'
        c.fillRect(-s/2,-s/2,s,s)
      }
      c.restore()
    }
  }
  c.translate(350,500)
  c.strokeStyle='#695f4966'; c.lineWidth=4
  for(const r of [76,84,98]) {
    c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.stroke()
  }
  for(let i=0;i<16;i++) {
    c.rotate(Math.PI/8); c.beginPath(); c.moveTo(-10,-57); c.lineTo(0,i%4?-74:-131)
    c.lineTo(10,-57); c.lineTo(0,-39);c.closePath();c.stroke()
  }
  c.restore()
  // Painted cool shadows under the lamps and warm, dappled sunlight.
  for(let i=0;i<185;i++) {
    const x=i%2?roll()**2*290:720-roll()**2*290,y=roll()*1024,r=roll()*59+15
    const g=c.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,'#21445731'); g.addColorStop(1,'#21445700')
    c.fillStyle=g; c.fillRect(x-r,y-r,r*2,r*2)
  }
  for(let i=0;i<5500;i++) {
    c.fillStyle=i%2?'#60742ab8':'#9699319c'
    const x=roll()**3*65
    c.fillRect(i%3?x:711-x,roll()*1024,roll()*10,roll()*8)
  }
  c.fillStyle='#fff'; c.fillRect(0,1016,8,8)
  const tex=new T.CanvasTexture(map)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  return tex
}

function lantern(b:Bronze,x:number,z:number) {
  for (const [y,r1,r2,h,c] of [
    [.09,.32,.27,.27,patina],[.27,.25,.2,.13,brass],[.49,.2,.13,.4,ink],
    [.72,.14,.23,.09,sun],[.86,.16,.125,.22,milk],[1.03,.24,.09,.13,patina],
    [1.16,.08,0,.17,sun]
  ] as const) b.column(x,y,z,r1,r2,h,c)
}

// A horizontal section of a suspended aqueduct, centered on the origin.
// Intersections have no parapets, so the four exits stay open.
function bridge(seed:number, plaza=false, far=false, light=false) {
  const b = new Bronze(light), roll=random(seed), l=plaza?5.6:8
  b.part(new T.PlaneGeometry(5.6,l),'#ffffff',0,0,0,-Math.PI/2,0,0,true)
  b.stone(0,-.27,0,5.59,.53,l,'#796d52')
  b.stone(0,-.54,0,5.66,.12,l,brass)
  b.stone(0,-.85,0,5.3,.55,l,patina)
  if (plaza) {
    b.column(0,-8.5,0,1.55,2.7,15,ink)
    return b.mesh()
  }
  for (const side of [-1,1]) {
    const x=side*2.68
    if(light && far) b.stone(x,.066,0,.29,.17,7.98,'#90886f')
    else for (const z of [-3,-1,1,3]) {
      b.stone(x,.066,z,.29,.17,1.98,roll()<.5?'#859277':'#9b9873')
    }
    if(!far) {
      const z=seed%2===1?-2:2
      lantern(b,x,z)
      for(let i=0;i<9;i++) {
        const w=roll()*.33+.12, dz=roll()*7.7-3.85
        // Preserve the original seeded plant locations at either level of detail.
        const keep=!light || i%2===0
        if(keep) b.gem(x+side*.11,.1,dz,w,.12,w*2,'#74852d')
        for(let j=-2;j<=2;j++) {
          const h=roll()*.29+.13
          const leafZ=dz+roll()*.21
          if(keep && (!light || j%2===0)) b.gem(x+side*.12+j*.096,h*.56,leafZ,.062,h,.067,
            ['#295738','#588631','#879c31','#adc037','#398254'][(i+j+2)%5],j*.36)
        }
        if(keep) b.column(x+side*.15,-w*2,dz,0,.068,w*5,'#47703f',0,4)
      }
      if(seed%2===1) {
        b.column(side*2.85,1.54,2,.064,.039,3.2,brass)
        b.gem(side*2.85,3.24,2,.114,.19,.114,sun)
        const banner = new T.Shape()
        banner.moveTo(0,.32);banner.bezierCurveTo(.57,.52,.88,-.018,1.72,.038)
        banner.lineTo(1.26,-.12);banner.lineTo(1.64,-.36)
        banner.bezierCurveTo(.88,-.38,.5,-.18,0,-.32);banner.closePath()
        b.part(new T.ExtrudeGeometry(banner,{depth:.022,bevelEnabled:false,curveSegments:5}),
          '#d64124',side*2.85,2.75,2,0,side===1?0:Math.PI)
        b.gem(side*3.19,2.76,2,.145,.247,.04,sun)
      }
    }
  }
  const top = b.indices.length
  for (const side of [-1,1]) {
    // Spandrels under the road and repeating arch silhouettes.
    b.part(new T.TorusGeometry(3.75,.41,light?3:5,light?8:16,Math.PI),'#456764',side*2.08,-4.64,0,0,Math.PI/2)
    b.column(side*2.08,-13,-4,.48,.64,17,patina)
  }
  const result=b.mesh()
  result.userData.deckIndices=top
  return result
}

// Raised watercourses pass over the player with a clear 18 m arch.
function aqueduct(light=false) {
  const b=new Bronze(light)
  b.stone(0,-.48,0,4.2,.96,20,patina)
  for (const s of [-1,1]) {
    b.stone(s*2.1,-.33,0,.13,.19,20,brass)
    b.stone(s*2.1,.12,0,.29,.24,20,'#728955')
    b.part(new T.TorusGeometry(9.52,.7,light?4:6,light?15:24,Math.PI),patina,s*1.65,-10.28,0,0,Math.PI/2)
    b.part(new T.TorusGeometry(9.47,.12,light?3:4,light?15:24,Math.PI),brass,s*2.33,-10.28,0,0,Math.PI/2)
    b.column(s*1.65,-20,10,1.21,.9,22,patina)
    b.column(s*1.65,-9.72,10,1.22,1.32,.51,brass)
    for(const z of [-8,-6,-4,4,6,8]) {
      const d=9.7-Math.sqrt(90-z*z)
      b.column(s*1.65,-.6-d/2,z,.25,.25,d,patina)
    }
    lantern(b,s*2,0)
  }
  return b.mesh()
}

function talisman(kind:'coin'|'magnet'|'shield'|'dash',light=false) {
  const b = new Bronze()
  if(kind==='coin') {
    b.part(new T.CylinderGeometry(.207,.207,.083,12),brass,0,0,0,Math.PI/2)
    for(const d of [-1,1]) {
      if(light) b.part(new T.RingGeometry(.143,.201,12),sun,0,0,d*.043,0,d<0?Math.PI:0)
      else b.ring(0,0,d*.04,.172,.029,sun)
      b.gem(0,0,d*.04,.106,.135,.04,milk)
    }
  } else {
    const c=kind==='magnet'?'#ff5479':kind==='shield'?'#31e4ef':'#c694ff'
    b.ring(0,0,0,.412,.033,brass)
    b.ring(0,0,0,.373,.016,milk)
    b.gem(0,.424,0,.082,.135,.067,c)
    b.gem(0,-.424,0,.082,.135,.067,c)
    if(kind==='magnet') {
      b.ring(0,-.046,0,.177,.083,c,Math.PI,Math.PI)
      for (const s of [-1,1]) {
        b.column(.177*s,.042,0,.084,.084,.19,c)
        b.column(.177*s,.177,0,.084,.084,.079,milk)
      }
    } else if(kind==='shield') {
      b.gem(0,0,0,.292,.347,.13,c); b.ring(0,.036,.105,.107,.027,milk)
    } else {
      for(const y of [-.15,.087]) for(const s of [-1,1]) b.stone(.093*s,y,0,.098,.28,.12,c,s*.83)
    }
  }
  return b.mesh()
}

function hazard(kind:'vault'|'duck'|'pillar') {
  const b=new Bronze()
  const y=kind==='vault'?.35:1.52
  if(kind==='pillar') {
    for (const [h,r1,r2,d,c] of [
      [.115,.72,.66,.23,ink],[.28,.65,.61,.12,brass],[.98,.56,.47,1.32,patina],
      [1.7,.52,.62,.16,brass],[1.88,.62,.46,.22,ink],[2.05,.48,.33,.12,flame],[2.35,.38,0,.56,sun]
    ] as const) b.column(0,h,0,r1,r2,d,c)
    b.gem(0,1,.5,.42,.6,.125,flame)
    b.ring(0,1,.63,.205,.034,milk)
  } else {
    for(const s of [-1,1]) {
      b.column(s*2.54,y*.54,0,.29,.22,y*1.08,patina)
      b.column(s*2.54,y+.22,0,.34,.28,.2,sun)
      b.gem(s*2.54,y+.51,0,.23,.36,.23,flame)
    }
    b.stone(0,y,0,5.13,.52,.45,'#802e25')
    b.stone(0,y,.24,5.12,.397,.052,flame)
    for (const sign of [-1,1]) b.stone(0,y+.282*sign,0,5.28,.083,.526,sun)
    for (let i=-2;i<=2;i++) {
      for(const s of [-1,1]) b.stone(i+.12*s,y,.29,.09,.33,.048,milk,s*(kind==='vault'?.91:-.91))
      if (kind==='duck') b.gem(i,2.16,0,.26,.49,.22,brass)
    }
    if(kind==='duck') {
      b.ring(0,2.42,0,.52,.104,sun)
      b.gem(0,2.42,0,.225,.344,.19,flame)
    }
  }
  return b.mesh()
}

function sign(direction: number) {
  const b=new Bronze()
  b.column(0,1.07,0,.105,.083,2.1,patina)
  b.part(new T.CylinderGeometry(1,1,.14,8),ink,0,2.12,0,Math.PI/2)
  b.ring(0,2.12,.074,.951,.054,sun)
  for(const s of [-1,1]) for(const offset of [-.29,.29]) {
    b.stone(offset,2.12+s*.235,.1,.177,.718,.1,milk,s*direction*.785)
  }
  return b.mesh()
}

export function castings() {
  return {
    aqueduct:aqueduct(), span:bridge(3), moss:bridge(4), distant:bridge(2,false,true), plaza:bridge(11,true),
    vault:hazard('vault'), duck:hazard('duck'), pillar:hazard('pillar'),
    coin:talisman('coin'), magnet:talisman('magnet'), shield:talisman('shield'), dash:talisman('dash'),
    left:sign(-1), right:sign(1)
  }
}
export type Casting = keyof ReturnType<typeof castings>

// Only decoration and the two bevels on collectible coins change. Both
// levels use identical road widths, pillars, directions and hazard meshes.
export function lighterCastings():Partial<Record<Casting,T.BufferGeometry>> {
  return {
    aqueduct:aqueduct(true), span:bridge(3,false,false,true), moss:bridge(4,false,false,true),
    distant:bridge(2,false,true,true), coin:talisman('coin',true)
  }
}
