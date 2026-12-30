import { turnLead, type Run } from './run.ts'

export type Key='left'|'right'|'up'|'down'
export const bindings:Record<string,Key> = {
  ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
  KeyA:'left',KeyD:'right',KeyW:'up',KeyS:'down',Space:'up'
}

export function swipe(dx:number,dy:number):Key|undefined {
  if (Math.max(Math.abs(dx),Math.abs(dy))<22) return
  if (Math.abs(dx)>Math.abs(dy)*1.18) return dx<0?'left':'right'
  if (Math.abs(dy)>Math.abs(dx)*1.18) return dy<0?'up':'down'
}

// Signs on the bridge are visible before the input window. The HUD only
// asks for a direction once it is safe to consume horizontal input as a turn.
export function guide(run:Run) {
  const {seg, along, speed, inTurn, planned} = run
  const remaining=seg.length-along
  if (inTurn) {
    const dir=planned || seg.exit
    const fork=!dir
    return {
      next:fork?'fork':dir<0?'left':'right',
      direction:dir,eta:remaining/speed,
      symbol:fork?'←   →':dir<0?'«':'»',
      label:planned?'已锁定':fork?'选择岔路':dir<0?'左转':'右转',
      detail:planned?'自动收中':fork?'左 · 双倍日铢　右 · 护盾':'现在按方向或横滑',
      distance:planned?remaining:Math.max(0,remaining-turnLead),urgent:true,visible:true
    }
  }
  for(const i of seg.items) {
    if (i.taken || i.at<along || (i.kind!=='vault' && i.kind!=='duck' && i.kind!=='pillar')) continue
    const eta=(i.at-along)/speed
    const tower=i.kind==='pillar'
    const jump=i.kind==='vault'
    // A pair of towers can leave only the opposite outer lane free.
    let direction=0,steps=0
    if (tower) {
      const free=(lane:number)=>!seg.items.some(t=>t.kind==='pillar' && t.at===i.at && Math.abs(t.x-lane*1.62)<.9)
      if (!free(run.lane)) {
        const dest = free(0)?0:free(-1)?-1:1
        direction=Math.sign(dest-run.lane)
        steps=Math.abs(dest-run.lane)
      }
    }
    // Two consecutive bars of the same kind can be close enough that the
    // previous animation is still playing when the next cue appears.
    const progress=jump?run.jump:run.slide
    const projected=progress + eta / (jump ? .9 : .86)
    const covers=progress>0 && (jump ? 6*projected*(1-projected)>=.56 : projected>=.05 && projected<=.96)
    const busy=(run.jump || run.slide) && !run.recovering
    const needed=tower?!!direction:!covers && !run.queued
    const urgent=tower || (!busy && eta<.68)
    return {
      next:needed?i.kind:'none',eta,direction,
      symbol:tower?direction===-1?'←':'→':jump?'↑':'↓',
      label:tower?(steps>1?'横移两次':'横移避开'):jump?'跳跃':'滑铲',
      detail:urgent?(!tower && run.recovering?'现在按，落地接续':'现在行动'):'准备',distance:i.at-along,urgent,
      visible:!run.dash && needed && eta<(seg.index===0?1.65:1.32)
    }
  }
  return {next:'none',direction:0,eta:99,symbol:'',label:'',detail:'',distance:0,urgent:false,visible:false}
}

// A quadratic arc cuts across the square junction. The point and tangent
// expressed in the new bridge basis coincide with the old ones at u = .5.
export function corner(run:Run) {
  const halfPi=Math.PI/2
  const r = turnLead
  const before = run.seg.length - run.along
  const outgoing = run.previous && run.along < r
  const sign = outgoing ? run.lastTurn : before < r ? run.planned : 0
  const t = sign ? .5 + (outgoing ? run.along : -before) / (2*r) : 0
  const curve = (value:number) => value * value * (3 - 2 * value)
  const k = r * (outgoing ? 1-t : t) ** 2
  return {
    x:run.x + k * sign,
    z: -run.along + (outgoing ? -k : k),
    yaw:sign * (outgoing ? 1-curve(t) : -curve(t)) * halfPi,
    sign, t
  }
}
