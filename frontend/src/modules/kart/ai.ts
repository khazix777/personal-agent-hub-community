import type { Car, Input } from './physics.ts'
import { sample, type Track } from './track.ts'

// Route knowledge and this driver's own state only. The decision is held
// between observations, just like a player holding the corresponding keys.
export type Difficulty = 0 | 1 | 2

export function pilot(track: Track, progress: number, car: Car, difficulty: Difficulty, index = 0): Input {
  const lane = [0, -2.7, 2.7, -6, 6][index]
  const pace = [35.5, 44, 52][difficulty] - [0, 0, 1.5, 2, 3.2][index]
  const look = 7 + Math.max(0, car.speed) * 0.37
  const goal = sample(track, progress + look)
  const dx = goal.x + lane * Math.cos(goal.yaw) - car.x
  const dz = goal.z + lane * Math.sin(goal.yaw) - car.z
  const angle = Math.atan2(dx, -dz) - car.yaw
  const error = Math.atan2(Math.sin(angle), Math.cos(angle))
  const bend = sample(track, progress + look + 32).yaw - goal.yaw
  const tight = 1 - Math.cos(bend) > 0.105
  let steer = Math.abs(error) > 0.075 ? Math.sign(error) : 0
  let drift = false
  if (car.drift) {
    const counter = car.yawRate * car.drift < 0 || (car.peakSlip > 0.24 && error * car.drift < -0.22)
    steer = counter ? -car.drift : car.drift
  } else if (difficulty === 2 && tight && Math.sin(bend) * error > 0.065 && car.speed > 44 && !car.combo && !car.window) {
    drift = true
  }
  const nitro = difficulty === 2 && car.tanks > 0 && !car.boost && !tight && Math.abs(error) < 0.08
    && Math.cos(sample(track, progress + 105).yaw - goal.yaw) > 0.98
  const brake = tight && car.speed > 51 && (Math.abs(error) > 0.21 || car.boost > 0 || car.mini > 0)
  const throttle = car.window > 0 ? !car.wasThrottle : car.speed < pace || nitro
  return { steer, throttle, brake, drift, nitro }
}
