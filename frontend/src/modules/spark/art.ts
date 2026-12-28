import { suits } from './camp.ts'
import type { Enemy } from './world.ts'

type Pen = CanvasRenderingContext2D
type Ink = string | CanvasGradient
const ink = '#153746', cream = '#fff8df', gold = '#ffda5e'

// Draw once per skin or species, then blit the transparent stamps in combat.
function stamp(size: number, paint: (pen: Pen) => void, height = size) {
  const surface = document.createElement('canvas')
  surface.width = size
  surface.height = height
  const c = surface.getContext('2d')!
  c.translate(size / 2, height / 2)
  c.scale(size / 100, height / 100)
  c.lineCap = c.lineJoin = 'round'
  paint(c)
  return surface
}

export function shape(c: Pen, d: string, color: Ink, line = ink, thick = 2) {
  const p = new Path2D(d)
  if (color) { c.fillStyle = color; c.fill(p) }
  if (line) { c.strokeStyle = line; c.lineWidth = thick; c.stroke(p) }
}

export function oval(c: Pen, x: number, y: number, rx: number, ry: number, color: Ink, border = '') {
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  c.fillStyle = color
  c.fill()
  if (border) { c.strokeStyle = border; c.lineWidth = 2; c.stroke() }
}

function mirrored(c: Pen, draw: () => void) {
  draw()
  c.save()
  c.scale(-1, 1)
  draw()
  c.restore()
}

export function cub(skin: number, size = 480) {
  return stamp(size, c => {
    const { fur, shade, scarf } = suits[skin]
    const coat = c.createLinearGradient(0, -26, 0, 32)
    coat.addColorStop(0, fur)
    coat.addColorStop(1, shade)
    // Windblown scarf, paws and socks.
    shape(c, 'M-9 11 Q-25 13 -47 1 L-43 13 L-48 18 Q-26 27 -10 16Z', scarf)
    shape(c, 'M-36 8 L-29 17 L-24 12 L-19 20', '', cream, 1.5)
    oval(c, 0, 25, 17, 16, coat, ink)
    oval(c, 0, 27, 12, 13, cream)
    mirrored(c, () => {
      shape(c, 'M7 35 Q19 29 18 40 Q17 45 7 43 L4 40', shade)
      shape(c, 'M12 18 Q30 15 22 25 Q17 31 12 28', fur)
      // Fan-shaped ears with cream flight feathers.
      shape(c, 'M17 -17 C28 -18 34 -23 43 -28 Q46 -18 40 -14 L45 -16 Q46 -6 36 -3 L41 -3 Q36 7 22 5Z', coat)
      shape(c, 'M22 -10 L39 -21 L31 -11 L37 -12 L23 0Z', cream, '')
    })
    shape(c, 'M-18 10 C-14 25 16 24 20 13 L15 8 L-17 6Z', scarf)
    shape(c, 'M-24 -5 Q-25 -23 -7 -25 L-11 -30 Q-3 -31 4 -26 Q27 -23 26 -6 Q36 15 4 16 Q-31 19 -24 -5Z', coat)
    shape(c, 'M-20 0 Q-8 -2 0 3 Q8 -2 22 0 Q28 14 2 15 Q-22 16 -20 0Z', cream, '')
    mirrored(c, () => {
      oval(c, 10, -.6, 4.2, 6.2, ink)
      oval(c, 9, -3, 1.5, 2, 'white')
      oval(c, 11, 2, 1.4, 1, '#3998a9')
      oval(c, 18, 6, 3.7, 1.7, '#ff957f')
      shape(c, 'M7 -18 L12 -10 L16 -15', shade, '')
    })
    shape(c, 'M-4 7 Q-1 9 0 6 Q2 9 5 6', '', ink, 1.4)
    shape(c, 'M-2 4 Q0 3 2 4 L0 6Z', ink, '')
    shape(c, 'M-4 18 L1 14 L6 18 L1 24Z', gold)
    shape(c, 'M-1 -22 L-3 -35 L7 -33 L3 -46 L17 -27 L6 -28 L8 -17Z', gold)
    shape(c, 'M1 -30 L3 -22', '', cream, 2)
    if (skin === 1) {
      shape(c, 'M-25 -17 Q-11 -26 3 -22 L9 -17 Q-8 -21 -23 -11Z', scarf)
      shape(c, 'M-20 -10 Q-35 -14 -31 -22 Q-25 -25 -19 -16 Q-21 -28 -14 -27 Q-7 -26 -17 -12Z', scarf)
      oval(c, -19, -13, 3, 3, gold, ink)
    }
    if (skin === 2) {
      shape(c, 'M-20 -33 L-17 -25 L-9 -24 L-16 -19 L-15 -10 L-21 -16 L-29 -12 L-26 -21 L-32 -26 L-23 -26Z', gold)
      mirrored(c, () => oval(c, 31, 4, 3, 5, scarf, ink))
    }
    if (skin === 3) {
      shape(c, 'M-23 -16 L-22 -32 L-17 -27 L-13 -37 L-8 -29 L-3 -36 L-3 -21Z', gold)
      oval(c, -13, -25, 3.8, 4, scarf, ink)
    }
  })
}

function monster(kind: Enemy['kind'], region: number, angry = false) {
  return stamp(kind === 'boss' ? 320 : 96, c => {
    const boss = kind === 'boss'
    const shell = ['#e66c45', '#c365db', '#5bcefd', '#ff554c'][region]
    const main = boss ? (angry ? '#ff3968' : shell)
      : { bug: '#eb8175', bat: '#bc8dff', shooter: '#ffcd60', tank: '#9daac5', elite: '#ff623c' }[kind]
    const mask = '#321f40'
    if (kind === 'bat' || boss && region === 3) {
      mirrored(c, () => shape(c, 'M10 -6 Q31 -42 48 -31 L39 -14 L46 -11 Q30 -10 36 12 L14 6Z', main, mask, 3))
      shape(c, 'M-19 -6 L-19 -30 L-5 -19 L9 -17 L18 -30 L20 -1 L4 23 L-8 20Z', main, mask, 4)
      c.scale(.7, .8)
    } else {
      mirrored(c, () => {
        shape(c, 'M14 12 L34 6 L38 22 M14 14 L28 24 L27 32', '', mask, 5)
        if (kind === 'tank' || kind === 'elite' || boss) {
          shape(c, 'M17 -19 L39 -26 L45 7 L34 22 L14 13Z', main, mask, 3)
          shape(c, 'M38 -13 L28 -10 L35 6 L43 3', mask, '')
        }
      })
      shape(c, 'M-29 1 Q-32 -31 0 -31 Q31 -31 29 6 L17 23 L-20 22Z', main, mask, 3)
      if (boss && region === 1) {
        shape(c, 'M-44 -9 Q0 -82 44 -9 Q18 2 -44 -9Z', main, mask, 4)
        oval(c, -10, -29, 8, 5, cream)
        oval(c, 17, -19, 7, 4, cream)
      } else if (boss || kind === 'elite') {
        mirrored(c, () => shape(c, region === 2
          ? 'M10 -15 L19 -47 L27 -28 L44 -39 L29 -10Z'
          : 'M12 -18 Q30 -28 33 -43 Q39 -12 22 -7Z', region === 2 ? '#b9fff9' : gold, mask, 3))
      } else if (kind === 'bug') {
        mirrored(c, () => shape(c, 'M12 -19 L18 -32 L27 -36', '', mask, 4))
      } else if (kind === 'shooter') {
        shape(c, 'M-21 -25 L0 -40 L21 -25 L30 -8 L0 8 L-30 -8Z', main, mask, 3)
      }
    }
    shape(c, 'M-24 -7 L-4 -1 L23 -7 L23 10 L10 19 L-10 19 L-22 10Z', mask, mask)
    mirrored(c, () => {
      shape(c, 'M4 6 L17 -1 L15 8 L6 10Z', angry ? '#fff' : '#fff381', '')
      if (boss || kind === 'elite') shape(c, 'M12 15 L20 12 L17 27Z', cream, mask)
    })
    if (kind === 'shooter') oval(c, 0, 13, 9, 9, '#f94e43', cream)
    if (boss) {
      shape(c, 'M-10 -17 L0 -32 L10 -17 L0 -6Z', angry ? gold : cream, mask)
      shape(c, 'M-16 24 L0 35 L16 24 L0 42Z', main, mask, 3)
    }
  })
}

function loot(kind: 'coin' | 'heart' | 'chest' | 'xp') {
  return stamp(80, c => {
    c.lineWidth = 4
    if (kind === 'coin') {
      oval(c, 0, 0, 36, 36, '#f29c2c', cream)
      oval(c, 0, 0, 26, 26, gold, '#cc6211')
      shape(c, 'M-6 -18 H6 V18 H-6Z', '#cf8022', '')
    } else if (kind === 'heart') {
      shape(c, 'M0 34 C-82 -18 -17 -49 0 -21 C21 -49 78 -18 0 34Z', '#ff4169', cream, 5)
    } else if (kind === 'xp') {
      shape(c, 'M0 -42 L29 0 L0 42 L-29 0Z', '#00c9dd', cream, 4)
      shape(c, 'M0 -39 V16 L-26 0Z', '#75fff5', '')
    } else {
      shape(c, 'M-37 28 V-20 Q-35 -35 0 -35 Q35 -35 37 -20 V28Z', '#d76a20', cream, 6)
      shape(c, 'M-37 -5 H37 M-24 -30 V25 M24 -30 V25', '', gold, 9)
      shape(c, 'M0 -16 L12 -2 L0 12 L-12 -2Z', '#28eeeb', cream, 3)
    }
  })
}

// Tint the silhouette once. Repeated hits stay opaque, including the boss.
function actor(kind: Enemy['kind'], region: number, angry = false) {
  const plain = monster(kind, region, angry)
  const hit = stamp(plain.width, c => {
    c.drawImage(plain, -50, -50, 100, 100)
    c.globalCompositeOperation = 'source-atop'
    c.fillStyle = kind === 'boss' ? '#fff1b86b' : '#ffffddad'
    c.fillRect(-50, -50, 100, 100)
  })
  return { plain, hit }
}

function aura(c: Pen, color: string) {
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, 50)
  glow.addColorStop(0, color + 'bc')
  glow.addColorStop(.38, color + '44')
  glow.addColorStop(1, color + '00')
  c.fillStyle = glow
  c.fillRect(-50, -50, 100, 100)
}

// The flash and flying shards occupy a single small sprite per defeated foe,
// even during a large area attack. The animation is sampled using simulation time.
function shatter(frame: number) {
  return stamp(120, c => {
    const t = frame / 7
    if (frame < 4) {
      c.save()
      c.scale(.9 - .15 * frame, .9 - .15 * frame)
      aura(c, '#ffaf42')
      shape(c, 'M-33 -4 L-7 -7 L-1 -37 L7 -6 L34 4 L7 7 L1 32 L-5 6Z', cream, '#ffd33d', 2)
      c.restore()
    }
    for (let i = 0; i < 9; i++) {
      c.rotate(2.78)
      c.save()
      c.translate((1 - (1-t) ** 2) * (i % 2 ? 44 : 32), 0)
      c.scale(1.15 - t, 1.15 - t)
      shape(c, 'M-15 1 L0 -4 L6 0 L-1 3Z', i % 3 ? '#ffcf48' : '#fffdc3', '')
      c.restore()
    }
  })
}

// Narrow trails are anchored at the right-hand tip, turned toward the hero.
function trail(color: string) {
  return stamp(70, c => {
    const tail = c.createLinearGradient(-50, 0, 36, 0)
    tail.addColorStop(0, color + '00')
    tail.addColorStop(1, color + 'db')
    shape(c, 'M-50 -2 Q-14 -9 39 -29 L49 0 L39 29 Q-14 9 -50 2Z', tail, '')
    shape(c, 'M-30 0 L42 -6 L42 6Z', '#fffff8ab', '')
  }, 26)
}

function projectile(ice: boolean) {
  return stamp(112, c => {
    const color = ice ? '#41e3ff' : '#ffcb29'
    c.save()
    c.translate(31, 0)
    c.scale(.42, .42)
    aura(c, color)
    c.restore()
    if (ice) {
      shape(c, 'M-48 0 L18 -9 L45 0 L18 9Z', '#4d9eff', '#83fff5', 2)
      shape(c, 'M-31 0 L18 -6 L39 0 L18 2Z', '#eeffff', '')
      shape(c, 'M-24 -10 L-5 -17 L1 -13Z M-28 12 L-9 16 L-2 11Z', '#95fcff', '')
    } else {
      shape(c, 'M-49 7 L10 -14 L3 -4 L44 -8 L-6 14 L1 3Z', color, '#ec8a19', 3)
      shape(c, 'M-29 4 L5 -10 L0 -1 L37 -6 L-1 11 L4 1Z', '#fffecc', '')
    }
  })
}

function lightning() {
  return stamp(225, c => {
    // Render stretched along the shorter axis so the blit can fit any jump.
    c.scale(1, 2.8)
    const zigzag = 'M-50 0 L-31 -4 L-34 1 L-8 -5 L-13 3 L21 -3 L18 2 L50 0'
    shape(c, zigzag, '', '#b069ff72', 6)
    shape(c, zigzag, '', '#c786ff', 3.9)
    shape(c, zigzag, '', '#fffaff', 1.8)
    shape(c, 'M-17 -3 L-24 -10 L-17 -9 L-30 -15 M9 -1 L2 7 L9 6 L0 13', '', '#e0b5ff', 1.1)
  }, 48)
}

export function stamps(region: number, skin: number) {
  return {
    hero: cub(skin, 160),
    bug: actor('bug', region), bat: actor('bat', region), tank: actor('tank', region),
    shooter: actor('shooter', region), elite: actor('elite', region),
    boss: actor('boss', region), angry: actor('boss', region, true),
    coin: loot('coin'), heart: loot('heart'), chest: loot('chest'), xp: loot('xp'),
    trails: { xp: trail('#44ffff'), heart: trail('#ff6194'), chest: trail('#ffd873'), coin: trail('#ffce38') },
    shards: Array.from({ length: 8 }, (_, i) => shatter(i)),
    bolt: projectile(false), ice: projectile(true), arc: lightning(),
    shadow: stamp(48, c => oval(c, 0, 0, 49, 49, '#0c14265e')),
    orb: stamp(52, c => {
      oval(c, 0, 0, 41, 41, '#fa234d', '#ffceb3')
      oval(c, 0, 0, 20, 20, '#fff8dc')
      oval(c, -10, -14, 7, 7, '#ffffff')
    }),
    glint: stamp(72, c => {
      aura(c, '#95fff6')
      shape(c, 'M0 -47 L7 -8 L43 0 L7 7 L0 46 L-7 7 L-43 0 L-7 -8Z', '#f7ffff', '')
    }),
    crest: stamp(128, c => {
      // A pair of wings frames the character, leaving the face visible.
      mirrored(c, () => {
        shape(c, 'M23 15 L32 -9 L31 0 L49 -16 L43 3 L46 1 L36 13Z', '#ffe165', '#ffaf46', 1)
        shape(c, 'M27 12 L44 -9 L39 2 L41 1 L33 9Z', '#ffffce', '')
      })
    }),
    chevron: stamp(64, c => {
      shape(c, 'M-40 15 V-5 L0 -32 L40 -5 V15 L0 -8Z', '#fff598', '#78462c', 4)
      shape(c, 'M-35 11 L0 -16 L35 11', '', '#ffb432', 5)
    }),
  }
}
