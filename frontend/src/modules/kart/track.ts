// Metres in the ground plane. Clockwise yaw from -Z; a positive offset is right.
export interface Point { x: number; z: number; yaw: number }
export interface Track {
  mode: 'race' | 'practice'
  points: Point[]
  length: number
  halfWidth: number
}

export function createTrack(mode: Track['mode']): Track {
  // Lay out tangent lines and circular arcs first, then resample at even distances
  // so physics, route preview, scenery and AI all share the same centre line.
  const pieces: { end: number; at: (s: number) => Point }[] = []
  let cursor = { x: 0, z: 0, yaw: 0 }
  let length = 0
  function add(distance: number, at: (s: number) => Point) {
    length += distance
    pieces.push({ end: length, at })
    cursor = at(distance)
  }
  function straight(distance: number) {
    const { x, z, yaw } = cursor
    add(distance, s => ({ x: x + s * Math.sin(yaw), z: z - s * Math.cos(yaw), yaw }))
  }
  function bend(degrees: number, radius: number) {
    const { x, z, yaw } = cursor
    const r = Math.sign(degrees) * radius
    add(r * degrees * Math.PI / 180, s => ({
      x: x + r * (Math.cos(yaw) - Math.cos(yaw + s / r)),
      z: z + r * (Math.sin(yaw) - Math.sin(yaw + s / r)),
      yaw: yaw + s / r,
    }))
  }

  if (mode === 'practice') {
    straight(210)
    bend(180, 84)
    straight(310)
    bend(180, 84)
  } else {
    straight(145)
    bend(90, 72)
    straight(130)
    bend(135, 68)
    straight(20)
    bend(-135, 54)
    straight(115)
    bend(180, 49)
    straight(110)
    bend(-45, 65)
    bend(45, 65)
    straight(cursor.x - 72)
    bend(90, 72)
  }
  straight(cursor.z)

  let part = 0
  const count = Math.ceil(length / 2)
  const points = Array.from({ length: count }, (_, i) => {
    const s = i * length / count
    while (s > pieces[part].end) part++
    return pieces[part].at(s - (part === 0 ? 0 : pieces[part - 1].end))
  })
  return { mode, points, length, halfWidth: mode === 'practice' ? 26 : 11 }
}

export function sample(track: Track, progress: number): Point {
  const n = track.points.length
  const index = progress / track.length * n
  const base = Math.floor(index)
  const t = index - base
  const i = ((base % n) + n) % n
  const a = track.points[i], b = track.points[(i + 1) % n]
  // The seam is on the straight. Unwrap it before interpolating the heading.
  const yaw = i === n - 1 ? 2 * Math.PI : b.yaw
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + (yaw - a.yaw) * t }
}
