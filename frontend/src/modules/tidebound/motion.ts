import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three'
import type { Pose } from './figures.ts'

const { sin, cos, PI } = Math
const blend = (a: number, b: number, w: number) => a + (b - a) * w
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))

export function runnerMotion(hip:Bone, body:Bone, head:Bone, pony:Bone, tip:Bone,
  ribbons:{base:Bone,end:Bone,s:number}[],
  sides:{s:number, thigh:Bone, shin:Bone, boot:Bone, upper:Bone, fore:Bone}[]) {
  // One stride, opposite legs offset by a half-cycle. Angles are radians.
  const thighKeys = [.81, .43, .26, -.19, -.63, -.48, .24, 1.04]
  const kneeKeys = [-.68, -.41, -.57, -.34, -.61, -1.46, -2.03, -1.77]
  const soleKeys = [-.18, .01, -.01, -.36, -1.12, -1.49, -1.2, -.51]
  const heightKeys = [.994, .93, .931, .941, .994, .93, .931, .941]
  function sample(keys: number[], f: number) {
    const i = Math.floor(f)
    const u = f - i
    const a = keys[(i + 7) & 7], b = keys[i & 7], c = keys[(i + 1) & 7], d = keys[(i + 2) & 7]
    return b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
  }

  // Projection onto the floor uses each boot's actual local vertices, including
  // the bevel and lifted toe. Build once, then rotate a single up-vector down
  // the leg chain instead of deforming the entire mesh every frame.
  const skin = hip.parent as SkinnedMesh
  const { position, skinIndex } = skin.geometry.attributes
  const soles = sides.map(({ boot }) => {
    const index = skin.skeleton.bones.indexOf(boot)
    const points: Vector3[] = []
    for (let j = 0; j < position.count; ++j) {
      if (skinIndex.getX(j) !== index) continue
      points.push(new Vector3().fromBufferAttribute(position, j)
        .applyMatrix4(skin.bindMatrix).applyMatrix4(skin.skeleton.boneInverses[index]))
    }
    return points
  })
  const up = new Vector3(), inverse = new Quaternion()
  function localUp(bone: Bone) {
    return up.applyQuaternion(inverse.copy(bone.quaternion).conjugate())
  }
  function support(i: number) {
    const { thigh, shin, boot } = sides[i]
    up.set(0, 1, 0)
    const ankle = localUp(hip).dot(thigh.position) + localUp(thigh).dot(shin.position)
      + localUp(shin).dot(boot.position)
    localUp(boot)
    let bottom = 0
    for (const point of soles[i]) bottom = Math.min(bottom, up.dot(point))
    return -ankle - bottom
  }

  function pose(t: number, action: Pose, progress = 0, direction = 0) {
    const phase = t * 3.65 * PI
    const u = clamp(progress)
    const run = action === 'idle' ? 0 : 1
    // Tuck before reaching the upper rail, then extend after clearing its trim.
    const rise = action === 'jump' ? ease(9 * u) * ease(9 * (1 - u)) : 0
    // Reverse the arm drive on descent and unfold the trailing knee for landing.
    const drive = rise * cos(PI * u)
    // The judge accepts .05–.96 of the slide. Tuck at entry, then extend the
    // leading leg, keeping the other knee bent for the push off the heel.
    const slide = action === 'slide' ? ease(u / .06) * ease((1 - u) / .052) : 0
    const tuck = slide * (1 - slide)
    const reach = slide * ease((u - .05) / .18) * ease((.96 - u) / .24)
    const trip = action === 'stumble' ? sin(u * PI) : 0
    const fall = action === 'caught' ? ease(u) : 0
    const bank = Math.max(-1, Math.min(1, direction)) *
      (action === 'turn' ? sin(u * PI) : .25 * (1 - slide - fall))
    const gait = run * (1 - Math.max(rise, slide, fall))
    const stride = phase * 4 / PI
    const sway = gait * sin(phase)
    const breath = run ? sin(phase * 2) : sin(t * 3)
    hip.position.set(.027 * sway + .071 * bank,
      blend(.966, sample(heightKeys, stride), gait) - .54 * slide - .236 * reach - .49 * fall - .157 * trip, 0)
    hip.rotation.set(0, -.11 * cos(phase) * gait, -.041 * sway)
    body.rotation.set(-.036 - .18 * run + .13 * drive + 1.39 * slide - .07 * reach - .59 * trip - .62 * fall + .021 * breath,
      .30 * cos(phase) * gait - .16 * bank + .19 * rise + .13 * slide, -.35 * bank + .26 * trip)
    head.rotation.set(.05 + .13 * run - .76 * slide + .19 * trip - .28 * fall,
      -.19 * cos(phase) * gait - .24 * bank + .12 * sin(1.6 * t) * (1 - run), .15 * bank)
    pony.rotation.set(-.36 * run + .19 * sin(phase * 2) - .29 * rise - .5 * slide + .8 * fall, .21 * sin(phase), .19 * bank)
    tip.rotation.set(.3 * cos(phase * 2) - .21 * run, .16 * cos(phase), 0)
    for (const { base, end, s } of ribbons) {
      base.rotation.set(.68 * (1 - run) - .12 + .14 * sin(phase + s) - 1.41 * slide + .49 * fall,
        .19 * bank + .12 * cos(phase + s) + .24 * s * (1 - run + fall), .09 * cos(phase * 2))
      end.rotation.set(.25 * sin(phase * 2 - .5 * s) - .12 * slide, .18 * cos(phase - s), .32 * sin(phase))
    }
    for (let index = 0; index < sides.length; ++index) {
      const { s, thigh, shin, boot, upper, fore } = sides[index]
      const f = stride + (s > 0 ? 4 : 0)
      const lead = s < 0
      const a = blend(.055, sample(thighKeys, f), gait) + (lead ? 1.31 : -.39) * rise
        + (lead ? .29 : -.17) * drive + 1.7 * slide + (lead ? -.20 : .43) * reach + .52 * trip + (lead ? 1.44 : -.03) * fall
      const k = Math.max(-2.38, blend(-.105, sample(kneeKeys, f), gait) - (lead ? 1.12 : 1.45) * rise
        - (lead ? .22 : -.43) * drive - (lead ? 1.24 : 2.03) * slide + (lead ? 1.19 : .64) * reach - 1.55 * tuck - .89 * trip - 1.44 * fall)
      thigh.rotation.set(a, .07 * s, s * (.042 + .09 * slide) + .13 * bank)
      shin.rotation.x = k
      boot.rotation.x = blend(0, sample(soleKeys, f), gait) - a - k - (lead ? .1 : 1.51) * rise
        + (lead ? .17 : .23) * drive + (lead ? .32 : -.16) * slide + (lead ? .8 : .6) * reach - .63 * trip - (lead ? 0 : 2.38) * fall
      hip.position.y = Math.max(hip.position.y, support(index))
      // Opposite arm and knee drive together. Open the elbow behind the
      // hip, then draw the forearm in as the hand passes the sternum.
      const swing = s * cos(phase + .13)
      upper.rotation.set(-.18 + gait * (.78 * swing - .10)
        + (lead ? -.84 : 1.2) * rise + .5 * s * drive + .04 * slide + .64 * trip
        + (lead ? .84 : .32) * fall, 0,
        s * (.155 + .055 * gait + .021 * breath + .42 * rise - .19 * drive + .59 * slide
          + .68 * trip + Math.abs(bank) * .38))
      fore.rotation.set(.28 + (1.12 + .35 * swing) * gait + (lead ? .22 : .74) * rise
        + .2 * s * drive - .04 * slide - .56 * trip + (lead ? .08 : .26) * fall,
        -.16 * s, -s * (.15 + .07 * gait * swing))
    }
  }
  pose(0, 'idle')
  return pose
}
