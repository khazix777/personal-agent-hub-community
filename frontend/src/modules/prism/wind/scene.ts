import { projection } from './projection'
import { clips } from './clips'
import frames from './frames.json'
import { hitbox, hurtbox, type Box, type Event, type Fight, type Fighter } from './fight'
import { roster } from './moves'

type Context=CanvasRenderingContext2D
const ground=694, turn=Math.PI*2
const team=['#90f8fd','#ffb38e']

function ellipse(c:Context,x:number,y:number,w:number,h:number,color:string) {
  c.fillStyle=color
  c.beginPath()
  c.ellipse(x,y,w,h,0,0,turn)
  c.fill()
}
function flare(c:Context,x:number,y:number,r:number,tint:string) {
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,'#fffed6')
  g.addColorStop(.32,tint+'bb')
  g.addColorStop(1,tint+'00')
  c.fillStyle=g
  c.fillRect(x-r,y-r,r*2,r*2)
}
function label(c:Context,text:string,x:number,y:number,color:string,size:number){
  c.font='italic 900 '+size+'px "Noto Sans CJK SC",sans-serif'
  c.textAlign='center'
  c.lineJoin='round'
  c.lineWidth=6
  c.strokeStyle='#130e23'
  c.strokeText(text,x,y)
  c.fillStyle=color
  c.fillText(text,x,y)
}
function box(c:Context,b:Box|null,tint:string,project:(x:number)=>number){
  if(!b)return
  c.fillStyle=tint+'33'
  c.strokeStyle=tint
  c.lineWidth=3
  c.beginPath()
  c.rect(project(b.left),ground-b.high,project(b.right)-project(b.left),b.high-b.low)
  c.fill()
  c.stroke()
}

// A tapered wake. Several silhouettes share an axis, with per-style geometry.
function wake(c:Context,color:string,n:number,length:number,width:number) {
  for(let j=0;j<n;j++){
    const t=j%2?-1:1, v=(j+1)/n
    c.fillStyle=j===0?'#fff8c9':color+(j%3?'ad':'6e')
    c.beginPath()
    c.moveTo(0,t*v*width)
    c.quadraticCurveTo(-length*.28,t*v*width*1.5,-length*(1.1-v*.45),t*v*width*1.3)
    c.quadraticCurveTo(-length*.4,t*v*width*.6,0,0)
    c.fill()
  }
}
function skill(c:Context,p:Fighter,color:string){
  const m=p.move
  if(!m || p.progress<.15 || p.progress>.86)return
  const kick=p.pose.endsWith('k') || m.effect==='spin'
  const powered=m.type!=='normal'
  const superMove=m.type==='super'
  const lead=Math.min(1,p.progress*2)
  const size=superMove?2.3:powered?1.4:.72
  const y=-(m.top+m.bottom)*.5
  c.save()
  c.globalAlpha=(1-Math.abs(.5-p.progress)*2)*(powered?1:.77)
  if(kick || m.effect==='anti' || m.effect==='counter'){
    c.translate(34,y+(m.effect==='anti'?68:0))
    c.scale(1,m.level==='low'?.37:.95)
    c.rotate(m.effect==='anti'?-.68:.25)
    for(let i=0;i<3;i++){
      c.beginPath()
      c.arc(0,0,m.reach-83+i*13,1.25-lead*(powered?2.6:1.75),1.16+(i%2)*.23)
      c.strokeStyle=i===1?'#fffad1':color
      c.lineWidth=size*(i===1?4:8)
      c.stroke()
    }
  }else{
    c.translate((m.reach-65)*lead,y)
    c.rotate(m.effect==='grab'?-.38:-.06)
    wake(c,color,p.kind===3?9:5,(powered?210:103)*size,18*size)
    if(powered)flare(c,0,0,42*size,color)
  }
  c.restore()
}
function index(p:Fighter,end:number){
  const [base,n,hit]=clips[p.pose]
  if(p.pose==='idle'||p.pose==='walk')return base+Math.floor(p.progress*n)%n
  const t=p.move?(p.progress<=.5?p.progress*2*hit:hit+(p.progress*2-1)*(n-1-hit)):
    (p.pose==='down' && !p.hp?Math.max(end,p.progress):p.progress)*(n-1)
  return base+Math.round(t)
}
function projectile(c:Context,kind:number,x:number,y:number,dir:number,power:number,time:number) {
  const color=roster[kind].color
  c.save()
  c.translate(x,ground-y)
  c.scale(dir*power,power)
  flare(c,0,0,68,color)
  if(kind===2){
    for(let i=-1;i<=1;i++){
      c.beginPath()
      c.moveTo(-114,i*33)
      c.lineTo(-55,i*16)
      c.lineTo(-68,i*7)
      c.lineTo(36,0)
      c.lineTo(-55,i*25)
      c.fillStyle=i?'#70cbff':'#ffffff'
      c.fill()
    }
  }else if(kind===4){
    c.rotate(time*.1)
    for(let i=0;i<10;i++){
      c.rotate(turn/10)
      c.fillStyle='#ffd476'
      c.beginPath()
      c.moveTo(0,55)
      c.lineTo(8,21)
      c.lineTo(-14,21)
      c.fill()
    }
    ellipse(c,0,0,24,24,'#321852')
  }else{
    wake(c,color,8,174,30+5*Math.cos(time*.45))
    ellipse(c,0,0,21,14,'#fffbd1')
  }
  c.restore()
}

interface Flash { event:Event; age:number; tint:string }
function spark(c:Context,{event:e,age,tint}:Flash,reduce:boolean){
  const dust=e.type==='jump'||e.type==='land'||e.type==='roll'
  const guard=e.type==='block'||e.type==='clash'
  const color=guard?'#76eaff':e.type==='break'?'#ff4949':tint
  const t=age/16
  const x=Math.min(1520,Math.max(80,e.x)), y=ground-e.y
  c.save()
  c.translate(x,dust?ground:y)
  const size=e.move?.type==='super'?1.65:1
  c.scale(size,size)
  c.globalAlpha=Math.max(0,1-t)
  if(dust){
    for(let i=-3;i<=3;i++)ellipse(c,i*(t*37+14),-t*(i%2?21:39),24,7,'#ffddb94a')
  }else if(guard){
    c.beginPath()
    c.arc(0,0,32+t*58,0,turn)
    c.strokeStyle=color
    c.lineWidth=(1-t)*9
    c.stroke()
  }else if(!reduce){
    flare(c,0,0,93*(1-.5*t),color)
    for(let j=0;j<14;j++){
      c.rotate(2.25)
      const r=(j%3===1?115:88)*t
      c.fillStyle=j%2?'#ffeda8':color
      c.beginPath()
      c.moveTo(r+12,-5)
      c.lineTo(r+12,4)
      c.lineTo(r+(j%3===0?131:67)*(1-t),0)
      c.fill()
    }
  }
  c.restore()
  if(!dust){
    c.save()
    c.globalAlpha=Math.min(1,(30-age)/9)
    label(c,e.text,x+(e.side?-84:84),y-55-(reduce?0:age*2),guard?'#8ae9ff':'#fff3b2',34)
    c.restore()
  }
}

export class Scene {
  private flashes:Flash[]=[]
  private last=[{x:0,y:0},{x:0,y:0}]
  private superSide=-1
  private burst=0
  prepare(f:Fight){
    for(const p of f.players){
      this.last[p.side].x=p.x
      this.last[p.side].y=p.y
    }
  }
  events(f:Fight){
    if(this.burst)this.burst--
    for(let i=this.flashes.length-1;i>=0;i--){
      if(++this.flashes[i].age>=30)this.flashes.splice(i,1)
    }
    for(const e of f.events){
      if(e.type==='start' && e.move?.type==='super'){
        this.burst=25
        this.superSide=e.side
      }
      if(['hit','block','break','clash','jump','land','roll'].includes(e.type)){
        const x=projection(f.players[0].x,f.players[1].x)(e.x)
        this.flashes.push({event:{...e,x},tint:roster[f.players[e.side].kind].color,age:0})
        if(this.flashes.length>16)this.flashes.shift()
      }
    }
  }
  draw(c:Context,f:Fight,images:HTMLImageElement[],alpha:number,reduced:boolean,boxes:boolean,end=0){
    const t=boxes||f.stop||end?1:alpha
    const left=this.last[0].x+(f.players[0].x-this.last[0].x)*t
    const right=this.last[1].x+(f.players[1].x-this.last[1].x)*t
    const project=projection(left,right)
    c.clearRect(0,0,1600,840)
    c.save()
    if(!reduced && f.stop>1 && !end)c.translate(Math.sin(f.stop*2)*3,Math.cos(f.stop*1.5)*2)
    if(this.burst && !reduced){
      const p=f.players[this.superSide]
      c.save()
      c.globalAlpha=this.burst/25
      c.fillStyle='#0809229c'
      c.fillRect(0,0,1600,840)
      c.translate(project(p.x),ground-p.y-180)
      c.scale(p.face,1)
      c.globalAlpha*=.45
      wake(c,roster[p.kind].color,15,1300,147)
      c.globalAlpha*=1.7
      for(let i=0;i<9;i++){
        c.beginPath()
        c.strokeStyle=i%2?'#fffac2':roster[p.kind].color
        c.lineWidth=i%2?2:4
        c.moveTo(4,-i*6)
        c.quadraticCurveTo(-218,i*52,-984,i*90-238)
        c.stroke()
      }
      c.restore()
    }
    if(!reduced)for(let i=0;i<16;i++){
      const t=f.elapsed+i*284
      const x=(t*1.38+i*143)%1650-25, y=(t*.71+i*83)%705
      ellipse(c,x+22*Math.cos(t*.027),y,3+2*Math.sin(t*.08),1.8,'#ffcedb9e')
    }
    for(const p of f.players){
      const x=project(p.side?right:left),y=ground
      ellipse(c,x,y,119,14,'#100a158a')
      ellipse(c,x,y,84,9,'#0c061780')
      label(c,p.side?'CPU':'1P',x,ground+43,team[p.side],26)
    }
    const first=f.players[1].move||f.players[0].stun?0:1
    for(const i of [first,1-first]){
      const p=f.players[i]
      const prev=this.last[p.side]
      const x=project(p.side?right:left)
      const y=(prev.y+(p.y-prev.y)*t)*(p.hp?1:1-end)
      const [u,v,w,h,dx,dy]=frames[p.kind][index(p,end)]
      c.save()
      c.translate(x,ground-y)
      c.scale(p.face,1)
      c.drawImage(images[p.kind],u,v,w,h,-dx,-dy,w,h)
      skill(c,p,roster[p.kind].color)
      c.restore()
      if(boxes){
        box(c,hurtbox(p),'#7fdcff',project)
        box(c,hitbox(p),'#ff6746',project)
      }
    }
    for(const s of f.shots){
      projectile(c,f.players[s.side].kind,project(s.x),s.y,Math.sign(s.vx),s.power,f.elapsed)
      if(boxes)box(c,{left:s.x-24,right:s.x+24,low:s.move.bottom,high:s.move.top},'#ff6746',project)
    }
    for(const a of this.flashes)spark(c,a,reduced)
    c.restore()
  }
}
