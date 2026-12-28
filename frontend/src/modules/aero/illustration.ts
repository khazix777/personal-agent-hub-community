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

export function hostile(c: Pen, kind: Hostile, route: number) {
  const large = kind === 'boss' || kind === 'carrier'
  const dark = '#1a123a', plate = '#473e73', edge = '#baa3da'
  const light = ['#f487dd', '#ff9960', '#b588ff'][route]
  const hot = ['#dc326e', '#cf4030', '#8e37ff'][route]
  const wing = kind === 'dart' ? 89 : kind === 'manta' ? -56 : 29
  mirror(c, () => {
    if (large) {
      // Swept fins, pincers and an open orbital crown distinguish the flagships.
      const tip = kind !== 'boss' ? -70 : [50, 91, -72][route]
      poly(c, dark, 0,-47, 72,-44, 102,tip, 80,tip+9, 24,33, 0,36)
      poly(c, plate, 23,-40, 68,-42, 97,tip-3, 61,tip-18, 16,12)
      poly(c, edge, 21,-39, 67,-43, 91,tip-19, 64,-32)
      poly(c, hot, 47,-8, 76,-18, 97,tip, 63,tip-21)
      poly(c, light, 70,-9, 78,0, 98,tip-3)
      for (let i = 0; i < 4; i++) {
        const x = 25 + 8 * i
        poly(c, dark, x,-36, x+6,-35, x+10,-20, x+3,-20)
      }
      poly(c, dark, 30,-15, 68,-3, 59,45, 42,46)
      poly(c, plate, 34,-12, 65,0, 56,36, 48,38)
      oval(c, dark, 50, 14, 12)
      oval(c, hot, 50, 14, 8)
      oval(c, '#fff5b2', 50, 14, 4)
      if (route === 2) {
        c.beginPath()
        c.arc(0, 0, 79, -.75, 1.3)
        c.lineWidth = 10
        c.strokeStyle = hot
        c.stroke()
        c.lineWidth = 3
        c.strokeStyle = '#eedbff'
        c.stroke()
      }
    } else {
      poly(c, dark, 0,-31, 40,-52, 76,wing-24, 98,wing, 42,42, 0,75)
      poly(c, hot, 8,-7, 43,-47, 76,wing-18, 91,wing, 40,27)
      poly(c, light, 38,-43, 79,wing-23, 90,wing, 66,wing-7)
      poly(c, plate, 15,-22, 42,6, 71,wing, 26,46)
      poly(c, edge, 30,-23, 39,1, 65,wing, 41,15)
    }
    poly(c, dark, 0,-62, 32,-9, 31,23, 0,large ? 63 : 86)
    poly(c, plate, 0,-53, 26,-7, 0,43)
    poly(c, hot, 0,33, 24,20, 0,large ? 53 : 75)
  })
  oval(c, dark, 0, 4, 23)
  oval(c, hot, 0, 4, 17)
  oval(c, '#ffdd87', 0, 4, 11)
  oval(c, '#fffdeb', 0, 4, 6)
}

export const skies = [
  ['#07183b','#176598','#6dc8d2','#f9dfb9','#5cffff'],
  ['#24123a','#813a68','#ee7957','#ffe494','#ffbe82'],
  ['#070e31','#372b85','#ce77c7','#ffe5ed','#af9eff'],
]

function randomSequence() {
  let value = 7720
  return () => ((value = Math.imul(value, 1664525) + 1013904223 >>> 0) / 4294967296)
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
  c.restore()
  glow(c, '#fffadaed', 570, 485, 246)
  oval(c, '#fffee5', 570, 485, 34)
  for (let layer = 0; layer < 3; layer++) {
    const baseline = 515 + layer * 53
    for (let i = 0; i < 98; i++) {
      const x = random() * 1020
      const y = baseline + random()*31 - Math.abs(x-545) * .18
      const r = random() * 76 + 26
      const color = [low, mid, top][layer]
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

// Seamless backdrop tiles. Distant archipelagos, plateaus and broken stations
// scroll under a separate, faster layer of thin clouds and navigation lights.
export function terrain(route: number, scale: number, far: boolean) {
  const c = board(480, 760, scale)
  const [night, air, mist, sun, aura] = skies[route]
  const random = randomSequence()
  if (far) {
    c.fillStyle = gradient(c, 0, 760, night, air, night)
    c.fillRect(0, 0, 480, 760)
    for (let i = 0; i < 160; i++) {
      const x = random() * 480, y = random() * 760
      if (route === 2) oval(c, '#d5e7ffab', x, y, random() * 1.45)
      else oval(c, '#e4ffff25', x, y, 1 + random() * 12, .8)
    }
    for (let i = 0; i < 11; i++) {
      const x = random() * 480, y = 98 + random() * 556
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
    c.fillStyle = '#07183354'
    c.fillRect(0,0,480,760)
  } else {
    for (let i = 0; i < 14; i++) {
      const x = i % 2 ? 475 : 5, y = 80 + random() * 590
      if (route === 2) glow(c, aura + '42', x, y, 74)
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
