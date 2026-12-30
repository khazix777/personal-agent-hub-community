import type { Battle, Fighter, Effect } from './battle'
import { REACH } from './battle'
import { Animator, heightScale, separation, stagePositions } from './animation'
import frames from './frames.json'
import { hues } from './relics'
import blade from './figure0.webp'
import guard from './figure1.webp'
import bow from './figure2.webp'
import twin from './figure3.webp'
import eclipse from './figure4.webp'

export const sheets = [blade, guard, bow, twin, eclipse]
const colors = [...hues.slice(0,3),'#ca89ff','#ffd175']
const foot = 675
const limit = (x:number, low=0, high=1)=>Math.max(low,Math.min(high,x))
const tau = Math.PI*2
type Context = CanvasRenderingContext2D

// One complete walking cycle for both fighters. Only cropped poses ever enter
// this pool. 20 × 400 × 400 RGBA pixels cost at most 12.21 MiB per duel.
const cellSize=400
const cellCount=20
interface Pose {
  context: OffscreenCanvasRenderingContext2D
  source: HTMLImageElement
  x: number
  y: number
  width: number
  height: number
}

class PoseCache {
  private recent=new Map<number,Pose>()
  private direct=typeof OffscreenCanvas==='undefined'

  get(source:HTMLImageElement,kind:number,frame:number) {
    if(this.direct) return
    const key=kind*frames[0].length+frame
    let pose=this.recent.get(key)
    if(pose) {
      this.recent.delete(key)
      if(pose.source===source) {
        this.recent.set(key,pose)
        return pose
      }
    }
    const [sx,sy,w,h,ox,oy]=frames[kind][frame]
    const scale=heightScale(kind)/180
    // Keep the exact scale and foot anchor, including their fractional parts.
    const x=Math.ceil(ox*scale), y=Math.ceil(oy*scale)
    const width=x+Math.ceil((w-ox)*scale), height=y+Math.ceil((h-oy)*scale)
    if(width>cellSize || height>cellSize) return
    if(!pose && this.recent.size===cellCount) {
      const [old,slot]=this.recent.entries().next().value!
      this.recent.delete(old)
      pose=slot
    }
    if(!pose) {
      const canvas=new OffscreenCanvas(cellSize,cellSize)
      const context=canvas.getContext('2d')
      if(!context) {
        this.direct=true
        return
      }
      canvas.addEventListener('contextlost',()=>{
        this.direct=true
        this.recent.clear()
      },{once:true})
      pose={context,source,x,y,width,height}
    } else {
      pose.context.clearRect(0,0,cellSize,cellSize)
      Object.assign(pose,{source,x,y,width,height})
    }
    pose.context.drawImage(source,sx,sy,w,h,x-ox*scale,y-oy*scale,w*scale,h*scale)
    this.recent.set(key,pose)
    return pose
  }
}

// Drawing-hand coordinates projected from the bow rig at each wind-up frame.
// The arrow is a light effect, attached to the serving until the damage tick.
const nocks=[
  [[30,-184],[15,-193],[-7,-206],[-18,-213],[-12,-213],[-1,-213],[4,-213]],
  [[30,-184],[19,-189],[2,-196],[-13,-202],[-18,-204],[-12,-207],[-2,-211],[4,-213]],
]
function arrow(c:Context,frame:number,color:string){
  const [x,y]=frame>=28?nocks[1][frame-28]:nocks[0][frame-16]
  c.save()
  c.translate(x,y-5)
  c.lineCap='round'
  c.beginPath()
  c.moveTo(1,0)
  c.lineTo(145,0)
  c.lineWidth=6
  c.strokeStyle=color+'a8'
  c.stroke()
  c.lineWidth=2
  c.strokeStyle='#fffce4'
  c.stroke()
  c.beginPath()
  c.moveTo(136,-7)
  c.lineTo(161,0)
  c.lineTo(136,7)
  c.lineTo(140,0)
  c.closePath()
  c.fillStyle='#fffce4'
  c.fill()
  c.restore()
}

function model(c:Context, cache:PoseCache, images:HTMLImageElement[], f:Fighter, x:number, frame:number, time:number, reduce:boolean) {
  const dir=f.side?-1:1, color=colors[f.kind]
  const cached=cache.get(images[f.kind],f.kind,frame)
  const [sx,sy,w,h,ox,oy]=frames[f.kind][frame]
  const scale=heightScale(f.kind)/180
  const pose=(shift=0)=>{
    if(cached) {
      const {context,x,y,width,height}=cached
      c.drawImage(context.canvas,0,0,width,height,shift-x,-y,width,height)
    } else {
      c.drawImage(images[f.kind],sx,sy,w,h,-ox*scale+shift,-oy*scale,w*scale,h*scale)
    }
  }
  c.save()
  // A cached pose is already filtered. Blit it on a pixel boundary.
  c.translate(cached?Math.round(x):x,foot)
  c.scale(dir,1)
  c.fillStyle='#031020aa'
  c.beginPath()
  c.ellipse(0,1,114,16,0,0,tau)
  c.fill()
  c.strokeStyle=f.side?'#ffa280':'#80fff2'
  c.lineWidth=3
  c.beginPath()
  c.ellipse(0,1,123,18,0,0,tau)
  c.stroke()
  if(f.dashTime && !reduce){
    for(let i=3;i>0;i--){
      c.globalAlpha=.22/i
      pose(-i*36*dir*f.dashDir)
    }
    c.globalAlpha=1
  }
  pose()
  if(f.action==='guard'||f.shield){
    c.lineWidth=5
    c.strokeStyle='#a0faff'
    c.fillStyle='#4dcaff38'
    c.beginPath()
    c.ellipse(46,-124,104,141,-.08,-1.48,1.5)
    c.stroke()
    c.fill()
  }
  if(f.casting){
    const r=23+43*(1-f.windup/f.duration)
    const tint=f.casting==='core'?hues[f.core]:color
    if(f.kind===2) arrow(c,frame,tint)
    c.translate(f.kind===2?148:104,f.kind===2?-213:-147)
    c.rotate(reduce?0:time*4)
    c.strokeStyle=tint
    c.lineWidth=4
    c.beginPath()
    c.arc(0,0,r,0,tau)
    c.stroke()
    c.strokeStyle='#fff6dc'
    for(let i=0;i<2;i++){
      c.rotate(Math.PI/4)
      c.strokeRect(-r*.7,-r*.7,r*1.4,r*1.4)
    }
  }
  c.restore()
}

function lane(c:Context,f:Fighter,origin:number,gap:number) {
  if(!f.casting && f.side) return
  const reach=f.casting?f.range:REACH[f.kind]
  const x=Math.max(0,origin+(f.side?-1:1)*separation(reach))
  const end=Math.min(x,1600)
  const color=f.side?f.casting==='skill'?'#ff6f45':'#ffc95d':gap<=reach?'#66ffcc':'#72c5f8'
  const y=f.side?714:741
  c.fillStyle=color+'47'
  c.fillRect(origin,y,end-origin,10)
  c.fillStyle=color
  c.fillRect(origin,y,(end-origin)*(f.casting?1-f.windup/f.duration:1),6)
  c.fillRect(end-3,y-8,6,24)
  if(f.side){
    c.beginPath()
    for(let i=0;i<4;i++){
      const xx=origin-35-i*32
      c.moveTo(xx,y-8)
      c.lineTo(xx-14,y+3)
      c.lineTo(xx,y+14)
    }
    c.strokeStyle=color
    c.lineWidth=4
    c.stroke()
  }
}

interface Flash extends Effect { born:number; row:number }
const labelAnchor = (e:Effect) => e.type==='cast' ? e.from : e.x
export class Theatre {
  private effects:Flash[]=[]
  private poses=new Animator()
  private cache=new PoseCache()
  private lastBattle?:Battle
  private lastContext?:Context
  private lastTime=-1
  private lastFall=0
  private lastReduced=false
  private effectsChanged=false
  private width=0
  private height=0

  add(event:Effect,time:number){
    if(event.type==='cast' && event.text==='普攻') return
    this.effectsChanged=true
    // A cast label appears above the caster. The following damage number
    // belongs to the target, even when both effects refer to the same attack.
    // Keep the newest label low and lift older ones so their upward movement
    // cannot make the two lines converge.
    if(event.text) {
      const x=labelAnchor(event)
      for(const e of this.effects) {
        if(e.text && time>=e.born && time-e.born<.78 && Math.abs(labelAnchor(e)-x)<154)e.row++
      }
    }
    this.effects.push({...event,born:time,row:0})
    if(this.effects.length>24) this.effects.shift()
  }

  draw(c:Context, images:HTMLImageElement[], b:Battle, reduced:boolean, fall=0) {
    // RAF may run faster than the fixed simulation. Sampling the same movement
    // twice would give a zero stride and insert an idle frame between two steps.
    // Practice can rewind b.time, and the knockout clip has its own clock.
    const repaint=this.lastBattle===b && this.lastTime===b.time && this.lastFall===fall
    if(repaint && !this.effectsChanged && this.lastContext===c && this.lastReduced===reduced &&
       this.width===c.canvas.width && this.height===c.canvas.height) return
    this.effectsChanged=false
    this.lastBattle=b
    this.lastContext=c
    this.lastTime=b.time
    this.lastFall=fall
    this.lastReduced=reduced
    this.width=c.canvas.width
    this.height=c.canvas.height
    const [hero,enemy]=[b.left[0],b.right[0]]
    c.clearRect(0,0,1600,840)
    const time=b.time+fall
    if(!reduced) {
      for(let i=0;i<32;i++){
        const x=(i*167.23+Math.sin(time+i)*19)%1600
        const y=657-(i*213.17+time*(15+i%21))%540
        c.fillStyle=i%2?'#ffeeae9c':'#94ffffb8'
        c.fillRect(x,y,2+i%3,3+i%5)
      }
    }
    const [left,right]=stagePositions(hero.x,enemy.x)
    const gap=enemy.x-hero.x
    lane(c,hero,left,gap)
    lane(c,enemy,right,gap)
    model(c,this.cache,images,enemy,right,this.poses.frame(enemy,right,time,reduced,fall,repaint),time,reduced)
    model(c,this.cache,images,hero,left,this.poses.frame(hero,left,time,reduced,fall,repaint),time,reduced)
    const project=(x:number)=>x+(Math.abs(x-hero.x)<Math.abs(x-enemy.x)?left-hero.x:right-enemy.x)
    let keep=0
    for(const e of this.effects){
      const age=time-e.born
      if(age<0 || age>=.78) continue
      this.effects[keep++]=e
      const combo=e.type==='combo'||e.type==='phase'
      const color=hues[e.element]??'#ffe5ae'
      const dir=e.side?-1:1
      const from=project(e.from), x=e.type==='cast'?from:project(e.x)
      if(age<.32 && (e.type==='hit'||e.type==='block'||e.type==='combo')) {
        const u=age/.32
        c.save()
        c.globalAlpha=(1-u)**.7
        c.translate(x,foot-132)
        c.scale(dir,1)
        if(Math.abs(from-x)>360){
          c.strokeStyle=color+'70'
          c.beginPath()
          c.moveTo((from-x)*dir,-28)
          for(let i=1;i<10;i++) c.lineTo((from-x)*dir*(1-i/10), -14+Math.sin(i*11)*13)
          c.lineTo(0,0)
          c.lineWidth=17
          c.stroke()
          c.strokeStyle='#fff'
          c.lineWidth=3
          c.stroke()
        }
        c.strokeStyle=color
        c.lineWidth=11*(1-u)+2
        c.beginPath()
        c.ellipse(-32,0,48+u*42,169,-.9,-1.6,1.5)
        c.stroke()
        c.lineWidth=3
        c.strokeStyle='#fffdda'
        c.stroke()
        if(!reduced){
          for(let i=0;i<(combo?30:16);i++){
            c.rotate(2.4)
            const r=18+(95+i%8*12)*u
            c.fillStyle=i%2?color:'#fff'
            c.fillRect(r,0,14+i%5*7,2+i%4)
          }
        }
        c.restore()
      }
      if(!e.text || e.type==='dash' || e.row>2) continue
      const font=combo?54:e.type==='hit'?46:32
      c.save()
      c.globalAlpha=limit((.78-age)*4)
      c.font='bold '+font+'px sans-serif'
      c.textAlign='center'
      c.lineJoin='round'
      c.lineWidth=8
      c.strokeStyle='#080e23e3'
      c.fillStyle=combo?'#fff0a0':e.type==='hit'?(e.side?'#ff9579':'#f2ffff'):color
      const tx=limit(x,145,1455), ty=372-e.row*59-(reduced?0:age*54)
      c.strokeText(e.text,tx,ty)
      c.fillText(e.text,tx,ty)
      c.restore()
    }
    this.effects.length=keep
  }
}
