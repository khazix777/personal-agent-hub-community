// Draw each layer once at 2x, then animate the crowns independently of the roots.
// All coordinates are in a 100 × 100 square, with some breathing room for motion.
type Paint = string | CanvasGradient
type Palette = [string, string, string]
type Kind = 'plant' | 'beast'
type Artist = (pen: ReturnType<typeof brushes>) => void

const ink = '#25303f', cream = '#fff4d2', light = '#fffdf4'
const green: Palette = ['#dcfb73', '#7bc549', '#23905f']
const pine: Palette = ['#8ff8ae', '#31c693', '#136777']
const gold: Palette = ['#fffba3', '#ffc938', '#ec7626']
const fire: Palette = ['#ffb553', '#f45045', '#aa2949']
const berry: Palette = ['#ffacc2', '#ef488a', '#8e286b']
const grape: Palette = ['#ebc6ff', '#ac79f2', '#524caa']
const aqua: Palette = ['#d0ffff', '#4fd6e2', '#3479ba']
const ice: Palette = ['#fbffff', '#b1e0ff', '#6c91da']
const clay: Palette = ['#ffdd91', '#c68150', '#7b4650']
const wool: Palette = ['#fffdf4', '#fff2cf', '#daa388']
const dusk: Palette = ['#b2bdde', '#6973a1', '#3d365e']

function brushes(c: CanvasRenderingContext2D) {
  c.lineCap = c.lineJoin = 'round'
  function grad(colors: Palette, y = 14, h = 63) {
    const g = c.createLinearGradient(40, y, 48, y + h)
    g.addColorStop(0, colors[0])
    g.addColorStop(.59, colors[1])
    g.addColorStop(1, colors[2])
    return g
  }
  function shape(path: Path2D, fill: Paint | null, width: number, color: Paint) {
    if (fill) {
      c.fillStyle = fill
      c.fill(path)
    }
    if (width) {
      c.strokeStyle = color
      c.lineWidth = width
      c.stroke(path)
    }
  }
  function path(d: string, fill: Paint, w = 3, color: Paint = ink) {
    shape(new Path2D(d), fill, w, color)
  }
  function line(d: string, color: Paint = ink, w = 2.5) {
    shape(new Path2D(d), null, w, color)
  }
  function oval(x: number, y: number, rx: number, ry: number, fill: Paint, w = 3, a = 0, color: Paint = ink) {
    const p = new Path2D()
    p.ellipse(x, y, rx, ry, a, 0, 2 * Math.PI)
    shape(p, fill, w, color)
  }
  function dot(x: number, y: number, r: number, fill: Paint, w = 0) {
    oval(x, y, r, r, fill, w)
  }
  function place(x: number, y: number, a: number, sx: number, sy: number, paint: () => void) {
    c.save()
    c.translate(x, y)
    c.rotate(a)
    c.scale(sx, sy)
    paint()
    c.restore()
  }
  function pair(fn: () => void, mid = 50) {
    fn()
    place(2 * mid, 0, 0, -1, 1, fn)
  }
  function glint(x: number, y: number, r = 7, fill: Paint = light) {
    place(x, y, 0, r / 10, r / 10, () =>
      path('M0 -12 Q1 -2 10 0 Q2 2 0 12 Q-1 2 -10 0 Q-1 -2 0 -12Z', fill, 0))
  }
  function leaf(x: number, y: number, angle: number, size: number, colors: Palette) {
    place(x, y, angle, size, size, () => {
      path('M0 0 Q-25 -12 -6 -37 L0 -44 Q2 -39 7 -35 Q24 -10 0 0Z', grad(colors, -40, 40), 3.1 / size)
      path('M0 -32 Q3 -13 1 -2 Q18 -12 4 -31Z', '#14454425', 0)
      line('M0 -4 Q-3 -16 0 -30 M-1 -15 L-7 -22 M-1 -11 L6 -19', '#16433795', 2)
      oval(-5, -29, 2.3, 4.5, '#fffcdc9c', 0, .42)
    })
  }
  function eyes(x: number, y: number, mood = 'happy', scale = 1) {
    place(x, y, 0, scale, scale, () => {
      pair(() => {
        oval(-17, 5, 5.3, 2.7, '#ff8878ac', 0, -.15)
        if (mood === 'calm') line('M-16 -1 Q-11 5 -6 -1', ink, 3)
        else {
          oval(-11, 0, 4, 6.4, ink, 0)
          dot(-12, -2.6, 1.7, light)
          dot(-10, 3.2, 1.1, '#7facae')
          if (mood === 'brave') line('M-17 -8 L-6 -4', ink, 3.6)
        }
      }, 0)
      if (mood === 'wow') oval(0, 5, 2.3, 3.1, ink, 0)
      else if (mood === 'happy') path('M-4 3 Q0 5 4 3 C3 12 -3 12 -4 3Z', '#fd8c86', 2.3)
      else line('M-4 4 Q0 8 4 4', ink, 2.5)
    })
  }
  return { grad, path, line, oval, dot, place, pair, glint, leaf, eyes }
}

function roots({ pair, path, line, leaf, grad, oval }: ReturnType<typeof brushes>, id: number) {
  const shade = [3, 7, 11].includes(id) ? aqua : [5, 14, 15].includes(id) ? grape : green
  if (id === 11 || id === 7) {
    path('M50 84 L21 71 C-12 82 15 96 53 95 C97 94 113 68 61 71Z', grad(pine, 70, 24))
    line('M34 87 Q13 86 20 79 M64 88 L77 84', '#bbffdb', 2.6)
  } else {
    line('M48 86 Q38 65 53 46', ink, 13)
    line('M48 86 Q38 65 53 46', '#67b953', 7)
    pair(() => leaf(48, 86, -1.15, 1, pine))
    pair(() => oval(35, 86, 16, 7.5, grad(shade, 79, 15), 2.8, -.2))
  }
  pair(() => leaf(50, 90, -.89, .73, shade))
}

const crowns: Artist[] = [
  // 蜜铃兰
  ({ grad, path, line, dot, oval, eyes, glint, leaf }) => {
    leaf(48, 23, -1.22, .71, green)
    leaf(47, 23, .94, .67, pine)
    line('M46 24 Q45 12 56 6', ink, 5)
    dot(57, 7, 4.2, grad(gold, 3, 7), 2.5)
    dot(36, 72, 7, grad(gold, 68, 12), 2.7)
    dot(60, 71, 10, grad(gold, 66, 14), 3)
    path('M12 62 C24 55 10 22 46 21 C86 18 72 49 90 60 Q81 78 69 67 Q55 82 40 69 Q22 79 12 62Z', grad(gold))
    path('M15 60 Q24 68 39 61 Q56 70 70 60 Q79 65 86 59 Q80 74 69 65 Q54 79 40 67 Q24 76 15 60Z', cream, 0)
    line('M28 39 Q31 29 43 28', light, 4.6)
    oval(25, 46, 2, 3, light, 0)
    eyes(55, 48)
    glint(81, 26, 10, '#ffdd6b')
    glint(81, 26, 6)
  },
  // 绯羽草
  ({ grad, path, line, eyes, leaf }) => {
    leaf(41, 57, -1.32, .93, fire)
    leaf(44, 46, -.92, 1.07, fire)
    path('M18 58 Q14 35 39 30 Q61 26 78 38 L91 33 Q89 46 82 50 Q92 78 56 80 Q28 84 18 58Z', grad(fire, 23, 60))
    path('M32 56 Q44 44 60 52 Q81 41 82 58 C81 81 41 87 32 56Z', grad(wool, 46, 36), 0)
    path('M28 45 Q24 18 52 7 L50 20 Q61 12 79 11 Q72 34 45 40 L51 29Z', grad(fire, 8, 35))
    line('M35 33 L44 19 M55 29 L67 20', '#ffe47a', 3)
    line('M18 51 L31 58 M21 64 L33 67', '#ffbe4e', 3.4)
    eyes(61, 58, 'brave', .92)
  },
  // 岩鳞果
  ({ grad, path, line, pair, eyes, leaf }) => {
    leaf(50, 23, -.85, .61, green)
    leaf(48, 23, .93, .71, pine)
    path('M9 65 L6 45 L18 26 L43 16 L70 19 L89 37 L92 63 L80 81 L54 89 L23 83Z', grad(clay))
    path('M26 63 L32 45 L54 33 L78 43 L86 61 L73 79 L48 82 L32 75Z', grad(clay, 43, 42), 2.4)
    path('M11 40 L20 24 L47 14 L74 20 L90 38 L83 53 L64 42 L55 49 L39 42 L22 56Z', grad(clay, 12, 42))
    path('M28 22 L50 17 L67 23 L51 38Z', grad(gold, 18, 20), 2.4)
    line('M36 24 L49 21 M16 36 L22 28 M12 54 L15 65', cream, 3.2)
    pair(() => path('M10 59 L26 67 L29 84 L14 76Z', grad(clay, 56, 25), 2.4))
    eyes(57, 63, 'brave')
  },
  // 霜鬓菊
  ({ grad, oval, line, dot, glint, place, eyes }) => {
    for (let i = 0; i < 12; i++) {
      place(50, 44, Math.PI * i / 6, 1, 1, () => {
        oval(0, -26, 10.3, 16, grad(i % 2 ? aqua : ice, -41, 31), 2.5)
        line('M-3 -34 L-2 -26', light, 3)
      })
    }
    dot(53, 45, 27, grad(aqua, 26, 49), 3)
    oval(57, 48, 21, 18, grad(ice, 35, 30), 0)
    glint(52, 30, 7, '#4c76c6')
    eyes(58, 49, 'wow', .86)
    glint(14, 25, 9)
    glint(82, 61)
  },
  // 爆浆莓
  ({ grad, line, leaf, dot, glint, eyes, oval }) => {
    line('M51 31 C45 -4 84 4 73 19', ink, 5)
    glint(74, 17, 13, '#ffb727')
    glint(74, 17)
    leaf(43, 33, -.58, .74, pine)
    leaf(46, 33, -1.32, .84, green)
    for (const [x, y] of [[34, 64], [23, 45], [43, 34], [67, 37], [74, 56], [55, 64], [41, 54]]) {
      dot(x, y, 17, grad(berry, y - 17, 34), 2.5)
      oval(x - 7, y - 7, 5, 3, '#ffe2dc', 0, -.6)
    }
    oval(54, 54, 27, 24, grad(berry, 33, 44), 0)
    eyes(58, 54, 'happy')
  },
  // 三弦兰
  ({ grad, place, path, oval, line, eyes, dot }) => {
    for (const a of [-1.22, 1.22, 0]) {
      place(48, 50, a, 1, 1, () => {
        path('M0 13 Q-35 -20 0 -46 Q33 -20 0 13Z', grad(grape, -42, 46))
        line('M0 -6 L0 -33', '#ffde77', 2.3)
        dot(0, -32, 4, grad(gold, -36, 7), 2)
        line('M-11 -19 L-9 -25', light, 3.3)
      })
    }
    path('M20 58 Q22 42 42 40 Q50 34 63 41 Q88 42 82 65 Q76 84 54 77 Q29 89 20 58Z', grad(grape, 33, 45))
    oval(55, 57, 23, 16, grad(wool, 43, 31), 0)
    eyes(57, 56, 'calm')
  },
  // 抚心棉
  ({ grad, path, line, oval, eyes, leaf }) => {
    leaf(50, 32, -.94, .78, pine)
    leaf(48, 31, .9, .82, green)
    path('M15 59 C-1 48 10 29 27 30 C29 9 59 8 65 25 C79 18 93 29 87 44 C102 59 84 73 74 70 C62 91 41 83 37 75 Q16 79 15 59Z', grad(wool, 29, 49))
    line('M20 42 Q22 36 30 36 M38 26 Q42 18 51 22', light, 4.3)
    oval(56, 57, 26, 17, '#fff7dd', 0)
    path('M53 39 C29 24 48 15 53 24 C59 15 77 24 53 39Z', grad(berry, 19, 19), 2.3)
    eyes(56, 54, 'calm')
    line('M17 13 V25 M11 19 H23 M84 6 V14 M80 10 H88', '#ff6685', 5)
  },
  // 灯芯荷
  ({ grad, pair, path, oval, line, dot, eyes, glint }) => {
    pair(() => path('M44 81 Q8 74 8 36 Q36 40 44 81Z', grad(berry, 30, 52)))
    path('M50 5 Q57 17 70 25 C110 61 63 85 50 83 C14 81 7 43 30 26 Q48 14 50 5Z', grad(gold, 17, 60))
    line('M26 42 Q27 35 39 27', light, 4.5)
    dot(26, 50, 2.5, light)
    oval(55, 49, 21, 21, '#fff8bd9e', 0)
    eyes(55, 46, 'happy')
    pair(() => path('M50 83 Q19 82 11 58 Q40 58 50 83Z', grad(berry, 56, 26)))
    path('M50 62 Q66 75 50 86 Q34 75 50 62Z', grad(wool, 63, 23), 2)
    glint(72, 13, 9)
    glint(90, 28, 6)
  },
  // 穹针松
  ({ path, grad, line, eyes, dot }) => {
    path('M9 68 L31 37 L17 36 L52 4 L63 27 L82 30 L72 43 L90 65 L76 66 L83 83 L46 76 L21 82 L27 68Z', grad(pine))
    path('M28 63 Q35 32 58 39 Q87 37 80 59 Q78 77 49 73Z', grad(green, 43, 32), 2.6)
    path('M14 54 L31 33 L27 29 L55 17 L50 30 L93 15 L73 41 L57 45 L46 52 L31 49Z', grad(pine, 19, 36))
    line('M60 32 L80 23 M28 44 L39 35', '#e1ff9d', 3)
    dot(51, 39, 5, grad(gold, 33, 11), 2)
    eyes(58, 58, 'brave', .89)
  },
  // 苔刺团
  ({ grad, path, place, line, dot, eyes, oval }) => {
    for (let i = 0; i < 10; i++) {
      place(50, 47, i * .628, 1, 1, () =>
        path('M-11 -30 L0 -45 L12 -29Z', grad(i % 2 ? green : wool, -42, 14), 2.5))
    }
    dot(50, 47, 36, grad(green, 12, 65), 3)
    line('M34 23 Q16 47 35 71 M63 19 Q83 42 67 75', '#26673870', 2.7)
    for (const [x, y] of [[26, 31], [22, 52], [32, 68], [55, 70], [75, 33], [45, 23]]) {
      oval(x, y, 4, 4.5, '#578f48', 0)
      path(`M${x-3} ${y} l-1 -9 l7 8 l-3 3Z`, cream, 1.9)
    }
    oval(54, 47, 24, 15, '#dfff8d', 0)
    eyes(55, 46, 'calm', .94)
  },
  // 双子梨
  ({ grad, path, place, line, leaf, eyes }) => {
    for (const [x, y, s] of [[71, 43, .88], [33, 48, 1]]) {
      place(x, y, x > 40 ? .14 : -.16, s, s, () => {
        line('M0 -16 Q-9 -28 0 -40', ink, 5.2)
        leaf(0, -29, x > 40 ? 1.3 : -1.3, .54, green)
        path('M-18 -3 C-16 -39 14 -35 18 -5 C43 26 4 38 -17 28 Q-36 14 -18 -3Z', grad(gold, -30, 56))
        line('M-11 -10 Q-10 -21 -5 -21', light, 3.8)
        eyes(4, 10, x > 40 ? 'wow' : 'happy', .81)
      })
    }
  },
  // 潮音莲
  ({ grad, place, path, line, pair, eyes, dot }) => {
    for (const a of [-1.25, 1.25, -.65, .65, 0]) {
      place(50, 57, a, 1, 1, () => {
        path('M0 8 Q-32 -14 0 -51 Q30 -16 0 8Z', grad(a === 0 ? ice : aqua, -48, 53))
        line('M-9 -18 Q-10 -28 -3 -37', light, 2.6)
      })
    }
    path('M22 56 C15 29 85 25 79 56 Q77 79 47 76 Q25 74 22 56Z', grad(ice, 37, 32))
    pair(() => path('M50 79 Q17 84 5 57 Q34 56 50 79Z', grad(aqua, 55, 26)))
    dot(50, 74, 7.5, grad(gold, 65, 18), 2.3)
    eyes(55, 52, 'wow')
    dot(88, 26, 6, grad(aqua, 19, 13), 2)
    dot(92, 13, 3, light, 1.6)
  },
  // 烛冠花
  ({ grad, path, line, eyes, pair, glint }) => {
    path('M42 83 Q1 72 14 26 L31 42 Q19 26 50 3 Q42 26 61 29 L66 12 Q79 21 77 40 L92 28 Q96 87 42 83Z', grad(fire, 9, 68))
    path('M51 76 Q16 74 25 47 L39 55 Q35 35 51 28 Q54 46 67 45 L67 52 L79 45 Q84 78 51 76Z', grad(gold, 28, 50), 0)
    line('M21 45 Q19 59 27 65 M34 30 L40 21', '#ffeda4', 3.1)
    pair(() => path('M49 83 Q20 86 10 68 Q27 62 49 83Z', grad(fire, 66, 20)))
    eyes(54, 58, 'brave')
    glint(78, 21)
  },
  // 萤丝藤
  ({ grad, path, line, leaf, eyes, dot, glint }) => {
    const loop = 'M42 75 Q5 74 12 45 C19 11 64 0 77 27 Q85 51 59 42'
    line(loop, ink, 11)
    line(loop, '#50c980', 5.5)
    leaf(30, 24, -1, .57, green)
    leaf(50, 21, .87, .55, pine)
    path('M29 61 Q23 29 58 33 Q88 36 81 58 Q78 85 31 79 L16 82Z', grad(pine, 37, 41))
    path('M32 61 Q34 45 44 45 Q53 45 55 52 Q80 30 80 59 Q75 77 54 71 Q37 76 32 61Z', grad(green, 43, 32), 0)
    eyes(57, 58, 'happy')
    for (const [x, y] of [[11, 51], [32, 26], [79, 28], [89, 72]]) {
      dot(x, y, 8.6, grad(gold, y - 9, 19), 2.5)
      glint(x, y, 6)
    }
  },
  // 虹晶蕨
  ({ grad, path, line, pair, eyes, glint, place }) => {
    for (const a of [-1.15, 1.15, -.59, .59, 0]) {
      place(49, 57, a, 1, a === 0 ? 1.12 : .96, () => {
        path('M0 8 L-12 -25 L0 -47 L12 -25Z', grad(a === 0 ? berry : grape, -42, 39))
        path('M0 -43 L-1 -21 L-10 -25Z', '#ffffff9f', 0)
        line('M0 3 V-22 L10 -25', '#ffd2c9', 1.6)
      })
    }
    path('M18 55 L28 40 L50 33 L77 39 L85 57 L67 77 L42 81 L26 74Z', grad(berry, 32, 47))
    path('M21 54 L30 41 L52 36 L38 50Z M62 74 L79 58 L75 66Z', '#fff3ddb2', 0)
    pair(() => glint(21, 21, 9))
    eyes(56, 58, 'calm')
  },
  // 星轨葵
  ({ grad, path, line, dot, oval, eyes, glint }) => {
    dot(50, 46, 35, grad(dusk, 10, 71), 3)
    oval(50, 46, 49, 17, '#efb9331c', 5.7, -.45)
    oval(50, 46, 49, 17, '#0000', 2.6, -.45, '#ffde4d')
    path('M45 10 Q50 0 55 10 L66 30 L89 33 Q97 34 90 42 L73 58 L77 78 Q79 87 69 83 L50 73 L28 83 Q20 86 22 76 L26 57 L9 41 Q4 33 14 32 L36 29Z', grad(gold, 13, 69))
    path('M30 71 L43 48 L50 20 L57 45 L79 39 L62 54 L69 73 L50 63Z', '#fffbc477', 0)
    line('M43 32 L50 16 M16 39 L30 37', light, 3.5)
    eyes(55, 51, 'happy')
    glint(84, 16, 10)
    glint(16, 68, 8)
  },
]

type Brush = ReturnType<typeof brushes>
function snarl(b: Brush, x: number, y: number, s = 1, color = '#ffce50') {
  const { place, pair, path, dot, oval, line } = b
  place(x, y, 0, s, s, () => {
    pair(() => {
      path('M-18 -8 L-5 -3 Q-4 8 -13 6 Q-20 5 -18 -8Z', ink, 1.7)
      oval(-11, .3, 3.5, 4.2, color, 0)
      dot(-9, -1, 1.4, light)
      line('M-19 -9 L-5 -4', ink, 3)
    }, 0)
    path('M-9 10 Q0 7 9 10 Q0 22 -9 10Z', ink, 1.2)
    path('M3 10 H8 L4 15Z', light, 0)
  })
}

function pelt(b: Brush, shade: Palette, x = 59, y = 63) {
  b.oval(x, y, 30, 24, b.grad(shade, y - 20, 42))
  b.oval(x - 4, y + 11, 17, 10, b.grad(wool, y + 3, 20), 0)
}

function paw(b: Brush, id: number) {
  const shade = [dusk, fire, clay, grape, aqua, berry, pine, green, clay, ice, clay, grape, aqua, gold, ice][id]
  b.path('M16 65 L32 65 L30 79 Q31 95 14 93 C4 92 8 83 14 82Z', b.grad(shade, 66, 26))
  b.path('M60 65 L78 65 L83 83 Q87 95 72 94 Q57 93 63 84Z', b.grad(shade, 66, 26))
  b.line('M15 91 L17 87 M70 92 L70 88', ink, 2.3)
}

function wing(b: Brush, id: number) {
  const { grad, path, pair, oval, line, glint } = b
  if (id === 11) {
    pair(() => {
      path('M32 51 Q14 46 6 18 Q-2 38 7 51 L2 46 Q0 77 30 70Z', grad(grape))
      line('M12 44 L24 55 M10 54 L20 61', '#614678', 3)
    })
  } else {
    const moth = id === 3
    pair(() => {
      const shade = moth ? grape : berry
      path('M45 54 Q24 4 5 15 Q-5 50 23 54 Q2 59 11 83 L26 79 L20 92 Q48 86 45 54Z', grad(shade))
      path('M36 51 Q9 38 11 20 Q28 22 36 51Z', grad(moth ? dusk : gold, 20, 26), 2.5)
      oval(23, 66, 8, 12, grad(shade, 57, 21), 2.4, .94)
      glint(23, 35, 6)
      glint(23, 67)
    })
  }
}

const beasts: Artist[] = [
  // 灰绒
  b => {
    const { grad, path, oval, line, dot } = b
    dot(83, 54, 13, grad(wool, 40, 27), 3)
    pelt(b, dusk, 58, 65)
    path('M18 43 C-14 -2 26 -11 36 39 Q53 -1 72 10 Q84 26 52 49Z', grad(dusk))
    line('M24 30 L16 15 M46 35 L62 20', '#ffadad', 6.3)
    path('M8 54 Q8 32 37 34 L49 29 L49 37 Q70 44 62 61 L69 64 L59 67 L65 73 Q29 94 8 68 L13 65 L5 62Z', grad(dusk, 34, 45))
    path('M10 63 Q21 69 32 61 Q42 69 59 65 L53 73 Q21 87 10 63Z', cream, 0)
    oval(34, 43, 8, 3, '#ece7ff', 0, -.3)
    snarl(b, 31, 58)
  },
  // 赤尾
  b => {
    const { path, line, grad, oval } = b
    path('M66 78 Q48 65 63 42 Q68 34 58 33 L47 36 Q43 13 70 12 Q90 11 96 33 L91 30 Q108 73 66 78Z', grad(fire))
    path('M48 34 C55 5 93 10 91 39 Q81 17 69 34 Q64 26 48 34Z', cream, 0)
    line('M79 35 Q89 48 75 57', '#ffad40', 4)
    pelt(b, fire)
    path('M10 53 Q5 33 16 25 L28 40 L41 39 L60 27 L56 51 L68 61 L59 62 L63 69 Q36 90 8 73 L4 63Z', grad(fire, 31, 50))
    path('M8 61 Q18 66 27 62 Q43 70 58 61 Q42 87 10 72Z', cream, 0)
    oval(43, 44, 5, 2, '#ffed8a', 0, -.4)
    line('M58 69 L73 75 M59 62 L75 64', ink, 2)
    snarl(b, 28, 58, .97)
  },
  // 角砾犰
  b => {
    const { path, line, grad, oval } = b
    path('M27 54 L37 31 L59 13 L61 23 L82 25 L92 45 L97 64 L85 78 L54 80Z', grad(clay))
    path('M47 33 Q74 40 71 79 L57 81 Q60 52 32 46Z', grad(clay, 33, 48))
    line('M64 26 Q85 40 85 72', ink, 3.5)
    line('M70 26 L81 29 L86 38 M48 41 L55 46', cream, 3.3)
    oval(31, 63, 24, 20, grad(clay, 45, 34))
    path('M8 51 Q12 29 43 33 L60 43 L53 65 L30 50 L5 56Z', grad(clay, 31, 26))
    path('M15 45 Q3 39 6 19 Q14 34 29 35Z', grad(wool, 21, 25))
    snarl(b, 29, 64, .92)
  },
  // 雾隐蛾
  b => {
    const { path, grad, pair, dot, line, oval } = b
    oval(53, 65, 16, 22, grad(grape, 43, 40))
    line('M43 72 L62 72 M47 79 L58 79', ink, 2.4)
    pair(() => {
      line('M38 39 Q38 12 26 12', ink, 4)
      dot(26, 12, 5.6, grad(grape, 7, 12), 2.5)
    })
    path('M21 57 Q17 29 46 27 Q82 30 71 56 L76 63 Q42 83 17 60Z', grad(grape, 27, 38))
    path('M25 41 Q45 52 67 41 Q70 65 46 66 Q21 66 25 41Z', '#503d7a', 0)
    snarl(b, 44, 51, .97, '#93ffed')
  },
  // 沫鳍獭
  b => {
    const { path, line, dot, grad, oval } = b
    path('M63 66 Q94 59 92 23 L80 32 L75 18 Q61 26 70 45 L49 53Z', grad(aqua))
    line('M75 42 L84 35 M74 37 L73 31', '#e3fcff', 2.7)
    pelt(b, aqua)
    dot(17, 38, 10, grad(aqua, 28, 20), 3)
    dot(50, 36, 10, grad(aqua, 26, 20), 3)
    oval(34, 57, 30, 25, grad(aqua, 36, 46))
    path('M6 60 Q17 63 30 56 Q38 62 60 58 C53 87 9 86 6 60Z', cream, 0)
    path('M53 51 L72 45 L68 57 L76 54 L65 68 L52 64Z', grad(ice, 45, 22), 2.3)
    snarl(b, 29, 57)
    dot(16, 18, 6, grad(aqua, 10, 14), 2.3)
    dot(33, 10, 3, light, 2)
  },
  // 霞光蝶
  b => {
    const { line, grad, dot, oval, path, pair } = b
    pair(() => {
      line('M47 40 Q42 13 39 11', ink, 3.5)
      dot(39, 11, 5, grad(gold, 6, 9), 2.3)
    })
    oval(51, 63, 16, 22, grad(berry, 50, 30))
    path('M51 66 Q39 60 38 69 Q38 74 51 80 Q63 74 63 69 Q61 60 51 66Z', cream, 0)
    oval(45, 46, 23, 21, grad(berry, 30, 32))
    snarl(b, 43, 47, .89, '#bdfdd8')
    line('M45 24 V34 M40 29 H50', light, 3.6)
  },
  // 电鬃貂
  b => {
    const { path, grad, line, oval } = b
    path('M66 54 L92 15 L96 26 L80 43 L96 38 L76 73Z', grad(gold))
    pelt(b, pine)
    path('M14 52 L9 33 L28 39 L60 12 L57 28 L85 19 L70 42 L83 40 L61 60 L63 70 Q46 86 9 72 L5 62Z', grad(aqua, 18, 57))
    path('M31 40 L51 26 L47 38 L70 28 L50 49 L50 40 L36 44Z', grad(gold, 35, 17), 2.3)
    path('M8 65 L27 60 L37 66 L55 60 Q42 82 11 71Z', cream, 0)
    oval(64, 55, 8, 2.6, '#207084', 0, -.43)
    snarl(b, 28, 57, .91)
    line('M62 70 L76 60 L75 67 L90 60', gold[1], 3)
  },
  // 苔甲龟
  b => {
    const { path, grad, dot, leaf, oval } = b
    leaf(62, 28, -.64, .64, pine)
    leaf(60, 29, .86, .71, green)
    path('M21 64 Q24 17 59 18 Q92 15 96 70 L76 83 L36 79Z', grad(green, 22, 58))
    path('M49 42 L64 32 L84 44 L79 64 L55 64Z M35 30 L47 42 M65 32 L64 19 M84 44 L89 40 M79 64 L87 74', grad(pine, 29, 36), 3)
    dot(65, 46, 5.4, green[0])
    path('M32 66 Q87 73 96 62 Q101 84 55 86 L35 79Z', grad(clay, 67, 19))
    oval(28, 58, 24, 23, grad(green, 33, 49))
    path('M10 65 Q31 73 49 62 Q31 94 10 65Z', cream, 0)
    snarl(b, 26, 59, .9)
  },
  // 孢子狸
  b => {
    const { path, line, grad, dot, oval } = b
    path('M55 57 Q89 52 73 26 Q95 27 96 50 Q96 75 78 79Z', grad(clay))
    line('M79 45 L92 42 M74 56 L91 58', ink, 6)
    pelt(b, clay)
    dot(14, 44, 9, ink)
    dot(53, 42, 10, ink)
    oval(34, 61, 30, 22, grad(clay, 35, 46))
    path('M7 64 L12 50 L30 56 L50 49 L58 62 L44 69 L30 65 L22 70Z', '#653834', 0)
    snarl(b, 30, 60, 1, '#ffe48c')
    path('M17 43 Q14 17 40 12 L48 6 L62 14 Q75 17 70 35 Q62 46 17 43Z', grad(fire, 8, 36))
    oval(36, 26, 8, 6, cream, 0, -.76)
    dot(57, 29, 5.3, cream)
    dot(77, 12, 5, grad(gold, 7, 9), 2.4)
  },
  // 霜影狐
  b => {
    const { path, grad, line, glint } = b
    path('M57 66 Q76 43 71 9 Q97 20 91 45 L97 36 Q103 77 68 79Z', grad(grape))
    path('M76 15 Q90 22 90 43 L83 37 L78 48Z', ice[0], 0)
    pelt(b, ice)
    path('M14 49 Q3 28 11 16 L30 38 L39 38 L61 15 Q67 27 55 48 L69 58 L56 63 L66 70 L31 84 L5 67 L13 59 L3 54Z', grad(ice, 17, 61))
    path('M11 65 L29 54 L44 66 L57 60 L47 74 L31 81Z', light, 0)
    path('M15 28 L25 40 L19 44Z M55 27 L44 41 L50 44Z', grape[1], 0)
    line('M30 42 L33 48 L37 42', grape[2], 3)
    glint(83, 47, 9)
    snarl(b, 30, 59, .92, '#75ecff')
  },
  // 橡角王
  b => {
    const { grad, path, line, dot, oval } = b
    path('M27 50 Q31 17 65 16 L83 6 L81 22 Q98 43 95 69 L76 85 L41 85Z', grad(clay))
    path('M39 29 Q73 16 84 62 L69 79 L48 55Z', grad(fire, 25, 50))
    line('M56 33 L73 56 L69 63 M72 29 L86 43', gold[1], 3)
    oval(36, 62, 30, 24, grad(dusk, 40, 47))
    path('M5 51 Q24 20 51 32 L71 46 L63 64 L34 52 L7 58Z', grad(clay, 29, 34))
    path('M21 46 Q2 31 8 5 L19 21 L26 8 Q26 29 39 34Z', grad(gold, 12, 31))
    dot(38, 42, 6, grad(gold, 36, 10), 2.5)
    snarl(b, 33, 65, 1.14)
    path('M24 82 Q6 85 5 67 L19 74Z M44 82 Q65 88 62 65 L49 76Z', grad(wool, 70, 13), 2.4)
  },
  // 幽月鸮
  b => {
    const { grad, path, line, pair, oval, dot, glint } = b
    pair(() => dot(39, 85, 8.4, grad(gold, 76, 17), 2.5))
    oval(50, 62, 32, 26, grad(grape, 32, 55))
    line('M36 70 L46 76 L56 70', cream, 4.7)
    path('M16 39 Q9 27 15 7 L35 21 L56 20 L79 6 Q86 28 76 41 Q89 68 45 70 Q6 65 16 39Z', grad(grape))
    pair(() => {
      dot(30, 48, 16, grad(gold, 33, 26), 2.5)
      dot(30, 48, 11, ink)
      dot(32, 50, 5, '#a8eaff')
      dot(34, 47, 2.4, light)
      line('M16 32 L40 44', ink, 5.1)
    }, 46)
    path('M39 54 L46 49 L53 54 L46 65Z', grad(gold, 52, 13), 2.2)
    path('M35 21 C31 42 61 49 62 19 Q48 32 35 21Z', grad(gold, 21, 19), 2)
    glint(48, 14, 8)
  },
  // 环潮鲸
  b => {
    const { grad, path, line, oval, dot } = b
    path('M51 42 Q71 41 79 25 Q70 11 59 10 Q76 5 84 14 L97 5 Q101 23 90 28 Q101 71 62 78Z', grad(aqua))
    oval(48, 56, 44, 31, grad(aqua, 26, 62))
    path('M5 61 Q50 74 84 55 Q80 84 44 87 Q10 85 5 61Z', grad(ice, 64, 24), 2.6)
    line('M18 66 L28 81 M34 67 L41 84 M50 68 L54 84', ice[2], 3)
    path('M64 55 Q80 47 97 62 Q92 77 68 69Z', grad(aqua, 54, 17))
    path('M17 39 Q5 31 7 14 L34 29Z', grad(gold, 17, 18))
    oval(61, 34, 15, 6, '#0000', 3.9, .36, gold[1])
    dot(46, 16, 8, grad(aqua, 6, 16), 2.5)
    snarl(b, 32, 52, 1.22)
  },
  // 雷冠狮
  b => {
    const { grad, path, line, oval, dot } = b
    line('M70 66 Q95 74 91 34', ink, 9)
    line('M70 66 Q95 74 91 34', gold[1], 4)
    path('M90 43 L81 26 L95 12 L98 29Z', grad(fire), 2.8)
    pelt(b, gold)
    path('M15 34 L8 19 L29 23 L43 7 L60 24 L80 17 L75 41 L90 48 L74 61 L79 77 L59 75 L44 89 L23 79 L9 83 L12 67 L2 51Z', grad(fire))
    oval(38, 54, 29, 24, grad(gold, 34, 49))
    oval(35, 67, 20, 11, cream, 0)
    path('M22 34 L15 12 L32 22 L43 5 L50 23 L67 16 L55 37 L39 43Z', grad(gold, 7, 36))
    dot(40, 29, 5, grad(aqua, 23, 10), 2)
    snarl(b, 35, 55, 1.14)
  },
  // 霜棘鹿
  b => {
    const { grad, path, line, glint, oval, pair } = b
    pelt(b, ice)
    path('M51 55 L83 31 L81 49 L99 43 L86 64 L92 78 L55 75Z', grad(aqua, 32, 51))
    pair(() => {
      const antler = 'M34 47 L20 23 L23 5 M20 24 L8 21 L5 12'
      line(antler, ink, 10)
      line(antler, '#81edff', 5)
      glint(20, 20)
    }, 42)
    path('M22 54 Q7 56 5 33 L26 40 Q43 29 51 40 L76 31 Q76 51 62 55 L52 79 L26 80Z', grad(ice, 32, 48))
    oval(38, 72, 17, 10, cream, 2.5)
    path('M24 38 L31 39 L42 21 L49 38 L58 36 L53 47 L40 54Z', grad(grape, 25, 32), 2.3)
    snarl(b, 38, 62, 1.03, '#a6ffff')
    glint(77, 58, 10)
  },
]


const layers = new Map<number, HTMLCanvasElement>()
function layer(key: number, paint: Artist) {
  let sheet = layers.get(key)
  if (!sheet) {
    sheet = document.createElement('canvas')
    sheet.width = sheet.height = 208
    const ctx = sheet.getContext('2d')!
    ctx.setTransform(2, 0, 0, 2, 4, 4)
    paint(brushes(ctx))
    layers.set(key, sheet)
  }
  return sheet
}

export function sprite(ctx: CanvasRenderingContext2D, kind: Kind, id: number,
                       x: number, y: number, size: number, time = 0, action = 0) {
  const plant = kind === 'plant'
  const draw = plant ? crowns[id] : beasts[id]
  if (!draw) return
  const phase = time * (plant ? 2.8 : 8) + id * 1.7 + y * .035
  const sway = time ? Math.sin(phase) : 0
  const bob = time ? Math.cos(phase) : 0
  const pulse = Math.min(1, Math.max(0, action))
  const edge = size * 1.04
  if (plant) {
    const base = layer(200 + id, b => roots(b, id))
    ctx.drawImage(base, x - edge / 2, y - edge / 2, edge, edge)
  } else if (id === 3 || id === 5 || id === 11) {
    const wings = layer(300 + id, b => wing(b, id))
    const width = edge * (.91 + sway * .13)
    ctx.drawImage(wings, x - width / 2, y - edge / 2, width, edge)
  } else if (id !== 12) {
    const paws = layer(300 + id, b => paw(b, id))
    const width = edge * (1 + sway * .16)
    ctx.drawImage(paws, x - width / 2, y - edge / 2, width, edge)
  }
  ctx.save()
  ctx.translate(x, y + size * .36)
  ctx.rotate(sway * (plant ? .047 : .067) - pulse * .12)
  ctx.scale(1 + pulse * .11 - bob * .021, 1 - pulse * .12 + bob * .035)
  ctx.drawImage(layer(plant ? id : 100 + id, draw), -edge / 2, -size * .88, edge, edge)
  ctx.restore()
}
