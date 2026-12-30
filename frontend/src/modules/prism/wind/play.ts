import { createFight, HP, step, type Fight, type Side } from './fight.ts'
import { Rival, observe, type Difficulty } from './rival.ts'
import { roster, getMove, type Move } from './moves.ts'
import type { Button, Pad, Entry, Controls } from './input.ts'

export const modes=['单人对决','三人街机','连招训练'] as const
export const guards=['木桩','站防','蹲防','随机防'] as const
export const levels={mid:'中段',low:'下段',high:'上段',throw:'投技'}
export type Mode=0|1|2
export interface Setup {mode:Mode; order:[number[],number[]]; difficulty:Difficulty; seed:number}
export const symbols:Record<Button,string>={lp:'A',lk:'B',hp:'C',hk:'D',throw:'投',roll:'闪'}
const arrows='·↙↓↘←·→↖↑↗'
export function command(move:Move,face=1){
  return move.command.replace(/[1-9]/g,d=>arrows[face===1?+d:+d+(1-(+d-1)%3)*2])
}
// One concrete example per move, using the player's actual key bindings.
export function keys(move:Move,face:number,c:Controls){
  const down=c.binding('down')
  const front=c.binding(face===1?'right':'left')
  const back=c.binding(face===1?'left':'right')
  const punch=' + '+c.binding('lp')
  const wave=down+' › '+front
  switch(move.id){
    case 'wave':return wave+punch
    case 'moon':return down+' › '+back+' + '+c.binding('lk')
    case 'rise':return front+' › '+wave+punch
    case 'super':return wave+' › '+wave+punch
  }
  return move.command.replace('跳',c.binding('up')+' › ').replace('2',down+' + ')
    .replace(/[ABCD]$/,k=>c.binding((['lp','lk','hp','hk'] as const)['ABCD'.indexOf(k)]))
}
export function history(entry:Entry){
  return arrows[entry.dir]+(entry.button?symbols[entry.button]:'')
}

// Practice reads the same impact events as scoring. Returns to step one on
// interrupted strings, even if the right moves hit in separate combos.
export class Coach {
  target=0
  confirmed=0
  hint=''
  last?:Move
  status=''
  damage=0
  best=0
  success=false
  clear(index:number){
    this.target=index
    this.confirmed=this.damage=0
    this.hint=this.status=''
    this.last=undefined
    this.success=false
  }
  tick(f:Fight){
    const p=f.players[0]
    const combo=roster[p.kind].combos[this.target]
    const fail=(why:string)=>{
      this.hint=why
      this.confirmed=0
      this.success=false
    }
    if(this.confirmed && !this.success && !p.combo)fail('连击已断，命中停顿时输入下一招。')
    for(const e of f.events){
      if(e.side!==0)continue
      if(e.type==='start'){
        if(this.success)this.clear(this.target)
        this.last=e.move
        this.status='出招'
      }
      if(e.type==='block'||e.type==='break'||e.type==='miss'||e.type==='reject'){
        this.status=e.text
        fail(e.type==='miss'?'落空，靠近后再试。':e.type==='reject'?e.text:'被防住了，换木桩或先用投技。')
      }
      if(e.type==='hit' && e.move){
        this.status='命中'
        this.damage=p.comboDamage
        this.best=Math.max(this.best,p.combo)
        if(p.combo===1)this.confirmed=0
        if(e.move.id!==combo.ids[this.confirmed] || p.combo!==this.confirmed+1){
          fail('打出了「'+e.move.name+'」，请重置后从第一招开始。')
          continue
        }
        this.confirmed++
        this.success=this.confirmed===combo.ids.length
        if(this.success)this.hint='连段完成 · '+this.damage+' 伤害'
        else {
          const next=getMove(p.kind,combo.ids[this.confirmed])
          const cue=p.y>0?'落地接招，可提前按':next.type==='super'?'再前搓拳接':'已命中，接'
          this.hint=cue+'「'+next.name+'」'
        }
      }
    }
  }
}

export class Match {
  readonly setup:Setup
  readonly coach=new Coach()
  readonly index:[number,number]=[0,0]
  readonly rounds:{winner:number;hp:number[];kinds:number[]}[]=[]
  result:Fight['winner']=-1
  f:Fight
  rival:Rival
  guard=0
  free=true
  private stance=0
  private state:number
  constructor(setup:Setup){
    this.setup=setup
    this.state=setup.seed
    this.rival=new Rival(setup.difficulty,setup.seed)
    this.f=this.next()
  }
  private next(){
    const [a,b]=this.setup.order
    const f=createFight(a[this.index[0]],b[this.index[1]])
    if(this.setup.mode===2){
      f.training=true
      f.stationary=true
      f.infinite=this.free
      f.players[0].x=720
      f.players[1].x=880
    }
    return f
  }
  reset(target=this.coach.target){
    if(!this.f.training)return
    this.f=this.next()
    this.coach.clear(target)
  }
  private dummy():Pad{
    if(this.guard===3 && this.f.frame%55===0){
      this.state=(Math.imul(1664525,this.state)+1013904223)>>>0
      this.stance=(this.state>>>16)%3
    }
    const block=this.guard===3?this.stance:this.guard
    return {x:block?(this.f.players[1].face>0?-1:1):0,y:block===2?1:0}
  }
  tick(input:Pad){
    const f=this.f
    if(f.winner!==-1)return
    if(f.training)f.infinite=this.free
    step(f,input,f.training?this.dummy():this.rival.act(observe(f,1)))
    if(f.training)this.coach.tick(f)
    if(f.winner===-1)return
    this.rounds.push({winner:f.winner,hp:f.players.map(p=>p.hp),kinds:f.players.map(p=>p.kind)})
    const size=this.setup.mode===1?3:1
    const out=(side:Side)=>this.index[side]+Number(f.winner!==side)>=size
    if(out(0))this.result=out(1)?2:1
    else if(out(1))this.result=0
  }
  // Both sides advance on a tie. The survivor recovers only 12% of max hp,
  // and both teams keep their earned meter, including on a lost round.
  advance(){
    const {players,winner}=this.f
    if(this.result!==-1 || winner===-1)return false
    if(winner!==0)this.index[0]++
    if(winner!==1)this.index[1]++
    this.f=this.next()
    for(const p of this.f.players){
      const prev=players[p.side]
      if(p.side===winner)p.hp=Math.min(HP,prev.hp+120)
      p.meter=prev.meter
    }
    this.rival=new Rival(this.setup.difficulty,this.setup.seed+this.rounds.length*1337)
    return true
  }
}
