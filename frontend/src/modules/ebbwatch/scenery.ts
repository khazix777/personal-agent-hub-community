// All coordinates are logical pixels. Rasterise this static layer once per battlefield.
const skies = [
  // zenith, horizon, shallows, deep water, sun, distant stone, paving, reflected light, lichen
  ['#173b50', '#ffda99', '#449899', '#09293c', '#fff7bc', '#356373', '#88a8a1', '#f3ddb0', '#7dac62'],
  ['#28454b', '#d5e6b9', '#438d79', '#0c2e34', '#fff5c5', '#47655d', '#8ba195', '#e5e4b9', '#a6ba4b'],
  ['#27234c', '#e69173', '#81738a', '#181b38', '#fff0a0', '#57425e', '#8d8796', '#ffc999', '#d97855'],
  ['#263249', '#abdcf1', '#467294', '#0d1735', '#dcffff', '#344867', '#758fab', '#c9eefc', '#74baca'],
  ['#4d2c3a', '#f2b470', '#af6663', '#301d30', '#ffefad', '#5d3546', '#a48a80', '#ffdda4', '#dc9254'],
  ['#0e1934', '#7fc8c5', '#2f6e81', '#090e29', '#ffc16b', '#20485b', '#687c92', '#cbd6c7', '#62dbbd'],
]
type Paint = string | CanvasGradient
const tau = Math.PI * 2
const ink = '#102d39', gold = '#f9d586', cream = '#fff3c9'

export function paintScene(c: CanvasRenderingContext2D, rows: string[], chapter: number) {
  const [sky, haze, water, deep, sun, distant, tile, gleam, grass] = skies[chapter] ?? skies[0]
  let seed = chapter * 77 + 1349
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const span = (w: number) => (random() - .5) * w

  function gradient(y: number, bottom: number, ...colors: string[]) {
    const g = c.createLinearGradient(0, y, 0, bottom)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  const outlines = new Map<string, Path2D>()

  function path(d: string, fill: Paint | null, line?: Paint, weight = 1) {
    let p = outlines.get(d)
    if (!p) {
      p = new Path2D(d)
      outlines.set(d, p)
    }
    if (fill) { c.fillStyle = fill; c.fill(p) }
    if (line) { c.lineWidth = weight; c.strokeStyle = line; c.stroke(p) }
  }

  function poly(fill: Paint | null, ...points: number[]) {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
    if (fill) { c.fillStyle = fill; c.fill() }
  }

  function line(color: Paint, width: number, ...points: number[]) {
    poly(null, ...points)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }

  function oval(x: number, y: number, w: number, h: number, fill: Paint | null, border?: string, weight = 1) {
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, tau)
    if (fill) { c.fillStyle = fill; c.fill() }
    if (border) { c.lineWidth = weight; c.strokeStyle = border; c.stroke() }
  }

  function glow(x: number, y: number, r: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    oval(x, y, r, r, g)
  }

  function rect(x: number, y: number, w: number, h: number, fill: Paint) {
    c.fillStyle = fill
    c.fillRect(x, y, w, h)
  }

  function coast() {
    const east = chapter % 2 === 0
    const sx = east ? 865 : 335, sy = 73
    rect(0, 0, 1200, 124, gradient(0, 117, sky, water, haze))
    glow(sx, sy, 200, haze + 'cf')
    oval(sx, sy, 38, 38, sun)
    if (chapter === 5) oval(sx, sy - 4, 35, 35, sky)
    for (const r of [44, 63, 65, 111]) oval(sx, sy, r, r, null, sun + '85', .8)
    for (let a = 0; a < 60; a++) {
      const x = Math.cos(a * tau / 60), y = Math.sin(a * tau / 60)
      const r = a % 5 ? 60 : 51
      line(sun + 'a0', 1, sx + 63 * x, sy + 63 * y, sx + r * x, sy + r * y)
    }
    for (let i = 0; i < 106; i++) {
      const x = random() * 1200, y = random() * 108
      oval(x, y, 4 + random() * 79, random() * 2.3, y < 65 ? haze + '22' : haze + '5c')
    }
    for (let i = 0; i < 3; i++) {
      const baseline = 107 + i * 8
      c.globalAlpha = .32 + i * .21
      for (let k = 0; k < 16; k++) {
        const x = random() * 1200
        const width = 28 + random() * 137, h = (15 + random() * 88) * Math.min(1, Math.abs(x - sx) / 190)
        const crest = [x - width, baseline]
        for (let j = -10; j < 11; j++) {
          const f = 1 - Math.abs(j / 10)
          crest.push(x + j * width / 10, baseline - h * Math.pow(f, 2) * (.77 + random() * .22))
        }
        poly(distant, ...crest, x + width, baseline)
      }
    }
    c.globalAlpha = 1
    rect(0, 122, 1200, 638, gradient(122, 710, haze, water, distant, deep))
    const glints = [deep + '40', gleam + '50', water + '68', sun + '27']
    for (let i = 0; i < 4200; i++) {
      const x = random() * 1200, t = random(), y = 122 + t * t * 645
      if (Math.abs(595 - x) + Math.abs(375 - y) * 1.9 < 245) continue
      const size = (.8 + t * 3) * random()
      const highlight = Math.abs(x - sx) < 28 + (y - 122) * .55 * random() && y < 329
      const color = highlight ? sun + 'c0' : glints[i % 4]
      poly(color, x - size * 5, y, x, y - size * .56, x + size * 8, y + .45, x - size * .55, y + size * .18)
    }
    // Broken wave fronts blend the islands and the water without a hard horizon.
    rect(0, 94, 1200, 71, gradient(94, 165, haze + '00', haze + '87', haze + '00'))
    for (let i = 0; i < 124; i++) {
      const x = random() * 1200, y = 180 + random() * 575
      if (Math.abs(595 - x) + Math.abs(375 - y) * 1.9 < 403) continue
      c.save(); c.translate(x, y)
      const s = random() * .85 + .25
      c.scale(s, s)
      path('M-48 4 Q-21 1 -15 -1 Q4 -8 11 -3 L28 0 42 4 18 3 12 5 4 3 -19 4 -7 0 -24 3', deep + '3b')
      path('M-35 1 L-20 -1 Q-2 -9 12 -3 L23 0 6 -3 13 -1 -4 -3 -22 1 -15 -2', gleam + '62')
      c.restore()
    }
    for (let i = 0; i < 13; i++) {
      const x = sx - (east ? 1 : -1) * (78 + random() * 176), y = 23 + random() * 47
      c.save(); c.translate(x, y); c.rotate(span(.55)); const s = .23 + random() * .6; c.scale(s, s)
      path('M-14 -6 Q-4 -6 0 0 Q5 -7 12 -4 Q5 -4 0 3 Q-4 -4 -14 -6', deep)
      c.restore()
    }
  }

  function beacon(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, s)
    oval(0, 9, 99, 8, ink + '55')
    path('M-117 9 L-83 -4 -74 -3 -63 -12 -51 -11 -38 -30 -4 -41 31 -33 45 -25 52 -9 73 -8 99 9Z', deep)
    path('M-70 0 L-39 -28 -4 -41 29 -33 47 -21 -27 -16 -36 -11Z', distant)
    path('M-37 -20 Q-22 -64 -18 -131 H18 Q20 -77 33 -36 L40 -27 31 -16 -14 -14Z', gradient(-130, -17, deep, distant, deep), ink)
    path('M-8 -131 H13 L20 -68 30 -30 -4 -24Z', tile)
    path('M12 -131 H18 Q20 -77 34 -30 L26 -31Z', gleam)
    for (let j = 0; j < 5; j++) {
      const k = 19 + j * 2
      poly(ink, -k, -124 + 17 * j, k, -124 + 17 * j, k, -119 + 17 * j, -k, -121 + 17 * j)
      line(gleam, 1, -k, -125 + 17 * j, k, -125 + 17 * j)
      rect(0, -115 + 17 * j, 3, 7, ink)
    }
    path('M-23 -130 L-33 -143 H31 L22 -130Z M-22 -144 V-173 H21 V-144Z M-31 -173 Q-4 -187 0 -213 Q6 -184 31 -173Z', deep)
    for (let j = -2; j < 3; j++) rect(-3 + j * 8, -168, 6, 22, sun)
    line(gold, 2, -32, -143, 31, -143)
    line(gold, 1, 0, -220, 0, -198, 21, -175)
    oval(0, -204, 3, 3, gold)
    glow(0, -157, 60, '#ffac40aa')
    glow(0, -157, 21, '#fff7be')
    // Galleries, signal silk and the weathered steps leading down to the water.
    for (let j = -3; j < 4; j++) {
      line(deep, 1, j * 10, -153, j * 10, -143)
      line(gold, 1, j * 10, -153, j * 10 + 7, -144)
    }
    line(ink, 1, -30, -152, 30, -152)
    path('M-6 -185 L0 -202 7 -186 M-15 -181 L0 -202 15 -181', null, gold + '90')
    path('M-2 -23 L-2 -36 Q5 -46 12 -36 V-23', deep, gold)
    for (let j = 0; j < 7; j++) {
      rect(-4 - j * 2, -23 + j * 4.6, 18 + j * 4, 2.2, tile)
      line(gleam, 1, -4 - j * 2, -23 + j * 4.6, 14 + j * 2, -23 + j * 4.6)
    }
    for (let j = 0; j < 13; j++) {
      const d = (j % 2 ? -1 : 1) * (23 + random() * 47)
      tuft(d, -27 + Math.abs(d) * .45, random() * 1.1)
    }
    pennant(-31, -117, .85)
    for (let j = 0; j < 14; j++) oval(span(100), random() * 21, 14 + random() * 74, .8, gleam + '85')
    c.restore()
  }

  // Windswept leaves, rendered both as sunlit cracks of grass and as dark silhouettes.
  function tuft(x: number, y: number, size: number, silhouette = false) {
    c.save(); c.translate(x, y); c.scale(size, size)
    const lean = span(6)
    const tones = silhouette ? [deep, ink, distant, deep] : [ink, grass, water, gleam, grass]
    for (let n = 0; n < 12; n++) {
      const dx = span(24) + lean, dy = -random() * 16 - 3 + Math.abs(dx) * .34
      const xx = span(10)
      c.beginPath()
      c.moveTo(xx, 1)
      c.quadraticCurveTo(dx * .5, dy, dx, dy)
      c.quadraticCurveTo(dx * .32, dy * .75, xx + 2, 0)
      c.fillStyle = tones[n % tones.length]
      c.fill()
    }
    c.restore()
  }

  function surf(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, Math.abs(s))
    path('M-13 -1 Q24 -4 51 -28 L84 -31 48 -8 6 7 -10 4Z', water + '6f')
    path('M-8 2 Q7 -4 14 -6 T37 -19 L50 -24 41 -17 47 -19 29 -11 28 -12 8 -1 17 -4Z', gleam + 'bd')
    for (let k = 0; k < 18; k++) {
      const xx = random() * 56, yy = -xx * .53 + span(14)
      oval(xx, yy, random() * 5.2, .3 + random() * .7, k % 3 ? water : cream + 'bb')
      if (k % 3 === 0) oval(xx, yy - 4, random() * 1.4, random() * 1.4, cream + 'b0')
    }
    c.restore()
  }

  function pennant(x: number, y: number, scale: number) {
    c.save(); c.translate(x, y); c.scale(scale, scale)
    path('M-2 0 C4 38 -9 64 -19 81 L-11 73 -12 85 1 70 2 75 Q24 55 22 0Z', '#883f3d', deep)
    path('M1 0 L20 0 Q22 35 13 55 Q15 46 12 33 Q7 63 -15 77 Q2 50 1 0', '#cf684e')
    path('M1 6 H18 Q18 39 11 47 L12 38 -6 64 Q5 38 1 6Z M10 13 L5 25 9 35 14 24Z', null, gold, 1)
    line(deep, 3, -7, 0, 28, 0)
    line(gold, 1, -7, -1, 28, -1)
    oval(28, 0, 2.8, 2.8, gold)
    c.restore()
  }

  function boat(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, s)
    for (let i = 0; i < 15; i++) oval(span(45), random() * 17, random() * 42, .6, i % 3 ? gleam + 'a8' : distant)
    path('M-48 -15 Q-37 -6 -9 -8 L34 -12 55 -22 41 -4 27 0 -33 0Z', deep)
    path('M-46 -13 Q-29 -3 36 -9 L50 -17', null, gold)
    line(deep, 2, 0, -6, -4, -85)
    path('M-6 -76 Q-11 -45 -41 -28 L-35 -19 -2 -13 Q-11 -46 -6 -76Z', gleam, deep)
    path('M0 -72 L31 -51 Q22 -36 31 -21 L5 -15 Q-3 -36 0 -72', gleam, deep)
    for (let i = 0; i < 4; i++) {
      line(distant, 1, 0, -64 + i * 13, i === 2 ? 26 : 31, -50 + i * 10)
      line(distant, 1, -5, -58 + i * 13, -14 - i * 9, -52 + i * 10)
    }
    path('M-4 -84 Q12 -91 26 -82 L12 -82 18 -78 -4 -80Z', '#b84234')
    line(ink, .9, -4, -82, 50, -16)
    line(ink, .9, -4, -82, -45, -14)
    glow(31, -14, 8, '#ffb329')
    c.restore()
  }

  // Abandoned tidal observatory on the later horizons.
  function observatory(x: number, y: number) {
    c.save(); c.translate(x, y)
    path('M-134 0 L-93 -8 -88 -26 -75 -24 -48 -39 40 -36 78 -23 92 -8 110 -7 137 0Z', deep)
    path('M-89 -15 L-69 -23 -63 -36 -17 -41 48 -40 87 -15 47 -28 -69 -26Z', distant)
    path('M-53 -32 L-43 -51 H43 L52 -32Z', tile, deep)
    for (let i = 0; i < 6; i++) rect(-42 - i * 2, -51 + i * 4, 84 + i * 4, 2, distant)
    for (const side of [-1, 1]) {
      c.save(); c.scale(side, 1)
      path('M24 -52 L34 -69 40 -167 45 -180 50 -153 56 -45 69 -34 24 -34Z M64 -27 L70 -105 80 -119 83 -30Z', deep)
      path('M41 -167 L45 -180 43 -60 34 -47Z M71 -104 L80 -119 74 -38 66 -32Z', tile)
      line(gold, 1, 35, -98, 51, -98)
      line(gold, 1, 35, -92, 51, -92)
      pennant(76, -86, .66)
      c.restore()
    }
    oval(0, -121, 57, 57, null, deep, 10)
    oval(0, -121, 58, 58, null, gold, 1)
    oval(0, -121, 47, 47, null, gold, 2)
    oval(0, -121, 40, 40, null, deep, 2)
    for (let i = 0; i < 16; i++) {
      c.save(); c.translate(0, -121); c.rotate(i * tau / 16)
      poly(gold, -3, -58, 0, i % 4 ? -49 : -38, 3, -58)
      c.restore()
    }
    poly(deep, -8, -121, 0, -160, 8, -121, 0, -83)
    poly(gold, -4, -121, 0, -150, 4, -121, 0, -94)
    glow(0, -121, 37, '#ffcd69')
    oval(0, -121, 7, 7, sun)
    for (let i = 0; i < 19; i++) oval(span(152), random() * 23, random() * 59, .7, i % 3 ? gleam + 'a8' : distant)
    c.restore()
  }

  function arches(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, Math.abs(s))
    const blocks = 'M-152 168 V-32 H79 L75 -24 52 -23 60 -16 47 -12 43 -5 52 -2 37 3 34 17 26 13 C-42 37 -36 81 -31 163Z'
    path(blocks, deep, ink, 2)
    c.save(); c.translate(-15, -1)
    path(blocks, gradient(-30, 160, distant, deep), deep, 2)
    path('M-127 140 Q-105 11 33 -5 L44 -17 -129 -19Z', deep)
    path('M-147 -37 H55 L72 -31 61 -26 H-143Z', tile, deep)
    line(gold, 1.2, -133, -25, 58, -25)
    for (let i = 0; i < 8; i++) {
      const a = i * .18, b = a + .16
      const sx = 46 - Math.sin(a) * 124, sy = 104 - Math.cos(a) * 124
      const ex = 46 - Math.sin(b) * 124, ey = 104 - Math.cos(b) * 124
      const d = 103 + span(6)
      const ax = 46 - Math.sin(a) * d, ay = 104 - Math.cos(a) * d
      poly(i % 2 ? distant : ink, sx, sy, ex, ey, 46 - Math.sin(b) * d, 104 - Math.cos(b) * d, ax, ay)
      line(tile + '73', 1, sx, sy, ex, ey)
      line(deep, 1, sx, sy, ax, ay)
    }
    path('M-96 125 Q-85 -13 43 -21', null, gold + '86', 1.3)
    path('M-87 125 Q-84 3 31 -17', null, gold + '70', .9)
    for (let n = 0; n < 5; n++) {
      const xx = span(120) - 18
      poly(deep, xx, -35, xx + 4, -41 - random() * 9, xx + 16, -45, xx + 24, -36)
      tuft(xx, -36, 1 + random() * .98, true)
    }
    c.restore()
    path('M-71 0 Q-49 87 31 2 M-71 -13 Q-36 76 31 -1', null, deep, 2)
    pennant(-34, 35, 1.23)
    line(deep, 1, 11, 19, 11, 65)
    path('M0 67 L11 57 22 67 20 89 11 98 2 89Z', deep)
    rect(4, 69, 14, 18, gold)
    line(ink, 1.4, 11, 66, 11, 89)
    glow(11, 78, 36, '#ffac42da')
    glow(11, 78, 13, cream)
    c.restore()
  }

  function foreground() {
    // Keep the nearest occupied square clear at both edges, including high ground.
    arches(89, 507, 1.33)
    arches(1108, 534, -1.17)
    for (const side of [1, -1]) {
      c.save()
      if (side === -1) { c.translate(1200, 0); c.scale(-1, 1) }
      path('M-5 584 L51 621 73 625 89 666 117 646 164 670 177 692 250 706 278 733 321 743 368 774 -5 772Z', deep)
      for (let i = 0; i < 24; i++) {
        const x = random() * 340, y = 681 + x * .32 + span(25)
        const w = random() * 45
        poly(ink, x - w, y + 6, x - w * .3, y - 16, x + w, y - 5, x + w * .4, y + 6)
        line(distant, 2, x - w, y + 6, x - w * .3, y - 16, x + w, y - 5)
        tuft(x, y - 8, 1 + random() * 3, true)
      }
      for (let j = 0; j < 18; j++) {
        const x = random() * 210, y = 762, h = random() * 83
        path(`M${x} ${y} q-30 -60 26 ${-h} q-34 ${h * .53} -14 ${h}`, deep)
      }
      c.restore()
    }
    const shade = c.createRadialGradient(600, 360, 305, 600, 360, 715)
    shade.addColorStop(0, '#05112500'); shade.addColorStop(1, '#020a217b')
    rect(0, 0, 1200, 760, shade)
  }
  const slabFace = new Path2D('M-54 0 L0 -28 54 0 0 28 Z')
  const stone = gradient(-29, 35, gleam + '75', ink + '16', deep + '47')

  function pavement(mark: string) {
    const raised = mark === '^', wet = mark === ':'
    const bottom = raised ? 54 : 36
    poly(deep, -55, 0, 0, 29, 55, 0, 55, bottom, 0, bottom + 29, -55, bottom)
    poly(gradient(2, bottom + 18, distant, deep), 0, 28, 55, 0, 55, bottom - 3, 0, bottom + 26)
    for (let i = 0; i < 2; i++) {
      c.save()
      if (i) c.scale(-1, 1)
      for (let j = 0; j < 11; j++) {
        const x = random() * 52
        const y = (55 - x) * 29 / 55
        line((i ? water : tile) + '44', random() * 4, x, y, x, y + random() * bottom)
      }
      for (let b = 11; b < bottom; b += 13) {
        line(deep, 1.5, 0, b + 29, 55, b)
        const u = random() * 40 + 6, v = b + 29 - u * 29 / 55
        line(deep, 1.5, u, v, u, v - 11)
      }
      const edge = raised ? '#c8954e' : tile
      poly(edge + 'a0', 0, 29, 55, 0, 55, 6, 0, 35)
      line(ink, 1, 0, 35, 55, 6)
      line(gleam, 1.6, 0, 29, 55, 0)
      c.restore()
    }
    const top = raised ? '#d2b676' : wet ? '#a78561' : tile
    path('M-55 0 L0 -29 55 0 0 29 Z', top, deep, 1.5)
    c.save(); c.clip(slabFace)
    rect(-55, -29, 110, 58, stone)
    for (let j = 0; j < 34; j++) {
      const x = span(90), y = span(44)
      const w = random() * 6
      poly(j % 3 ? deep + '23' : gleam + '52', x - w, y, x + w, y - w * .7, x + w + 1, y, x, y + 1)
    }
    path('M-50 0 L0 -26 50 0 0 26 Z', null, raised ? cream : gleam + '95', 1.1)
    if (random() < .55) {
      const d = span(48)
      line(deep + '88', 1, d - 16, -20, d, -12, d - 3, -9, d + 11, -4)
      line(gleam + '66', 1, d - 15, -20, d + 1, -12, d - 2, -9, d + 12, -4)
    }
    if (wet) {
      for (let k = 0; k < 12; k++) {
        const x = span(60), y = span(40)
        oval(x, y, random() * 17, 1.7, water + 'b1')
        oval(x - 2, y - .4, random() * 9, .55, cream)
      }
    }
    if (raised) {
      for (const d of [10, 15]) line(cream, 2, -9, d + 4, 0, d, 9, d + 4)
    }
    if (mark === '*') {
      oval(0, 0, 32, 17, deep + 'dd', gold, 2)
      oval(0, 0, 25, 13, null, gold)
      for (let i = 0; i < 4; i++) {
        c.save(); c.scale(1, .52); c.rotate(i * Math.PI / 2)
        poly(gold, -6, -6, 0, -38, 6, -6, 0, 0)
        c.restore()
      }
      oval(0, 0, 6, 4, cream)
    }
    c.restore()
    if (mark === '#') {
      poly(deep + '74', -48, 0, -10, -7, 15, 9, -16, 18)
      oval(-6, 5, 33, 14, deep + '8f')
      path('M-25 -4 L-14 -13 17 -13 25 -4 25 7 12 14 -13 14 -25 7Z', deep, ink)
      path('M-24 -4 L-13 -12 15 -12 24 -4 12 6 -11 6Z', tile, gleam)
      path('M-16 -3 L-16 -49 -7 -54 5 -46 15 -47 15 -3 8 2 -7 2Z', distant, ink)
      path('M-7 -49 L6 -42 6 1 -7 1Z', tile)
      path('M-16 -49 L-7 -57 3 -54 15 -47 6 -42Z', gleam, ink)
      for (const y of [-35, -11]) {
        line(deep, 5, -16, y - 5, -7, y, 7, y, 15, y - 4)
        line(gold, 1.2, -16, y - 7, -7, y - 2, 7, y - 2, 15, y - 6)
      }
      path('M-5 -23 L0 -30 4 -23 0 -16Z', ink, gold)
      line(gleam, 1, -12, -40, -12, -19, -15, -14)
      line(deep, 1, 10, -30, 10, -24, 12, -22, 12, -12)
      line(distant, 1, -13, -49, -6, -51, -2, -48, 0, -50, 4, -46)
      line(gold, 1, -25, 3, -12, 10, 12, 10, 24, 3)
      tuft(-13, -49, .55)
      poly(distant, -25, 5, -11, 10, -14, 15, -31, 10)
      poly(tile, -31, 10, -25, 5, -16, 6, -19, 11)
    }
    if (mark === '+') {
      poly(deep + '77', -48, 0, -8, -18, -8, -7, -35, 8)
      for (let i = 0; i < 3; i++) {
        const x = -32 + i * 13, y = -3 - i * 6.8
        c.save(); c.translate(x, y)
        path('M-11 -14 L3 -21 11 -17 11 -2 -3 5 -11 1Z', distant, ink)
        path('M-11 -14 L3 -21 11 -17 -3 -10Z', tile, gleam)
        line(gold, 1.3, -3, -6, 10, -13)
        line(ink, 1.2, -10, -9, -4, -5, -4, 3)
        if (i === 1) {
          path('M-8 -14 L4 -20 8 -18 -2 -12Z', distant)
          line(gold, 1.2, 3, -9, 3, 0)
        }
        c.restore()
      }
    }
  }

  c.save()
  c.lineJoin = 'round'
  coast()
  if (chapter === 0 || chapter === 1 || chapter === 3) beacon(chapter % 2 ? 1009 : 191, 243, 1)
  else observatory(chapter % 2 ? 1009 : 191, 239)
  boat(chapter % 2 ? 177 : 1023, 184, .79)
  if (chapter === 1 || chapter === 4) boat(chapter % 2 ? 278 : 922, 149, .48)
  // Project once. Shadows and foam stay beneath all tiles, including on split causeways.
  const land = rows.flatMap((row, y) => Array.from(row, (mark, x) => ({
    x: 570 + (x - y) * 55,
    y: 170 + (x + y) * 29,
    mark,
    left: !rows[y + 1] || rows[y + 1][x] === '~',
    right: !row[x + 1] || row[x + 1] === '~',
  })).filter(cell => cell.mark !== '~'))
  for (const { x, y } of land) {
    poly(deep + '51', x - 93, y + 51, x - 16, y + 13, x + 55, y + 36, x - 39, y + 81)
  }
  for (const { x, y, left, right } of land) {
    if (left) surf(x, y + 68, -1)
    if (right) surf(x, y + 68, 1)
  }
  for (const { x, y, mark } of land) {
    c.save()
    c.translate(x, y - (mark === '^' ? 18 : 0))
    pavement(mark)
    if (mark === '+' || mark === '#' || mark === ':' || (mark === '.' && random() < .31)) {
      const dx = mark === '+' ? -28 : mark === '#' ? 14 : (random() > .5 ? 35 : -35)
      const dy = mark === '#' ? 11 : 4
      tuft(dx, dy, .5 + random() * .43)
      tuft(dx + 5, dy - 3, .55)
    }
    c.restore()
  }
  foreground()
  c.restore()
}
