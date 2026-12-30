import { GAP } from './fight.ts'

// Expand only the small interval between two close floor anchors. The
// projection is continuous through side changes and is strictly increasing,
// so it preserves every intersection of hit and hurt intervals. Actors retain
// their native size. All contact effects use the same screen coordinates.
export function projection(a:number,b:number){
  const gap=Math.abs(a-b)
  const extra=Math.max(0,230-gap)*.73*Math.min(1,gap/GAP)**2
  const mid=(a+b)*.5
  const slope=extra/(gap||1)
  const offset=extra*.5
  const left=Math.min(a,b),right=Math.max(a,b)
  return (x:number)=>x<=left?x-offset:x>=right?x+offset:x+(x-mid)*slope
}
