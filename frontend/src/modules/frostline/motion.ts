import type { Run } from './run.ts'
import { clamp } from './trail.ts'

const turn = Math.PI*2
const smooth = (v:number) => v*v*(3-2*v)

// Kinematics for presentation only. The simulation owns scoring, hit tests,
// spin duration and the consequences of a late attempt.
export function createMotion() {
  let previous=0, stalled=false, rock=-1, side=0, lastTime=-1
  const frame={time:0,lean:0,tuck:0,brake:0,air:0,flip:0,impact:0,crash:0,x:0}
  return (r:Run)=>{
    if (r.time<lastTime) {
      previous=0
      rock=-1
    }
    lastTime=r.time
    frame.time=r.time
    frame.lean=r.lean
    frame.tuck=r.tuck
    frame.brake=r.brake
    frame.air=smooth(clamp(Math.min(r.height*1.45,r.flightAge*5),0,1))
    // Absorb the landing over the first ~50 ms instead of instant compression.
    frame.impact=Math.min(r.impact,(1-r.impact)*5)
    frame.crash=Math.min(r.crash,(1-r.crash)*7)
    const fraction=r.rotation/turn
    frame.flip=0
    if(fraction>0) {
      const remaining=r.airtime/r.flipDuration
      if(previous===0 || fraction<previous) stalled=fraction+remaining<.94
      if(stalled) {
        // Throw the shoulders back but abandon the turn before hitting snow.
        const arc=fraction/(fraction+remaining)
        frame.flip=Math.min(1,fraction+remaining)*1.7*Math.sin(Math.PI*arc)**2
      } else {
        frame.flip=turn*smooth(Math.max(fraction,1-remaining*2))
      }
    }
    previous=fraction
    frame.x=r.x
    // A central impact glances off the rock's outside face. Latch the side of
    // the skid as the skis approach, so turning cannot flip the pose across it.
    const next=r.next, passed=r.trail.features[r.cursor-1]
    const f=next?.kind==='rock' && next.s-r.s<3 ? next : passed
    if(f?.kind==='rock' && Math.abs(r.s-f.s)<3) {
      const center=r.trail.center(f.s)+f.offset
      const dx=r.x-center
      if(rock!==f.s) {
        const approach=dx+(f.s-r.s)*Math.tan(r.yaw)
        side=Math.abs(approach)<.14 ? -Math.sign(f.offset) : Math.sign(approach)
        rock=f.s
      }
      const push=smooth(clamp((3-Math.abs(r.s-f.s))/2.2,0,1))
      const contact=1-smooth(clamp(r.height/1.3,0,1))
      frame.x+=side*push*contact*clamp(f.radius-side*dx,0,f.radius)*clamp(2.1-Math.abs(dx),0,1)
    } else rock=-1
    return frame
  }
}
