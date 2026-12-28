import { board, falcon, gradient, hostile, oval, poly, terrain } from './illustration.ts'
import { BEAM_ACTIVE, HEIGHT, WIDTH, type Flight, type Hostile, type Shot } from './flight.ts'
import { routes, waves } from './hangar.ts'

type Pen = CanvasRenderingContext2D
const enemyWidth = { scout: 39, dart: 37, manta: 59, prism: 52, lancer: 43, carrier: 92, boss: 177 }
const pickups = {
  gun: ['P', '#ffe471'], wing: ['W', '#77ffcc'], rocket: ['M', '#ffad6b'],
  chip: ['◆', '#ffc0ff'], cell: ['+', '#a9ff66'],
}

function shotIcon(kind: Shot) {
  const c = board(24, 96, 1.5)
  c.translate(12, 48)
  if (kind === 'red') {
    oval(c, '#740c3b', 0, 0, 7)
    oval(c, '#ff3551', 0, 0, 5.8)
    oval(c, '#ffebbe', 0, 0, 3.3)
  } else if (kind === 'star') {
    oval(c, '#44153d', 0, 0, 8)
    poly(c, '#ff7b48', -7,0, 0,-8, 7,0, 0,8)
    poly(c, '#fffaae', -4,0, 0,-5, 4,0, 0,5)
  } else if (kind === 'rocket') {
    poly(c, '#ffbe39', -3,4, 0,23, 3,4)
    poly(c, '#ff6856', -5,8, -3,-5, 0,-12, 3,-5, 5,8)
    oval(c, '#ffffff', 0, 0, 2, 6)
  } else {
    const color = kind === 'wing' ? '#ccff68' : '#45faff'
    const length = kind === 'laser' ? 47 : 14
    const w = kind === 'laser' ? 6 : 3
    oval(c, color + '63', 0, 0, w+3, length)
    oval(c, color, 0, 0, w, length)
    oval(c, '#f2ffff', 0, -1, w*.46, length-1)
  }
  return c.canvas
}

function label(c: Pen, text: string, x: number, y: number, color = '#ffffff', size = 16, align: CanvasTextAlign = 'center') {
  c.font = 'bold ' + size + 'px system-ui, sans-serif'
  c.textAlign = align
  c.fillStyle = color
  c.fillText(text, x, y)
}

function meter(c: Pen, x: number, y: number, w: number, fraction: number, color: string) {
  c.fillStyle = '#293654'
  c.fillRect(x, y, w, 6)
  c.fillStyle = color
  c.fillRect(x, y, w * fraction, 6)
}

export function createRenderer(canvas: HTMLCanvasElement, g: Flight) {
  const { p, stage } = g
  const density = p.high ? Math.min(2, Math.max(1.25, window.devicePixelRatio)) : 1
  canvas.width = Math.round(WIDTH * density)
  canvas.height = Math.round(HEIGHT * density)
  const c = canvas.getContext('2d', { alpha: false })!
  c.scale(density, density)
  const backdrop = terrain(stage, density, true)
  const mist = terrain(stage, density, false)
  const enemies = new Map<Hostile, HTMLCanvasElement>()
  for (const kind of Object.keys(enemyWidth) as Hostile[]) {
    const w = enemyWidth[kind]
    const tile = board(w, w, density)
    tile.translate(w / 2, w / 2)
    tile.scale(w / 216, w / 216)
    hostile(tile, kind, stage)
    enemies.set(kind, tile.canvas)
  }
  const pilot = board(62, 62, density)
  pilot.translate(31, 31)
  pilot.scale(.28,.28)
  falcon(pilot, p.frame, p.cannon)
  const icons = { red: shotIcon('red'), star: shotIcon('star'), wing: shotIcon('wing'),
    laser: shotIcon('laser'), fan: shotIcon('fan'), rocket: shotIcon('rocket') }
  const shadow = gradient(c,0,HEIGHT,'#00122d9c','#09163300','#00122d42')
  const tint = gradient(c,0,HEIGHT,'#ff3345a5','#ff334500','#ff3345a5')

  function scroll(tile: HTMLCanvasElement, speed: number) {
    const off = Math.floor((g.time * speed % HEIGHT) * density) / density
    c.drawImage(tile, 0, off, WIDTH, HEIGHT)
    c.drawImage(tile, 0, off - HEIGHT, WIDTH, HEIGHT)
  }

  function bullets(list: Flight['shots']) {
    for (const b of list) {
      if (b.y < (g.boss ? 83 : 59)) continue
      if (b.kind === 'wing' || b.kind === 'fan' || b.kind === 'rocket') {
        c.save()
        c.translate(b.x, b.y)
        c.rotate(Math.atan2(b.vx, -b.vy))
        c.drawImage(icons[b.kind], -12, -48, 24, 96)
        c.restore()
      } else c.drawImage(icons[b.kind], b.x-12, b.y-48, 24, 96)
    }
  }

  function renderPilot() {
    const { x, y, bank } = g.player
    c.save()
    c.translate(x,y)
    if (g.shield > 0 || g.invincible > 0) {
      c.lineWidth = g.invincible > 0 ? 3 : 1.4
      c.strokeStyle = g.invincible > 0 ? '#cafffb' : '#7feafeaa'
      oval(c, '#83ffff1c', 0, 0, 32 + 1.4*Math.sin(g.time * 6))
      c.stroke()
    }
    for (const d of [-1, 1]) {
      const tail = 42 + 6 * Math.cos(g.time * 54)
      poly(c, '#68ffff8a', 3*d,17, 10*d,17, 6*d,tail)
      poly(c, '#f9ffff', 4*d,17, 9*d,17, 6*d,tail-8)
      const wx = d * 41, wy = 10 + 3*Math.sin(g.time*6)
      poly(c, '#19314a', wx-9,wy+8, wx,wy-13, wx+9,wy+8)
      poly(c, '#dde7fe', wx-8,wy+6, wx,wy-11, wx+8,wy+6, wx,wy+2)
      oval(c, '#deff73', wx,wy+1, 3, 6)
    }
    c.rotate(bank*.15)
    if (g.invincible > 0 && Math.sin(g.time * 42) > 0) c.globalAlpha = .62
    c.drawImage(pilot.canvas,-31,-31,62,62)
    c.globalAlpha = 1
    oval(c, '#0b2150', 0,0,6)
    oval(c, '#fdffa0', 0,0,4)
    c.restore()
  }

  function warning(e: Flight['enemies'][number]) {
    if (!e.dive || e.dive.t <= 0) return
    const end = e.x + e.dive.x * (HEIGHT - e.y) / e.dive.y
    c.save()
    c.beginPath()
    c.moveTo(e.x, e.y)
    c.lineTo(end, HEIGHT)
    c.lineWidth = 32
    c.strokeStyle = '#ff562936'
    c.stroke()
    c.lineWidth = 2
    c.setLineDash([14, 8])
    c.lineDashOffset = e.dive.t * 126
    c.strokeStyle = '#ffbe86'
    c.stroke()
    c.restore()
    label(c, '▼', e.x, e.y + 40, '#fff396', 20)
  }

  function hud() {
    const route = routes[stage]
    c.fillStyle = '#07142bee'
    c.fillRect(0,0,WIDTH,55)
    label(c, '甲', 12,22,'#c1ffc2',15,'left')
    label(c, '盾', 12,44,'#7beaff',15,'left')
    meter(c,33,13,93,g.hp/g.maxHp,'#a4ffae')
    meter(c,33,35,93,g.shield/g.maxShield,'#59e5ff')
    label(c, String(Math.ceil(g.hp)),138,22,'#ebfff0',15,'left')
    label(c, String(Math.floor(g.shield)),138,44,'#edffff',15,'left')
    label(c, g.boss ? '旗舰' : '波次 ' + g.wave + '/' + waves, 240,22,'#e8fbff',17)
    label(c, g.boss ? '阶段 ' + g.phase : Math.ceil(g.length-g.time) + 's', 240,44,route.color,15)
    label(c, String(g.score).padStart(7,'0'), 464,24,'#ffffff',21,'right')
    label(c, '◆ ' + g.credits, 464,45,'#ffe492',15,'right')

    if (g.boss) {
      c.fillStyle = '#351438eb'
      c.fillRect(0,54,WIDTH,29)
      label(c, route.boss, 15,75,'#ffd8e6',17,'left')
      meter(c,74,66,339, Math.max(0,g.boss.hp/g.boss.max), '#ff5177')
      label(c, Math.max(0,Math.ceil(100*g.boss.hp/g.boss.max))+'%', 469,75,'#ffe4da',15,'right')
    } else {
      meter(c,0,53,WIDTH,g.time/g.length,route.color)
    }

    if (g.combo >= 3) {
      const y = g.boss ? 85 : 56
      poly(c, '#07142be0', 0,y, 114,y, 105,y+29, 0,y+29)
      label(c, g.combo + ' 连破', 52, y+21, '#ffdf77', g.comboTime > 2.1 ? 19 : 16)
      c.fillStyle = '#ffde6b'
      c.fillRect(0,y+27,104*g.comboTime/2.25,2)
    }
    const tip = stage === 0 && g.time < 6 ? '左右移动 · 黄点避弹' :
      stage === 0 && g.time > 10 && g.time < 14 ? '空格脉冲 · 清弹补盾' : ''
    if (g.toastTime > 0 || tip) {
      const y = g.player.y > 660 ? 92 : HEIGHT - 47
      c.fillStyle = '#04192ee3'
      c.fillRect(126,y,228,34)
      label(c, tip || g.toast, 240, y+24,'#cbff86',18)
    }
    if (g.banner > 0) {
      c.globalAlpha = Math.min(1, g.banner * 4)
      const y = g.player.y < 280 ? 502 : 190
      poly(c, '#07142ba8', 60,y, 434,y, 420,y+47, 46,y+47)
      const line = g.boss
        ? (g.phase === 1 ? '警报  /  旗舰 ' + route.boss : route.boss + '  /  阶段 ' + g.phase)
        : route.name + '  /  第 ' + g.wave + ' 波'
      label(c, line, 240,y+31,g.boss ? '#ffc9ab' : '#ffffff',22)
      c.globalAlpha = 1
    }
  }

  return () => {
    scroll(backdrop, 39 + stage * 7)
    if (p.high) scroll(mist, 105)
    c.fillStyle = shadow
    c.fillRect(0,0,WIDTH,HEIGHT)
    if (p.high) {
      c.fillStyle = '#d8fafa54'
      for (let i = 0; i < 26; i++) c.fillRect(i*179%WIDTH,(i*233 + g.time*(193+i*9))%HEIGHT,1.4,4+i%10)
    }
    if (g.burst > 0) {
      c.fillStyle = 'rgba(54,224,255,' + g.burst * .38 + ')'
      c.fillRect(0,0,WIDTH,HEIGHT)
    }
    for (const e of g.enemies) warning(e)
    bullets(g.shots)
    for (const e of g.enemies) {
      const w = enemyWidth[e.kind]
      if (e.flash > 0) c.globalAlpha = .67
      c.drawImage(enemies.get(e.kind)!, e.x-w/2, e.y-w/2,w,w)
      c.globalAlpha = 1
      if (e.kind === 'carrier') meter(c,e.x-29,e.y-45,58,e.hp/e.max,'#ffca5d')
      if (e.kind === 'boss' && g.phase >= 2) {
        const r = 18 + 5 * Math.sin(g.time*14)
        oval(c, '#ff504d8e', e.x,e.y,r)
        oval(c, '#fff9b2', e.x,e.y,7)
      }
    }
    for (const d of g.drops) {
      const kind = d.kind === 'cell' || d.kind === 'chip' ? d.kind : g.destination(d.kind) ?? 'chip'
      const [text, color] = pickups[kind]
      const {x,y} = d
      poly(c, color, x-16,y, x-9,y-14, x+9,y-14, x+16,y, x+9,y+14, x-9,y+14)
      oval(c, '#15213a', x,y,12)
      label(c,text,x,y+6,color,17)
    }
    for (const e of g.fx) {
      const life = e.life/e.duration
      c.globalAlpha = life
      if (e.kind === 'ring' || e.kind === 'shock') {
        c.strokeStyle = e.color
        c.beginPath()
        c.arc(e.x,e.y,e.size*(1-life),0,Math.PI*2)
        c.lineWidth = 8 * life + 1
        c.stroke()
      } else if (e.kind === 'spark' && p.high) {
        c.strokeStyle = e.color
        c.lineWidth = e.size * life
        c.beginPath()
        c.moveTo(e.x,e.y)
        c.lineTo(e.x - e.vx * .044, e.y - e.vy * .044)
        c.stroke()
      } else oval(c, e.color,e.x,e.y,e.size*life)
    }
    c.globalAlpha = 1
    for (const beam of g.beams) {
      const firing = beam.time < BEAM_ACTIVE
      c.fillStyle = firing ? '#ff472ece' : '#ff3c3555'
      c.fillRect(beam.x-22,0,44,HEIGHT)
      c.fillStyle = firing ? '#fffdd7' : '#ffc383'
      c.fillRect(beam.x-(firing ? 9 : 1),0,firing ? 18 : 2,HEIGHT)
      if (!firing) label(c,'!',beam.x,440,'#ffde56',37)
    }
    if (g.hp > 0) renderPilot()
    if (g.damageFlash > 0) {
      c.globalAlpha = g.damageFlash * 4
      c.fillStyle = tint
      c.fillRect(0,0,WIDTH,HEIGHT)
      c.globalAlpha = 1
    }
    hud()
    // Threats remain legible above the wave banner.
    bullets(g.barrage)
  }
}
