// Original panoramic matte and tree silhouettes. They are painted once into
// texture space. The image is periodic at the left/right join of the horizon.
import { CanvasTexture, RepeatWrapping } from 'three'

export const circle = 2 * Math.PI
export function pigment(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

function page(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const paper = new CanvasTexture(canvas)
  paper.flipY = false
  paper.wrapS = RepeatWrapping
  return { ctx, paper }
}

export function horizon() {
  const { ctx: c, paper } = page(4096, 768)
  const random = pigment(237)
  function gradient(a: number, b: number, ...colors: string[]) {
    const g = c.createLinearGradient(0, a, 0, b)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function oval(x: number, y: number, w: number, h: number) {
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, circle)
    c.fill()
  }
  // Shapes crossing the edge are painted a second time with the same seed.
  function wrap(x: number, y: number, f: () => void) {
    for (const dx of [0, x < 400 ? 4096 : -4096]) {
      if (dx && x >= 400 && x < 3696) break
      c.save()
      c.translate(x + dx, y)
      f()
      c.restore()
    }
  }
  c.fillStyle = gradient(70, 506, '#216eac', '#4faed5', '#8ddcf0', '#fff5d8')
  c.fillRect(0, 0, 4096, 768)
  const sun = c.createRadialGradient(600, 410, 15, 600, 410, 285)
  sun.addColorStop(0, '#fffffa')
  sun.addColorStop(.08, '#fff0b6')
  sun.addColorStop(.31, '#ffe5a899')
  sun.addColorStop(1, '#fff8b600')
  c.fillStyle = sun
  c.fillRect(300, 125, 600, 580)
  c.fillStyle = '#fffff2'
  oval(600, 410, 21, 21)

  for (let i = 0; i < 86; i++) {
    const x = random() * 4096
    const y = 215 + random() * 245
    if (Math.abs(600 - x) < 100 && y > 369 && y < 432) continue
    const w = 30 + random() * 145
    const h = (1 + random() ** 2 * 45) * w / 150
    wrap(x, y, () => {
      const r = pigment(i + 2329)
      c.fillStyle = gradient(-h, h * .35, '#fffdf1e6', '#fbfff2a0', '#bfe4e400')
      for (let j = 0; j < 16; j++) {
        const u = r() * 2 - 1
        const v = (1 - u * u) * (.25 + .75 * r())
        oval(w * u, -.26 * h * v, w * (.08 + r() * .22), .84 * h * v)
      }
      c.fillStyle = '#fff9de50'
      for (let j = 0; j < 6; j++) oval((r() - .5) * w * 2, r() * h * .55, w * r() * .8, r() * 1.5)
    })
  }

  // Each ridge consists of eroded flanks and a few warm, exposed faces.
  for (let tier = 0; tier < 3; tier++) {
    for (let i = 0; i < 40; i++) {
      const x = 102.4 * i + random() * 106
      const w = random() * 106 + 61
      const h = 45 + random() * (150 - tier * 25)
      const y = 515 - h + 17 * tier
      wrap(x, y, () => {
        const r = pigment(91873 + i + 6259 * tier)
        const shade = ['#8dbcca', '#699eae', '#497e86'][tier]
        const gold = ['#f1e5c0', '#b6d6c1', '#92bfb1'][tier]
        const flank = .04 + r() * .2
        const profile = (u: number) => {
          const slope = Math.max(0, Math.abs(u) - flank)
          return h * (Math.pow(slope, .57) + r() * .064 + .04 * Math.sin(u * 15))
        }
        c.fillStyle = gradient(0, h * .92, shade, '#c2e6df')
        c.beginPath()
        c.moveTo(-w, h + 80)
        for (let j = -27; j <= 27; j++) c.lineTo(j * w / 27, profile(j / 27))
        c.lineTo(w, h + 80)
        c.fill()
        c.fillStyle = gradient(0, h * .84, gold, shade + '00')
        for (let j = 0; j < 13; j++) {
          const u = r() * .51 - .13
          const sy = profile(u)
          c.beginPath()
          c.moveTo(u * w, sy)
          c.lineTo(u * w + 1 + r() * 8, sy + 2)
          c.lineTo(u * w + r() * .24 * w, sy + h * .72)
          c.fill()
        }
        if (i % 3 !== 0) return
        c.fillStyle = gradient(0, h, '#e9fffe', '#b3eefa00')
        for (let j = 0; j < 5; j++) c.fillRect(r() * 12, 6, r() * 4, h)
      })
    }
    c.fillStyle = gradient(380 + tier * 13, 550, '#fffee000', '#f9f5d47d', '#c0e8e4')
    c.fillRect(0, 380, 4096, 320)
  }

  // A broken astronomical calendar. Four different profiles anchor the
  // cardinal views; no camera-facing signs or targets in the skyline.
  for (let i = 0; i < 4; i++) {
    const x = [470, 1645, 2483, 3644][i]
    const radius = [78, 54, 44, 65][i]
    c.save()
    c.translate(x, 451 - i * 3)
    c.scale(radius / 78, radius / 78)
    const patina = gradient(-89, 54, '#b4a369', '#97a58e', '#83b6b5')
    function arc(r: number, a: number, b: number, width: number, color: string | CanvasGradient) {
      c.lineWidth = width
      c.strokeStyle = color
      c.beginPath()
      c.arc(0, 0, r, a, b)
      c.stroke()
    }
    for (let j = 0; j < 28; j++) {
      if ((j === 19 && i !== 0) || (i === 2 && j % 3 === 0)) continue
      const a = circle * j / 28
      const b = a + .216
      arc(77, a, b, 12, '#699b9c')
      arc(74, a, b, 10, patina)
      arc(80, a, b, 1.6, '#fbe294')
      arc(70, a, b, 2, '#fff1ac')
      arc(61, a, b + .009, 1, '#ffe2a2')
      c.save()
      c.rotate(a)
      c.fillStyle = patina
      c.fillRect(-1.5, -84, 3, 17)
      if (j % 7 === 0) {
        c.beginPath()
        c.moveTo(0, -103)
        c.lineTo(-6, -76)
        c.lineTo(0, -49)
        c.lineTo(6, -76)
        c.fill()
        c.fillStyle = '#ffe598'
        c.fillRect(-1, -94, 2, 34)
      }
      c.restore()
    }
    c.fillStyle = '#ffeea7'
    oval(0, 0, 8, 8)
    arc(14, 0, circle, 1.5, '#ffe8b0')
    arc(23, 0, circle, .8, '#fff1b8')
    for (let j = -9; j <= 9; j++) {
      const y = Math.abs(j) === 5 ? -19 : 27 + random() * 42
      const dx = j * 13
      c.fillStyle = gradient(y, 105, '#6f9293', '#9bc4bc')
      c.fillRect(dx - 5, y, 13, 134)
      c.fillStyle = '#dfd39d'
      c.fillRect(dx + 3, y, 3, 107)
      c.fillRect(dx - 7, y - 3, 16, 4)
      c.fillStyle = '#8aa297'
      c.fillRect(dx - 3, y - 8, 8, 5)
      if (y < 0) c.fillRect(dx, y - 28, 2, 22)
    }
    c.restore()
  }
  c.fillStyle = gradient(449, 570, '#c4ffed00', '#c0e8e4bf', '#84d1d2')
  c.fillRect(0, 450, 4096, 318)
  for (let i = 0; i < 86; i++) {
    c.fillStyle = '#ffffe842'
    wrap(random() * 4096, 471 + random() * 84, () => oval(0, 0, 125, 2.7))
  }
  return paper
}

// Wind-pruned crowns in four silhouettes, with hanging vines and stippled
// amber edge light. Drawn together so every headland can share a material.
export function crowns() {
  const { ctx: c, paper } = page(1024, 256)
  const r = pigment(4921)
  for (let k = 0; k < 4; k++) {
    c.save()
    c.translate(128 + 256 * k, 247)
    c.fillStyle = '#364743'
    c.beginPath()
    c.moveTo(-14, 7)
    c.quadraticCurveTo(5, -46, -19, -119)
    c.lineTo(-11, -126)
    c.quadraticCurveTo(12, -56, 13, 5)
    c.fill()
    for (let i = 0; i < 14; i++) {
      const x = (r() - .5) * 172
      const y = -193 + Math.abs(x) * .77 + (r() - .5) * 30
      c.strokeStyle = '#294b43'
      c.lineWidth = 4
      c.beginPath()
      c.moveTo(0, -70)
      c.quadraticCurveTo(x * .9, -83, x, y)
      c.stroke()
      c.fillStyle = '#367154'
      c.fillRect(x + 7, y, 1.5, 18 + r() * 63)
      for (let j = 0; j < 78; j++) {
        const u = r() * 2 - 1
        const v = (r() * 2 - 1) * Math.sqrt(1 - u * u)
        c.fillStyle = ['#1f564a', '#2d7854', '#519c50', '#87b750', '#c2ce5d', '#ffdf81'][
          Math.floor(2.1 - v * 1.65 + .75 * u + r() * 1.1)
        ]
        c.beginPath()
        c.ellipse(x + u * 29, y + v * 20, r() * 10 + 2, r() * 6 + 2, -.28, 0, circle)
        c.fill()
      }
    }
    c.restore()
  }
  return paper
}

// Fractures and moss stains. UVs cover one pillar face each.
export function shale() {
  const { ctx: c, paper } = page(256, 1024)
  const r = pigment(18664)
  c.fillStyle = '#cdcdc9'
  c.fillRect(0, 0, 256, 1024)
  for (let i = 0; i < 380; i++) {
    const x = r() * 256, y = r() * 1024, h = 24 + r() * 260
    c.fillStyle = i % 2 ? '#2b3c551b' : '#fff2ae31'
    c.beginPath()
    c.moveTo(x, y - h)
    c.lineTo(x - r() * 46, y)
    c.lineTo(x + r() * 56, y + 12 * r())
    c.lineTo(x + r() * 8, y + .74 * h)
    c.fill()
  }
  for (let i = 0; i < 38; i++) {
    const y = r() * 1024
    c.beginPath()
    c.moveTo(-5, y)
    for (let x = 0; x < 290; x += 42) c.lineTo(x, y - .037*x + r()*5)
    c.lineTo(0, y + 20 * r())
    c.fillStyle = '#1833304e'
    c.fill()
  }
  for (let i = 0; i < 320; i++) {
    const x = r() * 256, y = r() ** 4 * 851
    c.fillStyle = i % 2 ? '#7ecc5066' : '#5b9c3f99'
    c.fillRect(x, y, r() * 16, r() * 92)
  }
  return paper
}
