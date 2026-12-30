import { assisted, Reader, type Button, type Motion, type Pad } from './input.ts'
import { getMove, roster, type Move } from './moves.ts'

export const HP=1000, METER=300, GUARD=100, LIMIT=60*75
export const NEAR=200, GAP=152
const LEFT=104, RIGHT=1496, ROLL=25, DOWN=39, BUFFER=5
export type Side=0|1
export type Face=-1|1
export type Pose='idle'|'walk'|'crouch'|'jump'|'lp'|'lk'|'hp'|'hk'|'clp'|'clk'|'chp'|'chk'|'jp'|'jk'|'guard'|'lowGuard'|'hurt'|'down'|'roll'|'throw'|'rise'|'spin'
export interface Event {
  type:'start'|'hit'|'block'|'miss'|'break'|'counter'|'clash'|'land'|'jump'|'roll'|'reject'|'down'
  side:Side
  x:number
  y:number
  text:string
  move?:Move
  damage?:number
}
interface Intent { button:Button; motion?:Motion; low:boolean; until:number; rollDir?:number }
export interface Fighter {
  side:Side
  kind:number
  x:number
  y:number
  vx:number
  vy:number
  face:Face
  hp:number
  guard:number
  meter:number
  pose:Pose
  progress:number
  move:Move|null
  age:number
  block:number
  stun:number
  down:number
  roll:number
  run:boolean
  combo:number
  comboDamage:number
  reader:Reader
  dir:number
  // The fields below belong to this fighter's controller and simulation.
  // Public opponents should observe the pose and distance, not the reader.
  pending?:Intent
  direction:number
  tapFrame:number
  tapDir:number
  dash:number
  crouchAt:number
  jumpDir:number
  jumpAt:number
  jumpAge:number
  airUsed:boolean
  rollingDir:number
  retreat:number
  landing:number
  wake:number
  guardDelay:number
  lowGuard:boolean
  knock:number
  stepPhase:number
  serial:number
  contact:'hit'|'block'|''
  cancelUntil:number
  lastDamage:number
}
export interface Shot {
  side:Side
  move:Move
  serial:number
  x:number
  y:number
  vx:number
  power:number
}
export interface Fight {
  players:[Fighter,Fighter]
  shots:Shot[]
  events:Event[]
  frame:number
  elapsed:number
  stop:number
  winner:-1|0|1|2
  training:boolean
  stationary?:boolean
  infinite:boolean
}

function fighter(side:Side,kind:number):Fighter {
  return {
    kind,side,hp:HP,meter:100,guard:GUARD,x:side?1050:550,y:0,vx:0,vy:0,face:side?-1:1,
    pose:'idle',progress:0,move:null,age:0,block:0,stun:0,down:0,roll:0,run:false,
    combo:0,comboDamage:0,reader:new Reader(),dir:5,direction:5,tapFrame:-20,tapDir:0,dash:0,
    crouchAt:-20,jumpDir:0,jumpAt:-20,jumpAge:0,airUsed:false,rollingDir:0,retreat:0,landing:0,wake:0,
    guardDelay:0,lowGuard:false,knock:0,stepPhase:0,serial:0,contact:'',cancelUntil:-1,lastDamage:0,
  }
}

export function createFight(kindA:number,kindB:number):Fight {
  return {players:[fighter(0,kindA),fighter(1,kindB)],shots:[],events:[],
    frame:0,elapsed:0,stop:0,winner:-1,training:false,infinite:false}
}

const clamp=(value:number,low:number,high:number)=>Math.max(low,Math.min(high,value))
const toward=(p:Fighter,q:Fighter):Face=>p.x===q.x?p.face:p.x<q.x?1:-1
const distance=(p:Fighter,q:Fighter)=>Math.abs(p.x-q.x)
const length=(move:Move)=>move.startup+move.active+move.recovery-1
const isActive=(p:Fighter)=>!!p.move && p.age>=p.move.startup && p.age<p.move.startup+p.move.active
const light=(id:string)=>id==='lp'||id==='lk'||id==='clp'||id==='clk'
const jab=(id:string)=>id==='lp'||id==='clp'
const swept=(p:Fighter)=>!!p.move?.floor || p.move?.effect==='counter'

function notify(f:Fight,type:Event['type'],p:Fighter,text:string,move?:Move,
                x=p.x,y=p.y+220,damage?:number) {
  f.events.push({type,side:p.side,text,move,x,y,damage})
}

function pose(p:Fighter,clip:Pose,progress:number) {
  p.pose=clip
  p.progress=clamp(progress,0,1)
}

function release(p:Fighter) {
  p.move=null
  p.age=0
  p.contact=''
  p.cancelUntil=-1
}

function dummyGuard(f:Fight,p:Fighter) {
  return f.training && f.stationary && p.side===1 && (p.dir===4 || p.dir===1)
}

// Physical edges drive movement as well as motion detection, including taps
// that begin and end between display frames. Merely turning is never a tap.
function direction(f:Fight,p:Fighter,x:number,y:number) {
  const world=5+x-3*y
  if(world===p.direction)return
  if(world===4 || world===6) {
    if(p.direction===5 && p.tapDir===world && f.frame-p.tapFrame<=13) {
      p.dash=x===p.face?1:-1
      p.tapDir=0
    } else if(p.direction===5 || p.direction===4 || p.direction===6) {
      p.tapDir=world
      p.tapFrame=f.frame
    }
  }else if(world!==5)p.tapDir=0
  if(world>=7 && p.direction<7){
    p.jumpAt=f.elapsed
    p.jumpDir=x
  }
  if(world<=3)p.crouchAt=f.frame
  p.direction=world
}

function read(f:Fight,p:Fighter,q:Fighter,input:Pad) {
  // Turn before reading the first actionable tick, including the end of
  // a crossover roll. cool() consumes that last tick after the reader.
  const end=f.stop?0:1
  if((!p.move || end && p.age>=length(p.move)) &&
      p.roll<=end && p.retreat<=end && p.stun<=end && p.down<=end) {
    const face=toward(p,q)
    if(face!==p.face){
      p.tapDir=p.dash=0
      // Don't carry a completed directional command through a crossover.
      if(p.pending?.motion)p.pending=undefined
    }
    p.face=face
  }
  // A training dummy's held back direction follows a side switch before
  // reading the new pad. Releasing the direction exits this stance.
  if(dummyGuard(f,p) && input.x && input.y>=0 && input.x===p.face)
    input={...input,x:p.face===1?-1:1}
  const {dir,motion}=p.reader.read(input,p.face)
  p.dir=dir
  const button=input.button
  if(button){
    const punch=button==='lp'||button==='hp'
    const special=motion && (motion==='214'?!punch:punch) ? motion : undefined
    // A descending jump-in may queue a ground normal through landing lag.
    // No extra time on block, whiff, throw, roll or special.
    const link=p.y>0 && p.vy<0 && p.contact==='hit' && !special && button!=='throw' && button!=='roll'
    let until=f.elapsed+(assisted(input)?9:BUFFER)
    if(link)until=Math.max(until,p.cancelUntil+3)
    // Don't defer an expired hit cancel into a fresh post-recovery special.
    if(special && p.contact==='hit' && p.move && p.age<length(p.move))until=Math.min(until,p.cancelUntil)
    // During hit stop a repeated tap must not erase the buffered command.
    if(!f.stop || special || !p.pending?.motion || p.pending.until<=f.elapsed || p.pending.button!==button){
      p.pending={button,motion:special,low:input.y>0,until}
      if(button==='roll')p.pending.rollDir=input.x||p.face
    }
  }
  if(input.trail)for(const d of input.trail)direction(f,p,d.x,d.y)
  direction(f,p,input.x,input.y)
  if(dir<=3)p.crouchAt=f.frame
}

function choose(p:Fighter,gap:number,input:Intent) {
  const button=input.button
  if(button==='roll'||button==='throw')return button
  if(p.y>0)return 'j'+button
  const punch=button==='lp'||button==='hp'
  if(input.motion==='236236' && punch)return 'super'
  if(input.motion==='236' && punch)return 'wave'
  if(input.motion==='623' && punch)return 'rise'
  if(input.motion==='214' && !punch)return 'moon'
  if(input.low)return 'c'+button
  if(gap<=NEAR){
    if(button==='hp')return 'nearHp'
    if(button==='hk')return 'nearHk'
  }
  return button
}

// Cancels require a confirmed hit. A miss or blocked strike must recover.
// Crouch and stand share one chain rank, so changing stance cannot loop jabs.
function canCancel(f:Fight,p:Fighter,next:Move) {
  const last=p.move
  if(!last || p.combo>=7 || p.contact!=='hit' || f.elapsed>p.cancelUntil || swept(p) || p.y>0)return false
  if(!f.players[1-p.side].stun)return false
  if(last.type==='special')return next.type==='super'
  if(last.type!=='normal')return false
  if(next.type==='special'||next.type==='super')return true
  if(next.type!=='normal'||!light(last.id))return false
  return !light(next.id) || jab(last.id) && !jab(next.id)
}

function reject(f:Fight,p:Fighter,text:string,move?:Move) {
  p.pending=undefined
  notify(f,'reject',p,text,move)
}

function action(f:Fight,p:Fighter,gap:number) {
  const intent=p.pending
  if(!intent)return
  const id=choose(p,gap,intent)
  if(id==='roll'){
    if(p.move || p.y>0)return
    p.pending=undefined
    p.roll=ROLL
    p.rollingDir=intent.rollDir??p.face
    p.run=false
    notify(f,'roll',p,'回避')
    return
  }
  const move=getMove(p.kind,id)
  if(p.move && !canCancel(f,p,move))return
  if(p.y>0 && (p.airUsed || id==='throw'))return
  if(move.type==='super' && p.meter<100 && !f.infinite)return reject(f,p,'需要一格气',move)
  if(move.effect==='shot' && move.type!=='super' && f.shots.some(s=>s.side===p.side)){
    return reject(f,p,'飞行道具尚在场上',move)
  }
  p.pending=undefined
  p.serial++
  p.move=move
  p.age=0
  p.contact=''
  p.cancelUntil=-1
  p.run=false
  if(p.y>0)p.airUsed=true
  if(move.type==='super' && !f.infinite)p.meter-=100
  notify(f,'start',p,move.name,move)
}

function launch(f:Fight,p:Fighter,input:Pad) {
  const high=f.frame-p.crouchAt<=8 || p.run
  p.jumpAt=-20
  p.crouchAt=-20
  p.jumpAge=1
  p.airUsed=false
  p.vy=high?25.5:20.6
  p.vx=(input.x||p.jumpDir)*(high?11.8:8.5)
  p.run=false
  notify(f,'jump',p,high?'大跳':'跳跃')
}

function flight(f:Fight,p:Fighter,input:Pad) {
  if(!p.down && !p.stun && p.jumpAge<=5 && input.y>=0 && p.vy>11.5) {
    p.vy=11.5
    // The original jump already started. Shortening the arc costs no meter.
    p.vx*=.82
  }
  p.jumpAge++
  p.x+=p.vx
  p.y=Math.max(0,p.y+p.vy)
  p.vy-=1.05
  if(p.y>0)return
  p.vx=p.vy=p.jumpAge=0
  p.airUsed=false
  if(!p.down){
    p.landing=p.move?4:2
    release(p)
    pose(p,'crouch',.68)
  }
  notify(f,'land',p,'落地',undefined,p.x,0)
}

function animateAttack(f:Fight,p:Fighter,gap:number) {
  const m=p.move!
  const t=++p.age
  const activeEnd=m.startup+m.active-1
  const progress=t<m.startup ? .5*t/m.startup : t<=activeEnd ? .5 : .5+.5*(t-activeEnd)/m.recovery
  pose(p,m.clip as Pose,progress)
  if(t<=m.startup && m.travel){
    // Smooth acceleration into impact. Stop at the opposing torso.
    const ease=(x:number)=>x*x*(3-2*x)
    const stride=m.travel*(ease(t/m.startup)-ease((t-1)/m.startup))
    // Cap the stride against the same pre-step gap on both sides. Otherwise
    // a point-blank rush drags a stationary defender before actually hitting.
    p.x+=p.face*Math.min(stride,Math.max(0,gap-GAP))
  }
  if(t===m.startup && m.effect==='shot'){
    f.shots.push({side:p.side,move:m,serial:p.serial,x:p.x+p.face*(m.reach-42),
      y:p.y+(m.bottom+m.top)/2,vx:m.speed*p.face,power:m.type==='super'?2:1})
  }
  if(t===activeEnd+1 && !p.contact && m.effect!=='shot')notify(f,'miss',p,'落空',m)
}

function cool(f:Fight,p:Fighter) {
  if(p.move && p.age>=length(p.move))release(p)
  if(p.down && (p.down>12 || !p.y)){
    p.down--
    if(!p.down)p.wake=5
  }else if(p.wake)p.wake--
  if(p.stun)p.stun--
  if(p.block)p.block--
  if(p.landing)p.landing--
  if(p.retreat)p.retreat--
  if(p.roll)p.roll--
  // Restore a broken guard once the stagger ends. A second break cannot
  // be forced simply by timing a jab on the first actionable frame.
  if(!p.guard && !p.stun)p.guard=GUARD*.6
  if(p.guardDelay)p.guardDelay--
  else if(!p.stun && !p.block)p.guard=Math.min(GUARD,p.guard+.42)
  if(f.infinite)p.meter=METER
  if(f.training && !p.down && !p.stun && f.elapsed-p.lastDamage>70)p.hp=HP
  if(p.pending && f.elapsed>p.pending.until){
    const reason=p.stun||p.down?'受击硬直':p.block?'防御硬直':p.move&&!p.contact?'未命中，不能取消':'未到可行动帧'
    reject(f,p,reason)
  }
}

function advance(f:Fight,p:Fighter,gap:number,input:Pad) {
  const oldX=p.x
  p.x+=p.knock
  p.knock*=.72
  if(Math.abs(p.knock)<.2)p.knock=0
  const tap=p.dash
  p.dash=0
  if(p.y>0)flight(f,p,input)
  if(p.down){
    const progress=p.down<=12?p.down/12:(DOWN-p.down)/14
    pose(p,'down',progress)
    return
  }
  if(p.stun){
    pose(p,'hurt',.32+.68*(f.elapsed-p.lastDamage)/11)
    return
  }
  if(p.block){
    pose(p,p.lowGuard?'lowGuard':'guard',1)
    return
  }
  if(p.landing)return
  if(!p.move && !p.y && !p.roll && !p.retreat && f.elapsed-p.jumpAt<=4) {
    launch(f,p,input)
    flight(f,p,input)
  }
  if(!p.roll && !p.retreat)action(f,p,gap)
  if(p.move){
    animateAttack(f,p,gap)
    return
  }
  if(p.y>0){
    pose(p,'jump',.5-p.vy/48)
    return
  }
  if(p.roll){
    const phase=1-(p.roll-1)/(ROLL-1)
    p.x+=p.rollingDir*(p.roll>8?16:1.8*p.roll)
    pose(p,'roll',phase)
    return
  }
  if(dummyGuard(f,p)){
    p.run=false
    p.retreat=0
    pose(p,p.dir===1?'lowGuard':'guard',1)
    return
  }
  if(tap===-1 && !p.retreat)p.retreat=15
  if(p.retreat){
    p.x-=p.face*(p.retreat*.98)
    pose(p,'jump',1-p.retreat/15)
    p.run=false
    return
  }
  p.run=(p.run || tap===1) && p.dir===6
  if(input.y===1){
    pose(p,'crouch',p.pose==='crouch'?p.progress+.35:.35)
    return
  }
  if(input.x){
    const rate=roster[p.kind].speed*(p.run ? 2.1 : p.dir===4 ? .76 : 1)
    p.x+=input.x*rate
    p.stepPhase=(1+p.stepPhase+(p.x-oldX)*p.face/206)%1
    pose(p,'walk',p.stepPhase)
  }else pose(p,'idle',(f.elapsed%54)/54)
}

// Rolling and airborne fighters can change sides. Ease the pushbox back
// in as the feet return to the ground so a crossover cannot move the other
// fighter half a body width in a single tick.
function solidity(p:Fighter) {
  if(p.roll)return clamp((8-p.roll)/7,0,1)
  return clamp((144-p.y)/120,0,1)
}

function separate(a:Fighter,b:Fighter,sign:Face) {
  a.x=clamp(a.x,LEFT,RIGHT)
  b.x=clamp(b.x,LEFT,RIGHT)
  const width=GAP*Math.min(solidity(a),solidity(b))
  if(!width)return
  const left=sign===1?a:b
  const right=left===a?b:a
  if(right.x-left.x>=width)return
  left.x=clamp((right.x+left.x-width)/2,LEFT,RIGHT-width)
  right.x=left.x+width
}

const crouching=(p:Fighter)=>p.pose==='lowGuard'||p.pose.startsWith('c')
export interface Box { left:number; right:number; low:number; high:number }
export function hurtbox(p:Fighter):Box {
  return {left:p.x-42,right:p.x+42,low:p.y,high:p.y+(crouching(p)?190:312)}
}
export function hitbox(p:Fighter):Box|null {
  if(!isActive(p))return null
  const m=p.move!
  if(m.effect==='shot'||m.effect==='counter')return null
  const edge=p.x+(m.reach-42)*p.face
  return {left:Math.min(p.x,edge),right:Math.max(p.x,edge),low:p.y+m.bottom,high:p.y+m.top}
}

function overlap(a:Box,b:Box) {
  return a.left<=b.right && a.right>=b.left && a.high>=b.low && a.low<=b.high
}
interface Impact {
  p:Fighter
  q:Fighter
  move:Move
  serial:number
  x:number
  y:number
  guarded:boolean
  low:boolean
  interrupt:boolean
  chain:boolean
  reflected:boolean
  shot?:Shot
}

function probe(p:Fighter,q:Fighter,m:Move,serial:number,box:Box,shot?:Shot):Impact|undefined {
  if(q.down || q.wake || !overlap(box,hurtbox(q)))return
  const grab=m.level==='throw'
  if(grab && (q.y>0 || q.stun || q.block))return
  if(!grab && (q.roll>8 || q.retreat>11 || q.move && q.age<=q.move.safe))return
  const low=q.dir===1 || !!q.block && q.dir===5 && q.lowGuard
  const back=low || q.dir===4 || !!q.block && q.dir===5
  const defended=back && !q.y && !q.move && !q.stun && !q.roll && !q.retreat && !q.landing
  const guarded=!!(defended && !grab && (m.level==='mid'||(m.level==='low')===low))
  const x=clamp(q.x,box.left,box.right)
  const y=clamp((box.high+box.low)/2,q.y+4,q.y+(crouching(q)?185:300))
  const reflected=!grab && !shot && isActive(q) && q.move?.effect==='counter'
  if(reflected)return {p:q,q:p,move:q.move!,serial:q.serial,x:p.x,y:p.y+203,guarded:false,low:false,
    interrupt:true,chain:false,reflected:true}
  return {p,q,move:m,serial,x,y,guarded,low,interrupt:!!q.move && q.age<q.move.startup,
    chain:!!q.stun,reflected:false,shot}
}

function clash(f:Fight) {
  for(const s of f.shots)s.x+=s.vx
  for(let i=0;i<f.shots.length;i++){
    const a=f.shots[i]
    for(let j=i+1;j<f.shots.length;j++){
      const b=f.shots[j]
      if(!a.power || !b.power || a.side===b.side || Math.abs(a.x-b.x)>45)continue
      const height=(a.move.top-a.move.bottom+b.move.top-b.move.bottom)/2
      if(Math.abs(a.y-b.y)>height)continue
      const force=Math.min(a.power,b.power)
      a.power-=force
      b.power-=force
      notify(f,'clash',f.players[a.power?a.side:b.side],'抵消',undefined,(a.x+b.x)/2,(a.y+b.y)/2)
    }
  }
}

function collision(f:Fight,p:Fighter,q:Fighter):Impact|undefined {
  if(p.move && !p.contact){
    const box=hitbox(p)
    if(box){
      const contact=probe(p,q,p.move,p.serial,box)
      if(contact)return contact
    }
  }
  for(const shot of f.shots){
    if(shot.side!==p.side || !shot.power)continue
    const m=shot.move
    const box={left:shot.x-24,right:shot.x+24,low:m.bottom,high:m.top}
    const contact=probe(p,q,m,shot.serial,box,shot)
    if(contact)return contact
  }
}

function meter(p:Fighter,n:number) {
  p.meter=Math.min(METER,p.meter+n)
}

function impact(f:Fight,i:Impact) {
  const {p,q,x,y,move:m}=i
  if(i.shot)i.shot.power=0
  // A projectile may arrive long after its owner has started another action.
  // Only its own animation may gain a hit cancel.
  if(p.move && p.serial===i.serial){
    p.contact=i.guarded?'block':'hit'
    p.cancelUntil=f.elapsed+(p.y>0?8:m.type==='special'?15:12)
  }
  const normal=m.type==='normal'
  const superMove=m.type==='super'
  const soft=light(m.id)
  const grab=m.level==='throw'
  const force=normal?(soft?3:6):superMove?10:7
  const dir=toward(p,q)
  q.guardDelay=64
  q.lastDamage=f.elapsed
  f.stop=Math.max(f.stop,normal?(soft?5:8):superMove?14:10)
  q.knock=force*dir
  if(dir>0?q.x>RIGHT-25:q.x<LEFT+25)p.knock=-force*dir
  if(i.guarded){
    q.guard=Math.max(0,q.guard-(normal?(soft?10:21):superMove?48:32))
    const chip=normal?0:Math.min(q.hp-1,Math.floor(m.damage*.09))
    q.hp-=Math.max(0,chip)
    meter(q,7)
    if(!superMove)meter(p,6)
    p.combo=p.comboDamage=0
    if(q.guard){
      q.block=m.blockstun
      q.lowGuard=i.low
      q.run=false
      pose(q,i.low?'lowGuard':'guard',1)
      notify(f,'block',p,'防御',m,x,y,chip)
    }else{
      q.stun=33
      q.block=0
      pose(q,'hurt',.32)
      notify(f,'break',p,'崩防',m,x,y)
    }
    return
  }
  if(!i.chain)p.combo=p.comboDamage=0
  p.combo++
  const scale=Math.max(.36,1-.12*(p.combo-1))
  const damage=Math.round(m.damage*scale*(i.interrupt && !i.reflected?1.12:1))
  q.hp=Math.max(f.training?1:0,q.hp-damage)
  p.comboDamage+=damage
  if(!superMove)meter(p,normal?(soft?10:16):20)
  meter(q,normal?12:18)
  if(i.interrupt)notify(f,'counter',p,i.reflected?'返照':'截击',m,x,y)
  notify(f,'hit',p,'−'+damage,m,x,y,damage)
  release(q)
  q.roll=q.retreat=q.landing=q.block=q.dash=0
  q.run=false
  q.face=toward(q,p)
  q.tapDir=0
  q.jumpAt=-20
  if(m.floor || !q.hp || p.combo>=7 || q.y>0) {
    q.stun=0
    q.down=DOWN
    q.vy=grab?10:q.y>0?5:m.effect==='anti'?12:0
    q.vx=dir*(grab?8:4)
    if(q.vy)q.y=Math.max(1,q.y)
    notify(f,'down',p,'击倒',m,x,y)
    pose(q,'down',0)
  } else {
    q.stun=Math.max(10,m.hitstun+(i.interrupt?3:0)-Math.max(0,p.combo-3)*3)
    pose(q,'hurt',.32)
  }
}

function resolve(f:Fight,a:Fighter,b:Fighter) {
  clash(f)
  // Both contacts are sampled before either fighter loses their current move.
  const first=collision(f,a,b), second=collision(f,b,a)
  if(first?.move.level==='throw' && second?.move.level==='throw'){
    a.knock=-toward(a,b)*9
    b.knock=-a.knock
    a.contact=b.contact='block'
    f.stop=6
    notify(f,'clash',a,'拆投',undefined,(a.x+b.x)/2,193)
  }else if(first?.move.level==='throw')impact(f,first)
  else if(second?.move.level==='throw')impact(f,second)
  else {
    if(first)impact(f,first)
    if(second && (!first || first.p!==second.p))impact(f,second)
  }
  let count=0
  for(const shot of f.shots){
    if(!shot.power)continue
    if(shot.x<0 || shot.x>1600){
      notify(f,'miss',f.players[shot.side],'落空',shot.move)
      continue
    }
    f.shots[count++]=shot
  }
  f.shots.length=count
}

const idle:Pad={x:0,y:0}
const axis=(n:number)=>n===0 || n===1 || n===-1
const valid=(v:Pad)=>v && axis(v.x) && axis(v.y)
const buttons:Button[]=['lp','lk','hp','hk','roll','throw']
function checked(input:Pad){
  if(!valid(input))return idle
  const {button,trail}=input
  if(button!==undefined && !buttons.includes(button))return idle
  if(trail!==undefined){
    if(!Array.isArray(trail) || trail.length>12)return idle
    for(const d of trail)if(!valid(d))return idle
  }
  return input
}

export function step(f:Fight,a:Pad,b:Pad):void {
  if(f.winner!==-1)return
  a=checked(a)
  b=checked(b)
  f.frame++
  f.events.length=0
  const [left,right]=f.players
  read(f,left,right,a)
  read(f,right,left,b)
  // A real contact freezes stage, trajectories and animation, never the reader.
  if(f.stop>0){ f.stop--;return }
  f.elapsed++
  cool(f,left)
  cool(f,right)
  if(!left.stun && !left.down)right.combo=right.comboDamage=0
  if(!right.stun && !right.down)left.combo=left.comboDamage=0
  const sign=toward(left,right)
  // Near/far selection uses the same pre-movement separation on both sides.
  const gap=distance(left,right)
  advance(f,left,gap,a)
  advance(f,right,gap,b)
  separate(left,right,sign)
  resolve(f,left,right)
  if(f.training)return
  if(!left.hp || !right.hp || f.elapsed>=LIMIT)
    f.winner=left.hp===right.hp?2:left.hp>right.hp?0:1
}
