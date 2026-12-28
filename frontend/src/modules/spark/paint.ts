import { oval, shape, stamps } from './art.ts'
import { height, width, type Enemy, type Point, type Wilds } from './world.ts'

type Pen = CanvasRenderingContext2D
export type Pointer = Point & { id: number, start: Point, touch: boolean }

function floor(region: number) {
  const tile = document.createElement('canvas')
  tile.width = width
  tile.height = height
  const c = tile.getContext('2d')!
  const [light, dark, edge] = [
    ['#526177', '#313d53', '#ffce86'], ['#255957', '#182e42', '#74f4c7'],
    ['#427a96', '#253957', '#aff7ff'], ['#714154', '#2e233c', '#ff9454'],
  ][region]
  const g = c.createRadialGradient(380, 310, 20, 410, 330, 560)
  g.addColorStop(0, light)
  g.addColorStop(1, dark)
  c.fillStyle = g
  c.fillRect(0, 0, width, height)
  let seed = 73
  const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296
  if (region === 0 || region === 2) {
    for (let x = 0; x < width; x += 100) for (let y = 0; y < height; y += 100) {
      c.fillStyle = rand() > .5 ? '#1f223019' : '#fcf9ff06'
      c.fillRect(x, y, 98, 98)
      c.fillStyle = '#111e2b44'
      c.fillRect(x + 6, y + 6, 3, 3)
      c.fillRect(x + 89, y + 89, 3, 3)
    }
    if (!region) {
      c.save()
      c.translate(405, 350)
      c.rotate(-.33)
      c.fillStyle = '#182a394a'
      c.fillRect(-189, -560, 378, 1120)
      c.fillStyle = '#fff1b534'
      for (let y = -520; y < 520; y += 85) c.fillRect(-5, y, 10, 37)
      for (const x of [-170, 165]) c.fillRect(x, -560, 5, 1120)
      for (let x = -143; x < 150; x += 38) c.fillRect(x, 100, 21, 71)
      c.restore()
    } else {
      c.translate(400, 350)
      for (let i = 0; i < 8; i++) {
        shape(c, 'M-18 -350 V-180 L-60 -138 V-98 H60 V-138 L18 -180 V-350', '#051d3626', '#4edaf63b', 3)
        oval(c, 0, -133, 8, 8, '#aff7ff57')
        c.rotate(Math.PI / 4)
      }
      oval(c, 0, 0, 91, 91, '#18294135', '#aff7ff3d')
      c.translate(-400, -350)
    }
  }
  for (let i = 0; i < 330; i++) {
    const x = rand() * width, y = rand() * height
    const border = x < 55 || y < 55 || x > width - 55 || y > height - 55
    c.save()
    c.translate(x, y)
    c.rotate(rand() * 4)
    c.globalAlpha = border ? .7 : .24
    if (region === 1) {
      shape(c, 'M0 0 Q-16 -8 -14 -22 Q-3 -19 0 -2 Q5 -20 18 -21 Q14 -2 0 0', i % 2 ? '#3a8170' : '#102e37', '')
      if (border && i % 2) {
        c.fillStyle = '#ced6bc'
        c.fillRect(-2, -7, 4, 12)
        oval(c, 0, -8, 11, 7, i % 3 ? '#aa65cb' : '#3aeaba')
        oval(c, 3, -11, 3, 2, '#fff')
      }
    } else if (region === 3 && i % 4 === 0) {
      shape(c, 'M0 0 L14 12 L15 32 L42 45 L30 60', '', '#2c182e', 9)
      shape(c, 'M0 0 L14 12 L15 32 L42 45 L30 60', '', edge, 3)
    } else {
      const r = (border ? 2 : 1) * rand()
      c.scale(r, r)
      shape(c, 'M-11 0 L-9 -4 L3 -7 L7 -3 L6 5 L-10 7Z', dark, '#151e33', 1)
      shape(c, 'M-8 -4 L3 -6 L5 -3 L-6 -2Z', light, '')
    }
    c.restore()
  }
  c.strokeStyle = edge
  c.lineWidth = 3
  c.setLineDash([22, 8, 5, 8])
  c.strokeRect(6, 6, width - 12, height - 12)
  return tile
}

function ring(c: Pen, at: Point, r: number, color: string, line: number) {
  c.strokeStyle = color
  c.lineWidth = line
  c.beginPath()
  c.arc(at.x, at.y, r, 0, 2 * Math.PI)
  c.stroke()
}

type Sprites = ReturnType<typeof stamps>
type Fx = Wilds['fx'][number]

function shock(c: Pen, f: Fx, detailed: boolean) {
  const surge = f.kind === 'surge'
  const color = surge ? '#ffcf41' : f.kind === 'ring' ? '#64ffde' : '#ff8955'
  const fade = f.ttl * 4
  const r = f.x2 * (1 - fade * fade)
  // Keep the true perimeter visible from frame one, even as the crest travels.
  c.globalAlpha = fade * .6
  ring(c, f, f.x2, color, 2)
  c.globalAlpha = Math.min(1, fade * 2)
  ring(c, f, r, color, surge ? 10 : 6)
  if (detailed || surge) {
    ring(c, f, r, '#fffceb', 2)
    c.save()
    c.translate(f.x, f.y)
    c.rotate(fade)
    c.lineWidth = surge ? 3 : 2
    c.strokeStyle = color
    c.beginPath()
    for (let i = 0; i < (surge ? 12 : 6); i++) {
      c.moveTo(r * .67, 0)
      c.lineTo(r * .83, -5)
      if (surge) {
        c.lineTo(r * .78, 4)
        c.lineTo(r, 0)
      }
      c.rotate(Math.PI / (surge ? 6 : 3))
    }
    c.stroke()
    c.restore()
  }
  c.globalAlpha = 1
}

function chain(c: Pen, f: Fx, sprites: Sprites) {
  const dx = f.x2 - f.x, dy = f.y2 - f.y
  const length = Math.sqrt(dx * dx + dy * dy)
  const size = Math.min(42, 8 + length * .25)
  c.save()
  c.globalAlpha = Math.min(1, f.ttl * 6)
  c.translate(f.x, f.y)
  c.rotate(Math.atan2(dy, dx))
  if (f.ttl < .13) c.scale(1, -1)
  c.drawImage(sprites.arc, 0, -size / 2, length, size)
  c.drawImage(sprites.glint, length - 15, -15, 30, 30)
  c.restore()
}

function drops(c: Pen, w: Wilds, sprites: Sprites, high: boolean, surge: boolean) {
  let trails = high ? 44 : 12
  for (const item of w.drops) {
    const chest = item.kind === 'chest'
    const r = chest ? 18 : item.kind === 'xp' ? 8 : 12
    const y = item.y + (high && !item.moving ? 3 * Math.sin(w.elapsed * 5 + item.x) : 0)
    if (item.moving && (chest || trails-- > 0)) {
      const length = surge ? 64 : 35
      c.save()
      c.translate(item.x, y)
      c.rotate(Math.atan2(w.hero.y - y, w.hero.x - item.x))
      c.drawImage(sprites.trails[item.kind], -length, -r, length, 2 * r)
      c.restore()
    }
    if (chest) ring(c, item, r + 3 * Math.sin(w.elapsed * 8), '#fff37eaa', 3)
    c.drawImage(sprites[item.kind], item.x - r, y - r, r * 2, r * 2)
  }
}

function enemy(c: Pen, e: Enemy, sprites: Sprites, t: number, high: boolean, angry = false) {
  const { x, y, r } = e
  const boss = e.kind === 'boss'
  const half = r * 1.45
  if (x < -half || y < -half || x > width + half || y > height + half) return
  const lift = high ? Math.sin(e.phase + t * (boss ? 5 : 10)) * (boss ? 5 : 2) : 0
  if (high) c.drawImage(sprites.shadow, x - r, y + r * .46, r * 2, r * .68)
  if (e.rush > .45) {
    c.strokeStyle = '#ff656bb8'
    c.lineWidth = 10
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x + e.dx * 182, y + e.dy * 182)
    c.stroke()
  }
  if (e.ice > 0) ring(c, e, r + 3, '#83f7ff', 2)
  const sprite = sprites[angry ? 'angry' : e.kind]
  const squash = e.hit > 0 && !boss ? r * e.hit * 1.5 : 0
  c.drawImage(e.hit > 0 ? sprite.hit : sprite.plain, x - half - squash, y - half + lift + squash,
    (half + squash) * 2, (half - squash) * 2)
  if (boss || e.kind === 'elite') {
    const bar = Math.max(8, y - half)
    c.fillStyle = '#322136'
    c.fillRect(x - r - 2, bar, r * 2 + 4, 9)
    c.fillStyle = boss ? '#ff5368' : '#ffdb57'
    c.fillRect(x - r, bar + 2, r * 2 * e.hp / e.max, 5)
  }
}

function shots(c: Pen, w: Wilds, sprites: Sprites) {
  for (const s of w.shots) {
    if (s.kind === 'orb') continue
    const size = s.kind === 'ice' ? 61 : 46
    c.save()
    c.translate(s.x, s.y)
    c.rotate(Math.atan2(s.dy, s.dx))
    c.drawImage(sprites[s.kind], 6 - size, -size / 2, size, size)
    c.restore()
  }
}

function charge(c: Pen, hero: Point, sprites: Sprites, t: number, high: boolean) {
  const size = 94 + 28 * Math.sin(t * Math.PI)
  c.globalAlpha = Math.min(1, (1 - t) * 3)
  c.drawImage(sprites.crest, hero.x - size / 2, hero.y - size / 2, size, size)
  if (high) {
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4 + t * 1.7
      const radius = 40 + (j % 2 ? 16 : 4) + t * 15
      const r = 10 + 3 * Math.sin(t * 9 + j)
      c.drawImage(sprites.glint, hero.x + Math.cos(a) * radius - r,
        hero.y + Math.sin(a) * radius - r, r * 2, r * 2)
    }
  }
  c.globalAlpha = 1
}

export function arena(canvas: HTMLCanvasElement, region: number, skin: number) {
  const c = canvas.getContext('2d', { alpha: false })!
  const base = floor(region), sprites = stamps(region, skin)
  let quality: boolean | null = null
  // Visual timers follow the world, so pausing or changing display frequency
  // never spends a pickup animation or injects an extra combat tick.
  let xp = 0, coins = 0, level = 1, bursts = 0
  let reward: string | undefined
  let pickupAt = -1, upgradeAt = -1, surgeAt = -1
  return (w: Wilds, high: boolean, pointer?: Pointer) => {
    if (high !== quality) {
      quality = high
      const ratio = high ? Math.min(1.5, devicePixelRatio) : .75
      canvas.width = width * ratio
      canvas.height = height * ratio
      c.setTransform(ratio, 0, 0, ratio, 0, 0)
      c.lineCap = c.lineJoin = 'round'
    }
    const t = w.elapsed, hero = w.hero
    if (w.xp > xp || w.coins > coins) pickupAt = t
    if (w.level > level || w.history[0] !== reward) upgradeAt = t
    if (w.bursts > bursts) surgeAt = t
    xp = w.xp
    coins = w.coins
    level = w.level
    reward = w.history[0]
    bursts = w.bursts
    const surge = (t - surgeAt) / .8
    const upgrading = (t - upgradeAt) / .61
    const pickup = (t - pickupAt) / .19
    const detailed = high && w.enemies.length < 185
    c.drawImage(base, 0, 0)
    // Spend less on decorative effects under load. Damage areas, threats and
    // the lightning jump endpoints are never budgeted away.
    let pops = detailed ? 56 : high ? 28 : 14
    for (const f of w.fx) {
      if (f.kind === 'spark') {
        if (pops-- > 0) {
          const frame = Math.min(7, Math.floor((1 - f.ttl * 4) * 8))
          c.drawImage(sprites.shards[frame], f.x - 38, f.y - 38, 76, 76)
        }
      } else if (f.kind === 'arc') chain(c, f, sprites)
      else shock(c, f, detailed)
    }
    drops(c, w, sprites, detailed, surge < 1)
    if (pickup < 1) {
      c.globalAlpha = 1 - pickup
      ring(c, hero, 24 + 17 * pickup, '#aaffff', 3)
      c.globalAlpha = 1
    }
    if (upgrading < 1) {
      c.globalAlpha = 1 - upgrading
      ring(c, hero, 24 + 60 * Math.sqrt(upgrading), '#ffdc62', 4)
      c.globalAlpha = 1
    }
    if (surge < 1 || upgrading < 1) charge(c, hero, sprites, Math.min(surge, upgrading), detailed)
    if (upgrading < 1) {
      c.globalAlpha = Math.min(1, (1 - upgrading) * 3)
      const y = Math.max(16, hero.y - 42 - 22 * upgrading)
      c.drawImage(sprites.chevron, hero.x - 15, y - 12, 30, 30)
      c.globalAlpha = 1
    }
    for (const h of w.warnings) {
      oval(c, h.x, h.y, h.r, h.r, '#ff335946')
      ring(c, h, h.r, '#ff7272', 2)
      ring(c, h, h.r * Math.min(1, h.wait / 1.6), '#ffba88', 3)
    }
    for (const e of w.enemies) {
      if (e.hp > 0 && e !== w.boss) enemy(c, e, sprites, t, detailed)
    }
    shots(c, w, sprites)
    if (w.boss && w.boss.hp > 0) enemy(c, w.boss, sprites, t, high, w.charged)
    if (w.invulnerable > 0) {
      oval(c, hero.x, hero.y, 31, 31, '#9af8ff55')
      ring(c, hero, 31, '#c1fff0', 3)
    }
    c.save()
    c.translate(hero.x, hero.y)
    c.scale(w.facing, 1)
    oval(c, 0, 24, 22, 6, '#08162782')
    c.drawImage(sprites.hero, -31, -31 + Math.sin(t * 8) * 2, 62, 62)
    c.restore()
    for (const s of w.shots) {
      if (s.kind === 'orb') c.drawImage(sprites.orb, s.x - 11, s.y - 11, 22, 22)
    }
    if (pointer?.touch) {
      const x = pointer.x - pointer.start.x, y = pointer.y - pointer.start.y
      const f = 42 / Math.max(42, Math.hypot(x, y))
      ring(c, pointer.start, 53, '#ffffff9c', 4)
      oval(c, pointer.start.x + x * f, pointer.start.y + y * f, 20, 20, '#ffffffa6')
    } else if (pointer) ring(c, pointer, 15, '#ffdd66', 3)
  }
}
