import { beasts, levels, plants } from './catalog.ts'
import { tileHint, type Battle, type Enemy } from './battle.ts'
import { field, landscape } from './landscape.ts'
import { sprite } from './sprites.ts'

type Pen = CanvasRenderingContext2D
export type Cell = { row:number, col:number }
export const spade = -2
const X = (x:number) => 98 + 100*x
const Y = (y:number) => 40 + 100*y

export function position(c:HTMLCanvasElement, ev:PointerEvent) {
  const box = c.getBoundingClientRect()
  const x = ((ev.clientX - box.left) * 1000 / box.width - 98) / 100
  const y = ((ev.clientY - box.top) * 580 / box.height - 40) / 100
  return { x, y, col:Math.floor(x), row:Math.floor(y) }
}

function oval(c:Pen, x:number, y:number, w:number, h:number, color:string) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x,y,w,h,0,0,Math.PI*2)
  c.fill()
}

export function banner(canvas: HTMLCanvasElement, chapter:number) {
  const c = canvas.getContext('2d')!
  c.save()
  c.scale(canvas.width / 1200, canvas.height / 400)
  landscape(c,chapter)
  const pair = [[0,1],[7,8],[11,10],[13,12],[14,15]][chapter]
  for (const [i,id] of pair.entries()) {
    const x = i ? 1002 : 1117
    oval(c,x,370,79,14,'#18313550')
    sprite(c,'plant',id,x, i ? 299 : 310,i ? 178 : 151)
  }
  c.restore()
}

function bar(c:Pen,x:number,y:number,width:number,ratio:number,color:string) {
  c.fillStyle = '#203641'
  c.beginPath()
  c.roundRect(x-width/2,y,width,9,4)
  c.fill()
  c.fillStyle = color
  c.fillRect(x-width/2+2,y+2,(width-4)*Math.max(0,Math.min(1,ratio)),5)
}

// Only the dynamic layer runs each frame. The entire static scene is cached
// at the same pixel density as the battle surface and released on exit.
export function renderer(canvas:HTMLCanvasElement, b:Battle) {
  const c = canvas.getContext('2d', {alpha:false})!
  const level = levels[b.level]
  const bg = document.createElement('canvas')
  const ratio = Math.min(devicePixelRatio, 1.5)
  canvas.width = bg.width = Math.round(1000*ratio)
  canvas.height = bg.height = Math.round(580*ratio)
  const surface = bg.getContext('2d')!
  surface.scale(ratio,ratio)
  field(surface,level.chapter,level.rows,level.water)
  c.scale(ratio,ratio)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.textAlign = 'center'
  c.textBaseline = 'middle'

  // Reuse complete walk frames when a crowd fills the paths. Each creature
  // still moves at its own sub-tile position. Boss and attack motions stay live.
  const walk = new Map<number,HTMLCanvasElement>()
  function crowd(e:Enemy,x:number,y:number) {
    const phase = Math.floor((b.time*8 + e.row*.73) * 8/Math.PI) % 16
    const key = e.id*16 + phase
    let frame = walk.get(key)
    if (!frame) {
      frame = document.createElement('canvas')
      frame.width = frame.height = Math.round(100*ratio)
      const pen = frame.getContext('2d')!
      pen.scale(ratio,ratio)
      // Bake the ordinary shadow into each frame. Slowed, attacking and
      // boss units still use their full moving sprite and live shadow.
      oval(pen,50,50+85*.41,85*.38,10,'#1d263a47')
      sprite(pen,'beast',e.id,50,50,85,(phase+.5)*Math.PI/64)
      walk.set(key,frame)
    }
    c.drawImage(frame, x-50,y-50,100,100)
  }

  // A single next-row arrow hides simultaneous flanks. Count all scheduled
  // arrivals in the next five seconds, reusing the same five slots each frame.
  const incoming = new Uint8Array(5)
  function warnings() {
    if (b.nextRow < 0 || b.nextIn > 5) return
    incoming.fill(0)
    let bossRow = -1
    for (let i=b.cursor; i<b.schedule.length; i++) {
      const spawn = b.schedule[i]
      if (spawn.at > b.time + 5) break
      incoming[spawn.row]++
      if (beasts[spawn.id].boss) bossRow = spawn.row
    }
    const x = X(8.52) + Math.sin(b.time*7)*3
    c.font = 'bold 32px system-ui, sans-serif'
    for (const row of level.rows) {
      if (!incoming[row]) continue
      const y = Y(row+.5)
      c.fillStyle = bossRow === row ? '#a02b30' : '#2a253ce6'
      c.strokeStyle = bossRow === row ? '#ff927c' : '#ffde69'
      c.lineWidth = 4
      c.beginPath()
      c.moveTo(x-37,y)
      c.lineTo(x-17,y-24)
      c.lineTo(x+25,y-24)
      c.lineTo(x+25,y+24)
      c.lineTo(x-17,y+24)
      c.closePath()
      c.fill()
      c.stroke()
      c.fillStyle = '#fffbe2'
      c.fillText(String(incoming[row]),x+3,y+1,39)
    }
  }

  function tile(cell:Cell, color:string) {
    c.beginPath()
    c.roundRect(X(cell.col)+3,Y(cell.row)+3,94,94,14)
    c.fillStyle = color + '50'
    c.fill()
    c.lineWidth = 4
    c.strokeStyle = color
    c.stroke()
  }

  return (selected:number, hover?:Cell, guide?:Cell) => {
    c.drawImage(bg,0,0,1000,580)
    if (b.stormRow >= 0) {
      const y = Y(b.stormRow)
      c.fillStyle = '#fff8ab41'
      c.fillRect(X(0),y,800,100)
      c.strokeStyle = '#fff6cbae'
      c.lineWidth = 4
      for (let j=0;j<12;j++) {
        const x = X(0) + 740 - (b.time*205 + j*67) % 715
        const h = y + 14 + (j*49)%77
        c.beginPath()
        c.moveTo(x+40,h)
        c.lineTo(x,h)
        c.lineTo(x+9,h-6)
        c.stroke()
      }
    }
    if (level.chapter === 4 || level.chapter === 1) {
      for (let i=0;i<44;i++) {
        const snow = level.chapter === 4
        const y = (i*113 + (snow ? 52 : 9) * b.time)%580
        oval(c,i*23+Math.sin(b.time+i)*19, snow ? y : 580-y,2,2,snow ? '#ffffffbf' : '#fff39ede')
      }
    }
    warnings()
    if (guide) {
      c.globalAlpha = .8+Math.sin(b.time*5)*.2
      tile(guide,'#fff8b4')
      c.globalAlpha = 1
      const x = X(guide.col+.5), y = Y(guide.row+.5)
      c.font = 'bold 44px sans-serif'
      c.fillStyle = '#255543'
      c.fillText('+',x,y)
    }
    if (hover && hover.col>=0 && hover.col<8 && hover.row>=0 && hover.row<5) {
      const {row,col} = hover
      const valid = selected === spade ? b.units.some(u=>u.row===row && u.col===col)
        : selected >= 0 && !tileHint(b,selected,row,col)
      tile(hover,selected === -1 ? '#ffffff' : valid ? '#fffda9' : '#ff806b')
      if (valid && selected >= 0) {
        c.globalAlpha = .55
        sprite(c,'plant',selected,X(col+.5),Y(row+.5),86)
        c.globalAlpha = 1
      }
    }
    for (const u of b.units) {
      const x=X(u.x), y=Y(u.y)
      oval(c,x,y+35,36,9,'#15353048')
      if (u.flash>0) c.globalAlpha=.65
      sprite(c,'plant',u.id,x,y,86,b.time+u.col*.33,u.action*4)
      c.globalAlpha=1
      if (u.hp<u.maxHp) bar(c,x,y-46,62,u.hp/u.maxHp,'#8df479')
    }
    for (const e of b.enemies) {
      const boss=beasts[e.id].boss
      // Keep overlapping packs readable without moving their collision centers.
      // Speed is fixed per creature, so the offset stays stable through slows.
      const offset = boss ? -10 : (e.speed/beasts[e.id].speed - 1)*245
      const x=X(e.x), y=Y(e.y)+offset
      const size = boss ? 120 : 85
      const cached = b.enemies.length>18 && !boss && !e.action && !e.slow
      if (!cached) oval(c,x,y+size*.41,size*.38,10,e.slow>0 ? '#b2edffdd' : '#1d263a47')
      c.globalAlpha = e.hidden ? .39 : e.flash>0 ? .68 : 1
      if (cached) crowd(e,x,y)
      else sprite(c,'beast',e.id,x,y,size,b.time,e.action*5)
      c.globalAlpha = 1
      if (boss || e.hp<e.maxHp || e.armor>0) {
        const top = y-size*.53
        bar(c,x,top,boss ? 102 : 60,e.hp/e.maxHp,boss ? '#ffb83c':'#ff7373')
        if (e.armor>0) bar(c,x,top-9,boss ? 102 : 60,e.armor/Math.max(1,beasts[e.id].armor),'#92dfff')
      }
    }
    for (const shot of b.shots) {
      c.save()
      c.translate(X(shot.x),Y(shot.y))
      c.rotate(shot.angle)
      c.strokeStyle = '#304448'
      c.lineWidth = 2.4
      c.beginPath()
      c.moveTo(-28,0)
      c.quadraticCurveTo(8,-17,11,0)
      c.quadraticCurveTo(8,15,-28,0)
      c.fillStyle = plants[shot.id].color
      c.fill()
      c.stroke()
      oval(c,3,-2,4,2,'#fffde9')
      c.restore()
    }
    for (const fx of b.effects) {
      const x=X(fx.x), y=Y(fx.y), t=fx.life/fx.duration, radius=fx.radius*100*(1-t*.8)
      c.globalAlpha = .72*t
      c.strokeStyle = fx.color
      c.lineWidth = 2+6*t
      c.beginPath()
      c.arc(x,y,radius,0,Math.PI*2)
      c.stroke()
      for (let i=0; i<6; i++) {
        const a=i*Math.PI/3+t
        oval(c,x+Math.cos(a)*radius,y+Math.sin(a)*radius,5,5,fx.color)
      }
    }
    c.globalAlpha = 1
    for (const d of b.drops) {
      const x=X(d.x), y=Y(d.y)+Math.sin(b.time*5+d.x)*4
      oval(c,x,y,29,29,'#fffce174')
      c.fillStyle = '#68edff'
      c.strokeStyle = '#12516d'
      c.lineWidth=3
      c.beginPath()
      c.moveTo(x,y-27)
      c.bezierCurveTo(x-6,y-17,x-21,y-5,x-18,y+7)
      c.bezierCurveTo(x-13,y+27,x+13,y+27,x+18,y+7)
      c.bezierCurveTo(x+21,y-5,x+6,y-17,x,y-27)
      c.fill()
      c.stroke()
      oval(c,x-6,y-1,5,7,'#fff')
    }
  }
}
