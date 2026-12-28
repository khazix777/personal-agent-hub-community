import { routes, type Profile } from './hangar.ts'

export const WIDTH = 480, HEIGHT = 760
// Reserve the instrument strip, boss meter and enough space for the pilot sprite.
export const limits = { left:25, right:WIDTH-25, top:120, bottom:HEIGHT-42 }
export const PULSE_COOLDOWN = 10
const TAU = 2 * Math.PI
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

type Point = { x: number, y: number }
export type Input = { dx: number, dy: number, target?: Point }
export type Cue = 'shot' | 'hit' | 'loot' | 'hurt' | 'boom' | 'power' | 'win' | 'lose'
export type Hostile = 'scout' | 'manta' | 'dart' | 'carrier' | 'boss'
export type Shot = 'fan' | 'laser' | 'wing' | 'rocket' | 'red' | 'star'
export type Pickup = 'gun' | 'wing' | 'rocket' | 'cell' | 'chip'
export interface Enemy extends Point {
  id: number, kind: Hostile, hp: number, max: number, radius: number,
  age: number, x0: number, dir: number, cooldown: number, attack: number, flash: number,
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
const icons = { gun: '主炮', wing: '僚机', rocket: '导弹', cell: '修复', chip: '晶片' }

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
    this.length = routes[stage].waveTime * 3
    this.hp = this.maxHp = (p.hard ? 70 : 120) + (p.hull - 1) * 20 - p.frame * 20
    this.shield = this.maxShield = p.hard ? 28 : 55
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

  pulse() {
    if (this.status !== 'playing' || this.charge > 0) return false
    this.charge = PULSE_COOLDOWN
    this.invincible = 1.75
    this.shield = Math.min(this.maxShield, this.shield + 18)
    this.cue('power')
    this.effect('ring', this.player, '#83ffff', 820, .67)
    for (const enemy of this.enemies) this.damage(enemy, 85)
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
    const hp = { scout: 9, manta: 26, dart: 14, carrier: 125, boss: [3500, 4350, 5400][this.stage] }
    const radius = { scout: 14, manta: 21, dart: 15, carrier: 34, boss: 61 }
    const max = Math.round(hp[kind] * (this.p.hard ? 1.36 : 1) * (kind === 'boss' ? 1 : 1 + .25 * this.stage))
    const enemy = {
      id: ++this.uid, kind, x, y, x0: x, dir, age: 0, hp: max, max, radius: radius[kind],
      cooldown: kind === 'boss' ? 1.6 : .95 + this.random() * .75, attack: 0, flash: 0,
    }
    this.enemies.push(enemy)
    return enemy
  }

  private formation(dt: number) {
    const wave = Math.min(4, 1 + Math.floor(this.time / (this.length / 3)))
    if (wave !== this.wave) {
      this.banner = 1.8
      this.wave = wave
      this.sequence = 0
      this.nextWave = 0
    }
    if (wave === 4 && !this.phase) {
      this.boss = this.spawn('boss', WIDTH / 2, -85, 1)
      this.phase = 1
      this.banner = 2.3
    }
    this.nextWave -= dt
    if (this.nextWave > 0) return
    const n = this.sequence++
    const dir = this.random() < .5 ? -1 : 1
    if (this.boss) {
      this.nextWave = 5 - this.stage * .7
      if (this.phase === 2 && this.stage > 0) {
        this.spawn('dart', 22, -10, 1)
        this.spawn('dart', WIDTH - 22, -10, -1)
      }
      return
    }
    this.nextWave = (2.25 - this.stage * .32 - wave * .19) * (this.p.hard ? .76 : 1)
    const pattern = (n + this.stage + wave - 1) % 4
    if (n === 3 && (wave >= 2 || this.stage === 2)) {
      this.spawn('carrier', 240, -45, dir)
      if (!this.stage) return
    }
    if (pattern === 1) {
      for (let i = 0; i < 4 + this.stage; i++) {
        this.spawn('dart', dir > 0 ? 18 : WIDTH - 18, -30 - i * 52, dir)
        if (this.stage === 1 || wave === 3) this.spawn('dart', dir < 0 ? 18 : WIDTH - 18, -65 - i * 52, -dir)
      }
    } else if (pattern === 2) {
      for (let i = 0; i < 3; i++) this.spawn('manta', 104 + i * 136, -40 - i * 54, dir)
    } else {
      for (let i = -2; i <= 2; i++) {
        const height = pattern ? 2 - Math.abs(i) : Math.abs(i)
        this.spawn(i === 0 && wave > 1 ? 'manta' : 'scout', 240 + i * 78, -24 - height * 48, dir)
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
    const speed = (127 + this.stage * 24 + (boss ? 17 : 0)) * (this.p.hard ? 1.3 : 1)
    const angry = boss && this.phase === 2
    const count = e.attack++
    const fan = (target: number, n: number, spread: number, origin = e.x) => {
      for (let i = 0; i < n; i++) {
        this.shoot('red', origin, e.y + 12, target + spread * (i - (n - 1) / 2), speed, 1)
      }
    }
    const ring = (n: number, angle: number) => {
      for (let i = 0; i < n; i++) this.shoot('star', e.x, e.y, angle + TAU * i / n, speed * .72, 1)
    }
    e.cooldown = (boss ? (angry ? .74 : 1.14) : carrier ? 1.6 : 2.5) * (this.p.hard ? .77 : 1)
    if (!boss) {
      if (carrier) ring(15, count * .3)
      else fan(aim, e.kind === 'manta' ? 3 : 1, .36)
    } else if (this.stage === 0) {
      fan(aim + Math.sin(count * 1.73) * .32, angry ? 11 : 7, .21)
      if (angry && count % 3 === 0) ring(18, count)
    } else if (this.stage === 1) {
      if (count % 3 === 0) {
        const x = this.player.x
        this.beams.push({ x, time: 1.5 })
        if (angry) this.beams.push({ x: x > 240 ? x - 120 : x + 120, time: 1.5 })
      } else {
        for (const dir of [-1, 1]) fan(aim - dir * .34, angry ? 7 : 4, .14, e.x + dir * 55)
      }
    } else {
      e.cooldown *= .59
      ring(angry ? 25 : 16, .19 * count)
      if (count % 3 === 0) fan(aim, angry ? 7 : 3, .27)
      if (angry && count % 6 === 0) this.beams.push({ x: this.player.x, time: 1.5 })
    }
  }

  private travel(e: Enemy, dt: number) {
    e.age += dt
    e.cooldown -= dt
    e.flash = Math.max(0, e.flash - dt)
    const pace = 1 + .08 * this.stage
    if (e.kind === 'boss') {
      const t = Math.max(0, e.age - 1.4)
      e.x = WIDTH / 2 + Math.sin(t * (1 + this.stage * .21)) * (54 + this.stage * 31)
      e.y = t ? 153 + Math.sin(t * 1.8) * 18 : Math.min(153, e.y + 170 * dt)
    } else if (e.kind === 'dart') {
      e.y += 181 * dt * pace
      e.x = e.x0 + e.dir * (214 - Math.cos(Math.max(0, e.y) * .006) * 214)
    } else if (e.kind === 'carrier') {
      e.x = e.x0 + Math.sin(e.age * 1.17) * 126 * e.dir
      e.y += (e.age < 2 || e.age > 8 ? 118 : 13) * dt
    } else {
      const heavy = e.kind === 'manta'
      e.y += dt * pace * (heavy ? 82 : 136)
      e.x = e.x0 + Math.sin(e.age * (heavy ? 1.8 : 2.45)) * (heavy ? 62 : 35) * e.dir
    }
    if (e.cooldown <= 0 && (e.kind === 'boss' || (e.y > 30 && e.y < this.player.y - 45))) this.enemyFire(e)
    if (near(e, this.player, e.radius + 8)) this.hurt()
  }

  private nearest(pos: Point, aheadOnly = false) {
    let nearest: Enemy | undefined
    let min = Infinity
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.y < 0 || (aheadOnly && e.y > pos.y)) continue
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
      const mod = (1 + (gun - 1) * .11) * (1 + (p.gun - 1) * .16) * (1 + .12 * p.frame)
      if (p.cannon === 0) {
        for (const dir of [-1, 1]) {
          this.shoot('fan', x + dir * 7, y - 19, Math.PI, 806, 5.5 * mod)
          for (let i = 1; i <= 1 + Math.floor(gun / 2); i++) {
            this.shoot('fan', x + dir * 12, y - 9, Math.PI + dir * i * .16, 777, 4 * mod)
          }
        }
        this.gunTimer += .147
      } else {
        this.shoot('laser', x, y - 21, Math.PI, 1020, 8.1 * mod)
        if (gun >= 3) {
          for (const dir of [-1, 1]) this.shoot('laser', x + dir * 21, y, Math.PI, 1020, 3 * mod)
        }
        this.gunTimer += .088
      }
      if (this.shotSound <= 0) { this.cue('shot'); this.shotSound = .38 }
    }
    if (this.wingTimer <= 0) {
      const target = this.nearest(this.player, true)
      for (const dir of [-1, 1]) {
        const wx = x + dir * 41
        const a = target ? Math.atan2(target.x - wx, target.y - y - 7) : Math.PI
        this.shoot('wing', wx, y + 7, a, 630, (3 + wing) * (1 + .3 * (p.wing - 1)))
      }
      this.wingTimer += .36 - .034 * wing
    }
    if (this.rocketTimer <= 0 && this.nearest(this.player)) {
      for (const dir of [-1, 1])
        this.shoot('rocket', x + dir * 18, y, Math.PI + dir * .73, 380, (11 + 4 * rocket) * (1 + .35 * (p.rocket - 1)))
      this.rocketTimer += 1.59 - .146 * rocket
    }
  }

  private damage(e: Enemy, damage: number) {
    if (e.hp <= 0 || e.y < 0) return
    e.hp -= damage
    e.flash = .047
    if (this.hitSound <= 0) { this.cue('hit'); this.hitSound = .16 }
    if (e.kind === 'boss' && this.phase === 1 && e.hp <= e.max / 2) {
      this.phase = 2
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
        if (e.hp <= 0 || e.y < 0 || !near(b, e, e.radius + (laser ? 7 : 4))) continue
        if (rocket) {
          const radius = 49 + this.power.rocket * 8
          for (const other of this.enemies)
            if (other === e || near(b, other, radius)) this.damage(other, b.damage)
          this.blast(b, 34)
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
    const amount = (this.p.hard ? 18 : 11) + 2 * this.stage
    this.hp = Math.max(0, this.hp - Math.max(0, amount - this.shield))
    this.shield = Math.max(0, this.shield - amount)
    this.regen = 2.75
    this.invincible = this.p.hard ? .85 : 1.23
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
      if (beam.time < .47 && Math.abs(beam.x - this.player.x) < 24) this.hurt()
      if (beam.time <= 0) remove(this.beams, i)
    }
  }

  private reward(e: Enemy) {
    this.kills++
    const elite = e.kind === 'carrier'
    this.score += (elite ? 600 : e.kind === 'boss' ? 3000 : 100) * (this.stage + 1) * (this.p.hard ? 2 : 1)
    this.blast(e, e.radius * 1.5)
    this.cue('boom')
    if (e.kind === 'boss') {
      this.credits += (55 + this.stage * 30) * (this.p.hard ? 2 : 1)
      this.status = 'victory'
      this.cue('win')
      return
    }
    if (elite || this.kills % 4 === 0) {
      const choices = ['gun', 'chip', 'wing', 'cell', 'rocket', 'chip'] as const
      const kind = elite ? 'cell' : choices[(this.kills / 4 - 1) % choices.length]
      this.drops.push({ kind, x: e.x, y: e.y, age: 0, locked: false })
    }
    if (this.kills % 3 === 0) this.credits++
  }

  private collect(dt: number) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]
      d.age += dt
      if (near(d, this.player, this.p.hard ? 96 : 198) || (!this.p.hard && d.age > 3)) d.locked = true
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
          this.hp = Math.min(this.maxHp, this.hp + 12)
          this.shield = Math.min(this.maxShield, this.shield + 15)
          this.toast = '修复 · 装甲与护盾'
        } else if (key === 'chip' || this.power[key] === 4) {
          this.credits += 5
          this.toast = '晶片 +5'
        } else {
          this.power[key]++
          this.toast = icons[key] + ' ↑ Lv.' + this.power[key]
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
    this.charge = Math.max(0, this.charge - dt)
    if (this.regen <= 0) this.shield = Math.min(this.maxShield, this.shield + (this.p.hard ? 2 : 4) * dt)
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]
      e.x += e.vx * dt
      e.y += e.vy * dt
      e.life -= dt
      if (e.life <= 0) remove(this.fx, i, this.fxPool)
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
      if (e.hp <= 0 || e.y > HEIGHT + e.radius) remove(this.enemies, i)
    }
  }
}
