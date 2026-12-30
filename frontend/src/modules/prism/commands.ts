import { CORE_REACH, HEAVY, REACH, RECOVERY, type Battle, type Fighter, type Input, type Strike } from './battle.ts'

type Button = keyof Input
type Token = string | number
const strikes: Strike[] = ['attack', 'skill', 'core']
const windowTicks = (seconds: number) => Math.ceil(seconds * 120)
// Match battle.decrease rounding on the tick a timer reaches zero.
const ready = (time: number) => time <= 1/120 + 1e-8
const inRange = (key: Strike, kind: number, gap: number) =>
  gap <= (key === 'attack' ? REACH[kind] : key === 'skill' ? HEAVY[kind] : CORE_REACH)

// Inputs live on the same fixed clock as the duel. Keep the physical keys
// separate from tap edges: a touch can start and finish between two RAFs.
export class Commands {
  private sources = new Map<Token, Button>()
  private held: Input = {}
  private edges: Input = {}
  private pending: { key: Strike; until: number }[] = []
  private frame = 0
  private guardUntil = 0
  private evadeUntil = 0
  private tagUntil = 0
  private readonly command: Input = {}

  get next() { return this.pending[0]?.key }

  press(token: Token, key: Button, f: Fighter) {
    if (this.sources.has(token)) return
    this.sources.set(token, key)
    this.held[key] = this.edges[key] = true
    if (key === 'left' || key === 'right') return
    if (key === 'guard' || key === 'dash' || key === 'swap') {
      this.pending.length = 0
      this.guardUntil = this.evadeUntil = this.tagUntil = 0
      if (key === 'guard') {
        // A tap raised just before impact must survive the next render and a
        // pending wind-up. Holding the key still uses the normal posture rules.
        this.guardUntil = this.frame + windowTicks(Math.max(f.windup, f.dashTime) + .15)
      } else if (key === 'dash') this.evadeUntil = this.frame + windowTicks(.14)
      else this.tagUntil = this.frame + windowTicks(.14)
      return
    }
    this.guardUntil = 0
    if (f.casting === key || this.pending.some(t => t.key === key)) return
    // Preserve two distinct taps even when a slow frame contains both edges.
    // Do not fire an old command after a long cooldown or stun.
    const lock = Math.max(f.dashTime, f.recovery, f.casting ? f.windup + RECOVERY : 0)
    const buffer = this.pending.length ? .64 : Math.max(.19, lock + .09)
    if (f.cd[key] > buffer || f.stun > .18) return
    if (this.pending.length === 2) this.pending.pop()
    this.pending.push({ key, until: this.frame + windowTicks(buffer) })
  }

  release(token: Token) {
    const key = this.sources.get(token)
    if (!key) return
    this.sources.delete(token)
    for (const k of this.sources.values()) if (k === key) return
    this.held[key] = false
  }

  reset() {
    this.sources.clear()
    this.held = {}
    this.edges = {}
    this.pending.length = 0
    this.guardUntil = this.evadeUntil = this.tagUntil = 0
  }

  read(b: Battle) {
    this.frame++
    const f = b.left[0], cmd = this.command
    cmd.left = !!(this.held.left || this.edges.left)
    cmd.right = !!(this.held.right || this.edges.right)
    cmd.guard = !!(this.held.guard || this.edges.guard || this.guardUntil >= this.frame)
    // Dodge and tag use press edges only. Buffer through the final 140 ms of a
    // lock, but never fire a second dodge because the button remained down.
    cmd.dash = this.frame <= this.evadeUntil && ready(f.cd.dash) && ready(f.stun)
    cmd.swap = this.frame <= this.tagUntil && ready(f.cd.swap) && ready(f.dashTime) && ready(f.stun)
    if (cmd.dash) this.evadeUntil = 0
    if (cmd.swap) this.tagUntil = 0
    while (this.pending.length && this.pending[0].until < this.frame) this.pending.shift()
    const gap = b.right[0].x - f.x
    const priority = this.pending.find(t => ready(f.cd[t.key]) && inRange(t.key, f.kind, gap))
    for (const key of strikes) cmd[key] = priority ? key === priority.key : !!this.held[key]
    this.edges.left = this.edges.right = this.edges.guard = false
    return cmd
  }

  acknowledge(b: Battle) {
    for (const e of b.events) {
      if (e.side) continue
      if (e.type === 'swap') {
        this.pending.length = 0
        this.guardUntil = this.evadeUntil = this.tagUntil = 0
      }
      if (e.type === 'cast') {
        const i = this.pending.findIndex(t => t.key === b.left[0].casting)
        if (i >= 0) this.pending.splice(i, 1)
      }
    }
  }
}
