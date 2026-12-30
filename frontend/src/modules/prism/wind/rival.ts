import type { Axis, Button, Pad } from './input.ts'
import type { Fight, Fighter } from './fight.ts'
import { getMove } from './moves.ts'

export type Difficulty = 0 | 1 | 2
export const difficulties = ['习武','争锋','宗师']

// A snapshot of visible poses, meters and projectiles only. The controller has
// no access to future commands, raw pads, input buffers or the collision step.
function visible(p:Fighter) {
  return {
    kind:p.kind,x:p.x,y:p.y,face:p.face,meter:p.meter,guard:p.guard,pose:p.pose,
    attack:p.move?.id,age:p.age,hit:p.stun>0,defending:p.block>0,
    prone:p.down>0,rolling:p.roll>0
  }
}
export function observe(f:Fight,side:0|1) {
  const me=f.players[side]
  return {
    me:visible(me),foe:visible(f.players[side===0?1:0]),
    incoming:f.shots.filter(s=>s.side!==side && (me.x-s.x)*s.vx>0)
      .map(s=>({x:s.x,vx:s.vx,low:s.move.level==='low'}))
  }
}
type View=ReturnType<typeof observe>
const neutral:Pad={x:0,y:0}
const vector=(dir:number,face:number,button?:Button):Pad=>({
  x:(((dir-1)%3-1)*face) as Axis,y:(1-Math.floor((dir-1)/3)) as Axis, button
})
export class Rival {
  private rng:number
  private wait=0
  private pattern=''
  private repeats=0
  private unseen=0
  private sequence:Pad[]=[]
  private delayed:View[]=[]
  readonly rank:Difficulty
  plan='观察距离'
  constructor(rank:Difficulty,seed=419){
    this.rank=rank
    this.rng=seed>>>0
  }
  private chance(probability:number) {
    this.rng=(Math.imul(this.rng,1664525)+1013904223)>>>0
    return this.rng/4294967296<probability
  }

  // Issue one legal direction and at most one button edge per simulation tick.
  act(view:View):Pad {
    const rank=this.rank
    this.delayed.push(view)
    if(this.delayed.length<=[15,9,5][rank])return neutral
    const {me,foe,incoming}=this.delayed.shift()!
    const face=me.face
    const put=(dir:number,n=1,key?:Button)=>{
      for(let i=0;i<n;i++)this.sequence.push(vector(dir,face,i===0?key:undefined))
    }
    const strike=(key:Button,dir=5)=>put(dir,1,key)
    const motion=(code:string,key:Button)=>{
      for(let i=0;i<code.length;i++)put(Number(code[i]),1,i===code.length-1?key:undefined)
    }
    // Read repeated heavy attacks only when their *visible* windup reaches
    // this delayed controller. A change of rhythm or a feint clears the read.
    if(foe.attack && foe.age===1){
      const pattern=foe.attack.replace(/^nearH/,'h')
      this.repeats=this.pattern===pattern ? this.repeats+1 : 1
      this.pattern=pattern
      this.unseen=0
    }else if(!foe.attack && ++this.unseen>58)this.repeats=0
    if(me.hit || me.prone){
      this.sequence.length=0
      this.wait=0
      this.plan='稳住架势'
      return vector(this.chance(.5)?1:4,face)
    }
    if(this.sequence.length)return this.sequence.shift()!
    const gap=Math.abs(me.x-foe.x)
    const shot=incoming.find(s=>Math.abs(s.x-me.x)<Math.abs(s.vx)*23+76)
    const attack=foe.attack && getMove(foe.kind,foe.attack)
    const windup=attack && foe.age<=attack.startup+attack.active
    const press=windup && gap<=attack.reach+attack.travel+46
    const open=attack && !windup && !foe.hit
    const danger=!!shot || press
    const block=()=>put(shot?.low || attack && attack.level==='low'?1:4,[12,10,8][rank])
    const wave=getMove(me.kind,'wave')
    const ranged=wave.effect==='shot'
    if(me.attack || me.rolling || me.y>0)return neutral
    if(rank && this.repeats>=2 && ['hp','hk'].includes(this.pattern) && gap<269 &&
      !foe.prone && !foe.hit && !foe.y && this.chance(rank===1?.45:.69)){
      this.wait=0
      this.repeats=1
      if(me.kind===4 && !open){
        this.plan='读招返照'
        motion('623','lp')
      }else{
        this.plan='防重击再抢攻'
        if(!open)put(this.pattern==='hk'?1:4,8)
        if(gap>216)put(6,4)
        strike('lp')
        put(5,6)
        strike('hp')
        put(5,8)
        motion('236','hp')
      }
      return this.sequence.shift()!
    }
    if(this.wait>0){
      this.wait--
      if(!danger || rank===0 || this.wait%5!==0)return neutral
    }
    this.wait=[20,10,5][rank]+(this.chance(.3)?5:0)
    if(danger && this.chance([.2,.56,.8][rank])){
      if(shot && gap>330 && this.chance(.56)){
        this.plan='跃过飞行道具'
        put(9,8);put(6,8);strike('hk',6)
      }else if(attack && attack.level==='throw' || me.guard<18){
        this.plan='离地脱身'
        put(7,8)
      }else if(!shot && me.kind===4 && rank===2 && this.chance(.6)){
        this.plan='返照反制'
        motion('623','lp')
      }else{
        this.plan=shot?'防飞行道具':'看招防守'
        block()
      }
    }else if(foe.y>38 && gap<280 && rank && me.kind!==1){
      this.plan='迎击跳入'
      motion('623','hp')
    }else if(gap<176 && (foe.pose==='guard'||foe.pose==='lowGuard'||me.kind===1) && !foe.hit && !foe.defending && !foe.y){
      this.plan='近身破防'
      if(me.kind===1)motion('623','hp')
      else strike('throw')
    }else if(foe.prone && gap<235){
      this.plan='等候起身'
      put(1,7)
    }else if(gap<241 && !foe.prone){
      if(me.meter>=100 && this.chance([.03,.2,.44][rank])){
        this.plan='蓄势终结'
        motion('236236','hp')
      }else if(foe.pose==='lowGuard' && ![1,2,3].includes(me.kind)){
        this.plan='上段压制'
        motion('214','hk')
      }else if(rank && (open||this.chance(.47))){
        // A rehearsed string, still subject to hit confirmation, block and pushback.
        this.plan=open?'惩罚收招':'贴身连打'
        strike(gap<202?'lp':'lk')
        put(5,7)
        strike('hp')
        put(5,7)
        motion('236','lp')
        if(rank===2 && me.meter>=100 && this.chance(.52)){
          put(5,9);motion('236','hp')
        }
      }else{
        this.plan='探试下盘'
        if(this.chance(.5)) strike('hk',2)
        else strike(this.chance(.4)?'lk':'hp')
      }
    }else if(ranged && gap>360 && this.chance(me.kind===2?.74:.48)){
      this.plan='远程封路'
      if(me.meter>=100 && me.kind===2 && rank && this.chance(.5))motion('236236','hp')
      else if(me.kind===2 && this.chance(.41))motion('214','lk')
      else motion('236','lp')
    }else if(!ranged && gap<wave.travel+wave.reach && this.chance(.58)){
      this.plan='突进追击'
      motion('236','lp')
    }else if(gap<456 && this.chance(rank===0?.12:.24)){
      this.plan='跳入压制'
      put(9,9);put(6,10);strike('hk',6)
    }else if(me.kind===2 && gap<316 && this.chance(.55)){
      this.plan='撤步牵制'
      put(4,6);motion('214','lk')
    }else{
      this.plan='压近'
      if(rank && gap>370 && this.chance(.55)){put(6);put(5);put(6,14)}
      else put(6,Math.min(17,Math.max(5,Math.floor((gap-170)/7))))
      this.wait=rank===0?4:0
    }
    return this.sequence.shift()??neutral
  }
}
