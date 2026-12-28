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

const night = '#201736'

function coat(c: Pen, top: string, bottom: string) {
  const g = c.createLinearGradient(0, -28, 0, 33)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  return g
}

function craneCrab(c: Pen, hot: boolean) {
  const steel = hot ? coat(c, '#ff947a', '#bd2749') : coat(c, '#83defc', '#2850bc')
  const claw = coat(c, '#ffcd50', '#f06c20')
  mirrored(c, () => {
    // Hinged walking legs, oil-black hydraulic arms, striped lifting tongs.
    shape(c, 'M12 8L37 4L47 17L41 31L35 16L22 19L33 27L27 43L20 31L7 22Z', steel, night, 3)
    shape(c, 'M13 7L35 -5L33 -22', '', night, 9)
    shape(c, 'M13 7L35 -5L33 -22', '', '#829ab9', 4)
    shape(c, 'M32 -4C46 -6 55 -26 36 -43L38 -24L29 -20L19 -35Q13 -13 32 -4Z', claw, night, 2.5)
    shape(c, 'M21 -11L29 -19L33 -21L25 -9M29 -6L42 -20L44 -17L35 -5', night, '')
    oval(c, 34, -4, 5, 5, '#a3d9f9', night)
    oval(c, 34, -4, 2, 2, night)
  })
  shape(c, 'M-29 6L-20 -16L-10 -22H10L20 -16L29 6L17 24L0 31L-17 24Z', steel, night, 3)
  shape(c, 'M-25 -1L-12 -8L0 -5L12 -8L25 -1L15 14H-15Z', night)
  mirrored(c, () => {
    shape(c, 'M4 4L19 -1L14 7L5 8Z', hot ? cream : '#ff573b', '')
    shape(c, 'M3 0L23 -7L18 -14L5 -9Z', steel, night)
    oval(c, 19, 16, 2, 2, '#b7e1ff')
  })
  shape(c, 'M0 -11L-8 -20L0 -32L8 -20Z', claw, night)
  shape(c, 'M-10 19H10M-6 23H6', '', night, 2)
}

function mirrorWhale(c: Pen, hot: boolean) {
  const fin = coat(c, '#d7fffe', '#4e9ff8')
  const back = hot ? coat(c, '#f697ed', '#b2388a') : coat(c, '#8feaff', '#4660cb')
  // Broad swept wings behind a rounded head, flukes and ventral grooves.
  mirrored(c, () => {
    shape(c, 'M7 -2Q33 -14 45 -40L47 -16L41 -9L48 -12L39 5L42 5L27 19L12 15Z', fin, night, 2.5)
    shape(c, 'M45 -32L20 5L41 -13L23 11L39 4L22 18L14 4Z', '#4886d7', '')
    shape(c, 'M0 15Q2 32 25 30Q16 45 0 41L-2 19Z', back, night)
  })
  shape(c, 'M-30 3Q-30 -22 -2 -22Q30 -24 30 3Q29 22 4 30Q-29 26 -30 3Z', back, night, 2.5)
  shape(c, 'M-28 9Q-1 15 28 9Q22 24 4 30Q-19 26 -28 9Z', '#d4ffff', night)
  mirrored(c, () => {
    shape(c, 'M8 3L24 -5Q24 9 11 8Z', night, '')
    oval(c, 17, 4, 3, 2, hot ? '#ff7546' : gold)
    shape(c, 'M7 -14L19 -30L19 -16L8 -7Z', fin, night, 1.5)
    shape(c, 'M6 14L5 25M15 13L12 22', '', '#72acdd', 1.6)
    oval(c, 26, 4, 1.5, 1.5, cream)
  })
  shape(c, 'M0 -4L-8 -19L0 -42L8 -19Z', fin, night)
  shape(c, 'M0 -37V-9L6 -19Z', '#4198da', '')
  shape(c, 'M-5 -4L0 0L5 -4L0 7Z', cream, '')
}

function clockBird(c: Pen, hot: boolean) {
  const plumage = hot ? coat(c, '#ff9647', '#9f2165') : coat(c, '#ffdc68', '#bc681a')
  mirrored(c, () => {
    shape(c, 'M11 -6Q33 -16 45 -39L47 -16L39 -9L47 -11L42 2L30 7L42 7L30 19H14Z', plumage, night, 2.5)
    shape(c, 'M19 3L40 -21L37 -12L25 1L40 -5L33 2L20 9Z', '#682458', '')
    shape(c, 'M20 -3L35 -19L27 -3L18 3Z', cream, '')
    shape(c, 'M3 11L24 35L13 29L9 44L1 34Z', '#9054ca', night)
  })
  oval(c, 0, 14, 19, 19, plumage, night)
  oval(c, 0, 14, 15.5, 15.5, cream, '#793b4a')
  c.save()
  c.translate(0, 14)
  c.fillStyle = '#592f5b'
  for (let i = 0; i < 12; i++) {
    c.rotate(Math.PI / 6)
    c.fillRect(-1, -14, 2, 3)
  }
  c.restore()
  shape(c, 'M-10 9L0 14L8 5', '', night, 2.7)
  oval(c, 0, 14, 2.8, 2.8, '#f6534f')
  shape(c, 'M0 -26L23 -36L16 -22Q24 -4 0 3Q-24 -4 -16 -22L-23 -36Z', '#573571', night, 2.5)
  mirrored(c, () => {
    oval(c, 9, -12, 7, 7, cream, night)
    oval(c, 7, -12, 4, 5, hot ? '#ed345b' : night)
    shape(c, 'M0 -20L20 -27L12 -17L2 -13Z', plumage, night, 1.8)
  })
  shape(c, 'M0 -17L-7 -33L0 -46L7 -33Z', plumage, night)
  shape(c, 'M0 -12L6 -6L0 4L-6 -6Z', gold, night)
}

function devourer(c: Pen, hot: boolean) {
  const skin = coat(c, hot ? '#ff4188' : '#ac54fa', '#40104f')
  const iris = coat(c, '#ff2e70', '#ffb130')
  mirrored(c, () => {
    shape(c, 'M14 10C53 1 22 -23 41 -34Q48 -36 46 -23C37 -44 64 11 23 19Q48 15 46 38Q32 22 18 29L10 13Z', skin, night, 2.5)
    shape(c, 'M3 9C40 29 8 38 29 43C-2 50 24 30 0 25Z', skin, night, 2.5)
    shape(c, 'M23 11Q47 5 40 -16M22 23Q35 22 41 28M10 23L18 33', '', '#ef73da', 2)
    shape(c, 'M4 -13L15 -37L19 -23L33 -34L25 -5Z', skin, night)
    oval(c, 37, 8, 2.6, 2.6, '#f5a8dd')
    oval(c, 31, 13, 1.9, 1.9, '#f5a8dd')
  })
  shape(c, 'M0 -34Q30 -27 30 -5L22 12L0 29L-22 12L-30 -5Q-30 -27 0 -34Z', skin, night, 2.5)
  shape(c, 'M-29 -4Q0 -34 29 -4Q0 35 -29 -4Z', '#ffdbdc', night, 3.5)
  oval(c, 0, -2, 14.5, 16, iris, night)
  shape(c, 'M0 -17L7 -2L0 13L-7 -2Z', hot ? cream : night, '')
  oval(c, -6, -8, 4, 3, '#fff')
  shape(c, 'M0 -21L-7 -33L0 -47L7 -33Z M0 34L-6 25L0 19L6 25Z', iris, night)
}

function drone(c: Pen) {
  mirrored(c, () => {
    shape(c, 'M12 -6L32 -18L44 -13L31 14L15 10Z', '#68c8ff', night, 4)
    shape(c, 'M34 -11V-24M17 -24H44', '', '#edfaff', 5)
    shape(c, 'M26 9L30 27L36 9Z', '#ff8b43', '')
  })
  shape(c, 'M-25 -6L-15 -21H15L25 -6L18 19L0 27L-18 19Z', '#ffb949', night, 4)
  oval(c, 0, 0, 16, 15, night)
  oval(c, 0, 0, 9, 9, '#ff5745')
  oval(c, -4, -4, 4, 4, '#fff')
}

function skate(c: Pen) {
  shape(c, 'M0 8Q26 20 3 43L7 23L-8 15Z', '#75fcea', night, 3)
  shape(c, 'M0 -25Q28 3 46 -18Q41 16 0 23Q-41 16 -46 -18Q-28 3 0 -25Z', '#84f2ff', night, 4)
  mirrored(c, () => {
    shape(c, 'M4 1L20 -2L13 9H6Z', night, '')
    shape(c, 'M11 15L38 -6L29 10Z', '#5560c8', '')
  })
  shape(c, 'M0 -20L6 -11L0 -4L-6 -11Z', '#fff', '')
}

function scarab(c: Pen) {
  mirrored(c, () => {
    shape(c, 'M13 1L30 -18L33 -32M12 4L36 1M15 10L33 22L31 33', '', night, 6)
    shape(c, 'M0 -19L15 -36L8 -14Q40 -9 25 20L2 32Z', '#f6a745', night, 4)
    shape(c, 'M8 13L23 2L19 15L7 24Z', '#633280', '')
  })
  oval(c, 0, -14, 16, 12, night)
  shape(c, 'M-10 -17H10L0 -8Z', gold, '')
  shape(c, 'M0 -3L8 8L0 20L-8 8Z', '#76ffdf', night, 3)
}

function wisp(c: Pen) {
  shape(c, 'M2 -43Q4 -16 29 -22L24 -9L39 -12Q36 23 8 22L-1 37L-7 23Q-42 20 -36 -15L-19 -8L-24 -29L-9 -18Z', '#d168f6', night, 4)
  shape(c, 'M-28 -2Q0 -28 28 -2Q0 34 -28 -2Z', cream, night, 4)
  oval(c, 0, 0, 12, 12, '#ff3471')
  shape(c, 'M0 -11L6 0L0 11L-6 0Z', night, '')
}

function monster(kind: Enemy['kind'], region: number, angry = false) {
  return stamp(kind === 'boss' ? 320 : 96, c => {
    const boss = kind === 'boss'
    if (kind === 'drone') return drone(c)
    if (kind === 'skate') return skate(c)
    if (kind === 'scarab') return scarab(c)
    if (kind === 'wisp') return wisp(c)
    if (boss && region >= 4) return [craneCrab, mirrorWhale, clockBird, devourer][region - 4](c, angry)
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
      shape(c, 'M-16 -24V-40H16V-24', '', cream, 7)
      shape(c, 'M-41 28V-20Q-41 -29 -32 -29H32Q41 -29 41 -20V28Q41 36 32 36H-32Q-41 36 -41 28Z', '#ed3561', cream, 5)
      shape(c, 'M-36 9L0 17L36 9V30H-36Z', '#b71b50', '')
      shape(c, 'M-22 4H22M0 -18V26', '', '#fff', 15)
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
    c.fillStyle = kind === 'boss' ? '#fff1b852' : '#ffffddad'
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

function thunderwheel() {
  return stamp(576, c => {
    // Negative space at the hub keeps the player's location visible.
    const glow = c.createRadialGradient(0, 0, 5, 0, 0, 49)
    glow.addColorStop(0, '#29fdff00')
    glow.addColorStop(.68, '#29fdff11')
    glow.addColorStop(1, '#29fdff88')
    oval(c, 0, 0, 49, 49, glow)
    for (let i = 0; i < 12; i++) {
      c.rotate(Math.PI / 6)
      const fork = i % 2 ? 'M24 3L32 0L29 4L45 -1' : 'M7 3L24 -2L20 3L36 0L33 4L48 0'
      shape(c, fork, '', i % 2 ? '#b56bff' : '#31eaff', 2.7)
      shape(c, fork, '', '#f1ffff', .9)
      shape(c, 'M41 -11L46 -5L42 -6L47 0L42 7L43 2L38 4L43 -2Z', gold, '#fff6bb', .45)
    }
  })
}

function healingMark() {
  return stamp(48, c => {
    aura(c, '#00fa8f')
    shape(c, 'M-30 0H30M0 -30V30', '', '#00cb80', 24)
    shape(c, 'M-30 0H30M0 -30V30', '', '#f1ffcd', 13)
  })
}

function fury() {
  return stamp(240, c => {
    aura(c, '#ff4577')
    for (let i = 0; i < 9; i++) {
      c.rotate(2 * Math.PI / 9)
      shape(c, 'M-21 -21L-11 -38L-9 -32L0 -49L4 -32L13 -38L16 -18Z', '#d32759', '#ffa061', 1.2)
      shape(c, 'M-17 -20L-10 -33L-9 -28L0 -42L4 -28L9 -31L13 -19Z', '#ffd570', '')
    }
  })
}

export function stamps(region: number, skin: number) {
  return {
    hero: cub(skin, 160), tempest: thunderwheel(), plus: healingMark(), fury: fury(),
    bug: actor('bug', region), bat: actor('bat', region), tank: actor('tank', region),
    drone: actor('drone', region), skate: actor('skate', region),
    scarab: actor('scarab', region), wisp: actor('wisp', region),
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
