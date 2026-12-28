import { routes, waves, type Profile } from './hangar.ts'

export const WIDTH = 480, HEIGHT = 760
// Reserve the instrument strip, boss meter and enough space for the pilot sprite.
export const limits = { left:25, right:WIDTH-25, top:120, bottom:HEIGHT-42 }
export const PULSE_COOLDOWN = 12
export const MAX_RANK = 5
export const systems = ['gun', 'wing', 'rocket'] as const
export type System = typeof systems[number]
export const icons = { gun: '主炮', wing: '僚机', rocket: '导弹' }
export const BEAM_ACTIVE = .44
export const DIVE_WARNING = .95
const TAU = 2 * Math.PI
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

type Point = { x: number, y: number }
export type Input = { dx: number, dy: number, target?: Point }
export type Cue = 'shot' | 'hit' | 'loot' | 'hurt' | 'boom' | 'power' | 'win' | 'lose'
export type Hostile = 'scout' | 'manta' | 'dart' | 'prism' | 'lancer' | 'carrier' | 'boss'
export type Shot = 'fan' | 'laser' | 'wing' | 'rocket' | 'red' | 'star'
export type Pickup = System | 'cell' | 'chip'
export interface Enemy extends Point {
  id: number, kind: Hostile, hp: number, max: number, radius: number,
  age: number, x0: number, dir: number, cooldown: number, attack: number, flash: number,
  dive?: { x: number, y: number, t: number },
}
interface Bullet extends Point {
  kind: Shot, vx: number, vy: number, damage: number, age: number,
  pierced?: Set<number>
}
interface Fx extends Point {
  kind: 'flash' | 'smoke' | 'shock' | 'spark' | 'ring',
  vx: number, vy: number, color: string, size: number, life: number, duration: number,
}
interface Drop extends Point { kind: Pickup, age: number, locked: boolean }
const distance2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const near = (a: Point, b: Point, r: number) => distance2(a, b) < r * r
const body = {
  scout: [9,14], dart: [12,15], manta: [28,21], prism: [32,18],
  lancer: [21,16], carrier: [145,34], boss: [0,61],
} as const

function remove<T>(list: T[], index: number, pool?: T[]) {
  const item = list[index]
  const last = list.pop()!
  if (index < list.length) list[index] = last
  pool?.push(item)
}

// No wall clock or DOM access. Cosmetic effects have a separate random sequence
// so rendering quality cannot change the next formation or a pilot's reward.
export class Flight {
  readonly p: Profile
  readonly stage: number
  readonly length: number
  readonly cue: (id: Cue) => void
  private seed: number
  private cosmetic = 131
  private uid = 0
  private nextWave = .5
  private sequence = 0
  private salvoDelay = 0
  private nextSupply = 3
  private supply = 0
  private side = 1
  private gunTimer = 0
  private wingTimer = .24
  private rocketTimer = .65
  private regen = 0
  private hitSound = 0
  private shotSound = 0
  private readonly bulletPool: Bullet[] = []
  private readonly fxPool: Fx[] = []
  player = { x: WIDTH / 2, y: 610, bank: 0 }
  enemies: Enemy[] = []
  shots: Bullet[] = []
  barrage: Bullet[] = []
  drops: Drop[] = []
  fx: Fx[] = []
  beams: { x: number, time: number }[] = []
  boss?: Enemy
  phase = 0
  status: 'playing' | 'victory' | 'lost' = 'playing'
  time = 0
  kills = 0
  combo = 0
  bestCombo = 0
  comboTime = 0
  burst = 0
  private finale = 0
  focus?: System
  score = 0
  credits = 0
  charge = 0
  invincible = 0
  damageFlash = 0
  power = { gun: 1, wing: 1, rocket: 1 }
  hp: number
  maxHp: number
  shield: number
  maxShield: number
  toast = ''
  toastTime = 0
  wave = 1
  banner = 1.8
  constructor(p: Profile, stage: number, seed: number, cue: (id: Cue) => void = () => {}) {
    this.p = { ...p }
    this.stage = stage
    this.seed = seed
    this.cue = cue
    this.length = routes[stage].waveTime * waves
    this.hp = this.maxHp = (p.hard ? 82 : 110) + (p.hull - 1) * 14 - p.frame * 20
    this.shield = this.maxShield = (p.hard ? 25 : 36) + (p.hull - 1) * 4
  }

  private random(visual = false) {
    const key = visual ? 'cosmetic' : 'seed'
    this[key] = (Math.imul(this[key], 1664525) + 1013904223) >>> 0
    return this[key] / 4294967296
  }

  private effect(kind: Fx['kind'], pos: Point, color: string, size: number, duration: number, speed = 0) {
    if (this.fx.length >= (this.p.high ? 280 : 80)) return
    const e = this.fxPool.pop() ?? {} as Fx
    const angle = this.random(true) * TAU
    e.kind = kind
    e.x = pos.x
    e.y = pos.y
    e.color = color
    e.size = size
    e.vx = Math.cos(angle) * speed
    e.vy = Math.sin(angle) * speed
    e.life = e.duration = duration
    this.fx.push(e)
  }

  private blast(pos: Point, radius: number) {
    this.effect('shock', pos, '#ffb739', radius * 1.6, .34)
    this.effect('flash', pos, '#fff9ba', radius, .22)
    for (let i = 0; i < (this.p.high ? 14 : 5); i++)
      this.effect('spark', pos, i % 2 ? '#ff983e' : '#fff6d2', 2 + i % 3, .24 + .27 * this.random(true), 80 + i * 16)
  }

  // Change the destination of the next weapon pickup without pausing.
  // Once a system is complete, remaining pickups go to the other systems.
  prioritize(key: System) {
    if (this.status !== 'playing' || this.finale > 0 || this.power[key] >= MAX_RANK) return
    this.focus = this.focus === key ? undefined : key
  }

  pulse() {
    if (this.status !== 'playing' || this.finale > 0 || this.charge > 0) return false
    this.charge = PULSE_COOLDOWN
    this.invincible = 1.25
    this.shield = Math.min(this.maxShield, this.shield + 5)
    this.cue('power')
    this.effect('ring', this.player, '#83ffff', 820, .67)
    const cleared = this.barrage.length
    const power = 24 + Math.min(45, cleared) + Math.min(22, this.combo)
    this.burst = .52
    this.effect('ring', this.player, '#fffb9a', 410, .48)
    for (let i = 0; i < cleared; i += 3)
      this.effect('spark', this.barrage[i], '#a6ffff', 6, .32, 108)
    for (const enemy of this.enemies) this.damage(enemy, power)
    this.toast = '脉冲 · 清弹 ' + cleared + '　补盾'
    this.toastTime = 1
    this.bulletPool.push(...this.barrage)
    this.barrage.length = this.beams.length = 0
    return true
  }

  private move(dt: number, input: Input) {
    const p = this.player
    const speed = (310 + this.p.frame * 45) * dt
    const dx = input.target ? input.target.x - p.x : input.dx
    const dy = input.target ? input.target.y - p.y : input.dy
    const norm = Math.hypot(dx, dy)
    const k = norm > 0 ? Math.min(input.target ? 1 : speed, speed / norm) : 0
    p.x = clamp(p.x + k * dx, limits.left, limits.right)
    p.y = clamp(p.y + k * dy, limits.top, limits.bottom)
    p.bank += (dx * k / speed - p.bank) * dt * 10
  }

  private spawn(kind: Hostile, x: number, y: number, dir: number) {
    const [base, radius] = body[kind]
    const strength = 1 + this.stage * .16 + (this.wave - 1) * .23
    const hp = kind === 'boss' ? routes[this.stage].armor : base * strength
    const max = Math.round(hp * (this.p.hard ? 1.13 : 1))
    const enemy: Enemy = {
      id: ++this.uid, kind, x, y, x0: x, dir, age: 0, hp: max, max, radius,
      cooldown: kind === 'boss' ? 1.75 : .68 + this.random() * .69, attack: 0, flash: 0,
    }
    this.enemies.push(enemy)
    return enemy
  }

  private formation(dt: number) {
    const route = routes[this.stage]
    const wave = Math.min(waves + 1, 1 + Math.floor(this.time / route.waveTime))
    if (wave !== this.wave) {
      this.banner = 1.6
      this.wave = wave
      this.sequence = 0
      this.nextWave = 0
    }
    this.nextWave -= dt
    if (this.nextWave > 0) return
    const n = this.sequence++
    const dir = this.random() < .5 ? -1 : 1
    if (wave > waves) {
      if (!this.boss) {
        this.boss = this.spawn('boss', WIDTH / 2, -85, 1)
        this.phase = 1
        this.banner = 2.3
      } else if (this.phase >= 2 && this.stage > 0) {
        const kind = this.stage === 3 || this.stage === 6 ? 'lancer' : 'dart'
        this.spawn(kind, 42, -20, 1)
        this.spawn(kind, WIDTH - 42, -125, -1)
      }
      this.nextWave = 7.2 - this.stage * .4
      return
    }
    const remaining = wave * route.waveTime - this.time
    // Leave room to collect supplies and see the incoming wave or flagship.
    if (remaining < (wave === waves ? 4.5 : 2)) {
      this.nextWave = remaining
      return
    }
    this.nextWave = (1.91 - this.stage * .095 - (wave - 1) * .19) * (this.p.hard ? .88 : 1)
    const pattern = route.order[(n + wave - 1) % route.order.length]
    if (n === 7 || (wave >= 3 && n === 16)) {
      this.spawn('carrier', 240, -62, dir)
      this.nextWave += .45
      return
    }
    const edge = dir === 1 ? 28 : WIDTH - 28
    const count = 4 + Number(wave >= 3) + Number(this.stage >= 4)
    switch (pattern) {
      case 'cross':
      case 'dive':
        for (let i = 0; i < count; i++) {
          this.spawn('dart', edge, -25 - i * 46, dir)
          if (pattern === 'cross' || wave === waves)
            this.spawn('dart', WIDTH - edge, -93 - i * 46, -dir)
        }
        break
      case 'guard':
        for (let i = 0; i < 3; i++) this.spawn('manta', 100 + i * 140, -40 - i * 54, dir)
        if (wave > 1) for (const x of [62,418]) this.spawn('scout', x, -128, dir)
        break
      case 'prism':
      case 'lance':
        this.spawn(pattern === 'prism' ? 'prism' : 'lancer', 240 + 132 * dir, -30, dir)
        for (let i = 0; i < count; i++)
          this.spawn('scout', 240 + (i - (count-1)/2) * 67, -88 - 28 * i, dir)
        break
      default: {
        const offset = (this.random() - .5) * 56
        for (let i = -2; i <= 2; i++) {
          const h = pattern === 'wedge' ? Math.abs(i) : 2 + i * dir
          this.spawn(!i && wave > 1 ? 'manta' : 'scout', 240 + i * 78 + offset, -24 - h * 44, dir)
        }
      }
    }
  }

  private shoot(kind: Shot, x: number, y: number, angle: number, speed: number, power: number) {
    const b = this.bulletPool.pop() ?? {} as Bullet
    b.kind = kind
    b.x = x
    b.y = y
    b.age = 0
    b.damage = power
    b.vx = speed * Math.sin(angle)
    b.vy = speed * Math.cos(angle)
    b.pierced?.clear()
    if (kind === 'red' || kind === 'star') this.barrage.push(b)
    else this.shots.push(b)
  }

  private enemyFire(e: Enemy) {
    const boss = e.kind === 'boss', carrier = e.kind === 'carrier'
    const aim = Math.atan2(this.player.x - e.x, this.player.y - e.y)
    const speed = (120 + this.stage * 9 + this.wave * 6) * (this.p.hard ? 1.15 : 1)
    const angry = this.phase >= 2
    const count = e.attack++
    const fan = (target: number, n: number, spread: number, origin = e.x) => {
      for (let i = 0; i < n; i++)
        this.shoot('red', origin, e.y + 12, target + spread * (i - (n - 1) / 2), speed, 1)
    }
    const ring = (n: number, angle: number, rate = .74) => {
      for (let i = 0; i < n; i++) this.shoot('star', e.x, e.y, angle + TAU * i / n, speed * rate, 1)
    }
    const beam = (x: number) => {
      if (this.beams.length < 3 && this.beams.every(b => Math.abs(b.x - x) >= 80))
        this.beams.push({ x, time: 1.55 })
    }
    // A gate always leaves at least three empty lanes together. Skip the
    // current beam columns when placing the gap.
    const gate = () => {
      const lanes = [96, 240, 384].filter(x => this.beams.every(b => Math.abs(b.x - x) > 48))
      const gap = lanes.length ? lanes[count % lanes.length] : 240
      for (let x = 16; x < WIDTH; x += 32)
        if (Math.abs(x - gap) > 55) this.shoot('star', x, 82, 0, speed * .81, 1)
    }
    e.cooldown = (boss ? (angry ? .84 : 1.24) : carrier ? 1.75 : 2.65) * (this.p.hard ? .86 : 1)
    if (!boss) {
      if (carrier) {
        if (count % 2) fan(aim,5,.26)
        else ring(16, count * .3)
      } else if (e.kind === 'prism') beam(this.player.x)
      else fan(aim, e.kind === 'manta' ? 3 : 1, .34)
      return
    }
    if (this.phase === 3) e.cooldown *= .86
    switch (this.stage) {
      case 0:
        if (angry && count % 3 === 2) ring(19, count)
        else fan(aim + Math.sin(count * 1.73) * .32, angry ? 11 : 7, .21)
        break
      case 1:
        if (count % 3 === 0) {
          const x = this.player.x
          beam(x)
          if (angry) beam(x > 240 ? x - 120 : x + 120)
        } else {
          for (const dir of [-1, 1]) fan(aim - dir * .34, angry ? 7 : 4, .14, e.x + dir * 55)
        }
        break
      case 2:
        e.cooldown *= .68
        ring(angry ? 24 : 17, .19 * count)
        if (count % 3 === 0) fan(aim, angry ? 5 : 3, .27)
        if (angry && count % 6 === 4) beam(this.player.x)
        break
      case 3:
        if (count % 2) fan(aim, 3 + this.phase * 2, .24)
        else gate()
        break
      case 4:
        if (count % 3 === 0) {
          beam(this.player.x)
          if (angry) beam(this.player.x < 240 ? 355 : 125)
          if (this.phase === 3) beam(240)
        } else fan(aim + (count % 2 ? .35 : -.35), angry ? 10 : 8, .18)
        break
      case 5:
        if (count % 3 === 2) fan(aim, 5 + this.phase * 2, .18)
        else {
          ring(15 + this.phase * 3, count * .23, count % 3 ? 1.1 : .67)
          if (this.phase === 3 && !(count % 3)) beam(this.player.x)
        }
        break
      case 6:
        e.cooldown *= .81
        if (count % 5 === 0) gate()
        else if (count % 5 === 2) {
          if (angry) beam(this.player.x)
          fan(aim, 5, .27)
        } else ring(18 + this.phase * 4, count * .18)
    }
  }

  private travel(e: Enemy, dt: number) {
    e.age += dt
    e.cooldown -= dt
    e.flash = Math.max(0, e.flash - dt)
    const pace = 1 + .031 * this.stage + .035 * (this.wave - 1)
    if (e.kind === 'boss') {
      const t = Math.max(0, e.age - 1.4)
      e.x = WIDTH / 2 + Math.sin(t * (.92 + this.stage * .092)) * (68 + this.stage * 12)
      e.y = t ? 159 + Math.sin(t * 1.8) * 23 : Math.min(159, e.y + 174 * dt)
    } else if (e.kind === 'dart') {
      e.y += 181 * dt * pace
      e.x = e.x0 + e.dir * (212 - Math.cos(Math.max(0, e.y) * .006) * 212)
    } else if (e.kind === 'carrier') {
      e.x = e.x0 + Math.sin(e.age * 1.17) * 126 * e.dir
      e.y += (e.age < 2 || e.age > 8 ? 118 : 13) * dt
    } else if (e.kind === 'lancer') {
      if (e.y < 156) e.y += dt * 160
      else {
        // Lock the dive vector once. A warning always shows the actual path.
        e.dive ??= { x:this.player.x - e.x, y:Math.max(150, this.player.y - e.y), t:DIVE_WARNING }
        e.dive.t -= dt
        if (e.dive.t <= 0) {
          const k = 465 * dt / Math.hypot(e.dive.x, e.dive.y)
          e.x += k * e.dive.x
          e.y += k * e.dive.y
        }
      }
    } else {
      const heavy = e.kind === 'manta' || e.kind === 'prism'
      e.y += dt * pace * (heavy ? 82 : 136)
      e.x = e.x0 + Math.sin(e.age * (heavy ? 1.8 : 2.45)) * (heavy ? 62 : 35) * e.dir
    }
    // One small craft per firing slot. A late ship cannot attack point-blank.
    const boss = e.kind === 'boss'
    if (e.cooldown <= 0 && (boss || (e.kind !== 'lancer' && this.salvoDelay <= 0 &&
      e.y > 114 && e.y < this.player.y - 102 && e.x > 0 && e.x < WIDTH))) {
      this.enemyFire(e)
      this.salvoDelay = boss ? .19 : (this.p.hard ? .097 : .13) - this.stage * .004
    }
    if (near(e, this.player, e.radius + 8)) this.hurt()
  }

  private escaped(e: Enemy) {
    // A dive stays on its locked vector, so it cannot turn back into view.
    return e.y > HEIGHT + e.radius ||
      (e.kind === 'lancer' && (e.x < -e.radius || e.x > WIDTH + e.radius))
  }

  // Enemy sprites enter behind the instrument strip. Don't aim at or
  // destroy them until they emerge, including after a pulse.
  private targetable(e: Enemy) {
    return e.hp > 0 && e.y >= (this.boss ? 86 : 68) && !this.escaped(e)
  }

  private nearest(pos: Point, aheadOnly = false) {
    let nearest: Enemy | undefined
    let min = Infinity
    for (const e of this.enemies) {
      if (!this.targetable(e) || (aheadOnly && e.y > pos.y)) continue
      const d = distance2(pos, e)
      if (d < min) { min = d; nearest = e }
    }
    return nearest
  }

  private fire(dt: number) {
    const { x, y } = this.player
    const { gun, wing, rocket } = this.power
    const { p } = this
    this.gunTimer -= dt
    this.wingTimer -= dt
    this.rocketTimer -= dt
    if (this.gunTimer <= 0) {
      const mod = (1 + (gun - 1) * .14) * (1 + (p.gun - 1) * .16) * (1 + .12 * p.frame)
      if (p.cannon === 0) {
        this.shoot('fan', x, y - 19, Math.PI, 806, 5.8 * mod)
        for (const dir of [-1, 1]) {
          for (let i = 1; i <= Math.floor(gun / 2); i++)
            this.shoot('fan', x + dir * 8, y - 9, Math.PI + dir * i * .152, 777, 3.7 * mod)
          if (gun === MAX_RANK) this.shoot('fan', x + dir * 18, y, Math.PI, 806, 2.7 * mod)
        }
        this.gunTimer += .177 - .009 * gun
      } else {
        this.shoot('laser', x, y - 21, Math.PI, 1020, 5.6 * mod)
        if (gun >= 3) for (const dir of [-1, 1]) {
          this.shoot('laser', x + dir * 21, y, Math.PI, 1020, 3.1 * mod)
          if (gun === MAX_RANK) this.shoot('laser', x + dir * 44, y, Math.PI, 1020, 1.65 * mod)
        }
        this.gunTimer += .158 - .012 * gun
      }
      if (this.shotSound <= 0) { this.cue('shot'); this.shotSound = .38 }
    }
    if (this.wingTimer <= 0) {
      const target = this.nearest(this.player, true)
      this.side *= -1
      if (target) for (const dir of [-1, 1]) {
        if (wing === 1 && this.side !== dir) continue
        const wx = x + dir * 41
        const a = Math.atan2(target.x - wx, target.y - y - 7)
        this.shoot('wing', wx, y + 7, a, 710, (3 + wing) * (1 + .2 * (p.wing - 1)))
      }
      this.wingTimer += .48 - .04 * wing
    }
    if (this.rocketTimer <= 0 && this.nearest(this.player)) {
      const damage = (9 + 4 * rocket) * (1 + .22 * (p.rocket - 1))
      if (rocket < 3) this.shoot('rocket', x, y, Math.PI, 380, damage)
      else for (const dir of [-1, 1])
        this.shoot('rocket', x + dir * 18, y, Math.PI + dir * .73, 380, damage)
      this.rocketTimer += 1.8 - .155 * rocket
    }
  }

  get phases() { return this.stage < 3 ? 2 : 3 }

  private damage(e: Enemy, damage: number) {
    if (!this.targetable(e)) return
    e.hp -= damage
    e.flash = .047
    if (this.hitSound <= 0) { this.cue('hit'); this.hitSound = .16 }
    if (e.kind === 'boss' && e.hp > 0 && this.phase < this.phases &&
        e.hp <= e.max * (1 - this.phase / this.phases)) {
      this.phase++
      e.cooldown = 1
      this.drops.push({ kind:'cell', x:e.x, y:e.y, age:0, locked:false })
      this.banner = 1.3
      e.attack = 0
      this.blast(e, 62)
      this.cue('boom')
    }
  }

  private attack(dt: number) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const b = this.shots[i]
      const rocket = b.kind === 'rocket', laser = b.kind === 'laser'
      b.age += dt
      if (rocket && b.age >= .12) {
        const target = this.nearest(b)
        if (target) {
          const f = 470 / Math.max(1, Math.sqrt(distance2(target, b)))
          b.vx += ((target.x - b.x) * f - b.vx) * dt * 16
          b.vy += ((target.y - b.y) * f - b.vy) * dt * 16
        }
        if (this.p.high && Math.floor(b.age * 30) !== Math.floor((b.age - dt) * 30))
          this.effect('smoke', b, '#ffab70', 5, .21)
      }
      b.x += b.vx * dt
      b.y += b.vy * dt
      let gone = b.age > 3 || b.x < -36 || b.x > WIDTH + 36 || b.y < -20 || b.y > HEIGHT + 20
      for (const e of this.enemies) {
        if (!this.targetable(e) || !near(b, e, e.radius + (laser ? 7 : 4))) continue
        if (rocket) {
          const radius = 42 + this.power.rocket * 12
          for (const other of this.enemies)
            if (other === e || near(b, other, radius)) this.damage(other, b.damage)
          this.blast(b, radius * .56)
        } else {
          if (laser) {
            b.pierced ??= new Set()
            if (b.pierced.has(e.id)) continue
            b.pierced.add(e.id)
          }
          this.damage(e, b.damage)
          this.effect('spark', b, '#c8fcff', 4, .14, 114)
        }
        if (!laser) { gone = true; break }
      }
      if (gone) remove(this.shots, i, this.bulletPool)
    }
  }

  private hurt() {
    if (this.invincible > 0) return
    const amount = (this.p.hard ? 15 : 11) + Math.floor(this.stage * .7)
    this.combo = 0
    this.hp = Math.max(0, this.hp - Math.max(0, amount - this.shield))
    this.shield = Math.max(0, this.shield - amount)
    this.regen = 4
    this.invincible = this.p.hard ? .91 : 1.16
    this.damageFlash = .23
    this.effect('shock', this.player, '#ff665e', 50, .28)
    this.cue('hurt')
  }

  private dodge(dt: number) {
    for (let i = this.barrage.length - 1; i >= 0; i--) {
      const b = this.barrage[i]
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.age += dt
      const struck = near(b, this.player, b.kind === 'star' ? 11 : 10)
      if (struck) this.hurt()
      if (struck || b.x < -15 || b.x > WIDTH + 15 || b.y < -15 || b.y > HEIGHT + 15 || b.age > 8)
        remove(this.barrage, i, this.bulletPool)
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i]
      beam.time -= dt
      if (beam.time < BEAM_ACTIVE && Math.abs(beam.x - this.player.x) < 24) this.hurt()
      if (beam.time <= 0) remove(this.beams, i)
    }
  }

  private reward(e: Enemy) {
    this.kills++
    if (this.kills % 5 === 0) this.credits++
    this.combo++
    this.comboTime = 2.25
    this.bestCombo = Math.max(this.combo, this.bestCombo)
    if (this.combo % 15 === 0) {
      this.charge = Math.max(0, this.charge - 1.5)
      this.credits++
      this.effect('ring', this.player, '#ffe969', 76, .38)
      this.cue('power')
    }
    const elite = e.kind === 'carrier'
    this.score += (elite ? 600 : e.kind === 'boss' ? 3000 : 100) * (this.stage + 1) * (this.p.hard ? 2 : 1)
    this.blast(e, e.radius * 1.5)
    if (elite || e.kind === 'boss') {
      for (const dir of [-1,1])
        this.blast({x:e.x + e.radius * dir, y:e.y + 12}, e.radius)
      this.effect('ring', e, '#fff0ad', e.radius * 4, .56)
    }
    this.cue('boom')
    if (e.kind === 'boss') {
      this.credits += (55 + this.stage * 30) * (this.p.hard ? 2 : 1)
      // Freeze combat after the winning blow. Let the chain of blasts
      // play out before the results panel takes over the canvas.
      this.barrage.length = this.beams.length = 0
      this.finale = .78
      return
    }
    // Early drops are close together. Elite repairs are independent.
    if (this.kills === this.nextSupply) {
      const kind = systems[this.supply++ % systems.length]
      this.nextSupply += Math.min(31, 6 + this.supply * 3)
      this.drops.push({ kind, x:e.x, y:e.y, age:0, locked:false })
    }
    if (elite || this.kills % 13 === 0) {
      this.drops.push({ kind:elite ? 'cell' : 'chip', x:e.x, y:e.y, age:0, locked:false })
    }
  }

  destination(key: System) {
    if (this.focus) return this.focus
    return this.power[key] < MAX_RANK ? key : systems.find(k => this.power[k] < MAX_RANK)
  }

  private collect(dt: number) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]
      d.age += dt
      if (near(d, this.player, this.p.hard ? 138 : 198) || (!this.p.hard && d.age > 2.4)) d.locked = true
      if (d.locked) {
        const k = 465 / Math.max(10, Math.sqrt(distance2(d, this.player)))
        d.x += (this.player.x - d.x) * k * dt
        d.y += (this.player.y - d.y) * k * dt
      } else {
        d.y += 134 * dt
        d.x += Math.cos(d.age * 4.4) * dt * 25
      }
      if (near(d, this.player, 28)) {
        const key = d.kind
        if (key === 'cell') {
          this.hp = Math.min(this.maxHp, this.hp + 6)
          this.shield = Math.min(this.maxShield, this.shield + 7)
          this.toast = '修复 · 装甲与护盾'
        } else {
          const system = key === 'chip' ? undefined : this.destination(key)
          if (!system) {
            this.credits += 3
            this.toast = '晶片 +3'
          } else {
            this.power[system]++
            const max = this.power[system] === MAX_RANK
            if (max) this.focus = undefined
            this.toast = icons[system] + (max ? ' ✦ 满级' : ' ↑ Lv.' + this.power[system])
            this.cue('power')
            this.effect('ring', this.player, '#ffec74', 120, .51)
          }
        }
        this.toastTime = 1.2
        this.effect('ring', this.player, '#dcff75', 65, .3)
        this.cue('loot')
        remove(this.drops, i)
      } else if (d.y > HEIGHT + 35) remove(this.drops, i)
    }
  }

  step(dt: number, input: Input) {
    if (this.status !== 'playing') return
    this.time += dt
    this.shotSound -= dt
    this.hitSound -= dt
    this.banner -= dt
    this.toastTime -= dt
    this.invincible -= dt
    this.damageFlash -= dt
    this.regen -= dt
    this.salvoDelay -= dt
    this.comboTime -= dt
    this.burst -= dt
    if (this.comboTime <= 0) this.combo = 0
    this.charge = Math.max(0, this.charge - dt)
    if (this.regen <= 0) this.shield = Math.min(this.maxShield, this.shield + (this.p.hard ? .95 : 1.15) * dt)
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]
      e.x += e.vx * dt
      e.y += e.vy * dt
      e.life -= dt
      if (e.life <= 0) remove(this.fx, i, this.fxPool)
    }
    if (this.finale > 0 && this.boss) {
      const beat = Math.ceil(this.finale * 6)
      this.finale -= dt
      if (this.finale <= 0) {
        this.status = 'victory'
        this.cue('win')
      } else if (beat !== Math.ceil(this.finale * 6)) {
        const { x, y } = this.boss
        this.blast({ x:x + Math.sin(beat*2)*53, y:y + Math.cos(beat*2)*36 }, 56)
        this.cue('boom')
      }
      return
    }
    this.move(dt, input)
    this.formation(dt)
    for (const e of this.enemies) if (e.hp > 0) this.travel(e, dt)
    this.dodge(dt)
    if (this.hp <= 0) {
      this.status = 'lost'
      this.blast(this.player, 58)
      this.cue('lose')
      return
    }
    this.fire(dt)
    this.attack(dt)
    this.collect(dt)
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]
      if (e.hp <= 0) this.reward(e)
      if (e.hp <= 0 || this.escaped(e)) remove(this.enemies, i)
    }
  }
}
