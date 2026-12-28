import type { Enemy, Point } from './world.ts'

export type Hazard = Point & {
  r: number, inner?: number, x2?: number, y2?: number
  wait: number, duration: number
}

const tau = 2 * Math.PI
const center = { x: 400, y: 350 }
const mirror = (p: Point) => ({ x: 800 - p.x, y: 700 - p.y })
const offset = (p: Point, a: number, d: number) => ({
  x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d,
})

function circle(p: Point, r: number, wait: number, inner?: number): Hazard {
  return { x: p.x, y: p.y, r, inner, wait, duration: wait }
}
function beam(a: Point, b: Point, r: number, wait: number): Hazard {
  return { ...circle(a, r, wait), x2: b.x, y2: b.y }
}
function sweep(p: Point, angle: number, radius: number, wait: number) {
  return beam(offset(p, angle, -1100), offset(p, angle, 1100), radius, wait)
}

// The preview and impact use the same geometry. The steering margin extends
// both sides of a ring, leaving its truly safe centre available.
export function threatens(w: Hazard, p: Point, margin = 0) {
  let dx = p.x - w.x, dy = p.y - w.y
  if (w.x2 !== undefined && w.y2 !== undefined) {
    const vx = w.x2 - w.x, vy = w.y2 - w.y
    const t = Math.min(1, Math.max(0, (vx * dx + vy * dy) / (vx * vx + vy * vy || 1)))
    dx -= vx * t
    dy -= vy * t
  }
  const d = dx * dx + dy * dy
  return d <= (w.r + margin) ** 2 && (!w.inner || d >= Math.max(0, w.inner - margin) ** 2)
}

export const terrainDelay = [0, 4.2, 4.9, 2.2, 3.7, 4.3, 3.5, 3.1]
export function terrain(region: number, turn: number, p: Point): Hazard[] {
  const a = turn * Math.PI / 6
  switch (region) {
    case 1: return [circle(p, 86, 1.35)]
    case 2: return [sweep(p, 0, 48, 1.5)]
    case 3: return [circle(p, 63, 1.35), circle(mirror(p), 72, 1.65)]
    case 4: { // The assembly line changes direction after each clamp.
      const axis = turn % 2 * Math.PI / 2
      return [sweep(p, axis, 38, 1.15), sweep(offset(p, axis + tau / 4, 125), axis, 32, 1.65)]
    }
    case 5: return [circle(p, 64, 1.05), circle(p, 204, 1.95, 138)]
    case 6: return [sweep(center, a, 34, 1.35), sweep(center, a + Math.PI / 6, 34, 1.95)]
    case 7: return [beam(p, mirror(p), 46, 1.25), circle(center, 260, 1.9, 188)]
    default: return []
  }
}

type Volley = [angle: number, count: number, spread: number, speed: number]
export function bossAttack(region: number, phase: number, turn: number, b: Enemy, p: Point) {
  const angle = Math.atan2(p.y - b.y, p.x - b.x)
  const speed = 105 + 20 * phase
  const warnings: Hazard[] = []
  const volleys: Volley[] = []
  const ring = (n: number, rotation = 0) => volleys.push([angle + rotation, n, tau / n, speed])
  const aim = (n: number, spread = .24) => volleys.push([angle, n, spread, speed + 25])
  const side = turn % 2 ? 1 : -1
  let rush = false, name: string
  let minion: Enemy['kind'] | undefined
  switch (region) {
    case 0:
      name = ['锈甲冲锋', '钉锤裂地', '红线暴走'][phase - 1]
      rush = phase !== 2
      if (phase === 2) {
        aim(5)
        warnings.push(circle(p, 90, 1.3))
      } else ring(phase === 1 ? 9 : 13, turn * .15)
      if (phase === 3) warnings.push(sweep(p, angle, 28, 1.1))
      break
    case 1:
      name = ['种荚散射', '孢子花冠', '菌丝囚笼'][phase - 1]
      minion = 'bat'
      aim(3 + phase * 2)
      if (phase === 2) {
        for (let k = 0; k < 5; k++) {
          warnings.push(circle(offset(p, angle + tau * k / 5, 105), 48, 1.4))
        }
      } else if (phase === 3) {
        warnings.push(circle(p, 145, 1.05, 78), circle(p, 88, 1.8))
      }
      break
    case 2:
      name = ['凛冬冰棱', '十字冰裂', '碎冰冲角'][phase - 1]
      ring(9 + phase * 3, turn * .26)
      warnings.push(sweep(p, turn % 2 * tau / 4, 38, 1.25))
      if (phase === 2) warnings.push(sweep(p, (turn + 1) % 2 * tau / 4, 38, 1.6))
      if (phase === 3) {
        rush = true
        warnings.push(circle(b, 240, 1.6, 162))
      }
      break
    case 3:
      name = ['熔岩焰浪', '焚天龙息', '陨火追迹'][phase - 1]
      if (phase === 1) ring(16)
      if (phase === 2) {
        aim(9, .17)
        warnings.push(beam(b, offset(b, angle, 1050), 68, 1.2))
      }
      if (phase === 3) {
        ring(18, turn * .15)
        minion = 'bat'
        for (let k = -1; k <= 1; k++) {
          warnings.push(circle(offset(p, angle + tau / 4, k * 120), 82, 1.25 + .25 * k * side))
        }
      }
      break
    case 4:
      name = ['铆钉齐射', '双钳合闸', '超载钻头'][phase - 1]
      if (phase === 1) {
        for (const k of [-1, 1]) volleys.push([angle + k * .5, 5, .14, speed + 40])
        warnings.push(beam(b, p, 31, 1.25))
      } else if (phase === 2) {
        minion = 'drone'
        for (const k of [-1, 1]) {
          warnings.push(beam(offset(b, angle + k * tau / 4, 170), offset(p, angle, 190), 41, 1.2))
        }
        aim(3)
      } else {
        rush = true
        ring(14, turn * .32)
        warnings.push(sweep(p, angle + side * .65, 46, 1.12), sweep(p, angle - side * .65, 46, 1.62))
      }
      break
    case 5:
      name = ['鲸落回声', '冰镜折光', '碎潮跃击'][phase - 1]
      if (phase === 1) {
        ring(14)
        warnings.push(circle(b, 178, 1, 106), circle(b, 320, 1.7, 245))
      } else if (phase === 2) {
        aim(7, .15)
        const bounce = { x: side === 1 ? 0 : 800, y: (p.y + b.y) / 2 }
        warnings.push(beam(b, bounce, 45, .98), beam(bounce, p, 45, 1.42))
        minion = 'skate'
      } else {
        rush = true
        ring(18)
        warnings.push(circle(p, 192, 1, 96), circle(p, 106, 1.55))
      }
      break
    case 6: {
      name = ['星砂秒针', '倒转沙漏', '午夜钟鸣'][phase - 1]
      const hand = angle + turn * Math.PI / 6
      if (phase === 1) {
        ring(12, hand)
        warnings.push(sweep(center, hand, 36, 1), sweep(center, hand + tau / 12, 36, 1.5))
      } else if (phase === 2) {
        minion = 'scarab'
        aim(5)
        for (let k = -1; k <= 1; k += 2) warnings.push(sweep(p, k * Math.PI / 4, 44, 1.25))
        warnings.push(circle(mirror(p), 96, 1.65))
      } else {
        ring(16, -hand)
        for (let k = 0; k < 3; k++) warnings.push(sweep(p, hand - k * tau / 12, 33, .96 + .32 * k))
      }
      break
    }
    default:
      name = ['裂隙凝视', '吞星旋涡', '天穹终焉'][phase - 1]
      if (phase === 1) {
        aim(7)
        warnings.push(beam(b, p, 55, 1), beam(mirror(b), mirror(p), 55, 1.4))
      } else if (phase === 2) {
        minion = 'wisp'
        ring(18, turn * .28)
        warnings.push(circle(p, 285, .95, 214), circle(p, 182, 1.35, 104), circle(p, 90, 1.9))
      } else {
        const theta = turn * tau / 8
        rush = turn % 2 === 0
        ring(20, theta)
        for (let k = 0; k < 3; k++) warnings.push(sweep(p, theta + k * tau / 6, 35, 1.18))
        warnings.push(circle(b, 260, 1.75, 158))
      }
  }
  return { name, warnings, volleys, rush, minion }
}
