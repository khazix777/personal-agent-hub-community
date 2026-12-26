import { DT, type Car } from './physics.ts'

// Tick up to an input event before changing the held keys. Even if a display
// frame spans a complete key tap, the intervening physics ticks still see it.
export class FixedClock {
  private last = 0
  private pending = 0

  reset(now: number) {
    this.last = now
    this.pending = 0
  }

  advance(now: number, tick: () => void) {
    // Limit the catch-up cost of long main-thread stalls. Hidden tabs pause.
    const elapsed = Math.max(0, Math.min(500, now - this.last))
    this.last = Math.max(this.last, now)
    this.pending += elapsed / 1000
    while (this.pending + 1e-10 >= DT) {
      tick()
      this.pending -= DT
    }
    return Math.max(0, this.pending / DT)
  }
}

export function interpolate(previous: Car, current: Car, alpha: number) {
  const angle = current.yaw - previous.yaw
  return {
    ...current,
    x: previous.x + (current.x - previous.x) * alpha,
    z: previous.z + (current.z - previous.z) * alpha,
    yaw: previous.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * alpha
  }
}
