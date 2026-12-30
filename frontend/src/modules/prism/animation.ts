import type { Fighter } from './battle'

// Leave 224 px at the edge for backswing and widen encounters at point blank.
// Movement, damage and target selection stay
// in battle coordinates. Apply the same strictly increasing map to range cues.
export const separation=(gap:number)=>gap+Math.max(0,446-gap)*.5-Math.max(0,gap-940)*.5
export function stagePositions(left:number,right:number) {
  const width=separation(right-left)
  const x=Math.min(1376-width,Math.max(224,(left+right-width)/2))
  return [x,x+width]
}

const limit=(t:number)=>Math.max(0,Math.min(1,t))
const strike=(progress:number,impact:number,last:number)=>
  Math.round(progress<=.58 ? progress/.58*impact : impact+(last-impact)*(progress-.58)/.42)
export const heightScale=(kind:number)=>kind===4?169:153

export class Animator {
  private steps=new WeakMap<Fighter,{x:number,phase:number,moving:boolean}>()
  frame(f:Fighter,x:number,time:number,reduced:boolean,fall:number,repaint=false) {
    let step=this.steps.get(f)
    if(!step) {
      step={x,phase:0,moving:false}
      this.steps.set(f,step)
    }
    const dx=x-step.x
    if(!repaint || dx) step.moving=Math.abs(dx)>.01
    step.x=x
    // A hit still shows its damage effect, but cannot erase the contact pose,
    // dodge or guard. A real stun explicitly selects the hurt clip.
    const recoil=f.hurt && f.hp && !f.casting && !f.recovery && !f.dashTime && !f.braced
    const action=recoil && f.action!=='guard' && f.action!=='dash'?'hurt':f.action
    const p=limit(f.progress)
    // The planted foot moves 1.18 m per stride in the IK clip. Reverse on retreat
    // and stop cycling at the arena boundary or if the opponent blocks a step.
    const phase=action==='move'?step.phase+dx*(f.side?-1:1)/(1.18*heightScale(f.kind)):0
    step.phase=phase-Math.floor(phase)
    switch(action) {
      case 'move':
        return !reduced && step.moving ? 6+Math.round(step.phase*10)%10 : 0
      case 'idle': return reduced?0:Math.floor(time*4)%6
      case 'attack': return 16+strike(p,6,11)
      case 'skill': return 28+strike(p,7,13)
      case 'guard': return 42+Math.round(3*limit(f.braced/.09))
      case 'dash': return 46+Math.round(p*8)
      case 'hurt': return 55+Math.round(6*(f.hurt?limit(1-f.hurt/.14):p))
      case 'down': return 62+Math.round(7*limit(fall/.42))
    }
  }
}
