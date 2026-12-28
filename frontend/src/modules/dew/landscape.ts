// Static plates. All coordinates are in design pixels, independent of the backing store.
type Pen = CanvasRenderingContext2D
type Paint = string | CanvasGradient

const seasons = [
  { sky: '#55bee2', haze: '#fff8bc', far: '#a4cfb0', near: '#68b795', water: '#4bcbd1',
    leaf: '#347453', mid: '#75ac3e', tip: '#bde85e', turf: '#8aca57', light: '#b9e775', bloom: '#fff5b0' },
  { sky: '#211954', haze: '#e998ec', far: '#9f75c9', near: '#625ba7', water: '#567ad7',
    leaf: '#262451', mid: '#544693', tip: '#9e78df', turf: '#534b8b', light: '#8069ad', bloom: '#71f9fe' },
  { sky: '#46bbcf', haze: '#fff0ab', far: '#84d5ca', near: '#42afab', water: '#18b5ba',
    leaf: '#166661', mid: '#2c9880', tip: '#a2d95b', turf: '#60be81', light: '#99dd84', bloom: '#ff9dbe' },
  { sky: '#24315b', haze: '#ffbe91', far: '#a18499', near: '#736982', water: '#7489b8',
    leaf: '#553e58', mid: '#a75b58', tip: '#ffb450', turf: '#bd784d', light: '#eda85c', bloom: '#fff191' },
  { sky: '#6999d5', haze: '#fff5e1', far: '#bcceea', near: '#86acce', water: '#66aed9',
    leaf: '#385b87', mid: '#6795b5', tip: '#f7ffff', turf: '#91c3df', light: '#e2fdff', bloom: '#8effed' },
]

function brushes(c: Pen, chapter: number) {
  const s = seasons[chapter]
  let seed = 917 + chapter
  function rand() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  c.lineJoin = c.lineCap = 'round'
  function wash(y: number, end: number, ...inks: string[]) {
    const g = c.createLinearGradient(0, y, 0, end)
    inks.forEach((color, i) => g.addColorStop(i / (inks.length - 1), color))
    return g
  }
  function path(d: string, fill: Paint, line = '', width = 2) {
    const p = new Path2D(d)
    if (fill) { c.fillStyle = fill; c.fill(p) }
    if (line) { c.strokeStyle = line; c.lineWidth = width; c.stroke(p) }
  }
  function oval(x: number, y: number, w: number, h: number, fill: Paint, angle = 0) {
    c.beginPath()
    c.ellipse(x, y, w, h, angle, 0, Math.PI * 2)
    c.fillStyle = fill
    c.fill()
  }
  function block(x: number, y: number, w: number, h: number, fill: Paint, r = 0) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fillStyle = fill
    c.fill()
  }
  function halo(x: number, y: number, r: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.substring(0, 7) + '00')
    oval(x, y, r, r, g)
  }
  function place(x: number, y: number, scale: number, draw: () => void, angle = 0) {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.scale(scale, scale)
    draw()
    c.restore()
  }

  function sparkle(x: number, y: number, r: number) {
    place(x, y, r, () => path('M0 -1 Q0 0 .68 0 Q0 0 0 1 Q0 0 -.68 0 Q0 0 0 -1', '#fffed7'))
  }
  function flower(x: number, y: number, r: number, fill: string) {
    for (let i = 0; i < 5; i++) {
      const a = 1.257 * i - 1.5
      oval(x + Math.cos(a) * r * .6, y + Math.sin(a) * r * .6, r * .52, r * .39, fill, a)
    }
    oval(x, y, r * .45, r * .45, '#e49740')
    oval(x - r * .1, y - r * .1, r * .35, r * .32, '#ffdb58')
  }
  function bush(x: number, y: number, r: number) {
    oval(x, y, r, r * .6, s.leaf)
    for (let i = 0; i < 8; i++) {
      const a = i * .46, h = r * (.18 + .25 * rand())
      const u = x + r * .76 * Math.cos(a), v = y - r * .5 * Math.sin(a)
      oval(u, v, h, h, s.mid)
      oval(u - h * .22, v - h * .44, h * .77, h * .55, s.tip)
      oval(u - h * .6, v - h * .42, h * .46, h * .35, s.tip)
    }
    for (let i = 0; i < 18; i++) {
      const u = x + r * (rand() * 1.65 - .825), v = y + r * (rand() * .75 - .5)
      oval(u, v, r * .115, r * .06, (i % 3 ? s.leaf : s.tip) + '77', rand() * 1.6 - .8)
    }
  }

  // A miniature of this glasshouse marks each lane's home end.
  function dome() {
    const trim = '#643d39', brass = '#e9a849'
    const pane = chapter === 1 || chapter === 3
      ? wash(-98, 0, '#fff6af', '#ffa756', '#df6557') : wash(-98, 0, '#fffed0', '#8bebdd', '#3b929f')
    path('M-68 -8 L-68 -37 Q-67 -80 0 -104 Q67 -80 68 -37 L68 -8Z', pane, trim, 5)
    path('M-61 -42 Q-53 -80 0 -100 L-47 -42 Z M-31 -42 L-1 -97 L-12 -43Z', '#ffffff80')
    path('M0 -102 Q-41 -76 -41 -37 V-5 M0 -102 Q41 -76 41 -37 V-5 M0 -102 V-30', '', trim, 3)
    path('M-68 -38 Q0 -33 68 -38 M-53 -70 Q0 -64 53 -70', '', trim, 4)
    path('M-68 -39 Q0 -34 68 -39 M-53 -71 Q0 -65 53 -71', '', brass, 2)
    for (let i = -58; i < 65; i += 11) {
      oval(i, -14, 5, 8 + rand() * 10, s.leaf + 'b0', rand() - .5)
    }
    block(-74, -13, 148, 16, trim, 4)
    block(-72, -11, 144, 7, brass, 3)
    path('M-18 0 V-29 Q-18 -48 0 -51 Q18 -48 18 -29 V0Z', '#ffde83', trim, 5)
    path('M-11 0 V-28 Q-11 -40 0 -42 Q11 -40 11 -28 V0Z', trim)
    path('M-9 -102 L0 -122 L9 -102 Z', brass, trim, 3)
    oval(0, -121, 5, 5, '#ffda65')
    oval(-2, -122, 2, 2, '#fffcdb')
  }
  return { s, rand, wash, path, oval, block, halo, place, sparkle, flower, bush, dome }
}


export function landscape(c: Pen, chapter: number): void {
  c.save()
  const { s, rand, wash, path, oval, block, halo, place, sparkle, flower, bush, dome } = brushes(c, chapter)
  const night = chapter === 1, tide = chapter === 2, gale = chapter === 3, frost = chapter === 4
  const sun = night ? '#dcf9ff' : '#fffac5'
  block(0, 0, 1200, 400, wash(0, 206, s.sky, s.haze))
  if (night || frost) {
    for (let i = 0; i < 100; i++) sparkle(rand() * 1200, rand() * 160, 1 + rand() ** 4 * 6)
  }
  if (gale) {
    path('M581 0 L510 74 L557 64 L465 163 L525 81 L480 89 L541 0Z', '#ffe8ea')
    halo(522, 61, 95, '#fcf6ff99')
  } else if (night) {
    halo(556, 79, 120, '#9df2ffb0')
    path('M569 38 A43 43 0 1 0 596 97 A37 37 0 0 1 569 38Z', sun)
  } else {
    halo(553, 89, 210, '#ffffd8dd')
    oval(553, 89, 42, 42, sun)
    for (let i = 0; i < 14; i++) {
      place(553, 89, .75 + rand() * .5, () => path('M-4 -51 L0 -151 L5 -51 Z', '#fffec536'), .45 * i)
    }
  }
  // Cloud banks and four layers of ridgeline recede into the river valley.
  for (let i = 0; i < 14; i++) {
    const x = rand() * 1200, y = rand() * 120
    place(x, y, .4 + rand() * 1.2, () => {
      c.globalAlpha = night ? .18 : .6
      path('M-100 0 Q-86 -10 -53 -10 Q-43 -31 -29 -26 C-21 -55 22 -44 19 -20 Q42 -28 50 -10 Q76 -12 84 0Z',
        wash(-38, 0, gale ? '#615280' : '#fff8e6', gale ? '#352e59' : s.haze))
      oval(9, 4, 121, 2, '#fffbe0aa')
    })
  }
  for (let i = 0; i < 2; i++) {
    let d = 'M-120 300'
    for (let x = -120; x < 1320; x += 95) {
      const y = 102 + i * 56 + rand() * 48 + 46 * Math.cos((x - 510) * .008)
      d += frost || gale ? ` L${x} ${y} l31 19 18 -10` : ` Q${x - 40} ${y - 36} ${x} ${y + 3}`
      if (frost) path(`M${x - 40} ${y + 50} l40 -50 38 25 -18 4 -12 -6 -12 11 2 -12Z`, '#f4fcff')
    }
    path(d + 'L1320 300Z', wash(95, 273, i ? s.near : s.far, s.haze))
  }
  path('M0 116 Q248 142 375 206 Q520 246 730 163 Q1008 86 1200 169 V400 H0Z',
    wash(137, 254, s.near, s.far))
  for (let i = 0; i < 123; i++) {
    const x = 10 * i, y = 210 - 32 * Math.sin(x * .0095)
    oval(x, y, 7 + rand() * 12, 8 + rand() * 23, s.near)
  }
  block(0, 210, 1200, 190, wash(203, 370, s.far, s.mid))
  path('M0 175 Q126 121 387 225 Q458 245 586 227 Q750 209 890 260 L1200 300 V400 H0Z',
    wash(177, 366, s.tip, s.mid))

  path('M512 302 C691 277 589 202 873 200 Q1015 184 1200 250 V400 H631Z',
    wash(200, 390, s.tip, s.mid, s.leaf))
  // A bend in the stream follows the sun's reflection.
  const river = new Path2D('M562 210 C405 239 717 226 574 261 C492 281 227 310 536 400 H765 C253 298 613 327 653 259 C676 223 456 244 578 210Z')
  c.fillStyle = wash(210, 382, s.haze, s.water, s.near)
  c.fill(river)
  c.strokeStyle = '#fff5bf99'
  c.lineWidth = 2
  c.stroke(river)
  c.save()
  c.clip(river)
  for (let i = 0; i < 170; i++) {
    const x = 400 + rand() * 310, y = 212 + rand() * 188
    oval(x, y, rand() * 35, 1.2, i % 4 ? '#f8fff985' : s.near)
    if (!(i % 7)) sparkle(x, y, 6)
  }
  c.restore()
  for (let i = 0; i < 150; i++) {
    oval(648 + rand() * 410, 258 + rand() * 110, 1 + rand() * 10, 2, i % 5 ? s.tip + '70' : s.leaf + '44', -.04)
  }
  path('M824 238 C792 280 619 271 673 303 C726 328 869 300 783 400 L922 400 C951 272 738 310 722 292 C712 281 833 271 844 238',
    wash(239, 411, '#fff4b5', '#d78e59'))
  for (let i = 0; i < 26; i++) {
    oval(821 + rand() * 65, 332 + rand() * 60, 1 + rand() * 7, 2, '#bd744b7a', -.21)
  }
  // Local flora frames each chapter.
  function tree() {
    oval(18, 3, 52, 8, s.leaf + '4d')
    path('M-14 3 Q-3 -52 -12 -129 L8 -134 Q2 -65 15 3Z', '#654148')
    if (night) {
      path('M-14 1 Q-2 -77 -21 -110 L16 -110 Q6 -48 16 1Z', wash(-111, 0, '#8afdfd', '#7362a6'))
      path('M-68 -97 C-39 -187 30 -189 66 -97 Q2 -73 -68 -97Z', wash(-164, -78, '#f8adff', '#6b48b3'), s.leaf, 4)
      oval(-1, -98, 61, 10, s.bloom)
      for (let i = 0; i < 6; i++) oval(rand() * 65 - 38, -110 - rand() * 35, 7, 5, '#ffe2ff')
      halo(0, -93, 74, '#7dfbfb8f')
    } else if (tide) {
      for (let i = 0; i < 9; i++) {
        place(-5, -126, .6 + rand() * .55, () => {
          path('M0 0 Q44 -39 88 24 L65 18 L48 3 L52 14 Q33 1 0 0Z', i % 2 ? s.mid : s.tip)
        }, i * .65)
      }
      oval(1, -119, 12, 12, '#d8743e')
      oval(-13, -120, 10, 10, '#ffb750')
    } else if (frost || gale) {
      for (let i = 0; i < 4; i++) {
        place(0, -26 - i * 36, 1 - .12 * i, () => {
          path('M-63 0 Q-24 -31 2 -95 Q32 -27 59 -2 Q14 16 -63 0Z', s.leaf)
          path('M-55 -10 Q-19 -54 2 -95 Q21 -43 43 -20 L9 -32 L17 -18 L-14 -32Z', s.tip)
        })
      }
    } else {
      bush(0, -141, 44)
      bush(-12, -106, 52)
      bush(18, -80, 43)
      for (let i = 0; i < 12; i++) oval(rand() * 63 - 31, -159 + rand() * 91, 4, 4, '#ffd759')
    }
  }
  for (const [x, y, size] of [[393,241,.46], [442,247,.25], [662,244,.44], [697,246,.57],
    [968,230,.84], [1017,246,1.13], [1080,239,.79], [1194,283,1.46]]) place(x, y, size, tree)


  const wood = '#693d3b', beam = '#b76639'
  const roof = ['#eb5946', '#a55cd5', '#f37959', '#bb4240', '#3785aa'][chapter]
  place(583, 261, .81, () => {
    oval(3, 8, 80, 6, s.leaf + '47')
    path('M-87 0 Q0 -35 87 0 L79 11 Q0 -21 -79 11Z', '#e89951', wood, 3)
    path('M-87 0 Q0 -35 87 0', '', '#ffec99', 3)
    for (const x of [-74, -37, 0, 37, 74]) {
      const y = -33 + x * x / 418
      block(x - 3, y, 6, 19, wood, 2)
      oval(x, y, 4, 3, '#ffc975')
    }
    path('M-75 -18 Q0 -41 75 -18', '', wood, 3)
  }, .12)
  for (let i = 0; i < 6; i++) {
    bush(500 + i * 8, 263 + rand() * 5, 7 + rand() * 6)
    bush(648 + i * 8, 288 + rand() * 8, 9 + rand() * 5)
  }
  // Windmill above the conservatory.
  place(810, 234, 1, () => {
    oval(7, 7, 126, 17, s.leaf + '77')
    path('M-58 0 L-37 -121 H37 L58 0Z', wash(-118, 0, '#ffc071', '#fff4c8', '#e89b63'), wood, 6)
    path('M17 -114 L33 -114 L54 0 L18 0Z', '#a04f3c66')
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      path('M16 -121 L27 0 M43 -74 L22 -39 L53 -13 M17 -66 H43', '', beam, 6)
      c.restore()
    }
    for (let i = 0; i < 25; i++) {
      const x = rand() * 75 - 36
      block(x, -103 + rand() * 97, rand() * 8 + 4, 4, '#ba664366', 1)
    }
    path('M-53 -109 Q-8 -150 0 -193 Q14 -146 53 -109 Q0 -97 -53 -109Z',
      wash(-184, -102, '#ffaa4f', roof, '#993c45'), wood, 5)
    path('M-38 -115 L-11 -149 L-1 -165 L-14 -132Z', '#ffe896ad')
    path('M-54 -109 Q0 -97 54 -109 M-48 -73 Q0 -62 48 -73', '', wood, 8)
    path('M-50 -112 Q0 -100 50 -112 M-45 -76 Q0 -65 45 -76', '', '#ffbf5a', 3)
    path('M-12 -28 V-78 Q0 -94 12 -78 V-28Z', '#ffdc65', wood, 4)
    path('M-12 -54 H12 M0 -86 V-32', '', wood, 3)
    // Pinwheel sails with stitched panels.
    place(0, -121, 1, () => {
      for (let i = 0; i < 4; i++) {
        path('M-2 -26 L-2 -110 L27 -110 L25 -46Z', '#fff3cc', wood, 4)
        path('M1 -109 L25 -109 L25 -97 H1 Z M1 -61 L23 -61 V-47 L1 -30Z', roof)
        path('M-1 -12 V-114 M0 -78 H25 M0 -62 H25 M0 -96 H25', '', beam, 3)
        path('M-2 0 V-112', '', wood, 5)
        path('M-4 -20 V-112', '', '#ffcf78', 2)
        c.rotate(Math.PI / 2)
      }
      oval(0, 0, 18, 18, wood)
      oval(-1, -2, 14, 14, '#ffc153')
      oval(0, 0, 9, 9, roof)
      oval(-3, -4, 4, 4, '#fffad5')
    }, -.69)
    place(-68, 8, .48, dome)
    place(69, 8, .58, dome)
    place(0, 18, .66, dome)
    for (const x of [-92,-59,-38,36,72,109]) bush(x, 13, 12 + rand() * 8)
    for (let i = 0; i < 17; i++) {
      const x = 25 + rand() * 82
      flower(x * (i % 2 ? -1 : 1), 9 + rand() * 12, 4, i % 3 ? s.bloom : '#ffa395')
    }
  })

  // Light garland over the herb garden.
  path('M907 198 Q1007 264 1139 123', '', wood)
  for (let i = 1; i < 14; i++) {
    const t = i / 14, x = 907 + 200 * t + 32 * t * t, y = 198 + 132 * t - 207 * t * t
    place(x, y, .8 + .4 * t, () => {
      path('M0 0 V8', '', wood)
      if (night || gale) {
        oval(0, 12, 5, 7, '#fff989')
        halo(0, 12, 25, '#fff89be0')
      } else path('M-6 2 L8 -1 L2 20Z', i % 2 ? '#ff7347' : '#ffe482', wood, 1)
    }, -.23 * (1 - t))
  }
  for (let i = 0; i < 11; i++) bush(245 + i * 16, 254 + 2 * i, rand() * 12 + 20)
  for (let i = 0; i < 7; i++) bush(864 + i * 56, 327 - 11 * i, rand() * 20 + 44)
  for (let i = 0; i < 24; i++) {
    const x = i * 54, y = 398 - 45 * Math.cos(i * .57)
    bush(x, y, 44 + rand() * 37)
    for (let k = 0; k < 7; k++) {
      const px = x + rand() * 127 - 63, py = y - rand() * 63
      oval(px, py, 5, 17, s.leaf, rand() * 2 - 1)
      if (k % 3) flower(px, py - 12, 5 + rand() * 9, k % 2 ? s.bloom : '#fffefa')
    }
  }
  for (let i = 0; i < 18; i++) bush(1207 - rand() * 141, rand() * 69 - 23, 22 + rand() * 47)
  for (let i = 0; i < 55; i++) {
    const x = rand() * 1200, y = 37 + rand() * 327
    if (gale) path(`M${x} ${y} l-13 28`, '', '#f0feff55', 1)
    else if (frost) oval(x, y, 3, 3, '#ffffffcc')
    else if (night) {
      halo(x, y, 12, '#ffefa7a8')
      oval(x, y, 2, 2, '#fff18f')
    } else if (i % 5 === 0) sparkle(x, y, 7)
    else oval(x, y, 4, 1.6, i % 3 ? '#fffad1c0' : s.tip, rand() - 1)
  }
  c.restore()
}

/** Background for an eight by five board; a wet row is still plantable. */
export function field(c: Pen, chapter: number, rows: number[], water: number[]): void {
  c.save()
  const { s, rand, wash, path, oval, block, halo, place, sparkle, flower, bush, dome } = brushes(c, chapter)
  block(0, 0, 1000, 580, wash(0, 580, s.leaf, s.mid, s.leaf))
  for (let i = 0; i < 24; i++) {
    bush(18 + i * 43, 14 + rand() * 12, 29)
    bush(18 + i * 43, 568 + rand() * 12, 39)
  }
  for (let i = 0; i < 60; i++) {
    const x = i * 16 + rand() * 25
    const y = i % 2 ? 12 + rand() * 15 : 559 + rand() * 9
    place(x, y, .72 + rand() * .45, () => {
      if (chapter === 1) {
        block(-3, -2, 6, 12, '#98eaff', 3)
        path('M-12 0 Q-3 -24 12 0Z', '#ed97ff', s.leaf)
        oval(0, 0, 11, 2, s.bloom)
        halo(0, 4, 23, '#aefbff94')
      } else if (chapter === 2) {
        for (let k = -2; k <= 2; k++) {
          oval(k * 6, 0, 15, 5, k % 2 ? s.leaf : s.tip, k * .7 - 1.57)
        }
        flower(0, 1, 8, s.bloom)
      } else if (chapter === 3) {
        path('M-14 3 Q-12 -9 9 -8 Q6 5 -14 3 M15 1 Q0 0 -3 12 Q10 16 15 1', '#ffd06e')
        path('M-11 3 Q-7 -2 6 -6', '', '#c26237')
      } else if (chapter === 4) {
        path('M-9 1 L0 -17 L9 1 L0 14Z', '#9bffff', '#3977ad')
        path('M0 -15 L7 1 L0 12Z', '#609fe5')
        sparkle(-4, -4, 9)
      } else flower(0, 0, 5 + rand() * 5, i % 3 ? s.bloom : '#fffef6')
    }, Math.sin(i) * .44)
  }
  for (let row = 0; row < 5; row++) {
    const top = 40 + row * 100
    if (!rows.includes(row)) {
      for (let i = 0; i < 25; i++) {
        const x = i * 42
        bush(x, top + 48 + rand() * 24, 41)
        flower(x + 9, top + 18 + rand() * 35, 6 + rand() * 6, i % 2 ? s.bloom : '#fff7f0')
      }
      place(0, top + 70, 1, () => {
        block(0, -4, 1000, 13, '#7e5138')
        block(0, -5, 1000, 6, '#e7b96a')
        for (let i = 0; i < 29; i++) {
          place(10 + i * 36, 0, 1, () => {
            path('M-8 19 V-20 L0 -30 L8 -20 V19Z', '#edc680', '#814932', 2)
            path('M-5 11 V-19 L0 -25 L4 -21', '', '#ffe5a4', 3)
            oval(0, 0, 2, 2, '#945b32')
          }, rand() * .2 - .1)
          bush(10 + i * 36, 21, 16 + rand() * 9)
        }
      })
      block(0, top, 1000, 100, '#153d4742')
      continue
    }
    const wet = water.includes(row)
    block(0, top, 1000, 100, s.leaf)
    place(0, top, 1, () => {
      for (let col = 0; col < 8; col++) {
        place(98 + 100 * col, 0, 1, () => {
          block(1, 2, 98, 97, wet ? '#176c81' : s.mid, 9)
          const gradient = wet ? wash(0, 100, '#66e1e0', '#39b2c5', '#2495b1')
            : wash(0, 104, s.light, s.turf)
          block(1, 1, 98, 95, gradient, 9)
          if ((col + row) % 2) block(1, 1, 98, 95, '#163d4b16', 9)
          path('M3 26 V10 Q3 3 10 3 H90 Q97 3 97 10', '', '#fffce362', 2.5)
          for (let k = 0; k < 15; k++) {
            const x = 12 + rand() * 76, y = 11 + rand() * 77
            if (wet) {
              oval(x, y, rand() * 10 + 1, .5 + rand(), '#b8fffe88')
            } else {
              oval(x, y, rand() * 6 + 1, 1 + rand() * 2, k % 3 ? '#ffffd52b' : s.leaf + '20', rand() * .6 - .3)
            }
          }
          if (wet) {
            place(16, 77, .8, () => {
              path('M0 0 L11 -5 A14 10 0 1 0 13 3Z', '#84da78', '#307f72')
              if (!(col % 3)) flower(4, -7, 8, s.bloom)
            })
            sparkle(79, 14 + rand() * 21, 6)
          } else if (chapter === 4) {
            path('M6 14 Q13 3 32 8 T76 4 Q94 2 96 11 Q70 19 63 13 Q28 24 6 14Z', '#ffffffa8')
            path('M14 94 L88 21 M3 61 L60 4', '', '#efffff49', 6)
            sparkle(12 + rand() * 75, 66 + rand() * 19, 7)
          } else if (chapter === 3) {
            path('M12 26 Q57 20 62 9 M37 84 Q72 83 84 68', '', '#fff2bf59', 2)
            place(12 + rand() * 73, 70 + rand() * 15, .7, () => {
              path('M-16 2 Q-8 -12 14 -5 Q1 10 -16 2', '#91393765')
              path('M-15 3 L3 -2', '', '#ffce7777')
            }, rand())
          } else {
            for (let k = 0; k < 3; k++) {
              const x = k ? 7 + rand() * 16 : 72 + rand() * 15
              const y = k % 2 ? 13 + rand() * 16 : 75 + rand() * 12
              path(`M${x} ${y} l-4 -6 5 3 1 -6 2 6 5 -4 -3 7Z`, s.leaf + '44')
              if (rand() < .14) flower(x, y - 5, 3.5, s.bloom + 'cc')
            }
          }
        })
      }
      for (const x of [0, 901]) {
        block(x, 2, 96, 96, wash(3, 96, s.mid, s.leaf), 16)
        bush(x + 12, 16, 20)
        bush(x + 68, 23, 22)
        oval(x + 48, 77, 45, 12, '#0f243650')
      }
      place(48, 79, .53, dome)
      place(951, 81, .92, () => {
        path('M-41 0 V-30 A40 40 0 0 1 39 -30 V0Z', '#2b233d', '#372e42', 5)
        path('M-33 -1 V-28 A32 32 0 0 1 31 -28 V-1', '', '#837287', 13)
        for (let i = 0; i < 7; i++) {
          place(0, -29, 1, () => {
            path('M-5 -27 L-8 -42 H8 L5 -27Z', '#ae9b95', '#574759', 2)
            path('M-5 -39 H5', '', '#dcc6ac', 2)
          }, (i - 3) * .44)
        }
        for (const x of [-32, 32]) {
          block(x - 8, -30, 16, 14, '#918187', 3)
          block(x - 10, -13, 20, 14, '#bba694', 3)
        }
        path('M-25 0 H25 L16 -24 H-16Z', wash(-24, 0, '#2b233d', '#826c76'))
      })
      for (const x of [5, 77, 919, 996]) bush(x, 92, 15 + rand() * 6)
      if (chapter === 1) {
        halo(46, 56, 54, '#ffcc567a')
        for (const x of [12, 84, 907, 991]) {
          halo(x, 73, 16, '#9aebffdd')
          sparkle(x, 73, 8)
        }
      }
      if (chapter === 4) {
        for (const x of [48, 951]) place(x, 16, 1, () => {
          path('M-29 13 Q0 -16 29 13 L18 12 L15 24 L12 11 L3 8 L-5 11 L-12 10 L-16 19 L-19 9Z',
            '#f6ffff', '#7ab6de')
        })
      }
    })
  }
  c.restore()
}
