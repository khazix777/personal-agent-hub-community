import { createCar, drive, DT, impact, syncVelocity, type Input, type Car } from './physics.ts'
import { sample, type Track } from './track.ts'
import { pilot, type Difficulty } from './ai.ts'

export interface Racer {
  car: Car
  name: string
  rank: number
  lap: number
  lapTimes: number[]
  finish: number | null
  progress: number
  lastLapAt: number
  input: Input
}

export interface Race {
  track: Track
  difficulty: Difficulty
  racers: Racer[]
  ticks: number
  elapsed: number
  laps: number
}

const radius = 1

export function createRace(track: Track, difficulty: Difficulty): Race {
  const grid = track.mode === 'race' ? ['你', '星野', '南风', '凌波', '小柚'] : ['你']
  const racers = grid.map((name, i) => {
    const progress = grid.length === 1 ? 0 : [-11, -3, -3, -8, -8][i]
    return {
      car: createCar([0, -3.6, 3.6, -7.2, 7.2][i], -progress, 0),
      progress, name, lap: 1, rank: grid.length === 1 ? 1 : [5, 1, 2, 3, 4][i],
      lapTimes: [], lastLapAt: 0, finish: null,
      input: { steer: 0, throttle: false, brake: false, drift: false, nitro: false },
    }
  })
  return { track, difficulty, racers, ticks: 0, elapsed: 0, laps: grid.length === 1 ? Infinity : 2 }
}

export function resetPlayer(race: Race) {
  const player = race.racers[0]
  if (player.finish !== null) return
  // Rejoin facing forward at or behind the current position. Time keeps running.
  let progress = Math.floor(player.progress / 10) * 10
  let p = sample(race.track, progress)
  while (race.racers.some(r => r !== player && r.finish === null && Math.hypot(r.car.x - p.x, r.car.z - p.z) < 4)) {
    progress -= 10
    p = sample(race.track, progress)
  }
  player.progress = progress
  Object.assign(player.car, createCar(p.x, p.z, p.yaw))
}

// Equal masses. Resolve overlap even at rest and apply an inelastic impulse
// only to approaching karts. This uses no hidden player/AI multipliers.
function collide(a: Car, b: Car) {
  const dx = a.x - b.x, dz = a.z - b.z
  const distance = Math.hypot(dx, dz)
  if (distance >= 2 * radius) return
  const nx = distance ? dx / distance : 1, nz = distance ? dz / distance : 0
  const offset = radius - distance * 0.5
  a.x += offset * nx
  a.z += offset * nz
  b.x -= offset * nx
  b.z -= offset * nz
  const approach = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
  if (approach <= 0) return
  const impulse = approach * 0.56
  a.vx += impulse * nx
  a.vz += impulse * nz
  b.vx -= impulse * nx
  b.vz -= impulse * nz
  syncVelocity(a)
  syncVelocity(b)
}

function constrain(r: Racer, track: Track) {
  const c = r.car
  // Project onto the local tangent, never a globally nearest segment. Signed,
  // unwrapped travel means backing over the seam cannot award another lap.
  for (let i = 0; i < 3; i++) {
    const p = sample(track, r.progress)
    const advance = (c.x - p.x) * Math.sin(p.yaw) - (c.z - p.z) * Math.cos(p.yaw)
    r.progress += advance
    if (Math.abs(advance) < 0.001) break
  }
  const p = sample(track, r.progress)
  const nx = Math.cos(p.yaw), nz = Math.sin(p.yaw)
  const side = (c.x - p.x) * nx + (c.z - p.z) * nz
  const outside = Math.abs(side) + radius - track.halfWidth
  if (outside > 0) {
    const inward = -Math.sign(side)
    c.x += outside * inward * nx
    c.z += outside * inward * nz
    impact(c, inward * nx, inward * nz)
  }
}

function place(a: Racer, b: Racer) {
  if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity)
  return b.progress - a.progress
}

export function stepRace(race: Race, input: Input) {
  const { racers, track, difficulty } = race
  for (let i = 0; i < racers.length; i++) {
    const r = racers[i]
    if (r.finish !== null) continue
    if (i === 0) r.input = input
    else if (race.ticks % [18, 14, 10][difficulty] === 0) {
      r.input = pilot(track, r.progress, r.car, difficulty, i)
    }
    drive(r.car, r.input)
  }
  race.elapsed = ++race.ticks * DT
  for (let i = 0; i < racers.length; i++) {
    const r = racers[i]
    if (r.finish !== null) continue
    for (let j = i + 1; j < racers.length; j++) {
      if (racers[j].finish === null) collide(r.car, racers[j].car)
    }
    const before = r.progress
    constrain(r, track)
    const line = r.lap * track.length
    if (r.progress >= line) {
      const crossing = race.elapsed - DT * (r.progress - line) / (r.progress - before)
      r.lapTimes.push(crossing - r.lastLapAt)
      r.lastLapAt = crossing
      if (r.lap === race.laps) r.finish = crossing
      else r.lap++
    }
  }
  racers.slice().sort(place).forEach((r, i) => { r.rank = i + 1 })
}
