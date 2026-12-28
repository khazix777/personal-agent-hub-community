import { oval, shape } from './art.ts'

type Pen = CanvasRenderingContext2D
type Random = () => number
const turn = 2 * Math.PI

// The battlefield is painted once at world scale (800 × 700). Keep its
// landmarks near the margins and reserve saturated colours for live actors.
export function riftFloor(c: Pen, region: number) {
  let seed = region * 701
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const [light, dark, rim] = [
    ['#365886', '#0a1934', '#79dfff'], ['#286581', '#111e4b', '#9cffe4'],
    ['#624576', '#211941', '#ffd98a'], ['#321c44', '#080b20', '#d685ff'],
  ][region - 4]
  const bg = c.createRadialGradient(400, 350, 0, 400, 350, 530)
  bg.addColorStop(0, light)
  bg.addColorStop(1, dark)
  c.fillStyle = bg
  c.fillRect(0, 0, 800, 700)
  c.save()
  c.lineJoin = 'round'
  const draw = [dock, sea, tower, rift][region - 4]
  draw(c, random)
  c.restore()
  c.strokeStyle = rim
  c.lineWidth = 3
  c.setLineDash([22, 8, 5, 8])
  c.strokeRect(6, 6, 788, 688)
}

function cog(c: Pen, x: number, y: number, size: number, brass: boolean) {
  const metal = brass ? '#92633b' : '#314a73'
  const light = brass ? '#da9a4a' : '#608cb9'
  c.save()
  c.translate(x, y)
  c.scale(size, size)
  for (let i = 0; i < 18; i++) {
    c.rotate(turn / 18)
    shape(c, 'M-10 -74L-8 -91H8L10 -74', metal, '#081933', 3)
    shape(c, 'M-6 -89H6', '', light)
  }
  oval(c, 0, 0, 76, 76, metal, light)
  oval(c, 0, 0, 60, 60, '#0d213d', '#09132a')
  for (let i = 0; i < 6; i++) {
    c.rotate(turn / 6)
    shape(c, 'M-7 -64H7L13 0H-13Z', metal, '')
    oval(c, 0, -69, 3, 3, '#0d213d')
  }
  oval(c, 0, 0, 26, 26, metal, light)
  shape(c, 'M-14 0L-7 -12H7L14 0L7 12H-7Z', '#192c48', light)
  c.restore()
}

function dock(c: Pen, random: Random) {
  for (let x = 0; x < 800; x += 160) for (let y = 0; y < 700; y += 100) {
    c.save()
    c.translate(x, y)
    shape(c, 'M0 10L10 0H148L158 10V88L148 98H10L0 88Z',
      random() > .5 ? '#5c99e117' : '#0b22561c', '#101c403b')
    shape(c, 'M2 11L12 2H147L156 11', '', '#91d6ff26')
    for (const u of [11, 147]) for (const v of [12, 86]) oval(c, u, v, 2.5, 2.5, '#0c234b7a')
    c.restore()
  }
  for (const side of [1, -1]) {
    c.save()
    c.translate(400 - side * 400, 0)
    c.scale(side, 1)
    c.fillStyle = '#0b1e3b'
    c.fillRect(17, 0, 64, 700)
    for (let y = -2; y < 700; y += 17) {
      shape(c, `M20 ${y}l58 9`, '', '#284266', 7)
      shape(c, `M20 ${y - 3}l58 9`, '', '#4c6d8e')
    }
    for (let y = 55; y < 700; y += 190) {
      c.fillStyle = '#4f99c033'
      c.fillRect(85, y - 5, 19, 114)
      c.fillStyle = '#4bcaf7a8'
      c.fillRect(91, y, 5, 104)
      c.fillStyle = '#121e3d99'
      c.fillRect(85, y + 114, 20, 64)
      for (let k = 127; k < 178; k += 17) shape(c, `M85 ${y + k}l20 -10`, '', '#cd9541ab', 7)
    }
    for (const y of [28, 662]) {
      c.fillStyle = '#101b35'
      c.fillRect(125, y - 8, 275, 22)
      c.fillStyle = '#526b94'
      c.fillRect(127, y - 6, 273, 12)
      c.fillStyle = '#90cbef'
      c.fillRect(128, y - 4, 272, 2)
      for (let x = 182; x < 396; x += 85) {
        c.fillStyle = '#203255'
        c.fillRect(x, y - 9, 16, 24)
      }
    }
    c.restore()
  }
  c.save()
  c.translate(400, 350)
  c.globalAlpha = .33
  shape(c, 'M-71 -44L0 -86L71 -44V44L0 86L-71 44Z', '#173159', '#759ed1', 4)
  shape(c, 'M0 -40V40M-20 -19H20M-40 2L-31 22L0 40L31 22L40 2', '', '#759ed1', 9)
  oval(c, 0, -40, 10, 10, '#173159', '#759ed1')
  c.restore()
  cog(c, 40, 31, 1.3, false)
  cog(c, 174, 114, .56, true)
  cog(c, 780, 30, .99, true)
  cog(c, 40, 680, .8, true)
  cog(c, 780, 659, 1.5, false)
  cog(c, 619, 602, .52, true)
}

function sea(c: Pen, random: Random) {
  // Aurora curtains with comb-like rays reflected in the ice.
  for (let i = 0; i < 3; i++) {
    const light = ['#83ffe1', '#a188ff', '#69d9fe'][i]
    for (let x = 0; x < 800; x += 4) {
      const y = 65 + 57 * i + 48 * Math.sin(x * .01 + i) + 21 * Math.sin(x * .024 + i)
      const ray = c.createLinearGradient(x, y - 125, x, y)
      ray.addColorStop(0, light + '00')
      ray.addColorStop(.88, light + '59')
      ray.addColorStop(1, light + '00')
      c.fillStyle = ray
      c.globalAlpha = .4 + random() * .6
      c.fillRect(x, y - 125, 4, 125)
    }
  }
  c.globalAlpha = 1
  for (let i = 0; i < 390; i++) {
    const x = random() * 800, y = random() * 700
    c.fillStyle = i % 3 ? '#b7f9ff24' : '#9cd9ff4a'
    c.fillRect(x, y, y < 162 ? 2 : random() * 44, 1 + random())
  }
  for (let i = 0; i < 32; i++) {
    c.save()
    if (i < 16) c.translate((i % 8) * 113, i < 8 ? 0 : 700)
    else c.translate(i < 24 ? 0 : 800, (i % 8) * 100)
    c.rotate(random() * turn)
    const size = .32 + random() * .85
    c.scale(size, size)
    shape(c, 'M-97 -14L-68 -65L14 -79L85 -31L49 49L-38 57Z', '#204d7e', '#396ba5', 9)
    shape(c, 'M-96 -14L-67 -64L14 -78L85 -31L46 38L-32 47Z', '#548dbc', '#8fdde9', 3)
    shape(c, 'M-93 -14L-67 -63L14 -76L-7 -26L-35 3Z', '#82cbe488', '')
    shape(c, 'M46 37L11 6L30 -5L9 -18L15 -74L3 -15L21 -7L-4 6Z', '#366894', '')
    c.restore()
  }
  shape(c, 'M-7 397L99 432L170 406L211 440L301 390L345 405L311 390L213 429L171 397L101 421Z M744 110L661 197L592 201L533 300L472 309L522 309L501 367L598 207L666 205Z', '#b7ffff34', '')
}

function tower(c: Pen, random: Random) {
  c.save()
  c.translate(400, 350)
  for (const radius of [339, 312, 253, 244, 95, 75]) {
    oval(c, 0, 0, radius, radius, '#391f5312', '#f0c06961')
  }
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 32px Georgia, serif'
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) {
      c.fillStyle = '#ffd07a7a'
      c.fillText(numerals[i / 5], 0, -281)
      shape(c, 'M0 -346L9 -325L0 -306L-9 -325Z', '#c08856', '#ffda8499')
      shape(c, 'M0 -233L10 -116L0 -96L-10 -116Z', '#ecaa4c16', '#ffedaf2b')
    } else {
      c.fillStyle = '#eeb06582'
      c.fillRect(-1, -337, 3, 16)
    }
    c.rotate(turn / 60)
  }
  shape(c, 'M-18 -3L119 -132L13 18L-140 -87Z', '#fbd28240', '#fac96b5a')
  oval(c, 0, 0, 22, 22, '#79516d', '#e6aa686f')
  c.restore()
  for (let i = 0; i < 4; i++) {
    c.save()
    c.translate(i % 2 ? 800 : 0, i < 2 ? 0 : 700)
    c.scale(i % 2 ? -1 : 1, i < 2 ? 1 : -1)
    shape(c, 'M0 304Q29 187 147 134Q266 79 254 0H0Z', '#845574', '#e3a967')
    shape(c, 'M0 249Q24 154 135 120T216 0H0Z', '#bc7759', '#ffd189')
    shape(c, 'M0 152Q57 50 224 24L203 0H0Z', '#e9a960', '')
    shape(c, 'M41 177Q82 129 141 115Q87 124 41 177M46 74L12 93L90 54Z', '#ffd281', '')
    c.restore()
  }
  for (let i = 0; i < 700; i++) {
    const x = random() * 800, y = random() * 700
    c.fillStyle = i % 3 ? '#ffda853d' : '#ffd39978'
    c.fillRect(x, y, random() * 4, 2)
  }
}

function rift(c: Pen, random: Random) {
  for (let i = 0; i < 730; i++) {
    const x = random() * 800, y = random() * 700
    c.fillStyle = i % 3 ? '#bc8cfd8c' : '#ddb7e5ab'
    c.fillRect(x, y, 1 + random(), 1 + random())
    if (i % 30 === 0) {
      c.fillRect(x - 3, y, 8, 1)
      c.fillRect(x, y - 3, 1, 8)
    }
  }
  c.save()
  c.translate(400, 350)
  c.rotate(-.48)
  c.scale(1.32, .81)
  for (let i = 0; i < 65; i++) {
    c.rotate(.57)
    const size = 1 - i * .012
    c.save()
    c.scale(size, size)
    shape(c, 'M-476 -6C-491 -237 -135 -372 17 -283C-136 -317 -436 -246 -476 -6',
      i % 4 ? '#b150de19' : '#ff417433', '')
    c.restore()
  }
  const halo = c.createRadialGradient(0, 0, 52, 0, 0, 154)
  halo.addColorStop(0, '#0e0b23')
  halo.addColorStop(.13, '#d33c81')
  halo.addColorStop(.25, '#ad388899')
  halo.addColorStop(1, '#893b9e00')
  oval(c, 0, 0, 154, 154, halo)
  oval(c, 0, 0, 66, 66, '#0e0b23')
  shape(c, 'M-270 52L-37 20L274 -31L13 26Z', '#f081b566', '')
  c.restore()
  for (let i = 0; i < 34; i++) {
    const angle = i * turn / 34
    c.save()
    c.translate(400 + 435 * Math.cos(angle), 350 + 378 * Math.sin(angle))
    c.rotate(angle + random() - .5)
    const size = .46 + random() * .91
    c.scale(size, size)
    shape(c, 'M-123 9L-23 -44L50 -34L80 42L-37 55Z', '#110f25', '#69308c')
    shape(c, 'M-122 9L-23 -43L34 -36L-14 -24Z', '#9a4190', '')
    shape(c, 'M-121 9L15 -17L-38 52Z', '#442064', '')
    shape(c, 'M-119 9L-43 -4L-48 13L1 -4L-54 23L-48 1Z', '#e5416a', '')
    c.restore()
  }
}
