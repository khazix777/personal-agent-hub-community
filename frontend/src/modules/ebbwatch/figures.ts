import { paintHead, paintLocks } from './visage'
import { paintCape, paintCoat, paintTails } from './regalia'
import { solve, type Pose, type Point } from './rig'

type Ctx = CanvasRenderingContext2D
type Pigment = string | CanvasGradient
const ink='#111522', cream='#fff3c5'
const paths = new Map<string,Path2D>()
export const stature = 91

// Rigid fittings, articulated boots, sleeves and hands. Only static path literals
// enter this cache; pose changes are transforms, never new path strings.
export function paintModel(c:Ctx,role:string,x:number,y:number,height:number,opts:Pose={}) {
  const r=solve(role,opts), back=!!opts.back
  const {wind,shift,drop,tilt,weapon,off,angle,strike,ward}=r
  const lin=role==='lin', yan=role==='yan', su=role==='su', king=role==='king'
  const heavy=role==='guard'||king, hero=lin||yan||su
  const mage=su||role==='priest', bolt=role==='bolt'
  const edge=hero||king?'#ffd27e':'#dd925e'
  const gem=hero?'#5ff8dc':'#ff5636'
  const accent=yan?'#2a928d':su?'#716eb5':'#ba2c31'
  function p(d:string,fill:Pigment|null,stroke:Pigment|null=ink,w=1.4) {
    let shape=paths.get(d)
    if (!shape) { shape=new Path2D(d); paths.set(d,shape) }
    if (fill) { c.fillStyle=fill; c.fill(shape) }
    if (stroke) { c.lineWidth=w; c.strokeStyle=stroke; c.stroke(shape) }
  }
  const line=(d:string,color:Pigment,w=1.2)=>p(d,null,color,w)
  function shine(radius:number,...colors:string[]) {
    const g=c.createLinearGradient(-radius,0,radius,0)
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v))
    return g
  }
  const steel=(w:number)=>hero ? shine(w,'#0b2434','#477a80','#244153','#678c88','#cbe8c9','#215162')
    :shine(w,'#231d30','#776574','#362c3f','#7e717e','#d0b9aa','#482c3b')
  const gold=(w:number)=>shine(w,'#8c492e',edge,'#b66b3c',cream,'#c88546')
  const fabric=(w:number)=>shine(w,'#17182c',su?'#7676bd':hero?'#285264':'#674050','#161c32','#32344a','#111627')
  const leather=(w:number)=>shine(w,'#211728','#674042','#362434','#885748','#251927')
  function at(v:Point,a=0) { c.save(); c.translate(v.x,v.y); c.rotate(a) }
  function link(a:Point,b:Point,length:number,width:number) {
    at(a,Math.atan2(a.x-b.x,b.y-a.y))
    c.scale(width,Math.hypot(b.x-a.x,b.y-a.y)/length)
  }
  function leg({hip,knee,ankle}:typeof r.near,far:boolean) {
    const breadth=heavy?1.18:lin||su?.91:1
    link(hip,knee,76,breadth)
    p('M-12-5Q-19 14-10 49L-9 72Q-8 86 8 80L10 65Q17 35 13-3Z',fabric(14))
    p('M-9 37L6 49-10 45-4 51-9 50M13 31L4 44L11 41',ink,null)
    line('M11 32L8 48M-8 51L4 56','#d6e9df70')
    p('M-11 52L11 46L10 53-10 59Z',leather(10))
    line('M-10 52L10 47',edge)
    c.restore()
    link(knee,ankle,68,breadth)
    p('M-9-3Q-17 16-10 37L-7 68 7 69Q9 35 11 18L10 1Z',leather(10))
    p('M-11 10L11 7 8 36 5 56-4 49-10 32Z',steel(11))
    line('M-10 10L1 18 11 10M2 18L5 51',edge)
    p('M-12 3L-8-9 5-13 12-5 11 5 2 14Z',steel(12))
    line('M-9 3L2 11 10 3M-8-8L3-10 8-6',gold(11),2)
    line('M-7 57L6 62M-6 63L6 58','#bc8056',1.8)
    c.restore()
    at(ankle)
    if (!far) c.scale(.79,1)
    p('M-7-7L6-5Q9 1 21 4Q27 4 27 10L15 12 6 10-1 9-2 12-9 12-9 6Z',leather(12))
    p('M11 1Q30 3 27 9L13 9Z',steel(21))
    line('M12 2L15 8 26 8M-7-4L6-2',edge)
    line('M-9 11H-2L0 8 15 12 27 10',ink,2)
    c.restore()
  }
  function arm({shoulder,elbow,hand}:typeof off,far:boolean) {
    const w=heavy?1.16:lin||su?.91:1
    link(shoulder,elbow,52,w)
    p('M-8-6Q-15 8-10 29L-8 50Q-1 60 8 54L11 24 9-2Z',fabric(11))
    p('M-11 19L10 26 10 33-10 26Z',accent)
    line('M-10 19L10 26M-8 37L4 41M-4 43L7 38',gold(10))
    c.restore()
    link(elbow,hand,53,w)
    p('M-8-5Q-13 9-8 19L-6 43 6 44 9 20Q14 3 5-4Z',fabric(9))
    p('M-10 5L0 13 10 9 6 38-6 38Z',mage?gold(10):steel(10))
    line('M-10 5L0 13 10 9M-7 33L6 30M-6 37H6',edge,1.8)
    p('M-6 39H6L7 52 2 58-6 54Z',leather(6))
    c.restore()
    at(shoulder)
    if (far) c.scale(-1,1)
    if (heavy) c.scale(1.21,1.19)
    if (mage) {
      p('M-12 9Q-14-8-2-10L9-5 8 8 1 19Z',fabric(12))
      line('M-11 7L1 16 8 6M-11 2L1 11 8 0',edge,1.7)
    } else {
      p('M-14 9Q-17-8-2-11L12-7 7 12-2 20Z',steel(13))
      p('M-19 7Q-10-17 3-13L13-7 7 4-3 12Z',steel(16))
      line('M-17 5L-3 10 8 1M-11 12L-3 17 6 10M-12-3Q-6-12 3-11',gold(12),2.2)
    }
    p('M-7-1L-3-7 2-1-3 5Z',gem,edge,1)
    c.restore()
  }
  function hand(v:Point,grasp:boolean) {
    at(v,grasp?angle:0)
    const skin=su?'#c98869':yan?'#e6a67b':'#644042'
    if (grasp||!mage) {
      p('M-7-5L-2-10 4-9 8-5 7 5 3 8-5 6-9 1Z',skin)
      p('M-7-3Q-3-12 3-8L4-5 0-3-1 0Z',skin,ink,1)
      line('M1-3L7-2M1 0L7 1M0 3L6 4',ink,.9)
      line('M3-8L6-6M-6-4L-4-7','#f9d2a2')
    } else {
      p('M-6-6L2-7 9-11Q12-10 8-6L5-3 14-5Q19-5 15-2L11 1 6 4 0 5-5 4Z',skin,ink,1)
      line('M6 0L14-3M5 2L11 0','#824237',.9)
    }
    c.restore()
  }
  function buckler() {
    at(off.hand,.12-.25*ward)
    p('M-33-23L0-40 30-21Q27 16 0 51Q-31 23-33-23Z',gold(30),ink,2)
    p('M-28-20L0-34 25-18Q20 17 0 44Q-26 16-28-20Z',king?leather(28):steel(28))
    p('M0-33L0 44Q-26 16-28-20Z','#10203566',null)
    line('M-23-15L0-27 20-14M-24-10Q-17 14 0 35Q17 8 19-9',edge,1.3)
    p('M0-25L6-7 26-16 15 1 6 5 0 30-6 5-18-1-27-16-6-7Z',gold(19))
    p('M0-14L9 0 0 16-10 0Z',ink,edge)
    p('M0-10L6 0 0 12-7 0Z',gem,null)
    p('M0-10L0 0-7 0Z',cream,null)
    c.restore()
  }
  function lance() {
    if (role==='raider') {
      p('M-4 24L-3-19Q18-80 3-113Q32-89 19-50L4-18 4 24Z',steel(20))
      p('M4-111Q34-74 2-18Q43-74 4-111',cream,null)
      p('M-17-24L15-17 18-9 0-14-15-14Z',gold(17))
      return
    }
    const axe=role==='guard'
    if (axe) c.scale(1,.77)
    p('M-3 127L-3-110 3-110 3 127 0 138Z',leather(3))
    line('M1-105V123',edge,1)
    p('M-4 106L4 106 4 123 0 135-4 123Z',gold(4))
    p('M-6-78L-4-103 4-103 6-78 0-62Z',gold(6))
    if (mage) {
      p('M0-161Q6-138 23-126Q23-101 0-85Q-23-101-23-126Q-6-138 0-161Z',gold(23))
      p('M0-145Q5-133 18-123Q15-102 0-94Q-15-102-18-123Q-6-133 0-145Z',fabric(17))
      p('M0-138Q25-111 0-100Q-25-111 0-138Z',gem,edge)
      p('M0-127L5-111 0-105-5-111Z',cream,null)
      line('M-22-123L-22-93M22-123V-87',edge)
      p('M-22-98L-19-91-22-87-25-91ZM22-92L25-85 22-81 19-85Z',gem)
      const light=c.createRadialGradient(0,-117,2,0,-117,32+strike*22)
      light.addColorStop(0,gem+'cc'); light.addColorStop(1,gem+'00')
      c.fillStyle=light; c.fillRect(-56,-174,112,112)
    } else {
      p('M0-158L10-110 0-88-10-110Z',steel(10))
      p('M0-158L10-110 0-88 4-110Z',cream,null)
      line('M0-142V-108',edge)
      if (axe||king) {
        p('M4-120Q29-118 34-146Q52-102 30-75Q26-103 3-100L-4-100-24-123-5-115Z',steel(36))
        line('M34-145Q51-108 30-76',cream,3)
      } else {
        p('M-3-101Q-28-94-32-115Q-33-79-6-83L-16-70Q-5-72-2-90Z',accent)
        line('M-30-101Q-24-85-6-90',edge)
      }
      p('M0-115L7-104 0-93-7-104Z',gem,gold(7),2)
    }
  }
  function bow() {
    if (bolt) {
      p('M-61-6L-33-7 2-13 41-11 44-5-18 0-25 14-33 14-30 2-59 10Z',leather(47))
      line('M-48-4L36-10',edge,2)
      line('M17-48L-19-9 24 32','#e5d4ac')
      p('M17-50Q18-26 35-9Q21 16 24 33Q15 7 26-9Q13-26 17-50Z',steel(29))
      return
    }
    p('M-14-105Q-5-89 5-88Q40-46 6-12L6 12Q40 46 5 88Q-5 89-14 105L-8 85Q26 44-2 14V-14Q26-44-8-85Z',gold(24))
    p('M-7-83Q28-45 4-17Q34-42-7-83M-7 83Q28 45 4 17Q34 42-7 83',ink,null)
    p('M-5-20L12-26 5-10 5 10 12 26-5 20Z',steel(8))
    line('M-3-15L6-18M-3 15L6 18',edge,2)
  }
  function string() {
    const grip=weapon.hand, pull=off.hand
    const t=r.draw
    const tip=(s:number)=>({x:grip.x-13*Math.cos(angle)-s*102*Math.sin(angle),
      y:grip.y-13*Math.sin(angle)+s*102*Math.cos(angle)})
    const start=tip(-1), end=tip(1)
    const f=t*(1-Math.min(1,Math.max(0,((opts.attack??0)-.43)*10)))
    const nock={x:(start.x+end.x)*.5*(1-f)+pull.x*f,y:grip.y*(1-f)+pull.y*f}
    c.beginPath(); c.moveTo(start.x,start.y)
    c.lineTo(nock.x,nock.y); c.lineTo(end.x,end.y)
    c.strokeStyle='#ffecbf'; c.lineWidth=1.05; c.stroke()
    if (f>.25) {
      c.save(); c.globalAlpha*=Math.min(1,(f-.25)*2)
      at(nock,Math.atan2(grip.y-nock.y,grip.x-nock.x))
      line('M-5 0H131',ink,3.4)
      line('M-5 0H131',cream,1.5)
      p('M-2 0L-9-5 9-4 16 0 9 4-9 5Z',accent)
      p('M124 0L120-6 138 0 120 6Z',gem)
      c.restore(); c.restore()
    }
  }
  function torso() {
    c.save()
    c.transform(1,0,-tilt,1,shift+143*tilt,drop)
  }
  function cape() {
    c.save()
    c.translate(0,52); c.scale(1,Math.min(1,(246-drop)/234)); c.translate(0,-52)
    paintCape(c,role,wind,back)
    c.restore()
  }
  const scale=height/300
  c.save()
  c.translate(x,y-height)
  c.scale(opts.flip?-scale:scale,scale)
  c.lineCap=c.lineJoin='round'
  torso()
  paintLocks(c,role,wind,back)
  if (!back) cape()
  c.restore()
  arm(weapon,true)
  at(weapon.hand,angle)
  if (yan||bolt) bow()
  else lance()
  c.restore()
  hand(weapon.hand,true)
  leg(r.far,true)
  leg(r.near,false)
  torso()
  // Keep long hems above the floor on a change of elevation.
  c.save()
  c.translate(0,134); c.scale(1,Math.max(.62,1-drop/155)); c.translate(0,-134)
  paintTails(c,role,wind,back)
  c.restore()
  p('M-8 26L8 27 10 51 18 59-13 62-7 49Z',hero?shine(9,'#642f2d','#a75b47',su?'#c98a67':'#f8bc87'):fabric(10))
  paintCoat(c,role,wind,back)
  if (back) cape()
  c.restore()
  arm(off,false)
  if (yan) string()
  hand(off.hand,false)
  if (lin||king) buckler()
  torso()
  paintHead(c,role,wind,back)
  c.restore()
  c.restore()
}

// At board scale keep only eight idle samples per role. Moving actors and
// full-body views use continuous poses at the actual requested resolution.
const atlas=new Map<string,HTMLCanvasElement>()
const lastIdle=new Map<string,number>()
const rolesOnBoard=new Set(['lin','yan','su','raider','bolt','guard','priest','king'])
let motion:HTMLCanvasElement | undefined

function layer(width:number) {
  const image=document.createElement('canvas')
  image.width=width*2
  image.height=280
  return image
}

function raster(image:HTMLCanvasElement,role:string,pose:Pose) {
  const ctx=image.getContext('2d',{willReadFrequently:true})!
  ctx.setTransform(2,0,0,2,0,0)
  ctx.clearRect(0,0,image.width/2,140)
  paintModel(ctx,role,50,120,stature,pose)
  return ctx
}

function idleFigure(role:string,index:number) {
  const key=role+index
  const cached=atlas.get(key)
  if (cached) return cached
  const image=layer(100)
  const ctx=raster(image,role,{phase:index*Math.PI/8.4})
  // The dark rim keeps fine weapons legible against a pale or lit tile.
  ctx.globalCompositeOperation='destination-over'
  ctx.shadowBlur=2.4
  ctx.shadowColor='#061728'
  ctx.drawImage(image,0,0,100,140)
  if (rolesOnBoard.has(role)) atlas.set(key,image)
  return image
}

// Visit the next breathing pose for each visible role before filling later poses.
// Never force work via a timeout. A missed sample is drawn on demand as usual.
export function warmFigures(roles:string[]):()=>void {
  if (typeof window==='undefined' || !window.requestIdleCallback) return () => {}
  const unique=[...new Set(roles.filter(role=>rolesOnBoard.has(role)))]
  const queue:{role:string,index:number}[]=[]
  for (let offset=1;offset<=8;offset++) {
    for (const role of unique) {
      const index=((lastIdle.get(role)??-1)+offset)%8
      if (!atlas.has(role+index)) queue.push({role,index})
    }
  }
  let cursor=0
  let handle:number | undefined
  function warm(deadline:IdleDeadline) {
    handle=undefined
    while (cursor<queue.length && deadline.timeRemaining()>=5) {
      const {role,index}=queue[cursor++]
      if (atlas.has(role+index)) continue
      idleFigure(role,index)
      break
    }
    if (cursor<queue.length) handle=window.requestIdleCallback(warm)
  }
  if (queue.length) handle=window.requestIdleCallback(warm)
  return () => {
    cursor=queue.length
    if (handle!==undefined) window.cancelIdleCallback(handle)
    handle=undefined
  }
}

export function paintFigure(c:Ctx,role:string,x:number,y:number,phase:number,
                            attack:number,step:number,flip:boolean,extra:Pose={}) {
  let image:HTMLCanvasElement
  if (attack || step || extra.back) {
    image=(motion??=layer(150))
    raster(image,role,{phase,attack,step,...extra})
  } else {
    const index=(Math.round(phase*2.1*8/(Math.PI*2))%8+8)%8
    if (rolesOnBoard.has(role)) lastIdle.set(role,index)
    image=idleFigure(role,index)
  }
  c.save()
  c.translate(x,y)
  if (flip) c.scale(-1,1)
  c.drawImage(image,-50,-120,image.width/2,140)
  c.restore()
}
