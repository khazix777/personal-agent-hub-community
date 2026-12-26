// Metres, seconds and clockwise radians. At yaw 0 the kart faces -Z.
// Original arcade baseline. The values describe this kart, not a measured vehicle.
export const DT = 1 / 120
export const baseline = Object.freeze({
  topSpeed: 52, acceleration: 22, turnRate: 1.08,
  driftMin: 14, driftRate: 1.91, driftGrip: 2.9, driftLoss: 19,
  tankRate: 0.063, nitroSpeed: 70, nitroTime: 3.2, miniTime: 0.32,
  miniWindow: 0.45
})
export type Tuning = { [K in keyof typeof baseline]: number }

export interface Input {
  steer: number // -1 left, +1 right
  throttle: boolean
  brake: boolean
  drift: boolean
  nitro: boolean
}

export interface Car {
  x: number
  z: number
  yaw: number
  vx: number
  vz: number
  speed: number // signed, negative in reverse
  yawRate: number
  slip: number // body yaw minus direction of travel (adjusted in reverse)
  drift: number // sign of the slide, independent of the current steering
  peakSlip: number
  cut: number
  drag: boolean
  charge: number
  tanks: number
  boost: number
  mini: number
  window: number
  combo: number
  comboTime: number
  wasThrottle: boolean
  wasShift: boolean
  wasNitro: boolean
  shiftBuffer: number
  miniBuffer: number
}

export function createCar(x: number, z: number, yaw: number): Car {
  return {
    x, z, yaw, vx: 0, vz: 0, speed: 0, yawRate: 0, slip: 0,
    drift: 0, peakSlip: 0, cut: 0, drag: false, charge: 0, tanks: 0,
    boost: 0, mini: 0, window: 0, combo: 0, comboTime: 0,
    wasThrottle: false, wasShift: false, wasNitro: false, shiftBuffer: 0, miniBuffer: 0
  }
}

function approach(value: number, target: number, step: number) {
  return value + Math.max(-step, Math.min(step, target - value))
}

function decay(seconds: number) {
  return seconds <= DT + 1e-10 ? 0 : seconds - DT
}

// Also useful after an external kart-to-kart impulse.
export function syncVelocity(car: Car) {
  // Rebounds can push a kart backwards. Do not interpret this as 180° slip.
  const forward = car.vx * Math.sin(car.yaw) - car.vz * Math.cos(car.yaw)
  const sign = forward < 0 ? -1 : 1
  car.speed = Math.hypot(car.vx, car.vz) * sign
  const angle = car.yaw - Math.atan2(sign * car.vx, -sign * car.vz)
  car.slip = car.speed ? Math.atan2(Math.sin(angle), Math.cos(angle)) : 0
}

function fireMini(car: Car, t: Tuning) {
  if (!car.window || !car.miniBuffer) return
  car.window = car.miniBuffer = 0
  car.mini = t.miniTime
  car.combo++
  car.comboTime = 1.1
}

function endSlide(car: Car, t: Tuning) {
  if (car.peakSlip >= 0.125 && car.speed >= t.driftMin * 0.75) {
    car.window = t.miniWindow
    fireMini(car, t)
  }
  car.drift = car.peakSlip = 0
  car.drag = false
}

function controls(car: Car, input: Input, steer: number, t: Tuning) {
  car.window = decay(car.window)
  car.mini = decay(car.mini)
  car.boost = decay(car.boost)
  car.comboTime = decay(car.comboTime)
  car.cut = decay(car.cut)
  if (!car.comboTime) car.combo = 0

  const accelerating = input.throttle && !input.brake
  if (accelerating && input.nitro && !car.wasNitro && car.tanks && !car.boost) {
    car.tanks--
    car.boost = t.nitroTime
  }
  // A release and new press can spend the previous drift's window DURING
  // the next slide. Holding the throttle cannot spend the same window twice.
  car.miniBuffer = accelerating ? decay(car.miniBuffer) : 0
  const recovering = car.drift * steer < 0 || car.drift * car.yawRate < 0 || (car.cut && car.drift)
  if (accelerating && !car.wasThrottle && (car.window || recovering)) {
    // At most four ticks early during recovery, never from simply holding Up.
    car.miniBuffer = 5 * DT
    fireMini(car, t)
  }

  // A small input buffer tolerates Shift arriving before the direction.
  car.shiftBuffer = !input.drift ? 0 : car.wasShift ? decay(car.shiftBuffer) : 0.09
  if (car.shiftBuffer && Math.abs(steer) > 0.2 && !input.brake && car.speed >= t.driftMin) {
    const direction = Math.sign(steer)
    if (car.drift * direction < 0 && car.peakSlip >= 0.125) {
      car.cut = 0.4
    } else {
      // The tail may still be settling when the next same-side tap arrives.
      if (car.drift === direction && car.yawRate * direction < 0 && Math.abs(car.slip) < 0.22) {
        endSlide(car, t)
      }
      if (!car.drift) {
        car.drift = direction
        // Breaking rear traction gives a short yaw impulse, especially after countersteer.
        car.yawRate = direction * t.driftRate * 0.96
        car.cut = 0
      }
    }
    car.shiftBuffer = 0
  }
  car.wasThrottle = input.throttle
  car.wasShift = input.drift
  car.wasNitro = input.nitro
}

function turn(car: Car, steer: number, input: Input, t: Tuning) {
  const v = Math.abs(car.speed)
  const ratio = v / t.topSpeed
  const normal = t.turnRate * (1.55 - 0.55 * Math.min(1.2, ratio))
  let rate = normal * steer * Math.sign(car.speed)
  let response = 18
  let grip = 21 - Math.min(10, ratio * 8)
  if (car.drift) {
    const cutting = car.cut > 0
    const counter = steer * car.drift < -0.05
    grip = t.driftGrip * (1.6 - Math.min(0.74, ratio * 0.6))
    car.drag = !counter && !cutting && car.boost > 0 && input.throttle && !input.drift
      && !input.brake && Math.abs(steer) < 0.25 && car.slip * car.drift > 0.13
    if (counter || cutting) {
      // Opposite Shift snaps the nose back faster than countersteering alone.
      rate = cutting ? -car.drift * 5 : steer * 2.35
      response = cutting ? 62 : 32
      grip *= cutting ? 1.15 : 1.6
    } else if (car.drag) {
      // With nitro, a straight throttle carries a shallow slide.
      rate = car.drift * grip * 0.30 + steer
    } else {
      rate = steer * t.driftRate
      if (!steer) grip *= 1.8
    }
  }
  car.yawRate += (rate * Math.min(1, v / 8) - car.yawRate) * response * DT
  car.yaw += car.yawRate * DT
  // Velocity follows the body with finite grip, independently of yaw.
  car.slip = (car.slip + car.yawRate * DT) * (1 - grip * DT)
}

function accelerate(car: Car, input: Input, t: Tuning) {
  let speed = car.speed
  if (input.brake) {
    speed = approach(speed, input.throttle ? 0 : -10, (speed > 0 ? 35 : 8) * DT)
  } else if (input.drift && !car.drift && !input.steer) {
    speed = approach(speed, 0, 17 * DT)
  } else if (input.throttle || car.boost || car.mini) {
    const target = car.boost ? t.nitroSpeed : car.mini ? t.topSpeed + 9 : t.topSpeed
    const fraction = Math.max(0, speed / target)
    const power = car.boost ? 40 - 26 * fraction ** 3 : car.mini ? 29 : t.acceleration * (1 - 0.76 * fraction)
    speed = approach(speed, target, (speed > target ? 15 : power) * DT)
  } else {
    speed = approach(speed, 0, 7 * DT)
  }
  if (car.drift && speed < t.driftMin * 0.75) {
    car.speed = speed
    endSlide(car, t)
  } else if (car.drift) {
    const side = Math.abs(Math.sin(car.slip))
    const loss = t.driftLoss * (0.24 + 1.22 * side) * speed / t.topSpeed
    speed = Math.max(0, speed - loss * DT * (car.drag ? 0.32 : 1))
    car.peakSlip = Math.max(car.peakSlip, car.slip * car.drift)
    // Charge is proportional to real lateral travel, not time holding Shift.
    if (car.tanks < 2) {
      car.charge += side * speed * t.tankRate * DT
      if (car.charge >= 1) {
        car.charge--
        car.tanks++
      }
    }
    if (car.slip * car.drift <= 0.055 && (car.cut || input.steer * car.drift <= 0)) endSlide(car, t)
  }
  car.speed = speed
}

export function drive(car: Car, input: Input, tuning?: Partial<Tuning>) {
  const t = tuning ? { ...baseline, ...tuning } : baseline
  const steer = Math.max(-1, Math.min(1, input.steer))
  syncVelocity(car)
  controls(car, input, steer, t)
  turn(car, steer, input, t)
  accelerate(car, input, t)
  const bearing = car.yaw - car.slip
  car.vx = Math.sin(bearing) * car.speed
  car.vz = -Math.cos(bearing) * car.speed
  car.x += car.vx * DT
  car.z += car.vz * DT
}

// Unit normal points into the drivable surface. Ignore separating contacts.
export function impact(car: Car, nx: number, nz: number) {
  const inward = car.vx * nx + car.vz * nz
  if (inward >= 0) return
  const retention = 1 - Math.min(0.34, -inward * 0.016)
  car.vx = (car.vx - inward * nx) * retention - 0.12 * inward * nx
  car.vz = (car.vz - inward * nz) * retention - 0.12 * inward * nz
  syncVelocity(car)
  // Align glancing hits to the wall. Head-on hits require steering or reverse.
  if (Math.abs(car.slip) < 1.4) {
    car.yaw -= car.slip * 0.86
    car.slip *= 0.14
  }
  car.drift = car.peakSlip = car.cut = car.shiftBuffer = car.miniBuffer = 0
  car.drag = false
  if (inward < -3) {
    car.boost = car.window = car.mini = car.comboTime = car.combo = 0
  }
}
