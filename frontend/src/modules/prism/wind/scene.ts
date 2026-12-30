import { projection } from './projection'
import { clips } from './clips'
import frames from './frames.json'
import { hitbox, hurtbox, type Box, type Event, type Fight, type Fighter } from './fight'
import { roster } from './moves'

type Context=CanvasRenderingContext2D
const ground=694, turn=Math.PI*2
const team=['#90f8fd','#ffb38e']
const gradients=new WeakMap<Context,Map<string,CanvasGradient>>()
const fonts=[26,34].map(n=>'italic 900 '+n+'px "Noto Sans CJK SC",sans-serif')
const ribbons=roster.map(({color})=>['#fff8c9',color+'ad',color+'6e'])

function ellipse(c:Context,x:number,y:number,w:number,h:number,color:string) {
  c.fillStyle=color
  c.beginPath()
  c.ellipse(x,y,w,h,0,0,turn)
  c.fill()
}
function flare(c:Context,r:number,tint:string) {
  let palette=gradients.get(c)
  if(!palette)gradients.set(c,palette=new Map())
  let g=palette.get(tint)
  if(!g){
    g=c.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,'#fffed6')
    g.addColorStop(.32,tint+'bb')
    g.addColorStop(1,tint+'00')
    palette.set(tint,g)
  }
  c.save()
  c.scale(r,r)
  c.fillStyle=g
  c.fillRect(-1,-1,2,2)
  c.restore()
}
function label(c:Context,text:string,x:number,y:number,color:string,size:number){
  c.font=fonts[size===26?0:1]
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
function wake(c:Context,kind:number,n:number,length:number,width:number) {
  for(let layer=2;layer>=0;layer--){
    c.fillStyle=ribbons[kind][layer]
    c.beginPath()
    for(let j=0;j<n;j++){
      if(layer!==(j===0?0:j%3?1:2))continue
      const v=(j+1)/n,y=(j%2?-1:1)*v*width
      c.moveTo(0,y)
      c.quadraticCurveTo(-length*.28,y*1.5,-length*(1.1-v*.45),y*1.3)
      c.quadraticCurveTo(-length*.4,y*.6,0,0)
    }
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
    wake(c,p.kind,p.kind===3?9:5,(powered?210:103)*size,18*size)
    if(powered)flare(c,42*size,color)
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
  flare(c,68,color)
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
    c.fillStyle='#ffd476'
    c.beginPath()
    for(let i=0;i<10;i++){
      c.rotate(turn/10)
      c.moveTo(0,55)
      c.lineTo(8,21)
      c.lineTo(-14,21)
    }
    c.fill()
    ellipse(c,0,0,24,24,'#321852')
  }else{
    wake(c,kind,8,174,30+5*Math.cos(time*.45))
    ellipse(c,0,0,21,14,'#fffbd1')
  }
  c.restore()
}

// Two paths per impact. Feather, spray, lightning, sickle, corona and leaf
// have distinct silhouettes without relying on colour alone.
const rays=[7,5,4,3,8,6], bend=[12,-24,0,41,0,-16], width=[7,13,6,9,5,8]
function shards(c:Context,k:number,color:string,t:number){
  const n=rays[k], b=bend[k]*(1-t), w=width[k]*(1-t)
  c.rotate(.14+b*.01)
  for(let layer=0;layer<2;layer++){
    c.rotate(Math.PI/n)
    c.fillStyle=layer?'#fff5c0':color
    c.beginPath()
    for(let j=0;j<n;j++){
      c.rotate(turn/n)
      const r=10+(j%2?116:90)*t, tip=r+(layer?58:j%2?97:127)*(1-t)
      const mid=(r+tip)*.5
      c.moveTo(r,-w)
      if(k===2){
        c.lineTo(mid,4)
        c.lineTo(mid,-15)
        c.lineTo(tip,8)
        c.lineTo(mid-8,17)
        c.lineTo(mid-8,9)
        c.lineTo(r,w)
      }else{
        c.quadraticCurveTo(mid,b-w,tip,0)
        c.quadraticCurveTo(mid,b+w,r,w)
      }
    }
    c.fill()
  }
}

class Flash {
  type:Event['type']='hit'
  text=''
  born=0
  x=0
  y=0
  face=1
  size=1
  kind=0
}
function spark(c:Context,a:Flash,age:number,reduce:boolean){
  const dust=a.type==='jump'||a.type==='land'||a.type==='roll'
  const guard=a.type==='block'||a.type==='clash'
  const color=guard?'#76eaff':a.type==='break'?'#ff4949':roster[a.kind].color
  const {x,y}=a
  if(age<16 && (!reduce || guard)){
    // Hold the core briefly inside the engine's hit stop. Never delay input.
    const t=reduce?0:dust||guard?age/16:Math.max(0,(age-2)/14)
    c.save()
    c.translate(x,dust?ground:y)
    c.scale(a.face*a.size,a.size)
    c.globalAlpha=1-t
    if(dust){
      c.fillStyle='#ffddb94a'
      c.beginPath()
      for(let i=-3;i<=3;i++){
        const dx=i*(t*37+14),dy=-t*(i%2?21:39)
        c.moveTo(dx+24,dy)
        c.ellipse(dx,dy,24,7,0,0,turn)
      }
      c.fill()
    }else if(guard){
      c.beginPath()
      c.ellipse(0,0,36+t*35,67+t*40,0,1.75,a.type==='block'?4.53:turn+1.75)
      c.strokeStyle=color
      c.lineWidth=(1-t)*10
      c.stroke()
      c.strokeStyle='#edffff'
      c.lineWidth=3
      c.stroke()
    }else{
      flare(c,90-46*t,color)
      if(!t)ellipse(c,0,0,132,3,'#fff9e0')
      shards(c,a.kind,color,t)
    }
    c.restore()
  }
  if(!dust){
    c.save()
    c.globalAlpha=Math.min(1,(30-age)/9)
    label(c,a.text,Math.max(58,Math.min(1542,x+a.face*84)),Math.max(42,y-55-(reduce?0:age*2)),
      guard?'#8ae9ff':'#fff3b2',34)
    c.restore()
  }
}

export class Scene {
  private flashes=Array.from({length:16},()=>new Flash())
  private first=0
  private next=0
  private last=[{x:0,y:0},{x:0,y:0}]
  private superSide=-1
  private burst=0
  private left=0
  private right=0
  private project=projection(0,0)
  private camera(left:number,right:number){
    if(this.left!==left || this.right!==right){
      this.left=left
      this.right=right
      this.project=projection(left,right)
    }
    return this.project
  }
  prepare(f:Fight){
    for(const p of f.players){
      this.last[p.side].x=p.x
      this.last[p.side].y=p.y
    }
  }
  events(f:Fight){
    if(this.burst)this.burst--
    while(this.first<this.next && f.frame-this.flashes[this.first%16].born>=30)this.first++
    for(const e of f.events){
      if(e.type==='start' && e.move?.type==='super'){
        this.burst=25
        this.superSide=e.side
      }
      switch(e.type){
        case 'hit':case 'block':case 'break':case 'clash':case 'jump':case 'land':case 'roll':break
        default:continue
      }
      const p=f.players[e.side], a=this.flashes[this.next++%16]
      if(this.next-this.first>16)this.first++
      const project=this.camera(f.players[0].x,f.players[1].x)
      a.born=f.frame
      a.type=e.type
      a.text=e.text
      a.kind=p.kind
      a.face=e.x===p.x?p.face:Math.sign(e.x-p.x)
      a.x=Math.min(1520,Math.max(80,project(e.x)))
      a.y=ground-e.y
      a.size=e.move?.type==='super'?1.65:e.type==='break'?1.28:
        e.type!=='hit'?1:e.move?.type!=='normal'?1.2:e.move.damage<60?.8:1
    }
  }
  draw(c:Context,f:Fight,images:CanvasImageSource[],alpha:number,reduced:boolean,boxes:boolean,end=0){
    const t=boxes||f.stop||end?1:alpha
    const left=this.last[0].x+(f.players[0].x-this.last[0].x)*t
    const right=this.last[1].x+(f.players[1].x-this.last[1].x)*t
    const project=this.camera(left,right)
    c.clearRect(0,0,1600,840)
    c.save()
    if(!reduced && !boxes && f.stop>1 && !end)c.translate(Math.sin(f.stop*2)*2,Math.cos(f.stop*1.5))
    if(this.burst && !reduced){
      const p=f.players[this.superSide]
      c.save()
      c.globalAlpha=this.burst/25
      c.fillStyle='#0809229c'
      c.fillRect(0,0,1600,840)
      c.translate(project(p.x),ground-p.y-180)
      c.scale(p.face,1)
      c.globalAlpha*=.45
      wake(c,p.kind,15,1300,147)
      c.save()
      c.scale(2,2)
      shards(c,p.kind,roster[p.kind].color,1-this.burst/25)
      c.restore()
      c.globalAlpha*=1.7
      for(let layer=0;layer<2;layer++){
        c.beginPath()
        c.strokeStyle=layer?'#fffac2':roster[p.kind].color
        c.lineWidth=layer?2:4
        for(let i=layer;i<9;i+=2){
          c.moveTo(4,-i*6)
          c.quadraticCurveTo(-218,i*52,-984,i*90-238)
        }
        c.stroke()
      }
      c.restore()
    }
    if(!reduced){
      c.fillStyle='#ffcedb9e'
      c.beginPath()
      for(let i=0;i<16;i++){
        const u=f.elapsed+i*284, r=3+2*Math.sin(u*.08)
        const x=(u*1.38+i*143)%1650-25+22*Math.cos(u*.027),y=(u*.71+i*83)%705
        c.moveTo(x+r,y)
        c.ellipse(x,y,r,1.8,0,0,turn)
      }
      c.fill()
    }
    for(const p of f.players){
      const x=project(p.side?right:left),y=ground
      ellipse(c,x,y,119,14,'#100a158a')
      ellipse(c,x,y,84,9,'#0c061780')
      label(c,p.side?'CPU':'1P',x,ground+43,team[p.side],26)
    }
    const first=f.players[1].move||f.players[0].stun?0:1
    for(let i=0;i<2;i++){
      const p=f.players[i?1-first:first]
      const prev=this.last[p.side]
      const x=project(p.side?right:left)
      const y=(prev.y+(p.y-prev.y)*t)*(p.hp?1:1-end)
      const [u,v,w,h,dx,dy]=frames[p.kind][index(p,end)]
      c.save()
      c.translate(x,ground-y)
      const trail=p.roll>8?p.rollingDir:p.progress<.5?p.face*Math.sign(p.move?.travel||0):0
      if(!reduced && trail){
        c.save()
        c.translate(-22*trail,p.roll?-88:-156)
        c.scale(trail,1)
        c.globalAlpha=.42
        wake(c,p.kind,4,200,p.roll?38:68)
        c.restore()
      }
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
    for(let i=this.first;i<this.next;i++){
      const a=this.flashes[i%16]
      spark(c,a,f.frame-a.born,reduced)
    }
    c.restore()
  }
}
