// Coordinates use the arena's 1600-unit floor. Advance exactly once per clock tick.
const STEP = 1 / 120
const MIN_GAP = 154
const DASH = 0.36
export const RECOVERY = 0.21
export const LINK_DELAY = 0.08
const END = 1475
const START = 125
export const LIMIT = 90
export const SKILLS = ['燎原突', '涌潮震', '电弧贯', '影镰斩', '日蚀陨']
export const CD = { attack: 0.66, skill: 4.2, core: 6.5, dash: 2, swap: 4 }
export const REACH = [255, 225, 850, 275, 335]
export const HEAVY = [610, 420, 1240, 710, 1600]
export const CORE_REACH = 1150
const ATTUNEMENT = [0, 1, 2, 2, 0]
const waves = [[1, 0], [0, 1], [4, 2], [2, 1], [3, 2], [4, 3], [0, 3], [2, 3], [4, 1]]

type Side = 0 | 1
export type Strike = 'attack' | 'skill' | 'core'
export type Input = Partial<Record<keyof typeof CD | 'guard' | 'left' | 'right', boolean>>
export interface Build {
  kind: number
  core: number
  gear: number
  level: number
}
export interface Fighter extends Build {
  side: Side
  x: number
  hp: number
  maxHp: number
  power: number
  action: 'idle' | 'move' | 'attack' | 'skill' | 'guard' | 'dash' | 'hurt' | 'down'
  progress: number
  casting: '' | Strike
  windup: number
  range: number
  cd: typeof CD
  guard: number
  shield: number
  element: number
  aura: number
  burn: number
  slow: number
  stun: number
  phase: number
  plan: string
  // Animation and recovery never run on a render clock.
  duration: number
  recovery: number
  followThrough: 'attack' | 'skill'
  link: '' | 'skill' | 'core'
  dashTime: number
  dashDir: number
  threatened: boolean
  hurt: number
  braced: number
  parryLock: number
  burnDamage: number
  charged: boolean
  brain: Brain
}
export interface Effect {
  strike?: Strike
  type: 'hit' | 'cast' | 'block' | 'dash' | 'swap' | 'combo' | 'phase' | 'miss'
  x: number
  from: number
  element: number
  text: string
  side: Side
}
export interface Battle {
  stage: number
  time: number
  left: Fighter[]
  right: Fighter[]
  result: 'playing' | 'win' | 'loss'
  events: Effect[]
  stats: { damage: number, taken: number, combos: number, parries: number, dodges: number, swaps: number }
  dashHeld: boolean
  swapHeld: boolean
}
interface Brain {
  think: number
  next: number
  guardHabit: number
  pressure: number
  observed: number
  chain: number
  memory: number
  intercept: number
  cycle: number
  intent: Input
}
export function roster(stage: number, squad: boolean) {
  return waves[(stage - 1) % waves.length].slice(0, squad ? 2 : 1)
}

function fighter(side: Side, build: Build, stage: number, squad: boolean): Fighter {
  const { kind, level } = build
  const boss = kind === 4
  const growth = 1 + level * 0.07
  const pressure = Math.min(stage, 9) + 5 * (1 - Math.exp(-Math.max(0, stage - 9) / 10))
  const hp = side ? (1380 + 142 * pressure) * (boss ? 1.09 : 1) : [2180, 2370, 2020][kind] * growth
  const maxHp = Math.round(hp * (squad ? 0.685 : 1))
  return {
    ...build, side, x: side ? 1230 : 370, hp: maxHp, maxHp,
    power: side ? 0.72 + pressure * 0.083 : growth,
    action: 'idle', progress: 0, casting: '', windup: 0, range: 0,
    cd: { attack: 0, skill: 0, core: 0, dash: 0, swap: 0 },
    guard: 100, shield: 0, element: -1, aura: 0, burn: 0, slow: 0, stun: 0,
    phase: 1, plan: ['追猎', '守阵', '游射', '迂回', '日蚀'][kind],
    duration: 0, recovery: 0, followThrough: 'attack', link: '',
    dashTime: 0, dashDir: 0, threatened: false, hurt: 0, braced: 0,
    parryLock: 0, burnDamage: 0, charged: false,
    brain: { think: 0, next: stage === 1 ? 1.7 : 0.8, guardHabit: 0, pressure: 0, observed: 0,
      chain: 0, memory: 0, intercept: 0, cycle: 0, intent: {} },
  }
}

export function createBattle(stage: number, build: Build, partner?: number): Battle {
  const squad = partner !== undefined
  const left = [fighter(0, build, stage, squad)]
  if (squad) left.push(fighter(0, { ...build, kind: partner }, stage, squad))
  const right = roster(stage, squad).map(kind => fighter(1, {
    kind, gear: -1, level: 0, core: (ATTUNEMENT[kind] + 1 + (stage % 2)) % 3,
  }, stage, squad))
  return {
    stage, time: 0, left, right, result: 'playing', events: [], dashHeld: false, swapHeld: false,
    stats: { damage: 0, taken: 0, combos: 0, parries: 0, dodges: 0, swaps: 0 },
  }
}

const decrease = (t: number, amount = STEP) => t - amount > 1e-8 ? t - amount : 0
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n))
const direction = (f: Fighter) => f.side ? -1 : 1
const position = (x: number) => Math.min(END, Math.max(START, x))
const distance = (f: Fighter, target: { x: number }) => Math.abs(f.x - target.x)
const skillElement = (f: Fighter, strike: Strike) => strike === 'core' ? f.core : ATTUNEMENT[f.kind]

function emit(b: Battle, type: Effect['type'], f: Fighter, x: number, text: string, element = -1) {
  b.events.push({ type, from: f.x, x, element, text, side: f.side })
}

function move(f: Fighter, other: Fighter, delta: number) {
  const edge = other.x - MIN_GAP * direction(f)
  f.x = position(f.side ? Math.max(edge, f.x + delta) : Math.min(edge, f.x + delta))
}

// Only the active opponent's public pose, telegraph and position reach this policy.
// It never receives the player's input, cooldown timers, equipment or next action.
type Visible = Pick<Fighter, 'x' | 'action' | 'casting' | 'windup' | 'range'>

function telegraph({ x, action, casting, windup, range }: Fighter): Visible {
  return { x, action, casting, windup, range }
}

function decide(stage: number, f: Fighter, seen: Visible, canTag: boolean): Input {
  const mind = f.brain
  const gap = distance(f, seen)
  const guarding = seen.action === 'guard'
  mind.guardHabit = clamp(mind.guardHabit + STEP * (guarding ? 1 : -0.38), 3)
  mind.pressure = clamp(mind.pressure + STEP * (gap < 310 ? 1 : -0.55), 3)
  // Learn from consecutive visible windups. A pause or a defensive beat
  // breaks the pattern. Count each telegraph once, including the long ones.
  if (stage >= 5) {
    mind.memory = decrease(mind.memory)
    mind.intercept = decrease(mind.intercept)
    if (!mind.memory || guarding) mind.chain = 0
    if (seen.casting && !mind.observed && gap <= seen.range) {
      mind.chain = Math.min(3, mind.chain + 1)
      mind.memory = 1.12
    }
  }
  mind.observed = seen.casting ? mind.observed + STEP : 0
  mind.next = decrease(mind.next)
  mind.think = decrease(mind.think)
  if (mind.think) return mind.intent

  const { kind, cd } = f
  const bow = kind === 2
  const twin = kind === 3
  const boss = kind === 4
  const sentinel = kind === 1
  const hard = Math.min(11, stage)
  const enraged = f.phase === 2
  mind.think = 0.18 - 0.011 * hard
  const intent: Input = {}
  mind.intent = intent
  if (f.stun || f.dashTime || f.casting) return intent
  if (canTag && !cd.swap && f.hp < f.maxHp * 0.32 && !boss && !seen.casting) {
    intent.swap = true
    return intent
  }
  const punishing = mind.guardHabit > 0.42 || guarding
  const near = mind.pressure > 0.6
  // A practiced opponent can read a repeated jab a little earlier. It still
  // needs a free stance and cannot cancel a committed attack to intercept.
  if (mind.chain >= 3 && mind.observed >= 0.09 && gap <= seen.range &&
      seen.casting !== 'skill' && f.guard > 28 && !f.parryLock) {
    mind.chain = 0
    mind.intercept = seen.windup + 0.04
  }
  if (mind.intercept) {
    f.plan = '截断连击'
    intent.guard = true
    return intent
  }
  const inDanger = gap <= seen.range && mind.observed >= (sentinel ? 0.08 : 0.16)
  if (inDanger && seen.casting === 'skill' && !cd.dash && seen.windup < 0.3 && (twin || near && stage >= 5 || stage > 9)) {
    f.plan = '避重击'
    intent.dash = true
    intent.right = bow || twin
    intent.left = !intent.right
    return intent
  }
  const defend = sentinel && (stage > 1 || mind.cycle % 4 === 2)
    || near && stage > 3 && mind.cycle % (stage > 9 ? 2 : 3) === 1
  if (inDanger && seen.casting !== 'skill' && f.guard > 28 && defend) {
    f.plan = '架盾反制'
    intent.guard = true
    return intent
  }
  if (f.recovery) return intent

  const wantSpace = (bow && gap < 580 || twin && near && !cd.skill) && f.x < END - 38
  const desired = bow ? 700 : REACH[kind] - 50
  intent.left = !wantSpace && gap > desired
  intent.right = wantSpace
  f.plan = mind.chain >= 2 && f.guard > 28 ? '预判连击'
    : punishing ? '寻机破防' : wantSpace ? '拉开身位' : intent.left ? '压近' : bow ? '游射' : '伺机'
  if (mind.next) return intent
  const heavy = !cd.skill && gap <= HEAVY[kind]
  const core = !cd.core && gap <= CORE_REACH
  let strike: Strike
  if (heavy && (punishing || enraged || boss || twin || mind.cycle % 3 === 2)) strike = 'skill'
  else if (core && !punishing && (gap > REACH[kind] || mind.cycle % 4 === 1)) strike = 'core'
  else if (!cd.attack && gap <= REACH[kind]) strike = 'attack'
  else if (heavy) strike = 'skill'
  else return intent
  intent[strike] = true
  f.plan = strike === 'skill' ? '重击破防' : strike === 'core' ? '符核压制' : '连击'
  mind.cycle++
  mind.next = Math.max(0.7, 1.53 - hard * 0.092 - (enraged ? 0.24 : 0) - (twin ? 0.1 : 0))
  return intent
}

function cancel(f: Fighter) {
  f.casting = ''
  f.link = ''
  f.threatened = false
  f.range = f.windup = f.recovery = f.braced = f.dashTime = 0
}

function stun(f: Fighter, seconds: number) {
  cancel(f)
  f.action = 'hurt'
  f.progress = 0
  f.stun = Math.max(f.stun, seconds)
}

function damage(b: Battle, source: Fighter, target: Fighter, raw: number) {
  const absorbed = Math.min(target.shield, Math.round(raw))
  target.shield -= absorbed
  const amount = Math.min(target.hp, Math.round(raw) - absorbed)
  target.hp -= amount
  b.stats[source.side ? 'taken' : 'damage'] += amount
  if (target.hp <= 0) {
    cancel(target)
    target.action = 'down'
    target.progress = 1
  } else if (amount > 0) {
    target.hurt = 0.14
  }
  return amount
}

function heal(f: Fighter, amount: number) {
  f.hp = Math.min(f.maxHp, f.hp + Math.round(amount))
}

function imprint(b: Battle, f: Fighter, target: Fighter, element: number) {
  if (!target.aura || target.element === element) {
    const resonate = target.aura > 0
    target.element = element
    target.aura = 5
    if (resonate) emit(b, 'combo', f, target.x, '共鸣', element)
    return resonate ? 18 * f.power : 0
  }
  // Distinct pairs have unique sums 1, 2 and 3.
  const pair = target.element + element
  target.element = -1
  target.aura = 0
  const power = f.power * (f.gear === 3 ? 1.15 + 0.25 * f.level : 1)
  if (!f.side) b.stats.combos++
  emit(b, 'combo', f, target.x, ['', '熔裂', '过载', '冻结'][pair], element)
  if (pair === 2) {
    target.burn = 2
    target.burnDamage = Math.round(16 * power)
    return 0
  }
  if (pair === 3) stun(target, 0.8)
  return (pair === 1 ? 48 : 24) * power
}

function impact(b: Battle, f: Fighter, target: Fighter, strike: Strike) {
  const element = skillElement(f, strike)
  const gap = distance(f, target)
  const heavy = strike === 'skill'
  const normal = strike === 'attack'
  const reachable = gap <= f.range + 1e-8
  // A dash may have carried the defender outside a real attack. Walking out
  // before pressing dash, however, is just a whiff and awards no cooldown.
  if (target.dashTime && target.threatened) {
    if (!target.side) b.stats.dodges++
    if (target.gear === 2) {
      const reduction = (target.level + 1) / 2
      target.cd.skill = decrease(target.cd.skill, reduction)
      target.cd.core = decrease(target.cd.core, reduction)
    }
    emit(b, 'miss', f, target.x, '闪避')
    return
  }
  if (!reachable || target.dashTime) {
    emit(b, 'miss', f, target.x, '落空')
    return
  }

  const guarding = target.action === 'guard'
  const base = normal ? [30, 35, 24, 31, 40][f.kind] : heavy ? [72, 79, 62, 74, 105][f.kind] : 56
  let raw = base * f.power
  if (!heavy && guarding) {
    if (target.braced <= 0.24 && !target.parryLock) {
      target.parryLock = 0.7
      if (!target.side) b.stats.parries++
      if (target.gear === 1) heal(target, target.maxHp * (target.level + 2) / 100)
      const reflected = damage(b, target, f, raw * 0.65)
      emit(b, 'block', target, f.x, '反震 ' + reflected)
      return
    }
    target.guard = decrease(target.guard, normal ? 20 : 30)
    const amount = damage(b, f, target, raw * 0.2)
    if (target.hp && !target.guard) stun(target, 0.78)
    emit(b, 'block', f, target.x, (target.guard ? '格挡 ' : '崩解 ') + amount)
    return
  }

  if (heavy && guarding) {
    stun(target, 0.62)
    target.guard = 0
    raw *= 1.25
    emit(b, 'block', f, target.x, '破防', element)
  }
  if (heavy && f.kind === 1) {
    move(target, f, direction(f) * 115)
    f.guard = Math.min(100, f.guard + 35)
  }
  if (normal) {
    if (f.charged) raw += 12 + 10 * f.level
    f.charged = false
  } else {
    raw += imprint(b, f, target, element)
    if (f.gear === 5) f.charged = true
    if (strike === 'core' && f.gear === 4) {
      target.slow = 2
      f.shield = 20 + 15 * f.level
    }
  }
  const amount = damage(b, f, target, raw)
  if (normal && f.gear === 0) heal(f, amount * (f.level + 1) / 10)
  if (!normal && amount && target.hp) {
    const next = heavy ? 'core' : 'skill'
    if (f.cd[next] < RECOVERY) f.link = next
  }
  emit(b, 'hit', f, target.x, amount ? '−' + amount : '护盾', element)
}

function beginCast(b: Battle, f: Fighter, target: Fighter, strike: Strike, range: number) {
  target.threatened = false
  f.link = ''
  f.recovery = 0
  f.casting = strike
  f.action = strike === 'attack' ? 'attack' : 'skill'
  f.range = range
  const enemyWindup = strike === 'attack' ? 0.39 : strike === 'core' ? 0.56 : f.kind === 4 ? 1.08 : 0.77
  const playerWindup = strike === 'attack' ? 0.17 : strike === 'core' ? 0.27 : 0.33
  f.duration = f.windup = f.side ? enemyWindup * (f.phase === 2 ? 0.8 : 1) : playerWindup
  f.progress = 0
  f.cd[strike] = CD[strike] * (f.phase === 2 ? 0.78 : 1)
  const text = strike === 'attack' ? '普攻' : strike === 'core' ? '符核' : SKILLS[f.kind]
  emit(b, 'cast', f, target.x, text, skillElement(f, strike))
  b.events[b.events.length - 1].strike = strike
}

// The lunge spends its extra reach progressively, keeping the telegraph's
// far endpoint fixed. A blocked step is spent too, so contact is always melee.
function advanceCast(f: Fighter, target: Fighter) {
  const progress = 1 - f.windup / f.duration
  f.progress = 0.58 * progress
  if (f.casting !== 'skill' || (f.kind !== 0 && f.kind !== 3)) return
  const t = clamp((progress - .32) / .64, 1)
  const range = HEAVY[f.kind] - (HEAVY[f.kind] - REACH[f.kind]) * t * t * (3 - 2 * t)
  const step = f.range - range
  if (step > 0) move(f, target, direction(f) * step)
  f.range = range
}

function swap(b: Battle, team: Fighter[]) {
  const [out, incoming] = team
  cancel(out)
  incoming.x = out.x
  incoming.action = 'idle'
  incoming.progress = 0
  incoming.cd.swap = out.cd.swap = CD.swap
  incoming.brain.think = 0
  if (!out.side && out.hp) b.stats.swaps++
  team.reverse()
  emit(b, 'swap', incoming, incoming.x, out.hp ? '换位' : '接力', ATTUNEMENT[incoming.kind])
}

function act(b: Battle, team: Fighter[], other: Fighter[], input: Input) {
  const f = team[0]
  const target = other[0]
  if (f.stun) {
    f.action = 'hurt'
    f.progress = 0.5
    return
  }
  if (input.swap && !f.cd.swap && team[1]?.hp && !f.dashTime) {
    swap(b, team)
    return
  }
  const axis = Number(!!input.right) - Number(!!input.left)
  if (input.dash && !f.cd.dash) {
    cancel(f)
    f.threatened = !!target.casting && distance(f, target) <= target.range + 1e-8
    f.dashTime = DASH
    f.dashDir = axis || -direction(f)
    f.cd.dash = CD.dash
    emit(b, 'dash', f, f.x, '', ATTUNEMENT[f.kind])
  }
  if (f.dashTime) {
    f.action = 'dash'
    f.progress = 1 - f.dashTime / DASH
    move(f, target, f.dashDir * 680 * STEP)
    return
  }
  if (f.casting) {
    advanceCast(f, target)
    return
  }
  if (input.guard && f.guard > 1) {
    f.braced += STEP
    f.action = 'guard'
    f.progress = 1
    return
  }
  if (f.braced) {
    f.braced = 0
    f.parryLock = Math.max(f.parryLock, 0.18)
  }
  const gap = distance(f, target)
  const speed = (f.side ? 234 + Math.min(136, b.stage * 12) : 350) * (f.slow ? 0.46 : 1)
  if (f.recovery) {
    // Immediate blocks do not erase the strike's recovery. Only the matching
    // follow-up after a landed spell can start during the remaining animation.
    if (f.link && input[f.link] && !f.cd[f.link] && f.recovery <= RECOVERY - LINK_DELAY) {
      const reach = f.link === 'core' ? CORE_REACH : HEAVY[f.kind]
      if (gap <= reach) return beginCast(b, f, target, f.link, reach)
    }
    if (axis) move(f, target, axis * speed * STEP * .3)
    f.action = f.followThrough
    f.progress = 1 - 0.42 * f.recovery / RECOVERY
    return
  }

  if (input.core && !f.cd.core && gap <= CORE_REACH) return beginCast(b, f, target, 'core', CORE_REACH)
  if (input.skill && !f.cd.skill && gap <= HEAVY[f.kind]) return beginCast(b, f, target, 'skill', HEAVY[f.kind])
  if (input.attack && !f.cd.attack && gap <= REACH[f.kind]) return beginCast(b, f, target, 'attack', REACH[f.kind])
  move(f, target, axis * speed * STEP)
  f.action = f.hurt ? 'hurt' : axis ? 'move' : 'idle'
  f.progress = f.hurt ? 1 - f.hurt / 0.14 : 0
}

function update(b: Battle, f: Fighter, enemy: Fighter) {
  if (!f.hp) return
  f.cd.attack = decrease(f.cd.attack)
  f.cd.skill = decrease(f.cd.skill)
  f.cd.core = decrease(f.cd.core)
  f.cd.dash = decrease(f.cd.dash)
  f.cd.swap = decrease(f.cd.swap)
  f.windup = decrease(f.windup)
  f.dashTime = decrease(f.dashTime)
  f.recovery = decrease(f.recovery)
  if (!f.recovery) f.link = ''
  if (!f.dashTime) f.threatened = false
  f.parryLock = decrease(f.parryLock)
  f.stun = decrease(f.stun)
  f.hurt = decrease(f.hurt)
  f.slow = decrease(f.slow)
  f.aura = decrease(f.aura)
  if (!f.aura) f.element = -1
  if (!f.braced && !f.stun) f.guard = Math.min(100, f.guard + 17 * STEP)
  if (f.burn) {
    const pulses = Math.ceil(f.burn * 2 - 1e-8)
    f.burn = decrease(f.burn)
    if (pulses > Math.ceil(f.burn * 2 - 1e-8)) {
      const amount = damage(b, enemy, f, f.burnDamage)
      emit(b, 'hit', enemy, f.x, '灼烧 ' + amount, 0)
    }
  }
  // Resolve any telegraphed attack with its original element and damage first.
  if (f.kind === 4 && f.hp && f.hp <= f.maxHp / 2 && f.phase === 1 && !f.casting) {
    f.phase = 2
    f.cd.skill = 0
    f.plan = '蚀变'
    f.core = f.core === 1 ? 2 : 1
    f.power *= 1.14
    emit(b, 'phase', f, f.x, '蚀变 · 二阶段', f.core)
  }
}

function resolve(b: Battle, f: Fighter, target: Fighter) {
  if (!f.casting || f.windup || !target.hp) return
  const strike = f.casting
  f.casting = ''
  f.recovery = RECOVERY
  f.followThrough = strike === 'attack' ? 'attack' : 'skill'
  const first = b.events.length
  impact(b, f, target, strike)
  for (let i = first; i < b.events.length; i++) b.events[i].strike = strike
  f.range = 0
}

function remaining(team: Fighter[]) {
  return team.reduce((sum, f) => sum + f.hp, 0) / team.reduce((sum, f) => sum + f.maxHp, 0)
}

function knockout(b: Battle) {
  if (!b.left[0].hp && b.left[1]?.hp) swap(b, b.left)
  if (!b.right[0].hp && b.right[1]?.hp) swap(b, b.right)
  if (!b.left[0].hp) b.result = 'loss'
  else if (!b.right[0].hp) b.result = 'win'
  return b.result !== 'playing'
}

export function tick(b: Battle, input: Input, coach?: Input) {
  b.events.length = 0
  if (b.result !== 'playing') return
  b.time += STEP
  const { left, right } = b
  for (const f of left) update(b, f, right[0])
  for (const f of right) update(b, f, left[0])
  if (knockout(b)) return

  // Both sides commit before damage. A dash may cancel a windup at the cost of its CD.
  const intent = coach ?? decide(b.stage, right[0], telegraph(left[0]), right.length > 1 && right[1].hp > right[0].hp)
  const held = input.dash && b.dashHeld || input.swap && b.swapHeld
  act(b, left, right, held ? { ...input, dash: input.dash && !b.dashHeld, swap: input.swap && !b.swapHeld } : input)
  act(b, right, left, intent)
  b.dashHeld = !!input.dash
  b.swapHeld = !!input.swap
  resolve(b, left[0], right[0])
  resolve(b, right[0], left[0])
  if (knockout(b)) return
  if (b.time >= LIMIT - 1e-8) {
    b.time = LIMIT
    b.result = remaining(left) > remaining(right) ? 'win' : 'loss'
  }
}
