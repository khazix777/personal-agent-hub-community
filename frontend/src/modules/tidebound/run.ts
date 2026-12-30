type Side = -1 | 1
type Lane = Side | 0
type Power = 'magnet' | 'shield' | 'dash'
type Hazard = 'vault' | 'duck' | 'pillar'
type Input = 'left' | 'right' | 'up' | 'down'
export interface Item {
  at: number
  x: number
  kind: 'coin' | Power | Hazard
  taken: boolean
}
export interface Segment {
  index: number
  length: number
  exit: Lane
  items: Item[]
}

const stride = 1.62
export const turnLead = 4.5
const cruise = (distance: number) => Math.min(15, 8 + distance * .005)
const turnWindow = (index: number) => index ? 1.35 : 1.55
// Use part of the generator's .55 s clear zone for an earlier visible decision.
// Keep generation unchanged, including the seeded trail and turn deadline.
const approach = .30
const recovery = .15
const powers: Power[] = ['magnet', 'shield', 'dash']

// The odd-numbered bridges always turn back onto the original heading.
// Every other span therefore advances along that axis, keeping the entire
// course free of self-intersections, including either choice at a fork.
function bridge(seed: number, index: number, distance: number, previous: Side | 0, shieldRoute: boolean) {
  let state = (seed ^ Math.imul(0x9e3779b9, index + 1)) >>> 0
  const roll = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const pick = (): Side => roll() < .5 ? -1 : 1
  const length = 5.6 + 8 * (index ? 8 + Math.floor(5 * roll()) : 10)
  const exit: Lane = !index ? 1 : index % 2 ? (previous === 1 ? -1 : 1)
    : index % 4 === 2 ? 0 : pick()
  const items: Item[] = []
  function place(kind: Item['kind'], at: number, lane: Lane) {
    items.push({ kind, at, x: lane * stride, taken: false })
  }

  // Construct from a playable timeline, using the highest unassisted speed
  // on the span. A full two-lane move takes 0.34s, a jump lasts 0.90s.
  // No lateral choice can overlap the exclusive turn input window.
  const speed = cruise(distance + length)
  const first = Math.max(17, 1.48 * speed)
  const last = length - turnLead - (turnWindow(index) + .55) * speed
  const spacing = speed * (2.12 - .87 * Math.min(1, distance / 900))
  const count = index ? 1 + Math.floor((last - first) / spacing) : 3
  const extra = last - first - (count - 1) * spacing
  const tutorial = [18, 37.5, 56]
  const kinds: Hazard[] = ['vault', 'duck', 'pillar']
  let route: Lane = 0
  let prior = 0
  let priorKind: Hazard | undefined
  if (shieldRoute) place('shield', 10, 0)
  else if (index && (index === 1 || index % 2 === 0)) {
    place(index === 1 ? 'magnet' : powers[Math.floor(roll() * 3)], 10, index === 1 ? 0 : pick())
  }
  for (let j = 0; j < count; j++) {
    // Jitter within disjoint intervals of slack, preserving minimum spacing.
    const at = index ? first + j * spacing + extra * (j + roll()) / count : tutorial[j]
    let kind = kinds[index ? Math.floor(roll() * 3) : j]
    if (index && kind === priorKind && roll() < .72) kind = kind === 'vault' ? 'duck' : 'vault'
    priorKind = kind
    if (kind === 'pillar') {
      const blocked: Lane = route
      place(kind, at, blocked)
      route = !index ? -1 : blocked && roll() < .55 ? 0 : blocked ? (blocked === 1 ? -1 : 1) : pick()
      if (distance > 290 && roll() < .64) {
        const other = (-blocked - route) as Lane
        place(kind, at, other)
      }
    } else {
      place(kind, at, 0)
      if (index && roll() < .5) route = pick()
    }
    // Coin trails suggest the free lane. Keep sight lines clear at bars,
    // and never hide a power-up under coins in the approach.
    const end = kind === 'pillar' ? at + 1 : at - 2
    const from = Math.max(prior + 4, end - 10)
    for (let m = end; m >= from; m -= 2.35) {
      if (Math.abs(m - 10) > 1.7 || !index) place('coin', m, route)
    }
    prior = at
  }
  for (let m = prior + 4; m < length - turnLead - turnWindow(index) * speed; m += 2.35) {
    place('coin', m, route)
  }
  items.sort((a, b) => a.at - b.at)
  return { index, length, exit, items }
}

export class Run {
  seg: Segment
  previous: Segment | null = null
  lastTurn: Lane = 0
  planned: Lane = 0
  inTurn = false
  along = 0
  distance = 0
  speed = 8
  time = 0
  x = 0
  lane: Lane = 0
  height = 0
  jump = 0
  slide = 0
  stumble = 0
  gap = 6
  magnet = 0
  shield = 0
  dash = 0
  score = 0
  coins = 0
  turns = 0
  combo = 0
  perfects = 0
  bonus = false
  rescued = false
  over = false
  reason = ''
  feedback = ''
  events: string[] = []

  queued: 'up' | 'down' | null = null
  private choseExit = false
  private centreAfter = 0
  private seed: number
  private levels: number[]
  private cursor = 0
  private points = 0
  private noticeUntil = 0
  private grace = 0

  constructor(seed: number, levels: number[] = [0, 0, 0]) {
    this.seed = seed | 0
    this.levels = powers.map((_, i) => Math.min(3, Math.max(0, Math.floor(levels[i] || 0))))
    this.seg = bridge(this.seed, 0, 0, 0, false)
  }

  private notice(message: string, duration = 1) {
    this.feedback = message
    this.noticeUntil = this.time + duration
  }

  input(key: Input) {
    if (this.over) return
    if (key === 'up' || key === 'down') {
      // Preserve one deliberate input late in the current animation. No
      // immediate cancellation, auto-repeat or mid-air collision override.
      if (this.jump || this.slide) {
        if (this.recovering) this.queued ??= key
        return
      }
      if (key === 'up') this.jump = .0001
      else this.slide = .0001
      this.events.push(key === 'up' ? 'shot' : 'hit')
      return
    }
    const direction = key === 'left' ? -1 : 1
    if (this.inTurn) {
      if (this.planned) return
      if (this.seg.exit && direction !== this.seg.exit) {
        this.notice(this.seg.exit === 1 ? '改向右转' : '改向左转', .7)
        return
      }
      this.choseExit = true
      this.planned = direction
      // A gold turn prompt can now precede the final coin. Commit the
      // direction immediately but finish the current lane's trail first.
      this.centreAfter = 0
      for (const item of this.seg.items) {
        if (!item.taken && item.kind === 'coin' && item.x === this.lane * stride) this.centreAfter = item.at
      }
      if (!this.centreAfter) this.lane = 0
      this.notice(this.seg.exit ? '已锁定转向' : direction < 0 ? '双倍金币' : '护盾航道', .72)
      return
    }
    this.lane = Math.max(-1, Math.min(1, this.lane + direction)) as Lane
  }

  get recovering() {
    return (this.jump > 0 && (1 - this.jump) * .9 <= recovery)
      || (this.slide > 0 && (1 - this.slide) * .86 <= recovery)
  }

  // Only the promised right-hand fork reward crosses lanes. A normal
  // shield (or any other pickup) still requires a deliberate lane choice.
  routeShield(item: Item) {
    return this.previous?.exit === 0 && this.lastTurn === 1 && item.kind === 'shield'
  }

  private end(reason: string) {
    this.queued = null
    this.reason = reason
    this.over = true
    this.gap = 0
    this.events.push('lose')
  }

  private absorb() {
    if (this.dash || this.grace) return true
    if (!this.shield) return false
    this.shield = 0
    this.notice('护盾碎裂')
    this.events.push('boom')
    return true
  }

  private hurt(reason: string, rescue = false) {
    this.combo = 0
    this.stumble = .0001
    this.gap = Math.max(rescue ? .55 : 0, this.gap - 3.4)
    this.notice(rescue ? '紧急转向 · 已救回' : '失足 · 噬潮逼近')
    this.events.push('hurt')
    if (!this.gap) this.end(reason)
  }

  private hazard(item: Item) {
    // Both pillars at the same distance form one gate and one judgement.
    const kind = item.kind
    let blocked = Math.abs(this.x - item.x) < .84
    if (kind === 'pillar') {
      const twin = this.seg.items[this.cursor]
      if (twin?.at === item.at && twin.kind === 'pillar') {
        this.cursor++
        twin.taken = true
        blocked ||= Math.abs(this.x - twin.x) < .84
      }
    }
    if (this.dash || this.grace) return
    const miss = kind === 'vault' ? this.height < .56 : kind === 'duck' ? this.slide < .05 || this.slide > .96 : blocked
    if (miss) {
      this.combo = 0
      if (!this.absorb()) this.hurt(kind === 'vault' ? '绊上低栏' : kind === 'duck' ? '撞上海门' : '撞上礁塔')
      return
    }
    const perfect = kind === 'pillar' ? Math.abs(this.x - stride * this.lane) < .18
      : Math.abs((kind === 'vault' ? this.jump : this.slide) - .5) < .2
    if (perfect) {
      this.perfects++
      this.combo++
      this.points += 20 * Math.min(8, this.combo)
      this.notice('完美闪避 ×' + this.combo, .67)
      this.events.push('win')
    } else {
      this.combo = 0
      this.points += 10
    }
  }

  private resolve(item: Item) {
    const k = item.kind
    if (k === 'vault' || k === 'duck' || k === 'pillar') {
      this.hazard(item)
      return
    }
    if (Math.abs(this.x - item.x) > .8 && !this.dash && !this.routeShield(item) && !(k === 'coin' && this.magnet)) return
    if (k === 'coin') {
      this.coins += this.bonus ? 2 : 1
      this.events.push('loot')
      return
    }
    if (k === 'magnet') this.magnet = 7 + 1.5 * this.levels[0]
    if (k === 'shield') this.shield = 12 + 2.5 * this.levels[1]
    if (k === 'dash') this.dash = 3.8 + .8 * this.levels[2]
    this.notice(k === 'magnet' ? '磁吸' : k === 'shield' ? '护盾' : '冲刺')
    this.events.push('power')
  }

  private turn() {
    const side = this.planned
    if (!side) {
      this.end('错过转弯')
      return
    }
    const fork = !this.seg.exit
    if (fork) this.seed = Math.imul(this.seed ^ side, 0x85ebca6b)
    this.bonus = fork && this.choseExit && side === -1
    this.choseExit = false
    this.previous = this.seg
    this.along -= this.seg.length
    this.turns++
    this.lastTurn = side
    this.seg = bridge(this.seed, this.turns, this.distance - this.along, side, fork && side === 1)
    this.centreAfter = 0
    this.planned = this.lane = 0
    this.x = this.cursor = 0
    this.inTurn = false
    this.points += 40
    this.events.push('hit')
  }

  step(dt: number) {
    if (this.over) return
    this.time += dt
    if (this.time >= this.noticeUntil) this.feedback = ''
    this.magnet = Math.max(0, this.magnet - dt)
    this.shield = Math.max(0, this.shield - dt)
    this.grace = Math.max(0, this.grace - dt)
    if (this.dash) {
      this.dash = Math.max(0, this.dash - dt)
      // Do not end invulnerability in front of an unavoidable obstacle.
      if (!this.dash) this.grace = 1.25
    }
    if (this.jump && (this.jump += dt / .9) >= 1) this.jump = 0
    if (this.slide && (this.slide += dt / .86) >= 1) this.slide = 0
    if (!this.slide && !this.jump && this.queued) {
      const next = this.queued
      this.queued = null
      this.input(next)
    }
    if (this.stumble && (this.stumble += dt / .56) >= 1) this.stumble = 0
    this.height = 6 * this.jump * (1 - this.jump)
    const dx = this.lane * stride - this.x
    this.x += Math.max(-9.8 * dt, Math.min(9.8 * dt, dx))
    this.gap = Math.min(6, this.gap + dt * .15)
    this.speed = cruise(this.distance) * (this.dash ? 1.38 : 1)
    this.along += this.speed * dt
    this.distance += this.speed * dt
    const items = this.seg.items
    while (!this.over && this.cursor < items.length && items[this.cursor].at <= this.along) {
      const item = items[this.cursor++]
      item.taken = true
      this.resolve(item)
    }
    const left = this.seg.length - this.along
    if (this.centreAfter && (this.along >= this.centreAfter || left <= turnLead)) {
      this.lane = 0
      this.centreAfter = 0
    }
    // Dash can approach faster than the authored spacing. Never steal a
    // lateral command from a gate that has not yet been resolved.
    if (!this.inTurn && left <= turnLead + (turnWindow(this.seg.index) + approach) * this.speed) {
      this.inTurn = !items.some(i => !i.taken && (i.kind === 'vault' || i.kind === 'duck' || i.kind === 'pillar'))
    }
    if (!this.over && this.inTurn && !this.planned && left <= turnLead) {
      // Even at maximum dash speed, (4.5 - 20.7/120) / 20.7 > 1.62/9.8.
      // Lock every outcome here so the camera never needs a last-frame snap.
      if (!this.absorb()) {
        if (this.rescued) {
          this.end('错过转弯')
        } else {
          this.rescued = true
          this.hurt('', true)
        }
      }
      if (!this.over) {
        this.planned = this.seg.exit || -1
        this.lane = 0
      }
    }
    if (!this.over && left <= 0) this.turn()
    this.score = Math.floor(this.distance * 10) + this.coins * 5 + this.points
  }
}
