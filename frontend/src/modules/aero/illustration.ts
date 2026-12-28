import type { Hostile } from './flight.ts'

type Pen = CanvasRenderingContext2D
type Paint = string | CanvasGradient

export function poly(c: Pen, fill: Paint, ...v: number[]) {
  c.fillStyle = fill
  c.beginPath()
  c.moveTo(v[0], v[1])
  for (let i = 2; i < v.length; i += 2) c.lineTo(v[i], v[i + 1])
  c.closePath()
  c.fill()
}
export function oval(c: Pen, color: Paint, x: number, y: number, rx: number, ry = rx) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  c.fill()
}
export function gradient(c: Pen, y: number, h: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, y, 0, y + h)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
export function glow(c: Pen, color: string, x: number, y: number, r: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  oval(c, g, x, y, r)
}

export function board(w: number, h = w, scale = 1) {
  const surface = document.createElement('canvas')
  surface.width = Math.round(w * scale)
  surface.height = Math.round(h * scale)
  const c = surface.getContext('2d')!
  c.scale(scale, scale)
  return c
}

function mirror(c: Pen, paint: () => void) {
  c.save()
  paint()
  c.scale(-1, 1)
  paint()
  c.restore()
}

// Profile drawn from the nose to the exhaust on each half of the chassis.
// The exhibition frame and the combat sprite use the same vector master.
export function falcon(c: Pen, frame: number, cannon: number) {
  const red = frame ? '#24caff' : '#ff563c'
  const shadow = frame ? '#2068c0' : '#ab253f'
  const ice = '#f2ffff', steel = '#85b2d2', navy = '#0c1936', carbon = '#293e69'
  const tip = frame ? -55 : 18
  mirror(c, () => {
    poly(c, navy, 0,-103, 13,-27, 31,-35, 42,-15, 104,tip, 102,tip+52, 44,52, 34,87, 0,61)
    poly(c, steel, 13,-22, 37,-18, 101,tip+1, 99,tip+41, 18,32)
    poly(c, ice, 28,-25, 40,-20, 97,tip, 100,tip+15, 69,tip+17, 35,20)
    poly(c, '#ffffff', 38,-21, 101,tip-3, 88,tip+6, 46,-10)
    poly(c, carbon, 35,7, 65,tip+14, 93,tip+18, 74,tip+26, 51,34, 38,48)
    poly(c, red, 81,tip-8, 102,tip, 102,tip+44, 91,tip+29, 93,tip+5)
    poly(c, shadow, 92,tip+15, 102,tip+44, 89,tip+34, 68,tip+19)
    poly(c, red, 68,tip-11, 76,tip-8, 86,tip+13, 79,tip+13)
    poly(c, '#ffc948', 98,tip+17, 105,tip-20, 104,tip+25)
    poly(c, '#ffef98', 72,tip+17, 90,tip+20, 86,tip+22)
    poly(c, steel, 18,50, 26,24, 58,45, 64,82)
    poly(c, ice, 22,42, 50,40, 62,74)
    poly(c, red, 48,39, 59,46, 64,82, 55,72)
    poly(c, navy, 23,-49, 32,-65, 41,-30, 40,57, 18,60)
    poly(c, red, 24,-45, 31,-59, 39,-26, 34,48, 19,48)
    poly(c, shadow, 30,-37, 38,-25, 35,44, 24,44)
    poly(c, ice, 16,9, 29,-10, 33,-7, 31,32, 15,43)
    poly(c, steel, 16,24, 30,5, 30,32, 14,48)
    for (let i = 0; i < 3; i++) poly(c, carbon, 22,21+i*5, 30,15+i*5, 30,17+i*5, 22,24+i*5)
    poly(c, navy, 14,39, 35,35, 33,62, 13,62)
    poly(c, carbon, 15,43, 34,39, 31,55, 15,55)
    poly(c, '#84ffff', 15,57, 31,57, 30,63, 15,63)
    poly(c, carbon, 0,-104, 15,-35, 20,38, 14,66, 0,55)
    poly(c, ice, 0,-100, 13,-28, 17,25, 8,43, 0,45)
    poly(c, red, 0,-101, 8,-54, 0,-67)
    poly(c, red, 0,76, 8,23, 17,12, 12,61)
    poly(c, '#ffbc32', 0,-3, 14,17, 0,33)
    if (cannon) {
      poly(c, navy, 42,-59, 48,-57, 52,31, 40,17)
      poly(c, '#65ffe4', 44,-56, 47,-51, 48,11, 44,-1)
    }
  })
  oval(c, navy, 0, -13, 12, 33)
  oval(c, '#0857a4', 0, -16, 9, 26)
  oval(c, '#42eaff', 0, -22, 8, 20)
  poly(c, ice, -5,-33, 2,-38, -6,-12)
  poly(c, navy, 0,13, 8,59, 0,74, -8,59)
  poly(c, '#ffc847', 0,23, 4,51, 0,57, -4,51)
}

// Faceted spine pointing towards the local nose (-Y). Branches and ice fins
// use the same geometry, but one grows in pairs and the other radiates.
function spine(c: Pen, x: number, y: number, angle: number, length: number, width: number, hot: string, light: string) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  const mid = -length * .38
  poly(c, '#130e33', 0, -length, width, mid, 0, 8, -width, mid)
  poly(c, hot, 0, 0, width-4, mid, 0, 6-length, 4-width, mid)
  poly(c, light, 0, -2, 3-width, mid, 0, 6-length)
  poly(c, '#fffbe3', 0, 6-length, 3-width, mid, 0, mid-8)
  poly(c, '#28184b99', 0, 0, width-4, mid, 0, mid-8)
  c.restore()
}

function turbine(c: Pen, hot: string, light: string) {
  c.save()
  oval(c, '#190e26', 0, 0, 83)
  oval(c, hot, 0, 0, 77)
  oval(c, '#441534', 0, 0, 72)
  for (let i = 0; i < 12; i++) {
    c.rotate(Math.PI / 6)
    poly(c, '#160e2a', 18,-39, -22,-79, 8,-100, 25,-60, 31,-25)
    poly(c, hot, 25,-41, -17,-79, 7,-94, 20,-62)
    poly(c, light, -17,-79, 7,-94, -6,-78, 14,-54)
    poly(c, '#ffdf9b', -5,-78, 7,-94, 10,-83)
  }
  oval(c, '#231335', 0, 0, 49)
  oval(c, hot, 0, 0, 41)
  oval(c, '#421437', 0, 0, 36)
  c.restore()
}

const plating = [
  ['#f487dd', '#dc326e'], ['#ffb56c', '#db4a27'], ['#dca4ff', '#8e37ff'],
  ['#d0ff75', '#18b881'], ['#a3f9ff', '#4274ef'], ['#ffb245', '#f3442e'],
  ['#ffa0fc', '#b137d5'],
]

export function hostile(c: Pen, kind: Hostile, route: number) {
  const dark = '#160e33', plate = '#473e73', edge = '#baa3da'
  const [light, hot] = plating[route]
  function eye(x: number, y: number, r: number) {
    oval(c, dark, x, y, r)
    oval(c, hot, x, y, r * .8)
    oval(c, '#ffdd87', x, y, r * .52)
    oval(c, '#fffdeb', x, y, r * .28)
  }
  if (kind === 'boss') {
    if (route === 4) {
      c.save()
      for (let i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6)
        spine(c, 0, -16, 0, i % 2 ? 82 : 55, i % 2 ? 25 : 19, hot, light)
      }
      c.restore()
    } else if (route === 5) turbine(c, hot, light)
    mirror(c, () => {
      if (route === 0) {
        // Whale flukes with parallel, stepped intake vents.
        poly(c, dark, 0,-25, 62,-58, 105,-44, 88,15, 56,40, 0,49)
        poly(c, plate, 0,-15, 62,-53, 99,-42, 83,10, 48,35, 13,18)
        poly(c, light, 14,-18, 62,-53, 99,-42, 66,-43)
        poly(c, hot, 32,7, 95,-35, 80,9, 53,31)
        for (let i = 0; i < 4; i++) {
          const x = 30 + 10 * i, y = -14 - 6 * i
          poly(c, dark, x,y, x+6,y-3, x+10,y+12, x+4,y+16)
        }
      } else if (route === 1) {
        poly(c, dark, 0,-43, 82,-32, 104,35, 62,85, 31,51, 60,52, 68,27, 24,13)
        poly(c, plate, 9,-37, 78,-28, 95,28, 64,16, 31,7)
        poly(c, hot, 84,-3, 98,34, 62,77, 43,58, 65,58)
        poly(c, light, 84,-3, 98,34, 62,77, 85,34)
        spine(c, 44,-8, .32, 64, 15, hot, light)
      } else if (route === 2) {
        for (const r of [85, 64]) {
          c.beginPath()
          c.arc(0, 0, r, r === 85 ? -1.4 : -.8, r === 85 ? .9 : 1.45)
          for (const [w, color] of [[22,dark], [14,hot], [3,light]] as const) {
            c.lineWidth = w
            c.strokeStyle = color
            c.stroke()
          }
        }
        poly(c, dark, 8,-8, 78,-32, 86,5, 17,33)
        poly(c, edge, 24,-10, 77,-26, 62,-10, 23,3)
      } else if (route === 3) {
        spine(c, 9,2, .35, 95, 22, hot, light)
        spine(c, 34,3, .88, 86, 20, hot, light)
        spine(c, 31,23, 1.42, 67, 18, hot, light)
        spine(c, 28,27, 2.61, 53, 14, hot, light)
        poly(c, dark, 0,44, 11,12, 75,-17, 63,26)
        poly(c, light, 15,17, 68,-10, 61,2)
      } else if (route === 6) {
        // Four jointed struts on either side of the spindle.
        for (const side of [-1, 1]) {
          c.save()
          c.scale(1, side)
          for (let i = 0; i < 2; i++) {
            c.rotate(-i * .73)
            poly(c, dark, 0,12, 70,-43, 103,0, 74,-12, 28,25)
            poly(c, hot, 13,12, 69,-37, 94,-7, 73,-19, 28,17)
            poly(c, light, 13,12, 69,-37, 59,-23)
            eye(68,-26,8)
          }
          c.restore()
        }
      }
      if (route !== 4 && route !== 5) {
        const y = route === 1 ? 6 : 14
        eye(49, y, 13)
      }
    })
  } else if (kind === 'carrier') {
    mirror(c, () => {
      poly(c, dark, 0,-51, 60,-75, 102,-44, 95,35, 50,73, 0,56)
      poly(c, plate, 18,-38, 60,-68, 95,-39, 88,31, 50,61, 23,36)
      poly(c, '#ffbb3f', 25,-39, 58,-65, 94,-37, 83,-28, 57,-47, 30,-24)
      for (let i = 0; i < 3; i++) {
        const y = -33 + 10 * i
        poly(c, dark, 39,y+4, 76,y-2, 82,y+4, 42,y+11)
      }
      eye(59,23,21)
    })
  } else if (kind === 'prism') {
    mirror(c, () => {
      poly(c, dark, 0,-87, 92,-9, 40,84, 33,28, 0,9)
      poly(c, hot, 0,-74, 80,-5, 47,58, 48,7, 0,-24)
      poly(c, light, 0,-74, 80,-5, 57,-8, 0,-48)
      poly(c, '#ffdc93', 60,0, 71,1, 53,43)
    })
    spine(c, 0,-14, Math.PI, 100, 39, '#ff447c', '#ffcbac')
    eye(0,-18,28)
    return
  } else if (kind === 'lancer') {
    mirror(c, () => {
      poly(c, dark, 0,-34, 80,-93, 55,13, 0,105)
      poly(c, hot, 16,-24, 68,-75, 46,14, 5,77)
      poly(c, light, 68,-75, 46,14, 5,77, 36,4)
      poly(c, dark, 0,-61, 28,-4, 0,92)
    })
    poly(c, '#ffbb3f', -13,10, 13,10, 0,93)
    eye(0,-16,23)
    return
  } else {
    const wing = kind === 'dart' ? 89 : kind === 'manta' ? -56 : 29
    mirror(c, () => {
      poly(c, dark, 0,-31, 40,-52, 76,wing-24, 98,wing, 42,42, 0,75)
      poly(c, hot, 8,-7, 43,-47, 76,wing-18, 91,wing, 40,27)
      poly(c, light, 38,-43, 79,wing-23, 90,wing, 66,wing-7)
      poly(c, plate, 15,-22, 42,6, 71,wing, 26,46)
      poly(c, edge, 30,-23, 39,1, 65,wing, 41,15)
    })
  }
  // Keep a bright, central damage cue legible on every route.
  mirror(c, () => {
    poly(c, dark, 0,-62, 32,-9, 31,23, 0,kind === 'boss' ? 63 : 86)
    poly(c, plate, 0,-53, 26,-7, 0,43)
    poly(c, hot, 0,33, 24,20, 0,kind === 'boss' ? 53 : 75)
    poly(c, light, 0,-51, 25,-7, 17,-12)
  })
  eye(0, 4, kind === 'boss' ? 29 : 23)
}

export const skies = [
  ['#07183b','#176598','#6dc8d2','#f9dfb9','#5cffff'],
  ['#24123a','#813a68','#ee7957','#ffe494','#ffbe82'],
  ['#070e31','#372b85','#ce77c7','#ffe5ed','#af9eff'],
  ['#061c31','#11665a','#65c481','#fff4b4','#82ffc1'],
  ['#071c44','#196591','#79b9f8','#e1ffff','#89faff'],
  ['#230f29','#812e3b','#eb6142','#fff0b7','#ffad56'],
  ['#040c26','#342257','#993c9e','#ffd1db','#ff91ef'],
]

function randomSequence() {
  let value = 7720
  return () => ((value = Math.imul(value, 1664525) + 1013904223 >>> 0) / 4294967296)
}

// Reuse the route landmarks at two scales in the bay and in battle.
function aurora(c: Pen) {
  for (let i = 0; i < 2; i++) {
    const color = i ? '#91ffda' : '#b290ff'
    for (let x = 0; x < 480; x += 4) {
      const y = 286 + i * 86 + 47 * Math.sin(x * .022 + i) + 22 * Math.sin(x * .04)
      const h = 145 + 48 * Math.sin(x * .056)
      c.fillStyle = gradient(c, y-h, h, color+'00', color+'32', color+'94', color+'00')
      c.fillRect(x, y-h, 4, h)
    }
  }
}

function eclipse(c: Pen) {
  glow(c, '#ff5bad', 0, 0, 306)
  oval(c, '#f96ed3', 0, 0, 133)
  oval(c, '#ffd6d9', 0, 0, 124)
  oval(c, '#08061c', 0, 0, 120)
  c.save()
  c.rotate(.41)
  for (let i = 0; i < 20; i++) {
    c.beginPath()
    c.ellipse(0, 0, 187 + i * 8, 25 + i * 2, 0, -.7, 3.85)
    c.lineWidth = i % 4 ? 1 : 6
    c.strokeStyle = i % 4 ? '#ffecf8ab' : '#ff92db72'
    c.stroke()
  }
  c.restore()
}

// Original painted sky for the launch bay. All sizes are in local 960×640 units.
export function mural(c: Pen, route: number, p: { frame: number, cannon: number }, width: number, height: number, compact: boolean) {
  const [top, mid, low, horizon, accent] = skies[route]
  const random = randomSequence()
  c.save()
  c.scale(width / 960, height / 640)
  c.fillStyle = gradient(c, 0, 565, top, mid, low, horizon)
  c.fillRect(0, 0, 960, 640)
  for (let i = 0; i < 170; i++) {
    const x = random() * 960, y = random() * 330
    oval(c, '#e5fdffa8', x, y, random() * 1.2)
    if (i % 17 === 0) poly(c, '#ffffffa3', x,y, x-106,y+55, x-88,y+48)
  }
  c.save()
  c.translate(compact ? 590 : 738, 216)
  c.scale(height / width * 1.5, 1)
  glow(c, accent + '88', 0, 0, 272)
  if (route === 6) eclipse(c)
  else if (route === 1 || route === 5) {
    oval(c, gradient(c,-142,284,horizon,accent,low), 0,0,142)
    if (route === 1) {
      oval(c, horizon, -166,42, 48)
      for (let i = 0; i < 11; i++)
        oval(c, '#ffefcc5c', random()*200-80, random()*200-100, random()*140+30, random()*4)
    } else {
      c.scale(1.74,1.74)
      turbine(c, mid, low)
      glow(c, '#ffeaab', 0,0, 94)
    }
  } else ringedPlanet(c, accent, low, mid, top, random)
  c.restore()
  if (route === 4) {
    c.save()
    c.scale(2, .84)
    aurora(c)
    c.restore()
  }
  glow(c, '#fffadaed', 570, 485, 246)
  oval(c, '#fffee5', 570, 485, 34)
  for (let layer = 0; layer < 3; layer++) {
    const baseline = 515 + layer * 53
    for (let i = 0; i < 98; i++) {
      const x = random() * 1020
      const y = baseline + random()*31 - Math.abs(x-545) * .18
      const r = random() * 76 + 26
      const color = [low, mid, top][layer]
      if ([1,3,4,5].includes(route) && Math.abs(x-545) > 160 && i % 4 === 0) {
        const peak = y - r * (route === 5 ? 1.1 : 1.85)
        const ledge = route === 1 ? 32 : 0
        poly(c, color, x-r,y, x+12-ledge,peak, x+12+ledge,peak, x+r,y)
        poly(c, horizon+'87', x-r,y, x+12-ledge,peak, x-7-ledge,y-20)
      }
      oval(c, horizon, x, y, r, r * .61)
      oval(c, color, x - 3, y + 6, r, r * .61)
      c.fillStyle = color
      c.fillRect(x-r, y+6, r*2, 720-y)
    }
  }
  c.restore()

  function fly(x: number, y: number, k: number) {
    c.save()
    c.translate(width * x, height * y)
    c.rotate(.66)
    c.scale(k, k)
    for (const d of [-1, 1]) {
      const wing = d * 22
      poly(c, gradient(c, 54, 268, '#e1fcff', '#51ffff87', '#93faff00'), wing-10,54, wing+10,54, wing+4,336)
      poly(c, '#d9feffa0', d*102,10, d*105,16, d*82,221)
      glow(c, '#93fffe99', wing, 68, 34)
    }
    falcon(c, p.frame, p.cannon)
    c.restore()
  }
  const scale = Math.min(height / 329, width / (compact ? 350 : 589))
  fly(compact ? .18 : .56, compact ? .39 : .21, scale * .21)
  fly(.91, compact ? .72 : .62, scale * .25)
  fly(compact ? .55 : .725, .477, scale)
}

function ringedPlanet(c: Pen, accent: string, low: string, mid: string, top: string, random: () => number) {
  c.rotate(-.32)
  oval(c, accent, 0, 0, 162)
  oval(c, gradient(c, -161, 324, low, mid, top), 1, 2, 161)
  c.save()
  c.beginPath()
  c.arc(1, 2, 161, 0, 2 * Math.PI)
  c.clip()
  for (let i = 0; i < 45; i++) {
    oval(c, '#ffffff0c', random()*300-150, random()*300-150, 50 + random()*100, random()*6)
  }
  c.restore()
  for (let i = 0; i < 7; i++) {
    c.lineWidth = i === 2 ? 12 : 1 + (i % 2)
    c.strokeStyle = i === 2 ? accent + '8c' : '#f1fcffa8'
    c.beginPath()
    c.ellipse(0, 0, 242 + i*14, 42 + i*3, 0, -.92, 4.05)
    c.stroke()
  }
}

function rift(c: Pen, random: () => number) {
  glow(c, '#35d898a0', 240, 380, 350)
  for (const side of [-1, 1]) {
    c.save()
    c.translate(side < 0 ? 480 : 0, 0)
    c.scale(side, 1)
    // Both edges return to their starting point at the tile boundary.
    let prev = 104
    for (let i = 1; i <= 20; i++) {
      const y = i * 38
      const x = i === 20 ? 104 : 75 + random()*60 + side*48*Math.sin(i*Math.PI/5)
      poly(c, '#0b333c', 0,y-38, prev+41,y-38, x+41,y, 0,y)
      poly(c, '#164f46', prev,y-38, prev+41,y-38, x+41,y)
      poly(c, '#54cb87', 0,y-38, prev+6,y-38, x+6,y, 0,y)
      poly(c, '#198159', 0,y-38, prev,y-38, x,y, 0,y)
      for (let j = 0; j < 9; j++) {
        const px = random() * Math.min(x,prev), py = y-8-random()*22
        const r = 5 + random()*12
        oval(c, '#104f46', px, py, r)
        oval(c, j % 2 ? '#389854' : '#60b86d', px-1, py-3, r*.76)
      }
      prev = x
    }
    c.restore()
  }
}

function icePort(c: Pen, random: () => number) {
  aurora(c)
  for (let i = 0; i < 32; i++) {
    c.save()
    c.translate(random() * 480, 68 + random() * 624)
    c.rotate(random() * 6)
    const s = random() * .84 + .25
    c.scale(s, s)
    poly(c, '#3679ae', -47,4, -22,-35, 48,-6, 31,20, -21,37)
    poly(c, '#89cde8', -44,1, -22,-35, 48,-6, 31,13, -21,26)
    poly(c, '#e3f7ff', -44,1, -22,-35, -14,-23)
    poly(c, '#4897bb', -22,26, 2,6, 12,10, 15,2, 12,13, 4,10)
    c.restore()
  }
  for (const x of [26, 428]) {
    c.fillStyle = '#152846'
    c.fillRect(x, 0, 26, 760)
    for (let y = 0; y < 760; y += 76) {
      c.fillStyle = '#42608b'
      c.fillRect(x+3, y+2, 20, 72)
      c.fillStyle = '#b3fcff'
      c.fillRect(x+10, y+28, 6, 20)
    }
  }
}

function foundry(c: Pen) {
  for (let i = 0; i < 6; i++) {
    const x = 36 + i * 80
    c.fillStyle = '#461d33'
    c.fillRect(x-33, 0, 71, 760)
    c.fillStyle = '#e05f37'
    c.fillRect(x-29, 0, 3, 760)
    for (let y = 0; y < 760; y += 95)
      poly(c, '#63253a', x-23,y+10, x+27,y+3, x+27,y+79, x-23,y+89)
  }
  for (const [x,y] of [[90,232],[390,526]]) {
    c.save()
    c.translate(x, y)
    glow(c, '#ff6428', 0,0, 210)
    c.scale(1.64,1.64)
    turbine(c, '#973039', '#e96b37')
    oval(c, '#e47447', 0,0, 30)
    c.restore()
  }
}

function sandstorm(c: Pen) {
  glow(c, '#ffb95093', 276,370,360)
  c.save()
  c.translate(276,370)
  for (let i = 0; i < 24; i++) {
    c.rotate(Math.PI/12)
    const r = 65 + i*9
    c.beginPath()
    c.arc(0,0,r,0,1.91)
    c.quadraticCurveTo(-r*1.5,r*.67,-r*1.18,-r*.56)
    c.arc(0,0,r*.82,3.33,.55,true)
    c.fillStyle = i%3 ? '#faad6745' : '#84385775'
    c.fill()
  }
  c.restore()
}

// Seamless backdrop tiles scroll under a faster layer of clouds and lights.
export function terrain(route: number, scale: number, far: boolean) {
  const c = board(480, 760, scale)
  const [night, air, mist, sun, aura] = skies[route]
  const random = randomSequence()
  if (far) {
    c.fillStyle = gradient(c, 0, 760, night, air, night)
    c.fillRect(0, 0, 480, 760)
    for (let i = 0; i < 160; i++) {
      const x = random() * 480, y = random() * 760
      if (route === 2 || route === 6) oval(c, '#d5e7ffab', x, y, random() * 1.45)
      else oval(c, '#e4ffff25', x, y, 1 + random() * 12, .8)
    }
    if (route === 3) rift(c, random)
    else if (route === 4) icePort(c, random)
    else if (route === 5) foundry(c)
    else if (route === 6) {
      c.save()
      c.translate(178, 380)
      eclipse(c)
      c.restore()
    } else {
      if (route === 1) sandstorm(c)
      islands(c, route, random)
    }
    c.fillStyle = route >= 3 ? '#07183381' : '#07183354'
    c.fillRect(0,0,480,760)
  } else {
    for (let i = 0; i < 14; i++) {
      const x = i % 2 ? 475 : 5, y = 80 + random() * 590
      if (route === 2 || route >= 5) glow(c, aura + '42', x, y, 74)
      else {
        for (let j = 0; j < 8; j++) {
          const cx = x + random()*161-80, cy = y + random()*54-27
          const r = random()*40+8
          oval(c, sun+'1a', cx, cy, r, r*.7)
          oval(c, mist+'12', cx, cy+5, r, r*.7)
        }
      }
    }
  }
  return c.canvas
}

function islands(c: Pen, route: number, random: () => number) {
  const [, air,,, aura] = skies[route]
  for (let i = 0; i < 11; i++) {
    const x = route === 1 ? (i%2 ? 0 : 380)+random()*100 : random()*480
    const y = 114 + random() * 532
    c.save()
    c.translate(x,y)
    c.rotate(random()*5)
    const size = 18 + random()*66
    c.scale(size/46, size/46)
    if (route === 2) {
      c.strokeStyle = '#64649e'
      c.lineWidth = 6
      c.beginPath()
      c.arc(0,0,34,0,4.8)
      c.stroke()
      for (let j = 0; j < 7; j++) {
        c.fillStyle = j % 2 ? '#423977' : aura
        c.fillRect(30,0,13,5)
        c.rotate(.64)
      }
    } else {
      poly(c, air, -40,-23, 9,-43, 39,-15, 35,21, -20,43, -44,8)
      poly(c, route ? '#97494f' : '#287b89', -37,-15, 5,-37, 31,-8, 26,20, -17,35, -36,5)
      poly(c, route ? '#db7653' : '#44aca0', -29,-13, 5,-37, 31,-8, 26,7, -17,20, -37,2)
      for (let j = 0; j < 7; j++) oval(c, '#08163825', random()*38-18, random()*25-18, 6, 5)
      poly(c, '#ffe4c368', -35,-14, 7,-40, 19,-19, 0,-31)
    }
    c.restore()
  }
}
