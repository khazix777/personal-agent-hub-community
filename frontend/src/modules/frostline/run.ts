import { Trail, clamp } from './trail.ts'

export type Controls = { steer: number, tuck: boolean, brake: boolean, action: boolean }
export const neutral = (): Controls => ({ steer: 0, tuck: false, brake: false, action: false })
export type Sound = 'loot' | 'hurt' | 'power' | 'hit' | 'win' | 'lose'
const TAU = 2 * Math.PI
const approach = (from: number, to: number, rate: number, dt: number) =>
  to + (from - to) * Math.exp(-rate * dt)

// Fixed-step simulation. Station is projected down the valley, not distance
// along the skier's heading. A wide carve sacrifices downhill progress.
export class Run {
  s = 0
  x = 0
  speed = 12
  yaw = 0
  lean = 0
  brake = 0
  tuck = 0
  time = 0
  height = 0
  vz = 0
  rotation = 0
  rotating = false
  crash = 0
  impact = 0
  gap: number
  chase = 0
  score = 0
  gates = 0
  chain = 0
  flips = 0
  hits = 0
  cursor = 0
  status: 'race' | 'finish' | 'caught' = 'race'
  message = ''
  messageUntil = 0
  private pending = 0
  private grace = 0
  private jumpLock = 0
  private takeoff = 0
  private takeoffGrade = 0
  private onKicker = false
  private rampPress = 0
  private spoiled = false
  readonly trail: Trail
  readonly hard: boolean
  readonly gear: number[]
  private play: (sound: Sound) => void

  constructor(trail: Trail, hard: boolean, gear: number[], play: (name: Sound) => void = () => {}) {
    this.trail = trail
    this.hard = hard
    this.gear = [...gear]
    this.play = play
    this.gap = hard ? 76 : 104
    this.yaw = trail.yaw(0)
  }

  get offset() { return this.x - this.trail.center(this.s) }
  get next() { return this.trail.features[this.cursor] }
  get lip() { return this.trail.lip(this.s,this.offset,this.cursor) }
  get air() { return this.height > 0 }
  get flightAge() { return this.air ? this.time - this.takeoff : 0 }
  get flipDuration() { return .86 - this.gear[2] * .035 }
  // Match the velocity-first integrator and the changing landing slope.
  // Two midpoint passes refine the contact time for the pose and HUD only.
  get airtime() {
    if (!this.air) return 0
    const v = this.vz-5.2/120
    const gravity = 20.8*this.height
    const forward = Math.cos(this.yaw)*this.speed
    let seconds = (v+Math.sqrt(v*v+gravity))/10.4
    for(let n=0;n<2;n++) {
      const stride = seconds*forward/12
      let mean = v
      for(let i=0;i<12;i++) mean += this.lift(this.s+(i+.5)*stride)/12
      seconds = (mean+Math.sqrt(mean*mean+gravity))/10.4
    }
    return seconds
  }
  get canFlip() {
    return !this.rotating && !this.spoiled && this.airtime >= this.flipDuration
  }
  get closing() { return this.chase - this.speed*Math.cos(this.yaw) }
  get stormSpeed() { return [20.9,22.2,24.1][this.trail.id] + (this.hard ? 3.4 : 0) }
  get win() { return this.status === 'finish' }

  private cue(text: string, sound: Sound, duration=1) {
    this.message = text
    this.messageUntil = this.time + duration
    this.play(sound)
  }

  private collide(text: string) {
    if (this.air) this.spoiled = true
    this.rampPress = 0
    if (this.grace > 0) return
    this.hits++
    this.speed = Math.min(this.speed, Math.max(6,this.speed * (this.hard ? .49 : .61)))
    this.chain = 0
    this.grace = 1.12
    this.crash = 1
    this.cue(text + ' · 减速','hurt',1.12)
  }

  private launch(ramp: boolean) {
    this.takeoff = this.time
    this.takeoffGrade = this.trail.grade(this.s)
    this.height = ramp ? 1.28 : .02
    this.vz = ramp ? 5.6 + this.speed * .052 : 5.55
    this.pending = 0
    this.onKicker = ramp
    this.spoiled = false
    this.rotating = ramp && this.rampPress > 0
    this.rampPress = 0
    this.play('power')
  }

  private lift(station:number) {
    return clamp((this.trail.grade(station) - this.takeoffGrade)*this.speed, -1.35, 1.35)
  }

  private fly(dt: number,action: boolean,overRock: boolean) {
    if (action && !this.rotating && !this.spoiled) this.rotating = true
    if (this.rotating) {
      this.rotation += TAU * dt / this.flipDuration
      if (this.rotation >= TAU) {
        this.pending++
        this.rotation = 0
        this.rotating = false
      }
    }
    // Ballistics measured along the local snow normal, with a limited
    // correction for terrain curving away from the takeoff tangent.
    this.vz -= 10.4 * dt
    this.height += (this.vz + this.lift(this.s)) * dt
    if (this.height > 0) return
    this.height = 0
    this.vz = 0
    this.jumpLock = .2
    this.impact = 1
    if (this.spoiled || overRock) {
      this.spoiled = false
    } else if (this.rotating && this.rotation < TAU * .94) {
      this.collide('翻转未收稳')
    } else if (this.time - this.takeoff > .38) {
      const turns = this.pending + Number(this.rotating)
      this.flips += turns
      const bonus = turns * (this.hard ? 650 : 480) + (this.onKicker ? 120 : 35)
      this.score += bonus
      this.cue((turns ? '后空翻 × ' + turns : '稳稳落地') + '  +' + bonus, turns?'loot':'hit')
      if (turns) this.speed += 2
    }
    this.rotation = 0
    this.rotating = false
    this.pending = 0
  }

  step(dt: number, input: Controls) {
    if (this.status !== 'race') return
    this.time += dt
    this.grace = Math.max(0,this.grace-dt)
    this.jumpLock = Math.max(0,this.jumpLock-dt)
    this.impact = Math.max(0,this.impact - dt*3)
    this.crash = Math.max(0,this.crash - dt*1.7)
    const t = this.trail
    const icy = t.icy(this.s)
    const grip = (icy ? .59 : 1) + this.gear[0]*.08
    const steer = clamp(input.steer,-1,1)
    const brake = input.brake && !this.air
    this.brake = approach(this.brake,Number(brake),10,dt)
    this.tuck = approach(this.tuck,Number(input.tuck && !brake && !this.air),8,dt)
    // Unweight the old edge first. Committing to the new edge still
    // requires grip, particularly on fast, icy traverses.
    const reversing = !this.air && steer*this.lean<0
    this.lean = approach(this.lean,steer,reversing ? 17 : 9,dt)
    const target = this.lean * (.83 + .19*this.brake - .08*this.tuck)
      + (this.hard ? 0 : .18 * t.yaw(this.s+4) * (1 - Math.abs(steer)))
    const skid = icy ? clamp((this.speed-16)/15,0,1)*(1-this.brake)*.18 : 0
    this.yaw = approach(this.yaw, target, this.air ? 1.2 : (5.6 + this.brake * 5) * grip * (1-skid),dt)
    const grade = t.grade(this.s)
    const drag = (.0083 - this.tuck*.0015 - this.gear[1]*.00019) * this.speed**2
    const drive = this.air ? 0 : 2.42 + 9.81*grade + 1.4*this.tuck + (icy?.24:0) - drag
      - this.lean**2 * (icy?.52:1.25) - this.brake*11
    this.speed = clamp(this.speed + drive*dt,4,39)
    const previous = this.s, previousX = this.x, previousHeight = this.height
    const distance = this.speed*dt
    const travel = Math.cos(this.yaw)*distance
    this.s = Math.min(t.info.length,this.s + travel)
    const fraction = this.s===t.info.length ? (this.s-previous)/travel : 1
    this.x += Math.sin(this.yaw)*distance*fraction
    const offset = this.offset
    if (Math.abs(offset) >= t.info.width-.45) {
      const sign = Math.sign(offset)
      this.x = t.center(this.s) + sign*(t.info.width-.49)
      this.yaw = t.yaw(this.s) - sign * .38
      this.collide('撞到雪堤')
    }

    // Judge crossings at the actual plane, including a rock encountered
    // on the touchdown tick, before banking any landing rewards.
    const f = this.next?.s<=this.s ? this.next : undefined
    const alpha = f ? clamp((f.s-previous)/(this.s-previous),0,1) : 0
    const crossing = previousX+(this.x-previousX)*alpha
    const onLine = !!f && Math.abs(crossing-t.center(f.s)-f.offset)<=f.radius
    this.rampPress = Math.max(0,this.rampPress-dt)
    if (this.air) this.fly(dt,input.action,onLine && f?.kind==='rock')
    else if (input.action && !this.crash && !this.jumpLock) {
      if (this.lip) this.rampPress = .16
      else this.launch(false)
    }

    if (f) {
      if (f.kind === 'gate') {
        if (onLine) {
          this.gates++
          this.chain++
          const bonus = 100 + Math.min(this.chain-1,5) * 25
          this.score += bonus
          this.cue(this.chain > 1 ? '连门 × ' + this.chain + '  +' + bonus : '过门  +' + bonus,'loot',.84)
        } else {
          this.chain = 0
          this.message = '漏门 · 连击重置'
          this.messageUntil = this.time + .78
        }
      } else if (f.kind === 'rock' && onLine && previousHeight+(this.height-previousHeight)*alpha < 1.3) {
        this.yaw = t.yaw(this.s) - Math.sign(f.offset)*.24
        this.collide('撞到岩石')
      } else if (f.kind === 'jump' && onLine && !this.air) {
        this.launch(true)
      }
      this.cursor++
    }

    this.chase = this.stormSpeed * Math.min(1,this.time/3)
    this.gap = Math.max(0,Math.min(140,this.gap + this.s - previous - this.chase*dt*fraction))
    if (this.gap<=0) {
      this.status='caught'
      this.play('lose')
    } else if (this.s>=t.info.length) {
      this.status='finish'
      this.score += Math.max(0,Math.round((t.info.par+32-this.time)*38)) + (this.hard?1800:1000)
      this.play('win')
    }
  }

}
