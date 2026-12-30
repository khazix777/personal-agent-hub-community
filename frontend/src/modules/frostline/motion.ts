import { spinPeriod, type Run } from './run.ts'
import { clamp, launchHeight, threadEdge, threadHeight } from './trail.ts'

const turn = Math.PI*2
const smooth = (v:number) => v*v*(3-2*v)

// Hold the tangent through takeoff. Dropping it in a single tick used
// to kick the head and pole tips forward just as the boots left a lip.
export function skiTangent(r:Run,lip=r.air ? 0 : r.lip) {
  const slope=-Math.atan(r.trail.grade(r.s))
  if(r.air) return slope + r.takeoffPitch*(1-smooth(clamp(r.flightAge/.18,0,1)))
  if (!lip) return slope
  return slope+(r.next?.kind==='launch' ? .29*Math.sqrt(lip/launchHeight) : .23*Math.sqrt(lip/1.28))
}

// Kinematics for presentation only. The simulation owns scoring, hit tests,
// spin duration and the consequences of a late attempt.
export function createMotion() {
  let previous=0, stalled=false, rock=-1, side=0, lastTime=-1
  let turning=0, incomplete=false, pillar=0
  const frame={spin:0,grab:0,cross:0,time:0,lean:0,tuck:0,brake:0,air:0,flip:0,impact:0,crash:0,x:0}
  return (r:Run)=>{
    if (r.time<lastTime) {
      previous=turning=0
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
    const spin = r.freeride && r.air ? r.tricks.spin : 0
    // Both axes use the same terrain prediction for this frame.
    const airtime = fraction || spin ? r.airtime : 0
    frame.flip=0
    if(fraction>0) {
      const remaining=airtime/r.flipDuration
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
    frame.spin=frame.grab=frame.cross=0
    if(r.freeride && r.air) {
      const f=Math.abs(spin)/turn
      if(f>0) {
        const remaining=airtime/spinPeriod
        if(!turning || f<turning) incomplete=f+remaining<.94
        const angle=incomplete ? 1.78*(f+remaining)*Math.sin(Math.PI*f/(f+remaining))**2
          : turn*smooth(Math.max(f,1-remaining*2))
        // A positive right turn faces +x from the downhill -z direction.
        frame.spin=-Math.sign(spin)*angle
      }
      turning=f
      const lift=frame.air*smooth(clamp((r.height-.18)/.58,0,1))
      frame.grab=lift*smooth(r.tricks.grab)
      frame.cross=lift*smooth(r.tricks.cross)
    } else turning=0
    frame.x=r.x
    // A central impact glances off the rock's outside face. Latch the side of
    // the skid as the skis approach, so turning cannot flip the pose across it.
    const next=r.next, passed=r.trail.features[r.cursor-1]
    const f=next && next.s-r.s<3 ? next : passed
    if((f?.kind==='rock' || f?.kind==='thread') && Math.abs(r.s-f.s)<3) {
      const narrow=f.kind==='thread'
      const radius=narrow ? (threadEdge-f.radius)*.5 : f.radius
      const midpoint=r.trail.center(f.s)+f.offset
      if(rock!==f.s) {
        const projected=r.x-midpoint+(f.s-r.s)*Math.tan(r.yaw)
        pillar=narrow ? (Math.sign(projected)||1)*(f.radius+radius) : 0
        const approach=projected-pillar
        side=Math.abs(approach)<.14 ? -Math.sign(f.offset) : Math.sign(approach)
        rock=f.s
      }
      const dx=r.x-midpoint-pillar
      const push=smooth(clamp((3-Math.abs(r.s-f.s))/2.2,0,1))
      const contact=1-smooth(clamp(r.height/(narrow?threadHeight:1.3),0,1))
      frame.x+=side*push*contact*clamp(radius-side*dx,0,radius)*clamp((radius+.75-Math.abs(dx))/.75,0,1)
    } else rock=-1
    return frame
  }
}
