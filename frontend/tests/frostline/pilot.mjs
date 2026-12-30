// One route-independent controller. Aim partway toward each gate, take
// the common opening through the crystals, and reserve side launches for
// the aggressive line. The central line still takes ordinary ski jumps.
export function createPilot(trail, aggressive) {
  const marks = [{s:0, offset:0}]
  for (const f of trail.features) {
    let offset = 0
    if (f.kind === 'gate') offset = .32 * f.offset
    if (f.kind === 'launch' && aggressive) offset = Math.sign(f.offset) * 3.6
    if (f.kind === 'thread' && trail.mode === 'hunt') {
      offset = Math.sign(f.offset) * (Math.abs(f.offset) > 4.5 ? 4.6 : 4.2)
    }
    marks.push({s:f.s, offset})
  }
  marks.push({s:trail.info.length, offset:0}, {s:trail.info.length+90, offset:0})

  let cursor = 1, jumps = 0, flying = false
  function target(s) {
    // Landing shortens the look-ahead, sometimes across the previous mark.
    while (cursor > 1 && marks[cursor-1].s > s) cursor--
    while (marks[cursor].s < s) cursor++
    const a = marks[cursor-1], b = marks[cursor]
    return trail.center(s) + a.offset + (b.offset-a.offset) * ((s-a.s)/(b.s-a.s))
  }
  return run => {
    // Aim farther ahead during flight, when yaw responds more slowly.
    const look = Math.max(7, run.speed * (run.air ? .65 : .42))
    const aim = Math.atan((target(run.s+look)-run.x)/look)
    const command = run.air ? (aim-.55*run.yaw)/.28 : (aim-.3*run.yaw)/.5
    const limit = run.air ? .8 : 1
    const steer = Math.max(-limit, Math.min(limit, command))
    const takeoff = run.air && !flying
    if (takeoff) jumps++
    flying = run.air
    const pulse = aggressive && takeoff
    return {
      steer, tuck:true, brake:false,
      action: pulse && run.canFlip,
      spin: pulse ? (jumps%2 ? 1 : -1) : undefined,
      pose: run.air && run.flightAge < .42 ? (jumps%2 ? 'cross' : 'grab') : undefined,
    }
  }
}
