import { drainLimit, drainRate, packChance, packHeal, powers, regions, type Profile } from './camp.ts'
import { bossAttack, terrain, terrainDelay, threatens, type Hazard } from './encounters.ts'

export const width = 800, height = 700
export const comboGoal = 60
const population = 360
const natives = ['drone', 'skate', 'scarab', 'wisp'] as const
const manual = 3
// Scores are indexed by power. Only the three randomly drawn cards compete.
const preference = [
  [6, 6, 6, 7, 8, 8, 4, 3],
  [3, 7, 9, 10, 6, 8, 4, 2],
  [10, 6, 4, 3, 9, 8, 5, 2],
]
export type Point = { x: number, y: number }
export type Cue = 'shot' | 'hit' | 'loot' | 'hurt' | 'boom' | 'power'
export type Enemy = Point & {
  kind: 'bug' | 'bat' | 'shooter' | 'tank' | 'elite' | 'boss' | typeof natives[number]
  r: number, speed: number, hp: number, max: number, hit: number, ice: number
  blink?: Point
  phase: number, delay: number, rush: number, dx: number, dy: number
}
type Shot = Point & {
  kind: 'bolt' | 'ice' | 'orb', dx: number, dy: number, damage: number
  hit: Enemy[], target?: Enemy
}
type Drop = Point & { kind: 'xp' | 'coin' | 'chest' | 'heart', value: number, moving: boolean }
type Fx = Point & { kind: 'spark' | 'ring' | 'arc' | 'burst' | 'surge' | 'tempest' | 'heal' | 'siphon', x2: number, y2: number, ttl: number }
const sq = (v: number) => v * v
const dist2 = (a: Point, b: Point) => sq(a.x - b.x) + sq(a.y - b.y)
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))
const tau = Math.PI * 2
const middle = { x: width / 2, y: height / 2 }
const outside = (e: Point, r: number) => e.x < -r || e.x > width + r || e.y < -r || e.y > height + r

// Swap removal keeps dense arrays in the simulation's hot loops.
function remove<T>(list: T[], i: number) {
  const tail = list.pop()!
  if (i < list.length) list[i] = tail
}

export class Wilds {
  region: number
  seed: number
  elapsed = 0
  wave = 0
  hero = { ...middle }
  facing = 1
  hp: number
  max: number
  invulnerable = 0
  cooldown = 0
  xp = 0
  level = 1
  ranks = Array<number>(powers.length).fill(0)
  cards: number[] = []
  kills = 0
  strategy: number
  history: string[] = []
  combo = 0
  bestCombo = 0
  bursts = 0
  spawned = 0
  coins = 0
  result: 'won' | 'lost' | null = null
  enemies: Enemy[] = []
  shots: Shot[] = []
  drops: Drop[] = []
  fx: Fx[] = []
  warnings: Hazard[] = []
  strikes: Hazard[] = []
  bossPhase = 1
  bossMove = ''
  packs = 0
  drained = 0
  private drainSpent = 0
  private drainFlash = 0
  private drainShown = 0
  private bossTurn = 0
  private terrainTurn = 0
  boss?: Enemy
  message = ''
  messageTime = 0
  private cue: (sound: Cue) => void
  private mode: number
  private forge: number[]
  private spawnIn = .1
  private raidIn = 16
  private comboTime = 0
  private pendingBursts = 0
  private magnet = 0
  private pickDelay = 0
  private hazardIn = 6
  private steerIn = 0
  private steer = { x: 0, y: 0 }
  private timers = [0, 0, 0, 0]
  private spreadTick = 0
  private crowd = Array<Enemy | undefined>(40 * 35)
  private cells = Array.from({ length: 13 * 11 }, () => [] as Enemy[])

  constructor(profile: Profile, region: number, seed: number, cue: (sound: Cue) => void = () => {}) {
    this.region = region
    this.seed = seed >>> 0
    this.cue = cue
    this.mode = profile.mode
    this.strategy = profile.strategy ?? 0
    this.forge = profile.forge.slice()
    this.ranks[profile.starter] = 1
    this.hp = this.max = [175, 115, 85][this.mode] + this.forge[4] * 15
  }

  private rand() {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  get nextXP() { return 7 + this.level * 6 + Math.floor(this.level ** 2 * .28) }
  get maxed() { return this.ranks.every(n => n === 5) }
  get countdown() { return Math.max(0, Math.ceil(regions[this.region].seconds - this.elapsed)) }
  get charged() { return this.bossPhase > 1 }

  private flash(text: string) {
    this.message = text
    this.messageTime = 1.9
  }

  private effect(kind: Fx['kind'], at: Point, end: Point = at) {
    // A large chain can create dozens of deaths in one tick. Reserve visible
    // slots for area effects and the surge that triggered the chain.
    if ((kind === 'surge' || kind === 'tempest' || kind === 'heal') && this.fx.length === 120) this.fx.pop()
    if (this.fx.length < (kind === 'spark' ? 92 : 120)) {
      const ttl = kind === 'heal' ? .7 : kind === 'siphon' ? .45 : kind === 'tempest' ? .6 : .25
      this.fx.push({ kind, x: at.x, y: at.y, x2: end.x, y2: end.y, ttl })
    }
  }

  private hurt(amount: number) {
    if (this.invulnerable > 0 || this.result) return
    this.hp = Math.max(0, this.hp - amount)
    this.invulnerable = this.mode === 2 ? .6 : .85
    this.cue('hurt')
    if (!this.hp) this.result = 'lost'
  }

  private damage(e: Enemy, amount: number) {
    if (amount <= 0 || e.hp <= 0 || this.result) return
    // Only damage actually taken counts. Blocked hits, overkill, and surplus
    // healing at full health never accumulate credit. A four-second reserve
    // bounds mass kills without penalising slower, heavier weapons.
    const dealt = Math.min(e.hp, amount)
    const rank = this.ranks[6]
    if (rank && this.hp < this.max) {
      const recover = Math.min(this.max - this.hp, drainLimit(rank) * 4 - this.drainSpent,
        dealt * drainRate(rank) * (e.kind === 'boss' ? .25 : 1))
      if (recover > 0) {
        this.hp += recover
        this.drained += recover
        this.drainSpent += recover
        this.drainShown += recover
      }
    }
    e.hp -= dealt
    e.hit = .1
    if (e.hp > 0) return
    this.kills++
    this.combo++
    this.comboTime = 2
    this.bestCombo = Math.max(this.combo, this.bestCombo)
    if (this.combo % comboGoal === 0) this.pendingBursts++
    this.effect('spark', e)
    this.cue('hit')
    if (e.kind === 'boss') {
      this.result = 'won'
      this.coins += (35 + this.region * 20) * (this.mode + 1)
      return
    }
    const elite = e.kind === 'elite'
    this.drop(e, 'xp', elite ? 9 : 2)
    if (elite || this.kills === 5 || this.kills === 18 || this.kills === 42) this.drop(e, 'chest', 1)
    if (this.kills % 20 === 0) this.drop(e, 'coin', this.mode + 1)
    if (e.kind === 'scarab') {
      const aim = Math.atan2(this.hero.y - e.y, this.hero.x - e.x)
      this.fan(e, aim, 2, .68, 115)
    }
    if (this.rand() < packChance[this.mode]) {
      this.packs++
      this.drop(e, 'heart', packHeal)
    }
  }

  private drop(e: Enemy, kind: Drop['kind'], value: number) {
    // Combine like drops when the arena is crowded, preserving their value.
    if (this.drops.length >= 170 && kind !== 'chest') {
      const pile = this.drops.find(d => d.kind === kind)
      if (pile) { pile.value += value; return }
    }
    this.drops.push({
      x: clamp(e.x + this.rand() * 34 - 17, 22, width - 22),
      y: clamp(e.y + this.rand() * 34 - 17, 22, height - 22),
      kind, value, moving: false,
    })
  }

  private surge() {
    // Resolve outside damage(): a mass kill can cross another threshold.
    this.pendingBursts--
    this.bursts++
    this.magnet = .8
    this.effect('surge', this.hero, { x: 258, y: 0 })
    this.cue('boom')
    for (const e of this.enemies) {
      if (dist2(this.hero, e) < sq(258 + e.r)) this.damage(e, 165)
    }
  }

  private gather(dt: number) {
    const pull = [165, 120, 100][this.mode] + this.ranks[7] * 40
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const item = this.drops[i]
      const d2 = dist2(item, this.hero)
      if (!item.moving && this.magnet <= 0 && d2 > sq(item.kind === 'chest' ? 280 : pull)) continue
      const distance = Math.sqrt(d2)
      item.moving = true
      if (distance > 18) {
        item.x += (this.hero.x - item.x) / distance * (this.magnet > 0 ? 800 : 445) * dt
        item.y += (this.hero.y - item.y) / distance * (this.magnet > 0 ? 800 : 445) * dt
        continue
      }
      remove(this.drops, i)
      this.cue('loot')
      if (item.kind === 'xp') this.xp += item.value
      if (item.kind === 'coin') this.coins += item.value
      if (item.kind === 'heart') {
        const heal = Math.min(this.max - this.hp, item.value)
        this.hp += heal
        this.effect('heal', this.hero, { x: heal, y: 0 })
      }
      if (item.kind === 'chest') this.chest()
    }
    this.upgrades()
  }

  private remember(text: string) {
    this.history.unshift(text)
    if (this.history.length > 3) this.history.pop()
    this.cue('power')
  }

  private chest() {
    // A pending manual card reserves its last rank. Never invalidate a choice
    // under the pointer. Prefer collecting a weapon that is not yet equipped.
    const available = [0, 1, 2, 3].filter(i => this.ranks[i] + Number(this.cards.includes(i)) < 5)
    const unseen = available.filter(i => !this.ranks[i])
    const pool = unseen.length ? unseen : available
    if (pool.length) {
      const i = pool[Math.floor(this.rand() * pool.length)]
      this.ranks[i]++
      this.remember('宝箱 · ' + powers[i][0] + ' Lv.' + this.ranks[i])
    } else {
      this.coins += 5
      this.remember('宝箱 · 金币 +5')
    }
  }

  setStrategy(n: number) {
    if (this.result || !Number.isInteger(n) || n < 0 || n > manual || n === this.strategy) return
    this.strategy = n
    this.upgrades()
  }

  private upgrades() {
    // Manual mode keeps a single offer stable and banks all subsequent XP.
    // Switching back to auto resolves that same offer before spending the bank.
    while (this.cards.length || this.xp >= this.nextXP) {
      if (!this.cards.length) {
        if (this.maxed) { this.xp = this.nextXP; return }
        if (this.strategy === manual && this.pickDelay > 0) return
        this.xp -= this.nextXP
        this.level++
        const pool = this.ranks.map((_, n) => n).filter(n => this.ranks[n] < 5)
        while (this.cards.length < 3 && pool.length) {
          this.cards.push(pool.splice(Math.floor(this.rand() * pool.length), 1)[0])
        }
      }
      if (this.strategy === manual) return
      const score = (i: number) => {
        if (i === 6 && this.hp < this.max * .4) return 20
        const spread = this.strategy === 0 ? 5 - this.ranks[i] : 0
        return preference[this.strategy][i] + spread + (i < 4 && !this.ranks[i] ? 5 : 0)
      }
      this.pick(this.cards.reduce((a, b) => score(a) >= score(b) ? a : b))
    }
  }

  pick(card: number) {
    if (this.result || !this.cards.includes(card) || this.ranks[card] >= 5) return
    this.cards = []
    this.pickDelay = .4
    this.ranks[card]++
    const rank = this.ranks[card]
    this.remember('升级 · ' + powers[card][0] + (card === 6 ? ' ' + (rank + 4) + '%' : ' Lv.' + rank))
  }

  private summon(kind: Enemy['kind'], angle = this.rand() * tau) {
    if (this.enemies.length >= population && kind !== 'boss') return
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const edge = Math.min(width / 2 / Math.abs(dx), height / 2 / Math.abs(dy))
    const [r, hp, speed] = {
      bug: [14, 24, 67], bat: [12, 14, 121], tank: [20, 72, 43], shooter: [15, 35, 64],
      drone: [17, 38, 92], skate: [16, 30, 93], scarab: [18, 58, 69], wisp: [16, 42, 85],
      elite: [25, 260, 78], boss: [44, 25000 + 5600 * this.region, 66],
    }[kind]
    const progress = Math.min(1, this.elapsed / regions[this.region].seconds)
    const strength = (1 + progress * (kind === 'elite' ? 5 : 1.25)) * (1 + this.region * .12)
    const max = hp * (kind === 'boss' ? [1, 1.15, 1.4][this.mode] : strength * [.86, 1.13, 2.25][this.mode])
    const enemy: Enemy = {
      kind, x: middle.x + dx * (edge + (kind === 'boss' ? -r : r)), y: middle.y + dy * (edge + (kind === 'boss' ? -r : r)), r,
      hp: max, max, speed: speed * (.9 + this.region * .055 + [0, .09, .37][this.mode]),
      hit: 0, ice: 0, phase: angle, delay: 1.6, rush: 0, dx: 0, dy: 0,
    }
    this.enemies.push(enemy)
    this.spawned++
    if (kind === 'boss') {
      this.boss = enemy
      enemy.delay = .65
    }
  }

  private waves(dt: number) {
    const wave = Math.min(4, 1 + Math.floor(this.elapsed * 3 / regions[this.region].seconds))
    if (wave !== this.wave) {
      this.wave = wave
      if (wave === 4) this.summon('boss')
      else {
        const flank = this.rand() * tau
        for (let side = 0; side < 2; side++) {
          for (let n = -2 - wave * 2; n <= 2 + wave * 2; n++) {
            this.summon(n === 0 ? 'tank' : 'bug', flank + side * Math.PI + n * .1)
          }
        }
        this.raidIn = 16
      }
      this.flash(wave === 4 ? regions[this.region].boss + ' 来袭' : '第 ' + wave + ' 波  /  3')
    }
    this.raidIn -= dt
    if (wave < 4 && this.raidIn <= 0) {
      // Elite-led pincer attacks break up the continuous perimeter flow.
      this.raidIn = 29
      const angle = this.rand() * tau
      this.summon('elite', angle)
      if (wave === 3) this.summon('elite', angle + Math.PI)
      for (let i = 0; i < 12 * wave; i++) {
        this.summon('bat', angle + (i % 2) * Math.PI + (this.rand() - .5) * 1.6)
      }
      this.flash('精英突袭')
    }
    this.spawnIn -= dt
    if (this.spawnIn <= 0) {
      const phase = Math.min(1, this.elapsed * 3 / regions[this.region].seconds - (wave - 1))
      const pressure = 1 + this.region * .13 + this.mode * .1
      const rate = [0, 4.5 + 6 * phase, 11 + 6 * phase, 18 + 9 * phase, 10][wave] * pressure
      this.spawnIn += 1 / rate
      if (this.enemies.length < population) {
        const roll = this.rand()
        // Each new biome replaces part of the surrounding swarm, without
        // starving melee kills or letting ranged enemies monopolise the cap.
        const native = natives[this.region - 4]
        const fraction = [.038, .085, .06, .038][this.region - 4]
        let kind: Enemy['kind'] = roll < .035 && wave + this.region >= 3 ? 'shooter'
          : roll < .16 && wave >= 2 ? 'tank' : roll < .36 ? 'bat' : 'bug'
        if (native && roll >= .36 && roll < .36 + fraction) kind = native
        // Echo one more conquered biome in each successive wave of the finale.
        if (this.region === 7 && roll >= .4 && roll < .4 + .02 * Math.min(3, wave)) {
          kind = natives[Math.min(2, Math.floor((roll - .4) / .02))]
        }
        this.summon(kind)
      }
    }
    this.hazardIn -= dt
    if (this.region && this.hazardIn <= 0) {
      this.hazardIn = terrainDelay[this.region]
      this.warnings.push(...terrain(this.region, this.terrainTurn++, this.hero))
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      if ((this.strikes[i].wait -= dt) <= 0) remove(this.strikes, i)
    }
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i]
      w.wait -= dt
      if (w.wait <= 0) {
        if (threatens(w, this.hero)) this.hurt(this.boss ? 18 + 2 * this.bossPhase : 14)
        remove(this.warnings, i)
        w.wait = w.duration = .25
        this.strikes.push(w)
      }
    }
  }

  // Re-evaluate a short step in sixteen directions. Manual input takes priority.
  private avoid(dt: number) {
    this.steerIn -= dt
    if (this.steerIn > 0) return this.steer
    this.steerIn = .18
    let best = -Infinity
    for (let i = 0; i < 16; i++) {
      const dx = Math.cos(i * tau / 16), dy = Math.sin(i * tau / 16)
      const next = { x: this.hero.x + dx * 73, y: this.hero.y + dy * 73 }
      let score = -dist2(next, middle) / 20000 + (this.steer.x * dx + this.steer.y * dy) * 3
      if (outside(next, -35)) score -= 125
      for (const e of this.enemies) score -= 32000 / (sq(Math.max(0, Math.sqrt(dist2(next, e)) - e.r)) + 250)
      for (const w of this.warnings) if (threatens(w, next, 20)) score -= w.wait < .5 ? 95 : 42
      for (const s of this.shots) if (s.kind === 'orb') {
        score -= 20000 / (sq(next.x - s.x - s.dx * .35) + sq(next.y - s.y - s.dy * .35) + 240)
      }
      for (const d of this.drops) if (!d.moving) {
        score += (d.kind === 'chest' || d.kind === 'heart' ? 300000 : 40000) / (dist2(next, d) + 3000)
      }
      if (score > best) {
        best = score
        this.steer = { x: dx, y: dy }
      }
    }
    return this.steer
  }

  private fan(e: Enemy, angle: number, count: number, spread: number, speed: number) {
    for (let i = 0; i < count && this.shots.length < 230; i++) {
      const a = angle + (i - (count - 1) / 2) * spread
      this.shots.push({ kind: 'orb', x: e.x, y: e.y, dx: Math.cos(a) * speed, dy: Math.sin(a) * speed, damage: e.kind === 'boss' ? 11 + this.bossPhase * 2 : 11, hit: [] })
    }
  }

  // One sample per 20px cell bounds the work to nine comparisons per enemy
  // even when a whole swarm converges on a stationary player.
  private spread(e: Enemy) {
    const col = Math.floor(e.x / 20), row = Math.floor(e.y / 20)
    for (let y = Math.max(0, row - 1); y <= Math.min(34, row + 1); y++) {
      for (let x = Math.max(0, col - 1); x <= Math.min(39, col + 1); x++) {
        const other = this.crowd[y * 40 + x]
        if (!other) continue
        const dx = e.x - other.x, dy = e.y - other.y
        const d2 = dx * dx + dy * dy
        if (d2 >= 24 * 24) continue
        const d = Math.sqrt(d2)
        const push = Math.min(6, (24 - d) * .45)
        e.x += d ? dx * push / d : Math.cos(e.phase) * push
        e.y += d ? dy * push / d : Math.sin(e.phase) * push
      }
    }
    e.x = clamp(e.x, 1, width - 1)
    e.y = clamp(e.y, 1, height - 1)
    this.crowd[Math.floor(e.y / 20) * 40 + Math.floor(e.x / 20)] = e
  }

  private chase(dt: number) {
    const crowded = this.enemies.length > 110 && ++this.spreadTick % 4 === 0
    if (crowded) this.crowd.fill(undefined)
    for (const cell of this.cells) cell.length = 0
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]
      if (e.hp <= 0) { remove(this.enemies, i); continue }
      const x = this.hero.x - e.x, y = this.hero.y - e.y
      const distance = Math.sqrt(x * x + y * y) || 1
      const boss = e.kind === 'boss'
      e.hit -= dt
      e.ice -= dt
      e.delay -= dt
      e.rush -= dt
      if (boss) {
        const phase = e.hp <= e.max * .3 ? 3 : e.hp <= e.max * .65 ? 2 : 1
        if (phase > this.bossPhase) {
          this.bossPhase = phase
          e.delay = 0
          e.rush = 0
          this.cue('boom')
        }
        if (e.delay <= 0) {
          const move = bossAttack(this.region, phase, this.bossTurn++, e, this.hero)
          this.bossMove = move.name
          this.warnings.push(...move.warnings)
          for (const volley of move.volleys) this.fan(e, ...volley)
          if (move.minion) this.summon(move.minion)
          if (move.rush) {
            e.rush = .98
            e.dx = x / distance
            e.dy = y / distance
          }
          e.delay = (3.05 - phase * .39) / (1 + .06 * this.mode)
        }
      } else if (e.delay <= 0) {
        if (e.kind === 'shooter' || e.kind === 'elite' || e.kind === 'drone') {
          this.fan(e, Math.atan2(y, x), e.kind === 'elite' ? 5 : e.kind === 'drone' ? 2 : 1, .32, 145)
          e.delay = e.kind === 'drone' ? 3.5 : 2.6
        } else if (e.kind === 'skate' && distance < 300) {
          e.rush = 1.05
          e.dx = x / distance
          e.dy = y / distance
          e.delay = 3.6
        } else if (e.kind === 'wisp') {
          // Mark the destination before materialising on the opposite side.
          if (e.blink) {
            e.x = e.blink.x
            e.y = e.blink.y
            e.blink = undefined
            e.delay = 4.2
          } else {
            e.blink = {
              x: clamp(this.hero.x + x / distance * 130, 30, width - 30),
              y: clamp(this.hero.y + y / distance * 130, 30, height - 30),
            }
            e.delay = 1.1
            this.warnings.push({ ...e.blink, wait: 1.1, duration: 1.1, r: 46 })
          }
        }
      }
      const speed = e.blink ? 0 : (e.ice > 0 ? .58 : 1) * e.speed
      if (e.rush > 0) {
        if (e.rush <= .45) {
          e.x = clamp(e.x + e.dx * dt * 405, e.r, width - e.r)
          e.y = clamp(e.y + e.dy * dt * 405, e.r, height - e.r)
        }
      } else {
        const patrol = e.kind === 'drone' && distance < 195 && !outside(e, -15)
        const pace = e.kind === 'shooter' && distance < 235 && !outside(e, -20) ? 0 : speed * dt / distance
        const sway = e.kind === 'bat' ? Math.sin(e.phase + 6 * this.elapsed) * .72 : 0
        e.x += (patrol ? -y : x - sway * y) * pace
        e.y += (patrol ? x : y + sway * x) * pace
      }
      if (crowded && !boss && !outside(e, 0)) this.spread(e)
      if (dist2(e, this.hero) < sq(e.r + 12)) this.hurt(boss ? 22 + 2 * this.bossPhase : 14)
      this.cells[clamp(Math.floor(e.y / 64), 0, 10) * 13 + clamp(Math.floor(e.x / 64), 0, 12)].push(e)
    }
  }

  private nearest(at: Point, exclude: Enemy[] = [], range = 900) {
    let closest: Enemy | undefined
    let best = range * range
    for (const e of this.enemies) {
      const d = dist2(at, e)
      if (e.hp > 0 && d < best && !exclude.includes(e)) {
        best = d
        closest = e
      }
    }
    return closest
  }

  private fire(dt: number) {
    for (let k = 0; k < 4; k++) {
      const rank = this.ranks[k]
      if (!rank || (this.timers[k] -= dt) > 0) continue
      const target = k === 0 && this.boss ? this.boss : this.nearest(this.hero, [], k === 1 ? 295 : k === 3 ? 162 + 18 * rank : 245)
      if (!target) continue
      const damage = [26, 36, 28, 53][k] * (1 + .39 * (rank - 1)) * (1 + .15 * this.forge[k]) * (1 + .2 * this.ranks[4])
      this.timers[k] = [.28, .52, .8, 1.62][k] / (1 + .12 * this.ranks[5] + .09 * (rank - 1))
      if (k < 2) {
        const length = Math.sqrt(dist2(target, this.hero))
        this.shots.push({
          ...this.hero, kind: k ? 'ice' : 'bolt', target, hit: [], damage,
          dx: !length ? 580 : (target.x - this.hero.x) * 580 / length, dy: !length ? 0 : (target.y - this.hero.y) * 580 / length,
        })
      } else if (k === 2) {
        const struck: Enemy[] = []
        let from = this.hero
        let victim: Enemy | undefined = target
        while (victim && struck.length < rank + 2) {
          this.damage(victim, damage)
          this.effect('arc', from, victim)
          struck.push(victim)
          from = victim
          victim = this.nearest(from, struck, 180)
        }
      } else this.blast(136 + rank * 18, damage)
      this.cue('shot')
    }
  }

  private blast(r: number, damage: number) {
    this.effect('ring', this.hero, { x: r, y: 0 })
    for (const e of this.enemies) if (dist2(this.hero, e) < sq(r + e.r)) {
      this.damage(e, damage)
      if (e.kind !== 'boss') {
        e.x += (e.x - this.hero.x) * .2
        e.y += (e.y - this.hero.y) * .2
      }
    }
  }

  private collide(s: Shot) {
    const col = Math.floor(s.x / 64), row = Math.floor(s.y / 64)
    for (let y = Math.max(row - 1, 0); y <= Math.min(row + 1, 10); y++) {
      for (let x = Math.max(col - 1, 0); x <= Math.min(col + 1, 12); x++) {
        for (const e of this.cells[y * 13 + x]) {
          if (e.hp <= 0 || dist2(e, s) > sq(e.r + 6) || s.hit.includes(e)) continue
          if (s.kind === 'bolt' && this.boss && e !== this.boss) continue
          this.damage(e, s.damage)
          if (s.kind === 'bolt') return true
          s.hit.push(e)
          e.ice = .85
          if (s.hit.length >= 3 + this.ranks[1]) return true
        }
      }
    }
    return false
  }

  private bullets(dt: number) {
    for (let i = this.shots.length - 1; i >= 0 && !this.result; i--) {
      const s = this.shots[i]
      if (s.kind === 'bolt' && s.target && s.target.hp > 0) {
        const d = Math.sqrt(dist2(s, s.target)) || 1
        s.dx = (s.target.x - s.x) * 680 / d
        s.dy = (s.target.y - s.y) * 680 / d
      }
      s.x += s.dx * dt
      s.y += s.dy * dt
      if (outside(s, 55) || (!s.dx && !s.dy && !s.target?.hp)) remove(this.shots, i)
      else if (s.kind === 'orb') {
        if (dist2(s, this.hero) < 17 * 17) {
          this.hurt(s.damage)
          remove(this.shots, i)
        }
      } else if (this.collide(s)) remove(this.shots, i)
    }
  }

  step(dt: number, input: Point, auto: boolean, pulse = false) {
    if (this.result) return
    this.drainSpent = Math.max(0, this.drainSpent - drainLimit(this.ranks[6]) * dt)
    this.drainFlash -= dt
    if (this.drainShown >= 1 && this.drainFlash <= 0) {
      const amount = Math.floor(this.drainShown)
      this.effect('siphon', this.hero, { x: amount, y: 0 })
      this.drainShown -= amount
      this.drainFlash = .5
    }
    this.pickDelay -= dt
    this.magnet -= dt
    if ((this.comboTime -= dt) <= 0) this.combo = 0
    this.elapsed += dt
    this.invulnerable -= dt
    this.cooldown -= dt
    this.messageTime -= dt
    for (let i = this.fx.length - 1; i >= 0; i--) if ((this.fx[i].ttl -= dt) <= 0) remove(this.fx, i)
    const command = !input.x && !input.y && auto ? this.avoid(dt) : input
    if (command.x) this.facing = command.x > 0 ? 1 : -1
    const stride = dt * 206 / Math.max(1, Math.hypot(command.x, command.y))
    this.hero.x = clamp(this.hero.x + command.x * stride, 18, width - 18)
    this.hero.y = clamp(this.hero.y + command.y * stride, 18, height - 18)
    if (pulse && this.cooldown <= 0) {
      this.invulnerable = 1.6
      this.cooldown = 9
      this.effect('tempest', this.hero, { x: 225, y: 0 })
      this.blast(225, 125)
      this.shots = this.shots.filter(s => s.kind !== 'orb')
      this.cue('boom')
    }
    this.waves(dt)
    if (this.result) return
    this.chase(dt)
    if (this.result) return
    this.fire(dt)
    if (!this.result) this.bullets(dt)
    if (!this.result && this.pendingBursts && this.magnet <= 0) this.surge()
    if (!this.result) this.gather(dt)
  }
}
