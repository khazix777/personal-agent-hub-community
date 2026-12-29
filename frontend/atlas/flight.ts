import {Vector3} from 'three'

export const headings = {
  front:['前',0,0], right:['右',Math.PI/2,0], back:['后',Math.PI,0], left:['左',-Math.PI/2,0],
  top:['上',0,Math.PI/2], bottom:['下',0,-Math.PI/2]
} as const
export type Heading=keyof typeof headings
export type Direction='KeyW'|'KeyS'|'KeyA'|'KeyD'|'KeyE'|'KeyQ'
export const directions:Record<Direction,string>={KeyW:'前进',KeyS:'后退',KeyA:'左移',KeyD:'右移',KeyE:'上升',KeyQ:'下降'}
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))
export const wrap=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle))

// The horizon is defined by the yaw even at the two poles, where lookAt
// with a fixed world up vector would have an ambiguous right axis.
export function basis(yaw:number,pitch:number) {
  const right=new Vector3(Math.cos(yaw),0,-Math.sin(yaw))
  const back=new Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
  return {right,back,up:new Vector3().crossVectors(back,right)}
}

export interface Barrier {position:Vector3,radius:number}

// Clip a swept segment against the near side of each visible object. The
// camera may always move away from an object dragged across its position.
export function travel(eye:Vector3,delta:Vector3,objects:Barrier[]) {
  const length=delta.length()
  if(!length) return eye.clone()
  const unit=delta.clone().divideScalar(length)
  let step=length
  const v=new Vector3()
  for(const item of objects) {
    v.subVectors(item.position,eye)
    const along=v.dot(unit)
    if(along<=0 || along-item.radius>=step) continue
    const discriminant=item.radius**2-(v.lengthSq()-along*along)
    if(discriminant>0) step=Math.min(step,Math.max(0,along-Math.sqrt(discriminant)-.01))
  }
  return eye.clone().addScaledVector(unit,step)
}

export function safeInterior(objects:Barrier[],aim?:Vector3) {
  if(!objects.length) return new Vector3()
  const center=new Vector3()
  for(const o of objects) center.add(o.position)
  center.divideScalar(objects.length)
  const offset=new Vector3()
  let best=center.clone(),score=-Infinity
  function consider(point:Vector3) {
    const back=aim?point.clone().sub(aim).normalize():new Vector3(0,0,1)
    const {right,up}=basis(Math.atan2(back.x,back.z),Math.asin(clamp(back.y,-1,1)))
    let gap=Infinity,front=0
    for(const o of objects) {
      offset.subVectors(o.position,point)
      gap=Math.min(gap,offset.length()-o.radius)
      if(gap<=.35) return
      const depth=-offset.dot(back)
      if(depth>0 && Math.abs(offset.dot(right))<depth*.78 && Math.abs(offset.dot(up))<depth*.44) {
        front++
        // A nearer object on the sightline would cover the selection.
        if(aim && aim!==o.position && depth<aim.distanceTo(point) &&
           offset.lengthSq()-depth*depth<o.radius*o.radius) return
      }
    }
    const proximity=aim?Math.abs(aim.distanceTo(point)-7)*.35:0
    const weight=Math.min(2,gap)+Math.min(6,front)*.7-proximity-point.distanceTo(center)*.16
    if(weight>score){score=weight;best=point}
  }
  // Convex combinations keep the eye inside the actual constellation.
  consider(center)
  for(const o of objects) for(const k of [.24,.48,.67]) consider(center.clone().lerp(o.position,k))
  // A single symbol or densely collocated imports may have no free interior.
  if(score===-Infinity) best.z=Math.max(...objects.map(o=>o.position.z+o.radius))+4
  return best
}

export class Pilot {
  readonly held=new Set<Direction>()
  readonly velocity=new Vector3()
  boost=false
  get moving(){return this.held.size>0||this.velocity.lengthSq()>.0001}
  stop(){this.held.clear();this.velocity.set(0,0,0);this.boost=false}
  step(eye:Vector3,yaw:number,pitch:number,objects:Barrier[],seconds:number,smooth:boolean) {
    const {back,right}=basis(yaw,pitch)
    const dt=clamp(seconds,0,.08)
    const has=(d:Direction)=>Number(this.held.has(d))
    const desired=right.multiplyScalar(has('KeyD')-has('KeyA')).addScaledVector(back,has('KeyS')-has('KeyW'))
    desired.y+=has('KeyE')-has('KeyQ')
    let distance=20
    for(const o of objects) distance=Math.min(distance,eye.distanceTo(o.position)-o.radius)
    // Opposing vertical controls cancel even at cos(π/2) ≈ 6e-17.
    if(desired.lengthSq()<1e-12) desired.set(0,0,0)
    desired.normalize().multiplyScalar(clamp(distance*.93+3.2,3,20)*(this.boost?2.4:1))
    this.velocity.lerp(desired,smooth?1-Math.exp(-15*dt):1)
    if(!this.moving) this.velocity.set(0,0,0)
    return travel(eye,this.velocity.clone().multiplyScalar(dt),objects)
  }
}
