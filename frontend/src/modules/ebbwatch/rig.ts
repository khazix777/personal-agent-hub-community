// The bind lengths and joints are taken from the 300-unit Lin armature in sculpt.py.
// Measurements stay in model space. Projected limbs shorten as they turn in depth.
export const bind = { arm: 51.923, forearm: 43.977, thigh: 76.053, shin: 68.059,
  shoulder: 27, clavicle: 61, hip: 13, pelvis: 143, ankle: 287, sole: 300 }
export interface Point { x: number, y: number }
export interface Pose {
  phase?: number, attack?: number, guard?: boolean, step?: number, back?: boolean,
  flip?: boolean, dx?: number, dy?: number
}
const point = (x:number, y:number) => ({x,y})
const mix = (a:number, b:number, f:number) => a+(b-a)*f
function ease(a:number,b:number,t:number) {
  const f = Math.min(1,Math.max(0,(t-a)/(b-a)))
  return f*f*(3-2*f)
}
const envelope = (t:number,start:number,peak:number,hold:number,end:number) =>
  ease(start,peak,t)*(1-ease(hold,end,t))

// Solve two links without changing the bend branch at full extension.
function joint(a:Point, b:Point, u:number, v:number, side:number, fold:number) {
  const x=b.x-a.x, y=b.y-a.y, d=Math.hypot(x,y)
  const room=Math.max(0,(u+v)**2-d*d)
  const scale=Math.hypot(d,fold*Math.sqrt(room/(room+fold*fold)))/(u+v)
  const along=(d*d+(u*u-v*v)*scale*scale)/(2*d)
  const across=side*Math.sqrt(Math.max(0,u*u*scale*scale-along*along))
  return point(a.x+(x*along-y*across)/d, a.y+(y*along+x*across)/d)
}

// Two paired steps per tile. A stance foot cancels root translation exactly,
// including the projected rise/fall of a ramp. Swing feet clear the paving.
function stride(side:number, step:number, dx:number, dy:number) {
  const first = side*dx<0
  const [a,b,c,d,mid] = first ? [0,.26,.46,.82,.38] : [.18,.54,.74,1,.62]
  const f=ease(a,b,step), g=ease(c,d,step)
  const slide=mid*f+(1-mid)*g-step
  const lift=14*4*(f*(1-f)+g*(1-g))
  return { x:side*25+slide*dx, y:bind.ankle+slide*dy-lift, lift }
}
export function solve(role:string, pose:Pose={}) {
  const {step=0,dx=175,dy=0,phase=0,attack=0,guard=false}=pose
  const bow=role==='yan', bolt=role==='bolt', mage=role==='su'||role==='priest'
  const shield=role==='king'||role==='lin'
  const wave=Math.sin(phase*2.1)
  const gust=Math.sin(Math.PI*step)
  const wind=wave*(1-gust)-gust
  const ward=guard ? envelope(attack,0,.35,.66,1) : 0
  const strike=guard ? 0 : envelope(attack,.14,.42,.51,1)
  const gather=guard ? 0 : envelope(attack,0,.15,.15,.38)
  const draw=bow&&!guard ? envelope(attack,0,.33,.41,.63) : 0
  const sweep=role==='guard'||role==='raider'
  const shift=(mage||bow||bolt?4:15)*strike-7*gather-3*ward+Math.sign(dx)*gust*4
  const near=stride(-1,step,dx,dy), far=stride(1,step,dx,dy)
  const low=(ankle:Point,side:number)=>ankle.y-bind.pelvis-
    Math.sqrt((bind.thigh+bind.shin)**2-(ankle.x-shift-side*bind.hip)**2)
  // Soft reach limit keeps the knee away from the singular straight-leg
  // solution as the weight-bearing foot changes on stairs.
  const lower=(a:number,b:number)=>(a+b+Math.hypot(a-b,5))/2
  const drop=lower(lower(low(near,-1),low(far,1)),1.4+.9*wave+7*ward+6*strike+3*gather+3*gust)
  const tilt=.055*strike-.034*gather+.04*gust*Math.sign(dx)
  const body=(x:number,y:number)=>point(shift+x+(bind.pelvis-y)*tilt,drop+y)
  const face=body(3,21)
  const gesture=Math.sin(step*Math.PI*4)
  const grip=body(63+strike*(mage?13:bow?46:38)-5*gather+3*gesture,
    125-8*gust-strike*(sweep?21:bow?66:bolt?56:mage?37:31)-12*gather-9*ward+3*gesture)
  const free=body(shield?-24+46*ward+6*strike:bow?mix(-10,2,draw)+11*(strike-draw):
    bolt?6+13*strike:-17+41*strike-12*gesture+19*ward,
    shield?136-42*ward-10*strike:bow?142-strike*55-draw*28:bolt?124-47*strike:147-68*strike-34*ward)
  const angle=(sweep?.25:bow||bolt?.08:.044)+.045*gesture-.085*gather+
    strike*(mage?.24:bow||bolt?-.08:sweep?1.41:1.32)
  const leg=(ankle:Point,sign:number)=>{
    const hip=body(sign*bind.hip,bind.pelvis)
    return {hip,knee:joint(hip,ankle,bind.thigh,bind.shin,-1,sign===1?34:23),ankle}
  }
  const arm=(hand:Point,sign:number)=>{
    const shoulder=body(sign*bind.shoulder,bind.clavicle)
    const elbow=joint(shoulder,hand,bind.arm,bind.forearm+9,1,sign===1?51-(bow?29*strike:0):68)
    // As the archer opens his chest the string-side elbow comes towards
    // the viewer. Its projected length shortens beside the shoulder.
    if (bow && sign<0) {
      elbow.x=mix(elbow.x,shoulder.x-20,draw)
      elbow.y=mix(elbow.y,shoulder.y+4,draw)
      const reach=Math.min(1,(bind.forearm+9)/Math.hypot(hand.x-elbow.x,hand.y-elbow.y))
      elbow.x=mix(hand.x,elbow.x,reach)
      elbow.y=mix(hand.y,elbow.y,reach)
    }
    return {shoulder,elbow,hand}
  }
  return {face,shift,drop,tilt,wind,draw,strike,ward,angle,near:leg(near,-1),far:leg(far,1),
    weapon:arm(grip,1),off:arm(free,-1)}
}

// When consecutive tiles share a projected centre line, stagger their figures
// within the two diamonds. Keep the tile centre as the selection target.
export function lane(pos:number, occupants:number[], points:Point[]) {
  const a=points[pos]
  if (!occupants.some(p=>p!==pos && points[p].x===a.x && Math.abs(points[p].y-a.y)<95)) return 0
  return Math.floor(pos/9)%2 ? -13 : 13
}
