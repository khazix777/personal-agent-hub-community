import { impact } from './flow'
import { lane } from './rig'
import { paintFigure, stature } from './figures'
import { paintScene } from './scenery'
import { at, charts, project } from './terrain'
import type { BoardView, Piece } from './view'

const width = 1200, height = 760
const ink = '#092539', cream = '#fff3ca', gold = '#ffcb50'
const aqua = '#5affdf', red = '#ff644c'
const tau = Math.PI * 2
const clamp = (p: number) => Math.max(0, Math.min(1, p))
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const teamColor = (id: number) => id < 3 ? aqua : red
type Point = { x: number, y: number }
type Actor = Point & { unit: Piece, faceLeft: boolean, step: number, attack: number, dx:number, dy:number, guard:boolean }
type Brush = CanvasRenderingContext2D

function oval(c: Brush, x: number, y: number, w: number, h: number, fill: string,
              border?: string, weight = 1) {
  c.beginPath()
  c.ellipse(x, y, w, h, 0, 0, tau)
  c.fillStyle = fill
  c.fill()
  if (border) {
    c.strokeStyle = border
    c.lineWidth = weight
    c.stroke()
  }
}

function outline(c: Brush, path: Path2D, paint: string, weight: number) {
  c.lineWidth = weight
  c.strokeStyle = paint
  c.stroke(path)
}

function tile(c: Brush, pos: Point, path: Path2D, fill: string, edge: string, weight: number) {
  c.save()
  c.translate(pos.x, pos.y)
  c.fillStyle = fill
  c.fill(path)
  outline(c, path, edge, weight)
  c.restore()
}

function drawFloor(c: Brush, view: BoardView, points: Point[], pulse: number) {
  if (view.motion && !view.seals.length) return
  const full = new Path2D('M0-27L51 0 0 27-51 0Z')
  const inner = new Path2D('M0-21L40 0 0 21-40 0Z')
  const corners = new Path2D('M-18-18L0-28 18-18M-18 18L0 28 18 18M-36-9L-54 0-36 9M36-9L54 0 36 9')
  const lit = new Path2D('M-8 0L-2 6 10-7')
  for (const p of view.moves) tile(c, points[p], full, '#007d76a3', aqua, 2.2)
  for (const p of view.range) {
    tile(c, points[p], inner, '#e888186e', '#784214', 5)
    tile(c, points[p], inner, '#ffba330f', '#ffdc70', 2.5)
  }
  c.setLineDash([8, 5])
  for (const p of view.danger) {
    tile(c, points[p], full, '#b712274d', '#851f32', 4)
    tile(c, points[p], full, 'transparent', '#ff8774', 2)
  }
  c.setLineDash([])
  for (const p of view.seals) {
    const { x, y } = points[p]
    c.save()
    c.translate(x, y)
    oval(c, 0, 0, 28, 15, '#156b68c9', cream, 2)
    oval(c, 0, 0, 34 + 3 * pulse, 19 + 2 * pulse, 'transparent', aqua, 2)
    outline(c, lit, cream, 3)
    c.restore()
  }
  if (view.path.length > 1) {
    const route = new Path2D()
    for (const p of view.path) route.lineTo(points[p].x, points[p].y)
    outline(c, route, ink, 6)
    outline(c, route, '#d9fff0', 2.7)
    for (const p of view.path.slice(1)) {
      oval(c, points[p].x, points[p].y, 5, 5, aqua, ink, 2)
    }
  }
  if (view.aim) {
    const {from,to,blocked}=view.aim
    const a=points[from], b=points[blocked<0 ? to : blocked]
    const ray=new Path2D()
    ray.moveTo(a.x,a.y); ray.lineTo(b.x,b.y)
    c.setLineDash([6,5])
    outline(c,ray,ink,5)
    outline(c,ray,blocked<0 ? cream : red,2.5)
    c.setLineDash([])
    if (blocked>=0) tile(c,b,corners,'transparent',red,4)
  }
  for (const p of view.options??[]) {
    tile(c, points[p], corners, 'transparent', ink, 7)
    tile(c, points[p], corners, 'transparent', gold, 3)
  }
  if (points[view.cursor]) {
    tile(c, points[view.cursor], corners, 'transparent', '#684222', 7)
    tile(c, points[view.cursor], corners, 'transparent', cream, 4)
    tile(c, points[view.cursor], full, '#fff7be1c', gold, 1.5)
  }
}

function positions(view: BoardView, points: Point[], progress: number): Actor[] {
  const action = view.motion
  const target = view.units.find(u => u.id === action?.target)
  const hit = Math.sin(Math.PI * clamp((progress - impact) / .33))
  const alive = view.units.filter(u => u.hp > 0)
  const moving = action && action.path.length > 1
  const path = moving ? action.path : []
  const distance = progress * (path.length - 1)
  const i = Math.min(Math.floor(distance), path.length - 2)
  const t = moving ? distance - i : 0
  const occupants = (index: number) => alive.map(u => moving && u.id === action.id ? path[index] : u.pos)
  const from = occupants(i), to = occupants(i + 1)
  return alive.map((unit, index) => {
    const a = points[from[index]], b = points[to[index]]
    const x0 = a.x + lane(from[index], from, points)
    const x1 = b.x + lane(to[index], to, points)
    let x = mix(x0, x1, t), y = mix(a.y, b.y, t)
    // Keep the formation facing stable, stepping back or sideways at corners.
    const faceLeft = unit.id >= 3
    const dx = (x1 - x0) * 300 / stature * (faceLeft ? -1 : 1)
    const dy = (b.y - a.y) * 300 / stature
    let attack = 0, step = 0, guard = false
    if (action?.id === unit.id) {
      if (moving) step = t
      else {
        guard = action.target === unit.id && !action.skill
        attack = progress
      }
    } else if (action && unit.id === target?.id && action.value < 0 && !view.reduced) {
      x += hit * 4 * Math.sin(progress * 61)
      y -= hit * 4
    }
    return { x, y, faceLeft, attack, step, unit, dx, dy, guard }
  }).sort((a, b) => a.y - b.y)
}

// Prefer a bar directly above the head. When rows line up in projection, try the
// two sides and penalise collisions with other bars, faces and bodies in order.
function bars(actors: Actor[]) {
  const placed: Point[] = []
  for (const actor of actors) {
    let best = Infinity, mark = { x: actor.x, y: actor.y - 104 }
    const away = actor.x < width / 2 ? -1 : 1
    for (const dx of [0, 36 * away, -36 * away]) {
      const x = actor.x + dx, y = actor.y - (dx ? 87 : 104)
      let score = dx ? 1 : 0
      for (const p of placed) {
        if (Math.abs(p.x - x) < 43 && Math.abs(p.y - y) < 24) score += 100
      }
      for (const other of actors) {
        if (other === actor || Math.abs(other.x - x) >= 36) continue
        if (Math.abs(other.y - 83 - y) < 20) score += 30
        else if (other.y > y - 15 && other.y < y + 98) score += 4
      }
      if (score < best) {
        mark = { x, y }
        best = score
      }
    }
    placed.push(mark)
  }
  return placed
}

function drawParty(c: Brush, view: BoardView, actors: Actor[], marks:Point[], phase: number, pulse: number) {
  for (const { unit, x, y } of actors) {
    const active = unit.id === view.active
    oval(c, x - 4, y + 3, 28, 10, '#06122267')
    oval(c, x, y, 24, 10, '#08182dda', ink, 5)
    oval(c, x, y, 24, 10, 'transparent', teamColor(unit.id), 2.6)
    if (active) {
      oval(c, x, y, 31 + pulse * 2, 14 + pulse, 'transparent', '#6a401d', 5)
      oval(c, x, y, 31 + pulse * 2, 14 + pulse, 'transparent', gold, 3)
    }
  }
  for (const { unit, x, y, faceLeft, step, attack, dx, dy, guard } of actors) {
    if (unit.done && unit.id < 3 && unit.id !== view.motion?.id) c.globalAlpha = .88
    paintFigure(c, unit.role, x, y, (attack || step ? phase : Math.floor(phase * 5) / 5) + unit.id * .4, attack, step, faceLeft, { dx, dy, guard })
    c.globalAlpha = 1
  }
  for (const [index, { unit }] of actors.entries()) {
    const active = unit.id === view.active
    c.save()
    c.translate(marks[index].x, marks[index].y)
    c.fillStyle = ink
    c.strokeStyle = active ? gold : '#f4e2b4cb'
    c.lineWidth = active ? 2 : 1
    c.fillRect(-20, -4, 40, 8)
    c.strokeRect(-20, -4, 40, 8)
    let hp = unit.hp
    if (unit.id === view.motion?.target && (view.reduced || view.progress >= impact)) hp += view.motion.value
    c.fillStyle = teamColor(unit.id)
    c.fillRect(-18, -2, 36 * clamp(hp / unit.max), 4)
    if (active) {
      c.beginPath()
      c.moveTo(-6, -15 - pulse * 3)
      c.lineTo(6, -15 - pulse * 3)
      c.lineTo(0, -8 - pulse * 3)
      c.closePath()
      c.strokeStyle = ink
      c.lineWidth = 3
      c.stroke()
      c.fillStyle = gold
      c.fill()
    }
    const states = (unit.done && unit.id < 3 ? '✓' : '') + (unit.brace ? '盾' : '') +
      (unit.mark ? '破' : '') + (unit.root ? '缚' : '')
    if (states) {
      c.fillStyle = cream
      c.font = 'bold 13px sans-serif'
      c.strokeStyle = ink
      c.lineWidth = 4
      c.textAlign = 'center'
      const top = active ? -22 : -9
      c.strokeText(states, 0, top)
      c.fillText(states, 0, top)
    }
    c.restore()
  }
}

function effects(c: Brush, view: BoardView, actors: Actor[], progress: number) {
  const action = view.motion
  if (!action || action.path.length > 1) return
  const source = actors.find(a => a.unit.id === action.id)
  const goal = actors.find(a => a.unit.id === action.target)
  if (!source || !goal) return
  const healing = action.value > 0
  const guarding = action.target === action.id && !action.skill
  const ward = action.skill && action.value === 0
  const bow = source.unit.role === 'yan' || source.unit.role === 'bolt'
  const bright = healing || ward ? aqua : action.skill ? gold : teamColor(action.id)
  const p = clamp((progress - .43) / (impact-.43))
  if (source !== goal && p > 0 && p < 1 && !view.reduced) {
    const lead = Math.min(34, Math.abs(goal.x - source.x) * .6) * Math.sign(goal.x - source.x)
    const dx = goal.x - source.x - lead, dy = goal.y - source.y + (bow ? 20 : 12)
    const arc = bow ? 22 : 10
    const x = (t: number) => source.x + lead + dx * t
    const y = (t: number) => source.y - (bow ? 68 : 60) + dy * t - arc * Math.sin(t * Math.PI)
    c.save()
    c.beginPath()
    for (let k = 0; k <= 8; k++) {
      const t = Math.max(0, p - .04 * (8 - k))
      c.lineTo(x(t), y(t))
    }
    c.strokeStyle = bright + '99'
    c.lineWidth = action.skill ? 9 : 6
    c.stroke()
    c.strokeStyle = cream
    c.lineWidth = 2
    c.stroke()
    c.translate(x(p), y(p))
    c.rotate(Math.atan2(dy - Math.PI * arc * Math.cos(p * Math.PI), dx))
    if (bow) {
      const arrow = new Path2D('M-23 0L0 0M-6-5L5 0-6 5Z')
      outline(c, arrow, ink, 5)
      outline(c, arrow, cream, 2.4)
    } else {
      oval(c, 0, 0, 7, 6, bright, cream, 2)
    }
    c.restore()
  }
  if (progress < impact) return
  const t = (progress - impact) / (1-impact)
  c.save()
  c.translate(goal.x, goal.y - 35)
  if (!view.reduced) {
    c.globalAlpha = 1 - t
    if (guarding || healing || ward) {
      oval(c, 0, 0, 27 + t * 15, 33 + t * 15, bright + '40', bright, 3)
      if (healing) {
        c.fillStyle = cream
        c.fillRect(-12, -3, 24, 6)
        c.fillRect(-3, -12, 6, 24)
      }
    } else {
      c.save()
      c.rotate((goal.faceLeft ? 1 : -1) * (.2 + t * .9))
      const slash = new Path2D('M-40 34Q-1-28 43-24Q7-16-40 34Z')
      c.fillStyle = cream
      c.fill(slash)
      outline(c, slash, bright, 3)
      const n = action.skill ? 10 : 6
      c.fillStyle = gold
      for (let i = 0; i < n; i++) {
        c.rotate(tau / n)
        c.fillRect(23 + t * 21, -1.5, 9, 3)
      }
      c.restore()
    }
  }
  c.globalAlpha = 1
  c.textAlign = 'center'
  c.font = 'bold 25px sans-serif'
  c.lineWidth = 5
  c.strokeStyle = ink
  c.fillStyle = healing ? aqua : guarding ? gold : '#ffead1'
  const message = guarding ? '防守' + (healing ? ' +' + action.value : '') :
    ward ? '防护 3' : healing ? '回复 +' + action.value :
    (action.skill ? '战技 ' : '') + '−' + Math.abs(action.value)
  const rise = view.reduced ? -95 : -90 - t * 25
  c.strokeText(message, 0, rise)
  c.fillText(message, 0, rise)
  c.restore()
}

export function createBoard(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d', { alpha: false })!

  const scenes=new Map<number,HTMLCanvasElement>()
  const positionsByStage = charts.map((_, chapter) =>
    Array.from({ length: 72 }, (_, p) => project(chapter, p)))
  let stage=-1, ratio=0, tick=-1
  let last:BoardView|undefined
  let actors:Actor[]=[], marks:Point[]=[]

  function draw(view: BoardView, seconds: number) {
    const zoom = canvas.parentElement?.classList.contains('magnified')
    const dpr = zoom ? 2 : Math.min(1.5, window.devicePixelRatio || 1)
    if (stage!==view.chapter) {
      stage=view.chapter
      scenes.clear()
      last=undefined
    }
    // Keep only the current chapter at overview and zoom resolution.
    let scene=scenes.get(dpr)
    if (!scene) {
      scene=document.createElement('canvas')
      scene.width=Math.round(width*dpr); scene.height=Math.round(height*dpr)
      const background=scene.getContext('2d',{alpha:false})!
      background.setTransform(dpr,0,0,dpr,0,0)
      paintScene(background,charts[stage],stage)
      if (scenes.size===2) scenes.clear()
      scenes.set(dpr,scene)
    }
    if (ratio!==dpr) {
      ratio=dpr
      canvas.width=scene.width; canvas.height=scene.height
      c.setTransform(dpr,0,0,dpr,0,0)
      c.lineCap=c.lineJoin='round'
      last=undefined
    }
    const nextTick=view.reduced ? 0 : Math.floor(seconds*5)
    if (last===view && !view.motion && nextTick===tick) return
    const points=positionsByStage[stage]
    const progress=view.reduced ? 1 : clamp(view.progress)
    const nextActors=positions(view,points,progress), nextMarks=bars(nextActors)
    // Restore a single region containing complete silhouettes. Clipping a
    // neighbour's antialiased ring midway through its stroke makes it shimmer
    // even if the neighbour is stationary. Include the previous pose and all
    // seals, the full projectile path, displaced bars and floating damage.
    let x0=0,y0=0,x1=scene.width,y1=scene.height
    if (last===view) {
      let l=width,r=0,t=height,b=0
      const touch=({x,y}:Point, left=110,top=185,bottom=50)=>{
        l=Math.min(l,x-left); r=Math.max(r,x+left)
        t=Math.min(t,y-top); b=Math.max(b,y+bottom)
      }
      for (const actor of actors) touch(actor)
      for (const actor of nextActors) touch(actor)
      const floor=(p:number)=>touch(points[p],62,35,35)
      for (const p of view.seals) floor(p)
      if (!view.motion) {
        for (const area of [view.moves,view.range,view.danger,view.path,view.options??[]]) {
          for (const p of area) floor(p)
        }
        if (view.cursor>=0) floor(view.cursor)
        if (view.aim && view.aim.blocked>=0) floor(view.aim.blocked)
      }
      x0=Math.max(0,Math.floor(l*dpr)); x1=Math.min(x1,Math.ceil(r*dpr))
      y0=Math.max(0,Math.floor(t*dpr)); y1=Math.min(y1,Math.ceil(b*dpr))
    }
    tick=nextTick
    last=view
    actors=nextActors; marks=nextMarks
    const phase=view.reduced ? 0 : view.motion ? seconds : tick/5
    const pulse=view.reduced ? 0 : .5+.5*Math.sin(tick*.52)
    const w=x1-x0,h=y1-y0
    if (w<=0 || h<=0) return
    c.save()
    c.resetTransform()
    c.drawImage(scene,x0,y0,w,h,x0,y0,w,h)
    c.setTransform(dpr,0,0,dpr,0,0)
    drawFloor(c,view,points,pulse)
    drawParty(c,view,actors,marks,phase,pulse)
    effects(c,view,actors,progress)
    c.restore()
  }

  function pick(chapter:number,clientX:number,clientY:number) {
    const rect=canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return {pos:-1,other:-1}
    const x=(clientX-rect.left)*width/rect.width, y=(clientY-rect.top)*height/rect.height
    const points=positionsByStage[chapter]
    let floor=-1, figure=-1
    for(let i=points.length-1;i>=0;i--) {
      const p=points[i]
      if (Math.abs(p.x-x)/55+Math.abs(p.y-y)/29<=1 && at(chapter,i)!=='~') { floor=i; break }
    }
    // Health bars and bodies are offset from tile centres. Keep the centre
    // available for a precise tile click and expose both choices on overlap.
    for(let i=actors.length-1;i>=0;i--) {
      const bar=marks[i],a=actors[i]
      const ring=Math.abs(a.x-x)/26+Math.abs(a.y-y)/14<=1
      const body=Math.abs(x-a.x)<=12 && y>=a.y-91 && y<a.y-10
      if (ring || body || (Math.abs(bar.x-x)<=22 && Math.abs(bar.y-y)<=7)) {
        figure=a.unit.pos; break
      }
    }
    if (figure<0 || floor===figure) return {pos:floor,other:-1}
    const precise=floor>=0 && Math.hypot(points[floor].x-x,points[floor].y-y)<6
    return precise ? {pos:floor,other:figure} : {pos:figure,other:floor}
  }
  return {draw,pick}
}
