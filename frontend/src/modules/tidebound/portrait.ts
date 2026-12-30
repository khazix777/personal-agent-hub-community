import { Color, type Bone } from 'three'
import type { Loft } from './figures.ts'

// Lanxiao, plate 02. Coordinates are millimetres from the base of the neck.
// Face stations: height, half width, temple Z, facial plane Z, nasal relief, ridge width.
const stations = [
  [52,  6, -71, -86, 0, 10], [55, 17, -54, -91, 0, 10],
  [62, 30, -30, -94, 0, 10], [74, 47, -14, -94, 0, 10],
  [82, 56,  -7, -96, 0, 10], [92, 62,  -4, -99, 0, 10],
  [101, 67, -2, -99, 0, 10], [111, 71, -1, -97, 2, 10],
  [116, 73, -1, -97, 9, 10], [121, 74,  0, -97, 21, 10],
  [126, 75,  0, -97, 22, 9], [135, 78,  0, -97, 17, 8],
  [144, 81,  1, -96, 13, 8], [154, 82,  1, -96, 10, 9],
  [162, 83,  1, -97,  7, 9], [173, 82,  1, -99,  4, 12],
  [185, 81,  2,-100,  1, 13], [204, 80,  3, -98, 0, 10],
  [224, 75,  3, -89, 0, 10], [247, 61,  4, -67, 0, 10],
  [267, 32,  6, -33, 0, 10], [272,  1,  6,   5, 0, 10],
]
const { sin, cos, PI, abs, exp, sqrt } = Math
const bell = (t: number) => exp(-t * t)
const mix = (x: number, y: number, t: number) => x + (y - x) * t
type Vertex = [number, number, number, number]
type Strand = [number, number, number, number, number?]

export function portrait(m: Loft, head: Bone, gold: number, scarf: number, gem: number) {
  const low = m.light
  const bone = m.bones.indexOf(head)
  const origin = m.offsets[bone]
  const colour = new Color()
  // Small stitched surfaces, all in the parent skin and sharing its material.
  function patch(cols: number, rows: number, point: (u: number, v: number, i: number, j: number) => Vertex, flip = false) {
    const base = m.positions.length / 3
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const [x, y, z, ink] = point(i / cols, j / rows, i, j)
        m.positions.push(origin.x + x / 1000, origin.y + y / 1000, origin.z + z / 1000)
        colour.setHex(ink)
        m.colors.push(colour.r, colour.g, colour.b)
        m.joints.push(bone, 0, 0, 0)
        m.weights.push(1, 0, 0, 0)
        if (!i || !j) continue
        const d = base + j * (cols + 1) + i
        const a = d - cols - 2
        if (flip) m.indices.push(a, a + 1, d - 1, d - 1, a + 1, d)
        else m.indices.push(a, d - 1, a + 1, d - 1, d, a + 1)
      }
    }
  }
  function lock(ink: number | ((i: number, angle: number) => number), points: Strand[], sides = low ? 5 : 8, curved = true) {
    m.loft(head, ink, points.map(([x, y, z, r, d = r]) =>
      [x / 1000, y / 1000, z / 1000, r / 1000, d / 1000]), sides, curved)
  }

  const rows = low ? stations.filter((_, i) => ![1, 4, 6, 9, 11, 16, 19].includes(i)) : stations
  const arc = low ? [0, .11, .2, .33, .48, .64, .81, .94, 1]
    : [0, .06, .116, .171, .23, .305, .392, .49, .59, .69, .785, .865, .934, .98, 1]
  const half = arc.length - 1
  function plane(x: number, [y, width, side, front, tip, radius]: number[]) {
    const cheek = bell((x - 45) / 23) * bell((y - 137) / 15)
    const socket = bell((x - 34) / 20) * bell((y - 154) / 11)
    const ala = bell((x - 12) / 5) * bell((y - 119) / 5)
    return mix(side, front, Math.max(0, 1 - (x / width) ** 2) ** .33)
      - tip * bell(x / radius) - 7 * ala - 4.3 * cheek + 3.5 * socket
  }
  // Follow the actual polygon surface, including the lower-resolution nose
  // and cheeks, so the lids and mouth remain flush at oblique angles.
  function surface(x: number, y: number) {
    x = abs(x)
    const row = rows.findIndex(s => s[0] >= y)
    const a = rows[row - 1], b = rows[row]
    const v = (y - a[0]) / (b[0] - a[0])
    const width = mix(a[1], b[1], v)
    const k = Math.max(1, arc.findIndex(t => t * width >= x))
    const u = (x / width - arc[k - 1]) / (arc[k] - arc[k - 1])
    const z = (s: number[], i: number) => plane(arc[i] * s[1], s)
    return u + v < 1
      ? z(a, k - 1) * (1 - u - v) + z(a, k) * u + z(b, k - 1) * v
      : z(b, k) * (u + v - 1) + z(a, k) * (1 - v) + z(b, k - 1) * (1 - u)
  }
  const shade = new Color(), blush = new Color(0xe76f55), amber = new Color(0xaf5e42)
  const highlight = new Color(0xffdaa5)
  patch(2 * half, rows.length - 1, (_, __, i, j) => {
    const s = rows[j], [y, width] = s
    const a = arc[abs(i - half)], x = a * width
    const z = plane(x, s)
    shade.setHex(0xf8ad80)
      .lerp(blush, .53 * bell((x - 51) / 19) * bell((y - 136) / 13))
      .lerp(amber, .55 * bell((x - 36) / 21) * bell((y - 164) / 9))
      .lerp(amber, .6 * bell((y - 116) / 4) * bell(x / 16))
      .lerp(highlight, .5 * bell(x / 6) * bell((y - 137) / 21))
      .lerp(amber, .48 * a ** 4 + .4 * bell((y - 53) / 9))
    return [i < half ? -x : x, y, z, shade.getHex()]
  })
  patch(low ? 6 : 8, rows.length - 1, (u, _, i, j) => {
    const [y, w, side] = rows[j]
    return [w * cos(PI * u), y, side + w * 1.15 * sin(PI * u), 0xc07351]
  })
  lock((i, a) => i === 3 || sin(a) > .3 ? 0xa45643 : 0xd58960, [
    [0, -34, 3, 46, 44], [0, 21, 4, 37, 38], [0, 53, 5, 37, 42], [0, 90, 6, 46, 53],
  ], low ? 9 : 14, false)

  // The upper lip casts a narrow shadow over the coral lower lip.
  patch(low ? 10 : 16, 5, (u, _, i, j) => {
    const x = 43 * (u - .5), a = abs(2 * u - 1), t = 1 - a ** 1.7
    const line = 94 + 1.8 * a + .65 * cos(2 * PI * a)
    const y = line + t * [-7.5, -4.4, -.9, .6, 3.5, 5.7 - 2.5 * bell(x / 3.7)][j]
    const ink = [0xb9493f, 0xfc8269, 0x9f3932, 0x5d2026, 0xb9433c, 0xc75344][j]
    return [x, y, surface(x, y) - .52 - t * [0, 3.4, 2.9, 3.6, 4.3, .2][j], ink]
  })

  for (const s of [-1, 1]) {
    const n = low ? 7 : 12
    // Almond apertures taper into the inner canthus. Clip the coloured iris to
    // the eyelids instead of placing a globe on the surface of the head.
    const axis = (u: number) => 149.5 + 4.9 * u
    const upper = (u: number) => axis(u) + 8.1 * sin(PI * u) ** .91
    const lower = (u: number) => axis(u) - 5.35 * sin(PI * u) ** .87
    function eye(u: number, y: number, ink: number, lift = 0): Vertex {
      const x = 17 + 38 * u
      const round = Math.max(0, sin(PI * u)) * Math.max(0, 1 - ((y - axis(u)) / 10) ** 2)
      return [s * x, y, surface(x, y) - 1.25 - round * 2.1 - lift, ink]
    }
    patch(n, low ? 2 : 4, (u, v) =>
      eye(u, mix(lower(u), upper(u), v), v > .8 ? 0xd4a483 : 0xffeace), s < 0)
    patch(low ? 8 : 14, low ? 4 : 6, (u, v) => {
      const q = u * 2 - 1, at = .468 + q * .219
      const radius = 8.2 * sqrt(1 - q * q)
      const y = mix(Math.max(lower(at), 153 - radius), Math.min(upper(at), 153 + radius), v)
      const d = Math.hypot(q, (y - 153) / 8.2)
      const ink = d < .57 ? 0x171223 : d > .9 ? 0x331823 : y < 151 ? 0xb66434 : 0x502322
      return eye(at, y, ink, .78)
    }, s < 0)
    patch(5, 2, (u, v) => {
      const a = 2 * u - 1
      return eye(.468 + .071 * s + a * .045, 155.5 + (2 * v - 1) * 1.72 * sqrt(1 - a * a), 0xfffceb, 1.47)
    }, s < 0)
    patch(n, 1, (u, v) => {
      const x = 17 + u * 45
      const y = upper(Math.min(1, u * 45 / 38)) + (u > .844 ? (u - .844) * 35 : 0)
      const h = .2 + 3.15 * sin(PI * u) ** .72
      return [x * s, y + (v - .36) * h, surface(x, y) - 3.54, 0x201323]
    }, s < 0)
    patch(n, 1, (u, v) => eye(u, lower(u) - 1.4 * (1 - v) * sin(PI * u), 0x82372f, .42), s < 0)
    if (!low) patch(n, 1, (u, v) => {
      const x = 21 + 35 * u
      const y = upper((x - 21) / 35) + 4 + v * 1.25 * sin(PI * u)
      return [x * s, y, surface(x, y) - .69, 0xb55942]
    }, s < 0)
    patch(n, 2, (u, v) => {
      const x = 13 + 52 * u
      const y = 165 + 9 * sin(PI * u * .87) + 1.9 * u
      const h = (5.9 + 2.1 * sin(PI * u)) * (1 - u ** 1.8)
      return [x * s, y + v * h, surface(x, y + h * v) - 1, v > .5 ? 0x462429 : 0x2c1721]
    }, s < 0)
    patch(5, 1, (u, v) => {
      const x = 6 + 7 * u, y = 117 + 1.8 * u + v * 1.8 * sin(PI * u)
      return [x * s, y, surface(x, y) - .74, 0x883c32]
    }, s < 0)

    // Hammered gold, kite-shaped earrings from the illustration.
    m.oval(head, 0xe49268, s * .08, .138, -.003, .013, .024, .015, low ? 5 : 8)
    lock((i, a) => sin(a) < -.01 ? gold : 0xa55928, [
      [89 * s, 77, -8, .2], [87 * s, 106, -8, 7.8, 5], [86 * s, 118, -8, .4],
    ], 5, false)
    if (!low) m.oval(head, gem, s * .086, .117, -.01, .004, .004, .004, 5)
  }


  // Sculpt the hairline higher on the parted side. All ridges converge into
  // the knot; the separate ponytail rig starts at (0,237,133).
  const ink = 0x16162c, sheen = 0x383c5e
  patch(low ? 20 : 32, low ? 7 : 11, (u, v) => {
    const theta = (u - .5) * PI * 2
    const line = 92 + 124 * ((1 + cos(theta)) * .5) ** 1.38 - 8 * sin(theta)
    const phi = mix(Math.asin((line - 171) / 112), PI * .4999, v)
    const r = cos(phi), ridges = cos(14 * theta - v * 1.5)
    const w = 94 + 1.5 * ridges
    const nape = Math.max(0, -cos(theta)) * (1 - v) ** 9
    return [w * r * sin(theta), 171 + 112 * sin(phi), 8 - 122 * r * cos(theta) - 37 * nape,
      v < .11 ? 0x271a2a : ridges > .53 ? 0x2c3150 : 0x191d37]
  })
  const hair = (i: number, a: number) => i === 0 ? ink :
    sin(a) > .46 ? 0x1e203b : cos(a) > .53 ? sheen : ink
  lock(hair, [
    [-26, 243, -64, 12], [-14, 236, -84, 22, 16], [12, 226, -98, 19, 12],
    [46, 212, -93, 18, 9], [71, 195, -69, 14, 8], [90, 173, -36, 1],
  ])
  lock(hair, [
    [-19, 245, -66, 9], [-31, 229, -90, 18, 14], [-47, 205, -92, 19, 11],
    [-63, 182, -79, 16, 9], [-79, 158, -54, 11, 7], [-86, 131, -18, 1],
  ])
  // Pencil-thin loose strands at the part and temples.
  lock(0x28243c, [
    [-20, 233, -91, 6], [-10, 217, -104, 6], [9, 199, -105, 4],
    [27, 189, -101, 2.7], [48, 180, -90, .15],
  ], low ? 4 : 6)
  if (!low) {
    lock(0x454969, [[-18, 251, -87, .4], [-2, 238, -107, 2.4], [20, 227, -114, 2.6],
      [46, 215, -103, 1.8], [71, 199, -85, .18]], 5)
    lock(0x4c4d6b, [[-29, 245, -86, .2], [-44, 221, -106, 2.3], [-60, 196, -97, 2], [-73, 171, -79, .2]], 5)
  }
  for (const s of [-1, 1]) {
    lock(hair, [
      [s * 53, 227, -42, 5], [s * 78, 190, -52, 18, 21],
      [s * 86, 166, -32, 11, 14], [s * 83, 141, -25, 8],
      [s * 80, 118, -21, 5], [s * (s > 0 ? 66 : 83), s > 0 ? 62 : 90, -15, .2],
    ])
    if (!low) {
      lock(ink, [[s * 64, 208, -53, 3], [s * 79, 178, -56, 6], [s * 76, 150, -48, 3],
        [s * 78, 128, -38, 2], [s * 72, 95, -24, .2]], 5)
      lock(0x293050, [[s * 61, 232, -52, 1], [s * 82, 220, -25, 4],
        [s * 86, 212, 29, 5], [s * 68, 211, 82, 4], [s * 26, 225, 119, .1]], 5)
    }
  }
  lock((i, a) => i > 1 && sin(a * 4) > .6 ? sheen : ink, [
    [0, 191, 91, 19], [0, 222, 104, 51, 40], [0, 258, 101, 52, 40],
    [0, 289, 95, 35, 29], [0, 299, 94, 19, 17], [0, 302, 90, .2],
  ], low ? 9 : 14, false)
  // The moving ponytail carries the outer cuff. Recess the inner knot beneath it.
  lock((i) => i === 1 ? scarf : ink, [
    [0, 229, 110, 38], [0, 235, 124, 40], [0, 237, 136, 28],
  ], low ? 8 : 12)
  lock(gold, [[104, 201, 96, .25], [80, 210, 99, 2.7], [-116, 284, 111, 4],
    [-128, 288, 112, 2.8], [-131, 289, 112, .2]], low ? 5 : 8)
  lock(gold, [[-97, 263, 110, .1], [-111, 281, 110, 9, 6], [-109, 297, 110, .2]], 5, false)
  m.oval(head, gem, -.111, .281, .105, .005, .006, .004, low ? 5 : 7)
}
