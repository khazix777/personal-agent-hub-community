// Silk, lamellar iron and engraved fittings. All paths are in the 300-unit figure rig.
type Ctx = CanvasRenderingContext2D
type Dye = string | CanvasGradient
const ink = '#101624'
const ivory = '#fff2c3'
const paths = new Map<string, Path2D>()

function atelier(c: Ctx, role: string) {
  const lin = role === 'lin', su = role === 'su', yan = role === 'yan'
  const hero = lin || yan || su, royal = role === 'king'
  const priest = role === 'priest', guard = role === 'guard', raider = role === 'raider'
  function shade(x: number, y: number, endX: number, endY: number, ...colors: string[]) {
    const g = c.createLinearGradient(x, y, endX, endY)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function p(d: string, fill?: Dye | null, edge?: Dye, width = 1.2) {
    let path = paths.get(d)
    if (!path) { path = new Path2D(d); paths.set(d, path) }
    if (fill) { c.fillStyle = fill; c.fill(path) }
    if (edge) { c.strokeStyle = edge; c.lineWidth = width; c.stroke(path) }
  }
  const rim = hero || royal ? '#f4c478' : '#bf805c'
  const gem = hero ? '#46f0d5' : '#ff3e3a'
  const gold = shade(-23, 100, 21, 108, '#975439', rim, ivory, '#b97343', '#ffe69b', '#9e5532')
  const armor = hero
    ? shade(-26, 82, 28, 96, '#122636', '#34737b', '#143b4b', '#477c80', '#a6c4a1', '#295966', '#132838')
    : shade(-26, 77, 29, 100, '#15111e', '#545266', '#212132', '#4c4251', '#8a7474', '#3c2a36', '#181423')
  const [lit, mid, dark] = su ? ['#a1a8dc', '#51598f', '#241f48']
    : yan ? ['#8ed8bf', '#208682', '#0e3541']
    : lin ? ['#ff9956', '#df4431', '#631e2e']
    : guard ? ['#867484', '#422d40', '#191322']
    : ['#ff6d47', '#ac2137', '#410f24']
  const silk = shade(-46, 134, 23, 153, dark, mid, dark, mid, lit, mid, dark)
  function brooch(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, s)
    p('M-9 0 L0 -13 9 0 0 13Z', ink, rim, 1.7)
    p('M-6 0 L0 -9 6 0 0 9Z', gem)
    p('M-6 0 L0 -9 0 1 6 0 0 9Z', '#121f35a6')
    p('M0 -9 L4 -1 0 -3Z', ivory)
    c.restore()
  }
  function crest(x: number, y: number, s: number) {
    c.save(); c.translate(x, y); c.scale(s, s)
    if (hero) {
      p('M0 11 Q-18 8 -19 -8 Q-6 -5 0 11 Q6 -5 19 -8 Q18 8 0 11 M0 6 Q-9 -6 0 -18 Q9 -6 0 6', rim, ink, .7)
      p('M-16 -4 Q-10 2 -4 6 M16 -4 Q10 2 4 6 M0 -14 V1', null, ivory, 1)
    } else {
      p('M0 18 Q-4 3 -17 -9 L-6 -4 -10 -18 0 -8 10 -18 6 -4 17 -9 Q5 2 0 18', rim, ink, .7)
      p('M0 8 L-5 -4 0 -1 5 -4Z', '#c62030')
    }
    c.restore()
  }
  c.lineCap = 'round'
  c.lineJoin = 'round'
  return { p, shade, lin, yan, su, hero, royal, priest, guard, raider, gold, armor, silk, rim,
    lit, mid, dark, brooch, crest }
}

// The shear pivots at the clasp. Even at full wind the hem clears the weapon hand.
export function paintCape(c: Ctx, role: string, wind: number, back: boolean): void {
  c.save()
  const { p, shade, royal, guard, su, yan, raider, priest, lin, lit, mid, dark, rim, crest } = atelier(c, role)
  c.transform(1, 0, wind * .035, 1, -wind * 1.9, 0)
  const drape = shade(-66, 164, -4, 178, dark, mid, dark, mid, dark, '#171223')
  if (yan || raider) {
    p('M-4 51 C-35 42 -46 78 -76 64 Q-65 88 -39 82 Q-14 72 1 87Z', drape, ink)
    p('M-74 66 Q-54 88 -23 62 Q-42 77 -74 66', lit)
    p('M-3 58 Q-38 62 -44 85 Q-50 108 -73 115 Q-45 117 -32 99 Q-19 77 2 88Z', mid, ink)
    p('M-67 113 Q-40 103 -42 90 L-31 78 Q-38 100 -67 113', dark)
    p('M-50 79 L-56 70 M-40 95 L-47 89', null, rim, 2)
    if (yan) {
      p('M-25 53 C-44 73 -19 135 -59 208 Q-31 196 -16 167 L15 202 24 83 4 53Z', drape, ink)
      p('M-26 63 Q-32 164 -53 202 Q-23 156 -26 63', mid)
      p('M-54 203 Q-32 186 -23 160', null, rim)
    }
  } else if (guard || role === 'bolt') {
    p(guard ? 'M-19 54 Q-41 87 -54 198 L-33 196 -37 209 0 217 25 199 20 67Z'
      : 'M-19 56 C-49 83 -24 134 -62 186 L-39 171 -44 192 -8 153 15 169 17 73Z', drape, ink)
    p('M-21 69 Q-18 124 -42 171 Q-24 157 -17 126 M-23 61 Q-36 78 -35 122 Q-29 99 -23 61', lit + '88')
    if (guard) p('M-51 189 L-28 185 -30 199 -18 205 6 196', null, '#c53743', 4)
  } else {
    const length = lin ? .79 : su ? .94 : 1
    c.translate(0, 52); c.scale(1, length); c.translate(0, -52)
    const cut = priest ? 'M-7 51 Q-48 40 -41 136 C-34 202 -44 247 -74 275 L-39 255 -34 285 23 253 14 66Z'
      : 'M-9 50 C-52 71 -21 177 -74 253 Q-63 270 -42 269 L-48 276 Q-9 282 22 254 L26 80 10 52Z'
    p(cut, drape, ink, 1.5)
    p('M-18 56 C-44 93 -27 189 -70 252 Q-36 225 -27 162 Q-28 223 -50 250 C-9 194 -25 136 -8 105Z', mid)
    p('M-25 73 C-40 160 -30 176 -51 211 Q-39 195 -32 166Z M-32 212 Q-34 237 -43 260 Q-27 241 -32 212', lit)
    p('M-15 74 Q-32 164 -23 177 Q-17 143 -8 127 L-10 177 11 230 21 98Z', '#1412238c')
    if (priest) {
      p('M-43 214 Q-49 241 -65 264 L-40 247 -35 267', null, rim, 2)
    } else {
      p('M-64 240 Q-51 252 -34 248 L-38 258 Q-19 258 1 243', null, rim, 2.4)
      p('M-68 247 Q-56 261 -39 258 L-42 265 Q-19 267 6 248', null, rim, 1)
    }
    if (royal) {
      p('M-20 54 C-46 85 -38 204 -64 246 Q-31 195 -30 169Z', '#220f24', rim)
      p('M-45 193 Q-42 165 -33 144 Q-32 173 -45 193', rim)
    }
    if (back) {
      // The clasp anchors two embroidered pleats on the visible reverse.
      p('M-15 56 Q-4 88 -13 174 L3 146 Q7 93 17 70 Q8 156 18 217 L15 238 Q11 194 0 186 L-24 233 Q-13 163 -15 56Z', dark)
      p('M-10 60 Q-2 96 -9 146 Q0 120 3 91 L11 76 Q-1 96 -10 60 M13 102 Q11 167 16 195 L15 168Z', mid)
      p('M-18 64 Q-3 110 -17 188 M20 86 Q7 148 18 204', null, lit + '88', 1.4)
      p('M-17 73 Q-16 139 -6 155 Q7 148 17 82 M-7 157 L-9 178 -2 154', null, rim, 1.25)
      p('M-21 64 Q1 90 23 73 L22 65 Q3 75 -12 51Z', mid, ink)
      p('M-16 60 Q2 76 22 68', null, rim, 1.8)
      crest(-2, 113, 1)
      crest(-37, 208, .55)
    }
  }
  c.restore()
}

export function paintTails(c: Ctx, role: string, wind: number, back: boolean): void {
  c.save()
  const { p, shade, yan, su, priest, guard, royal, raider, gold, rim, armor, silk, dark, mid, lit, brooch, crest } = atelier(c, role)
  c.transform(1, 0, wind * .036, 1, -wind * 4.8, 0)
  const cloth = shade(-35, 184, 27, 191, ink, dark, mid, dark, '#141525', mid, dark)
  if (su || priest) {
    p('M-20 124 Q-31 137 -32 187 Q-36 230 -52 259 Q-38 266 -26 265 Q-2 279 19 263 L32 266 Q25 223 26 183 Q27 147 18 125Z', cloth, ink, 1.5)
    p('M-11 133 Q-14 172 -24 199 Q-19 224 -33 259 C-7 231 3 177 -11 133 M11 138 Q24 215 15 262 L23 257 29 262 Q23 237 22 186Z', dark)
    p('M-16 142 Q-19 221 -43 255 Q-19 236 -16 208 M-6 238 Q-15 245 -17 258 L-9 259 6 229Z', mid)
    p('M-25 157 Q-27 227 -45 255 M-17 222 Q-21 250 -28 262 M21 199 Q23 239 26 258', null, lit, 1.3)
    p('M-46 249 Q-36 254 -26 249 Q-7 265 15 250 L27 251 M-49 254 Q-37 261 -26 256 Q-8 273 15 256 L29 258', null, gold, 2)
    p('M-13 128 Q-1 172 -22 237 L-7 250 11 237 Q17 195 16 133Z', su ? '#196163' : '#241c32', gold, 1.8)
    p('M-8 144 Q1 183 -12 230 L-6 240 4 232 Q15 178 11 142', null, rim)
    p('M-5 147 Q0 179 -7 193 Q4 189 11 162Z', gold)
    crest(-3, 218, .53)
    brooch(1, 164, .46)
    if (su) {
      p('M-22 133 Q-20 169 -34 203 Q-31 164 -37 159 Q-37 184 -40 199 C-30 183 -42 145 -22 133', '#559998', gold)
      p('M3 151 Q-7 176 -30 165 M5 153 Q-14 188 -31 173', null, rim)
    }
  } else if (yan || raider || role === 'bolt') {
    p('M-21 124 Q-25 166 -40 192 Q-19 189 -2 168 L5 157 26 189 Q32 168 19 124Z', cloth, ink)
    p('M-22 125 Q-22 159 -46 184 L-25 183 -28 193 Q-6 176 8 139 L-4 125Z', silk, ink)
    p('M-36 179 Q-15 174 -6 150 L-13 179 M15 135 Q24 148 26 179', null, rim)
    p('M-12 134 Q-13 162 -28 178 Q-12 171 0 144Z', dark)
    p('M18 128 Q17 167 9 185 L-4 208 Q-15 195 -8 179 L-4 131Z', yan ? '#133849' : '#291d30', gold)
    p('M12 143 Q13 169 -4 200 L-7 187', null, rim)
    crest(2, 169, .47)
    if (raider) {
      p('M-21 126 Q-43 147 -62 152 L-50 155 -71 175 Q-32 168 -20 146Z', mid, ink)
      p('M-58 167 Q-41 159 -27 144', null, lit)
    }
  } else {
    p('M-21 124 Q-30 144 -37 190 L-10 207 7 169 23 195 33 188 Q28 144 19 126Z', cloth, ink)
    // Graduated overlapping tassets keep a clear split between the thighs.
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      if (side === 1) c.scale(.94, 1)
      for (let i = 3; i >= 0; i--) {
        c.save(); c.translate(i * 2.3, i * 13.5)
        p('M2 130 Q15 126 22 122 L28 146 Q22 154 10 155Z', armor, ink, 1.8)
        p('M25 133 L26 144 Q20 149 10 150 L6 144', null, gold, 2)
        p('M12 145 L16 149 20 142 23 144', null, rim, .9)
        c.restore()
      }
      c.restore()
    }
    c.save()
    if (!royal) { c.translate(0, 133); c.scale(1, .76); c.translate(0, -133) }
    p('M-12 128 Q-3 166 -20 220 L-7 238 9 223 Q17 175 18 132Z', silk, gold, 2)
    p('M-7 146 Q-1 178 -13 218 L-6 230 3 218 Q12 181 12 150', null, rim, 1.6)
    p('M-3 147 L3 179 9 150 M-6 210 L-6 224 0 213', gold)
    if (!back || royal) crest(-1, 198, .62)
    c.restore()
    if (guard) {
      p('M-19 138 L-23 167 1 181 19 162 17 136Z', armor, rim)
      p('M-18 151 L0 165 18 148 16 156 0 174 -20 159Z', '#be283c', ink)
      p('M-12 162 L1 171 12 161', null, '#ffc080')
    }
  }
  c.restore()
}

export function paintCoat(c: Ctx, role: string, wind: number, back: boolean): void {
  c.save()
  const { p, shade, lin, yan, su, hero, royal, priest, guard, raider, gold, armor, silk, lit,
    rim, mid, dark, brooch, crest } = atelier(c, role)
  const heavy = lin || guard || royal
  if (royal || guard) c.scale(1.12, 1)
  const body = 'M-12 48 Q-26 53 -31 61 Q-31 80 -24 93 Q-17 111 -22 125 Q-27 134 -25 148 Q-1 159 23 147 Q24 137 19 122 Q15 108 25 92 Q32 83 28 68 Q28 58 12 48 L6 54Z'
  const leather = shade(-18, 78, 23, 105, '#3e2432', '#744232', '#bb7746', '#643032')
  p(body, heavy ? armor : silk, ink, 1.8)
  p('M-28 63 C-28 88 -9 94 -4 108 Q-15 103 -19 95 L-18 112 -22 132 -11 145 -24 145 Q-23 137 -20 119 Q-17 104 -25 86Z', '#0b1426a8')
  if (back) {
    p('M-28 62 Q-14 47 10 48 Q24 49 29 63 Q18 78 18 97 Q3 121 -20 138 Q-28 121 -26 102Z', silk, ink)
    p('M-24 65 Q-8 83 1 114 L-20 129 Q-14 106 -24 65 M17 69 Q9 77 13 98 L10 108 20 89', dark)
    p('M-24 78 Q-23 106 -18 122 L7 106 15 86 M-22 56 Q-6 60 20 57', null, gold, 1.7)
    crest(-5, 87, .91)
    p('M-29 56 Q-12 37 15 45 L28 57 Q5 73 -25 68Z', mid, ink)
    p('M-23 58 Q-2 67 23 55 M-17 51 Q1 54 13 50', null, lit, 2)
  } else if (heavy) {
    // The central ridge of the breastplate follows the three-quarter view.
    p('M-29 63 Q-12 56 8 65 L25 57 Q38 89 16 97 L11 104 Q2 98 -10 97 Q-29 94 -29 63Z', armor, ink, 2)
    p('M-23 70 Q-16 82 9 84 L16 95 22 85 Q28 78 28 68 Q32 85 25 90 L14 101 Q2 96 -10 95Z', '#102133a8')
    p('M-26 68 Q-15 87 6 82 L14 98 21 83 Q27 78 27 67 M-21 82 Q-15 92 4 91 L12 99', null, gold, 2)
    p('M-17 73 Q-8 82 3 77 M19 79 Q24 77 25 70', null, ivory)
    for (let i = 2; i >= 0; i--) {
      c.save(); c.translate(0, i * 8)
      p('M-23 93 L11 102 23 93 20 104 10 112 -20 102Z', armor, ink)
      p('M-19 100 L9 109 20 102', null, gold, 1.3)
      c.restore()
    }
    p('M-27 60 L-14 41 Q-3 47 13 47 L17 42 30 61 12 77 -14 70Z', silk, ink)
    p('M-22 55 Q-8 60 10 62 L18 49 Q18 58 23 59 L12 73 -7 63Z', dark)
    p('M-14 46 Q2 53 14 51 M-23 59 Q-6 68 13 71 L27 58', null, lit, 2)
    if (guard) {
      p('M-29 53 L-24 43 Q-8 59 21 47 L27 58 Q10 75 -25 64Z', '#9f182f', ink)
      p('M-29 55 Q-8 64 13 61 L22 53 M-16 60 L-12 64', null, '#ed6047', 2)
      p('M-20 70 Q-17 80 0 88 L-15 86 -23 81Z', '#a21d34', rim)
    }
    brooch(12, 74, .94)
    if (royal) {
      p('M-31 60 L-26 39 -17 53 7 74 0 76 -20 67 -11 85Z M29 40 L19 67 30 57Z', gold, ink)
      p('M-17 83 Q0 101 13 94 M-21 85 Q-7 105 14 99', null, rim)
    }
  } else {
    p('M-22 60 Q-11 79 18 80 L5 92 Q-12 89 -17 74 L-12 87 -24 80Z M-16 94 L8 103 -11 100 2 110 -17 106Z', dark)
    p('M-24 54 Q-15 68 10 79 L21 53 29 64 Q14 81 11 91 Q-16 79 -27 64Z', hero ? '#114455' : '#201927', gold, 1.6)
    p('M-14 55 Q-9 65 10 73 L17 54 M-20 82 Q-5 99 16 97 M-3 114 L17 104', null, lit, 1.5)
    if (su || priest) {
      p('M-25 63 Q-21 49 -12 45 L-6 61 10 76 Q2 75 -10 72 L-14 104Z M16 48 Q22 65 13 78 L25 70 26 59Z', silk, gold)
      p('M-23 65 Q-9 88 12 82 Q29 74 25 63 M-21 69 Q-10 90 10 89 L21 82', null, gold, 1.6)
      brooch(10, 84, .76)
      crest(-5, 102, .5)
    } else {
      p('M-26 53 L-12 38 Q-2 49 17 44 L24 56 Q16 69 2 70 L-19 66Z', silk, ink)
      p('M-18 47 Q-4 58 17 52 M-20 54 Q-9 61 10 64', null, lit, 2)
    }
  }
  if (yan || role === 'bolt' || raider) {
    if (role === 'bolt') {
      p('M-26 67 L18 74 Q10 87 20 110 L10 115 -17 105 -25 79Z', armor, ink)
      p('M-26 79 L3 92 17 84 M-21 90 L3 101 18 94 M-18 100 L5 110 20 103', null, rim, 1.6)
      p('M-22 71 L-4 81 -13 81 -5 91 -21 81Z', '#ff5140', ink)
    }
    p('M17 53 L29 60 Q20 81 -14 126 L-22 116 Q10 77 17 53Z', leather, gold, 1.6)
    p('M21 59 Q13 80 -16 116', null, '#f0b775', 1)
    c.save(); c.setLineDash([1, 2])
    p('M25 61 Q15 86 -13 121', null, rim, 1)
    c.restore()
    brooch(7, 87, .81)
    if (raider) p('M-25 65 L21 105 18 113 -29 72Z', leather, rim)
  }
  p('M-20 112 Q-3 120 19 111 L22 132 Q4 139 -23 133Z', dark, ink)
  p('M-20 117 Q-1 127 21 114 M-23 131 Q-8 138 20 124', null, mid, 3)
  p('M-21 120 Q2 128 21 118 L22 126 Q4 137 -23 128Z', leather, gold, 1.3)
  p('M-23 133 Q-13 140 9 133 L23 129 23 141 Q4 153 -25 143Z', heavy ? armor : silk, ink)
  p('M-23 137 Q-3 148 21 136 M-24 142 Q-2 152 21 140', null, gold, 1.2)
  brooch(back ? -6 : 8, 129, .78)
  c.save(); c.translate(-15, 130); c.rotate(.1 * wind)
  p('M-2 0 Q-12 17 -7 32 L-2 23 2 29 3 1Z', mid, ink)
  p('M-2 1 L-6 21 M2 2 L0 20', null, rim)
  brooch(0, 1, .44)
  c.restore()
  c.restore()
}
