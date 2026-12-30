// World coordinates are metres. A sample at station s has z = -s.
// The piste mesh, takeoffs, obstacles and skier all use this same survey.
export const routes = [
  { title: '松风隘口', code: 'PINE PASS', note: '宽坡缓弯 · 冷杉林海', length: 1560, width: 11, grade: .255, par: 62 },
  { title: '蓝冰裂谷', code: 'BLUE RIFT', note: '冰面长弧 · 陡降石峡', length: 2020, width: 9.5, grade: .30, par: 74 },
  { title: '暮光刃脊', code: 'LAST LIGHT', note: '窄脊折返 · 连跳追雪', length: 2480, width: 8, grade: .335, par: 87 }
] as const

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const { sin, cos } = Math

export type Mode = 'race' | 'style' | 'hunt'
export type Feature = {
  kind: 'gate' | 'rock' | 'jump' | 'launch' | 'thread'
  s: number
  offset: number
  radius: number
}

export const launchHeight = 2.1, launchLength = 14
export const threadEdge = 2.45, threadHeight = 1.8

export class Trail {
  readonly id: number
  readonly mode: Mode
  readonly info: typeof routes[number]
  readonly features: Feature[] = []
  readonly gates: number
  constructor(id: number, mode: Mode = 'race') {
    this.id = id
    this.mode = mode
    this.info = routes[id]
    let n = 0, rockIndex = 0
    for (let s = 48; s < this.info.length - 55; s += 94 - id * 8, n++) {
      const sign = (n % 2 ? 1 : -1)
      this.features.push({ kind:'gate', s, offset: sign * (1.8 + id * .7) * cos(n * 2.6), radius: 3.9 - .42 * id })
      if (n % (id === 2 ? 2 : 3) === 1) {
        this.features.push({ kind:'jump', s:s + 34, offset: -sign * (1 + id * .6), radius: 3.7 })
      } else {
        // The two freeride modes share a survey. Flip the optional lines
        // independently of gate parity so even the tightest route uses both sides.
        const choice = mode === 'race' ? 2 : rockIndex % 3
        const side = Math.floor(rockIndex / 3) % 2 ? 1 : -1
        if (choice === 0) {
          this.features.push({kind:'launch', s:s + 39, offset:side * 4.55, radius:2.05})
        } else if (choice === 1) {
          for (let i=0; i<3; i++) {
            this.features.push({kind:'thread', s:s + 27 + i*12, offset:-side * (i===1 ? 5.1 : 3.85), radius:1.15})
          }
        } else {
          this.features.push({ kind:'rock', s:s + 39, offset: sign * (5.6 - id * .95 + .55 * cos(n)), radius: 1.35 })
        }
        rockIndex++
      }
    }
    this.gates = n
  }
  center(s: number) {
    const i = this.id
    return (11 + i * 2) * sin(s / (50 - 4 * i)) - (2.8 + i * .8) * sin(s / (19 - 2 * i))
      + (5 + i * 4) * sin(s / 89)
  }
  elevation(s: number) {
    return -this.info.grade * s + (3 + this.id) * sin(s * .027) + 1.02 * sin(s * .079) - 1.1 * sin(.04 * s)
  }
  grade(s: number) { return this.elevation(s - .5) - this.elevation(s + .5) }
  icy(s: number) { return this.id > 0 && (s + 71) % 321 < (this.id === 1 ? 111 : 67) }
  yaw(s: number) { return Math.atan((this.center(s + 3) - this.center(s - 3)) / 6) }
  // Height of a sculpted snow kicker before its lip.
  lip(s: number, offset: number, index: number) {
    const f = this.features[index]
    if (!f || Math.abs(f.offset - offset) > f.radius) return 0
    if (f.kind === 'launch') return launchHeight * clamp(1 - (f.s - s) / launchLength, 0, 1) ** 2
    if (f.kind === 'jump') return 1.28 * clamp(1 - (f.s - s) / 11, 0, 1) ** 2
    return 0
  }
}
