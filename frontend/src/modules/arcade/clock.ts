// Accumulate elapsed RAF time in 1/120 ticks. Drop stalls above 100 ms so a
// suspended tab never simulates a wave of enemies before the player can react.
export const STEP = 1 / 120

export class ArcadeClock {
  private previous: number | undefined
  private ticks = 0

  reset() {
    this.previous = undefined
    this.ticks = 0
  }

  advance(timestamp: number, step: (dt: number) => void, running: () => boolean) {
    const elapsed = Math.max(0, Math.min(100, timestamp - (this.previous ?? timestamp)))
    this.previous = timestamp
    this.ticks += elapsed / (STEP * 1000)
    while (this.ticks >= 1 - 1e-9) {
      this.ticks -= 1
      step(STEP)
      // A level-up or a result screen can interrupt a multi-tick frame.
      if (!running()) {
        this.reset()
        break
      }
    }
  }
}
