import { Trail, clamp, launchHeight, threadEdge, threadHeight } from './trail.ts'

export type Controls = { steer: number, tuck: boolean, brake: boolean, action: boolean, spin?: Direction, pose?: PoseKey }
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
  readonly freeride: boolean
  readonly stormSpeed: number
  private routine?: Routine
  status: 'race' | 'finish' | 'caught' | 'timeout' = 'race'
  message = ''
  messageUntil = 0
  private pending = 0
  private grace = 0
  private jumpLock = 0
  private takeoff = 0
  takeoffPitch=0
  private takeoffGrade = 0
  private onKicker = false
  private rampPress = 0
  private rampSpin?:Direction
  private spinBuffer=0
  private spoiled = false
  readonly trail: Trail
  readonly hard: boolean
  readonly gear: number[]
  private play: (sound: Sound) => void

  constructor(trail: Trail, hard: boolean, gear: number[], play: (name: Sound) => void = () => {}) {
    this.trail = trail
    this.freeride = trail.mode !== 'race'
    this.stormSpeed = [20.9,22.2,24.1][trail.id] + (hard ? 3.4 : 0)
    this.hard = hard
    this.gear = [...gear]
    this.play = play
    this.gap = trail.mode==='hunt' ? 140 : hard ? 76 : 104
    this.yaw = trail.yaw(0)
  }

  // A classic run never needs a challenge scorecard.
  get tricks() { return this.routine ??= new Routine() }
  get remaining() {
    return Math.max(0,this.trail.info.par+(this.hard?-3:4)+this.tricks.bonusTime-this.time)
  }
  get stars() {
    const {points,best,pro,gems,sets}=this.tricks
    if(this.trail.mode==='hunt') return gems>=9 && sets ? 3 : gems>=6 ? 2 : gems>=3 ? 1 : 0
    return points>=4800 && best>=4 && pro ? 3 : points>=2400 && best>=3 ? 2 : points>=1200 ? 1 : 0
  }
  get offset() { return this.x - this.trail.center(this.s) }
  get next() { return this.trail.features[this.cursor] }
  get lip() {
    const kind = this.next?.kind
    if (kind !== 'jump' && kind !== 'launch') return 0
    return this.trail.lip(this.s,this.offset,this.cursor)
  }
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
  get win() { return this.status === 'finish' }

  private cue(text: string, sound: Sound, duration=1) {
    this.message = text
    this.messageUntil = this.time + duration
    this.play(sound)
  }

  private collide(text: string) {
    if (this.air) this.spoiled = true
    this.rampPress = 0
    this.rampSpin=undefined
    this.spinBuffer=0
    if (this.grace > 0) return
    this.hits++
    this.speed = Math.min(this.speed, Math.max(6,this.speed * (this.hard ? .49 : .61)))
    this.chain = 0
    this.grace = 1.12
    this.crash = 1
    if(this.freeride) {
      const lost=this.tricks.breakChain(240)
      this.score=Math.max(0,this.score-lost)
      this.tricks.bonusTime-=2
      const penalty=this.trail.mode==='hunt' ? '−2 秒' : lost ? '−'+lost+' 分' : '断连'
      this.cue(text+' · '+penalty,'hurt',1.12)
    } else this.cue(text + ' · 减速','hurt',1.12)
  }

  private launch(ramp: boolean,pro=false,spin?:Direction) {
    this.takeoff = this.time
    this.takeoffPitch=pro ? .29 : ramp ? .23 : 0
    this.takeoffGrade = this.trail.grade(this.s)
    this.height = pro ? launchHeight : ramp ? 1.28 : .02
    this.vz = pro ? 7.2 + this.speed*.055 : ramp ? 5.6 + this.speed*.052 : 5.55
    this.pending = 0
    this.onKicker = ramp
    this.spoiled = false
    if(this.freeride) this.tricks.start(this.s,this.time,pro,spin || this.rampSpin)
    this.rotating = ramp && this.rampPress > 0
    this.spinBuffer=0
    this.rampSpin=undefined
    this.rampPress = 0
    this.play('power')
  }

  private lift(station:number) {
    return clamp((this.trail.grade(station) - this.takeoffGrade)*this.speed, -1.35, 1.35)
  }

  private fly(dt: number,input: Controls,overRock: boolean) {
    if(this.freeride) this.tricks.advance(dt,this.spoiled ? {} : input)
    const action=input.action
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
    } else if (this.freeride && this.tricks.risk) {
      this.collide(this.tricks.risk)
    } else if (this.freeride) {
      const turns=this.pending+Number(this.rotating)
      const earned=this.tricks.bank(this.s,this.time,turns,this.lean,this.yaw-this.trail.yaw(this.s),this.hard)
      if(earned) {
        this.flips+=turns
        this.score+=earned.points
        const feedback=this.trail.mode==='hunt' ? earned.hunt : earned.text
        this.cue(feedback,earned.points?'loot':'hit',1.25)
      } else this.cue('稳稳落地','hit',.7)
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
    if (this.routine?.combo && this.time > this.routine.chainUntil) this.routine.combo = 0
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
    const error=f ? Math.abs(crossing-t.center(f.s)-f.offset) : Infinity
    const onLine=!!f && error<=f.radius
    const pillar=f?.kind==='thread' && !onLine && error<=threadEdge
    const rock=onLine && f?.kind==='rock'
    const spin=this.freeride ? input.spin : undefined
    this.rampPress = Math.max(0,this.rampPress-dt)
    if (this.spinBuffer > 0) {
      this.spinBuffer = Math.max(0,this.spinBuffer-dt)
      if (!this.spinBuffer) this.rampSpin = undefined
    }
    if (this.air) this.fly(dt,input,rock || pillar)
    else if ((input.action || spin) && !this.crash && !this.jumpLock) {
      if (this.lip || ((f?.kind==='launch'||f?.kind==='jump') && onLine)) {
        if(input.action) this.rampPress=.16
        if(spin) {this.rampSpin=spin; this.spinBuffer=.24}
      } else this.launch(false,false,spin)
    }

    if (f) {
      if (f.kind === 'gate') {
        if (onLine) {
          this.gates++
          this.chain++
          const gate=this.chain>1 ? '连门 × '+this.chain : '过门'
          const bonus=this.freeride ? 0 : 100 + Math.min(this.chain-1,5) * 25
          this.score += bonus
          this.cue(bonus ? gate+'  +'+bonus : gate,'loot',.84)
        } else {
          this.chain = 0
          this.message = '漏门 · 连击重置'
          if(this.freeride) {
            const lost=this.tricks.breakChain(120)
            this.score=Math.max(0,this.score-lost)
            this.tricks.bonusTime--
            this.message=this.trail.mode==='hunt'?'漏门 · −1 秒':'漏门 · 断连'+(lost?' −'+lost:'')
          }
          this.messageUntil = this.time + .78
        }
      } else if (f.kind === 'rock' && onLine && previousHeight+(this.height-previousHeight)*alpha < 1.3) {
        this.yaw = t.yaw(this.s) - Math.sign(f.offset)*.24
        this.collide('撞到岩石')
      } else if ((f.kind==='jump' || f.kind==='launch') && onLine && !this.air) {
        this.launch(true,f.kind==='launch')
      } else if(f.kind==='thread') {
        const low=previousHeight+(this.height-previousHeight)*alpha<threadHeight
        if(onLine && low) {
          this.tricks.crystal(t.features[this.cursor-1]?.kind!=='thread',this.time)
          const sweep=this.tricks.sweep===3
          const cue=t.mode==='hunt' ? (sweep?'三晶全收 · +3 秒':'晶石 +1 · +1 秒')
            : (sweep?'三晶全收 · 下招 ×1.5':'采晶 '+this.tricks.sweep+'/3')
          this.cue(cue,'loot',.85)
        } else {
          this.tricks.sweep=0
          if(pillar && low) {
            this.yaw=t.yaw(this.s)-Math.sign(f.offset)*.24
            this.collide('撞到岩柱')
          }
        }
      }
      this.cursor++
    }

    if(t.mode!=='hunt') {
      this.chase = this.stormSpeed * Math.min(1,this.time/3) * (t.mode==='style' ? .83 : 1)
      this.gap = Math.max(0,Math.min(140,this.gap + this.s - previous - this.chase*dt*fraction))
    }
    if(t.mode==='hunt' && this.remaining<=0) {
      this.status='timeout'
      this.play('lose')
    } else if (this.gap<=0) {
      this.status='caught'
      this.play('lose')
    } else if (this.s>=t.info.length) {
      this.status='finish'
      this.score += Math.max(0,Math.round((t.info.par+32-this.time)*38)) + (this.hard?1800:1000)
      this.play('win')
    }
  }

}

// A flight is a single wager. Only touchdown can bank it. A pulse starts
// one full spin, whereas a grab or cross must be held and then released.
type PoseKey = 'grab' | 'cross'
type Direction = -1 | 1
export const spinPeriod = .76
const holdTime = {grab:.22, cross:.30}
const resetTime = {grab:.12, cross:.16}
const names = {grab:'抓板', cross:'交叉板'}
const spinName = (dir:number) => dir<0 ? '左旋' : '右旋'

export class Routine {
  points=0
  combo=0
  best=0
  clean=0
  pro=0
  gems=0
  sweep=0
  sets=0
  chargeUntil=0
  chainUntil=0
  bonusTime=0
  spin=0
  grab=0
  cross=0
  direction:Direction|0=0
  hold?:PoseKey
  elapsed=0
  release=1
  pose?:PoseKey
  isPro=false
  private turns=0
  private spinSide=0
  private recovery=1
  private repeated=0
  private previous=''
  private launchStation=0
  private liftOff=0

  start(s:number,time:number,pro:boolean,spin?:Direction) {
    this.launchStation=s
    this.liftOff=time
    this.isPro=pro
    this.turns=this.spin=this.spinSide=this.elapsed=this.grab=this.cross=0
    this.direction=spin || 0
    this.pose=this.hold=undefined
    this.release=this.recovery=1
  }
  advance(dt:number,cmd:Pick<Controls,'pose'|'spin'>) {
    if (!this.direction && cmd.spin && this.turns<2 && (!this.turns || cmd.spin===this.spinSide)) this.direction=cmd.spin
    if (this.direction) {
      this.spin+=this.direction*TAU*dt/spinPeriod
      this.recovery=0
      if(Math.abs(this.spin)>=TAU) {
        this.turns++
        this.spinSide=this.direction
        this.direction=0
        this.spin=0
      }
    } else this.recovery+=dt

    // Commit to one pose per jump. Switching grips cannot stack points.
    const pose=cmd.pose
    if (this.hold && this.hold!==pose) {
      this.hold=undefined
      this.elapsed=0
    }
    if (pose && (!this.pose || this.pose===pose)) {
      if(!this.hold && !this.grab && !this.cross) this.hold=pose
      if (this.hold) {
        this.elapsed+=dt
        this.release=0
        if(this.elapsed>=holdTime[pose]) this.pose=pose
      }
    } else this.release+=dt
    this.grab=clamp(this.grab+dt*(this.hold==='grab'?6:-9),0,1)
    this.cross=clamp(this.cross+dt*(this.hold==='cross'?4.6:-7),0,1)
  }
  get held() { return this.hold && this.elapsed>=holdTime[this.hold] }
  get risk() {
    if (this.direction && Math.abs(this.spin)<TAU*.94) return '旋转未收稳'
    if (this.pose && this.release<resetTime[this.pose]) return '松板太晚'
    return ''
  }
  get label() {
    if(this.hold) return names[this.hold]+(this.held?' · 松开！':' · 按住')
    if(this.direction) return spinName(this.direction)+' '+Math.round(Math.abs(this.spin)*180/Math.PI)+'°'
    if(this.pose) return names[this.pose]+' · 已收板'
    if(this.turns) return spinName(this.spinSide)+' '+this.turns*360+'°'
    return ''
  }
  breakChain(cost:number) {
    this.combo=0
    this.chargeUntil=0
    this.chainUntil=0
    const lost=Math.min(this.points,cost)
    this.points-=lost
    return lost
  }
  crystal(first:boolean,time:number) {
    this.sweep=first ? 1 : this.sweep+1
    this.gems++
    this.bonusTime+=1
    if(this.sweep===3) {
      this.sets++
      this.bonusTime+=2
      this.chargeUntil=time+12
    }
  }
  bank(s:number,time:number,flips:number,lean:number,bearing:number,hard:boolean) {
    const spins=this.turns+Number(!!this.direction)
    const side=this.direction || this.spinSide
    const moves=[]
    if(spins) moves.push(spinName(side)+spins*360)
    if(flips) moves.push(flips===1?'空翻':'双翻')
    if(this.pose) moves.push(names[this.pose])
    if(!moves.length || s-this.launchStation<7 || time-this.liftOff<.38) return
    const key=moves.join('＋')
    this.repeated=key===this.previous?Math.min(3,this.repeated+1):0
    this.previous=key
    const clean=Math.abs(lean)<.85 && Math.abs(bearing)<.5 &&
      this.recovery>=.06 && (!this.pose || this.release>=resetTime[this.pose]+.06)
    const charged=time<this.chargeUntil
    this.chargeUntil=0
    const fresh=clean && !this.repeated
    this.combo=fresh ? Math.min(9,this.combo+1) : 0
    this.best=Math.max(this.best,this.combo)
    this.chainUntil=time+10
    if(fresh) {
      this.clean++
      if(this.isPro) { this.pro++; this.bonusTime+=1.5 }
    }
    const risk=spins*340 + flips*410 + (this.pose==='grab'?260:this.pose?360:0)
    const points=Math.round(risk*(1+(moves.length-1)*.25)*(this.isPro?1.5:1)*(charged?1.5:1)
      *(hard?1.2:1)*(clean?1:.55)*(1+Math.max(0,this.combo-1)*.15)*[1,.45,.15,0][this.repeated])
    this.points+=points
    const grade=this.repeated?'重复':clean?'干净':'偏刃'
    return {
      points,text:key+' · '+grade+' +'+points,
      hunt:key+' · '+grade+(fresh && this.isPro?' +1.5 秒':'')
    }
  }
}
