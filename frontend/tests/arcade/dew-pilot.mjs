// A reproducible, player-legal build order: line up a producer column and
// match early lanes to their first wave, then reinforce water and boss lanes.
function buildOrder(index, l) {
  const has = id => l.recommended.includes(id)
  const rows = Array.from(new Set(l.waves.flatMap(w => w.spawns.map(s => s.row))))
  const order = []
  function put(id,row,col) { if(has(id)) order.push([id,row,col]) }
  if (index === 0) {
    for (const row of rows) put(1,row,1)
    return order
  }
  const bossRows = l.waves.flatMap(w => w.spawns.filter(s => l.boss === s.id).map(s => s.row))
  const priority = Array.from(new Set([...bossRows,...l.water,...rows]))
  if (has(15)) {
    put(0,2,0)
    put(15,2,1)
    put(7,1,2)
    put(7,3,2)
    put(0,1,0)
    put(0,3,0)
    put(15,1,1)
    put(0,0,0)
    put(0,4,0)
    put(15,3,1)
    put(15,0,1)
    for (const row of bossRows) put(8,row,3)
    put(15,4,1)
    for (const row of bossRows) put(8,row,4)
    for (const row of priority) put(13,row,5)
    return order
  }
  const producerRows = [2,1]
  for (const [n,row] of rows.entries()) {
    if (n < 2) put(0,producerRows[n],0)
    put(1,row,1)
  }
  put(0,3,0)
  if (l.chapter >= 3) for (const row of [1,3]) put(7,row,2)
  if (index >= 2) {
    put(0,0,0)
    put(0,4,0)
  }
  if (l.chapter < 3 && l.foes.includes(3)) for (const row of [1,3]) put(7,row,2)
  for (const row of [1,3]) put(5,row,3)
  put(14,2,2)
  const attack = [11,13,12,8,10,4,5,3,1].find(has)
  for (const r of priority) {
    if (bossRows.includes(r)) {
      if (has(9)) put(9,r,6)
      else if (has(2)) put(2,r,6)
      put(has(12) ? 12 : attack,r,5)
    }
    put(attack,r,4)
  }
  for (const r of priority) {
    if (bossRows.includes(r)) continue
    if (has(9)) put(9,r,6)
    else if (has(2)) put(2,r,6)
    else put(attack,r,5)
  }
  return order
}
export function pilot(b, stage, { plant, collect, step }, manual=true) {
  const order = buildOrder(b.level, stage)
  let n = 0, tick = 0
  return dt => {
    if (tick % 120 === 0 && order[n] && plant(b,...order[n])) n++
    if (manual && tick % 360 === 0) for (const d of [...b.drops]) collect(b,d.x,d.y)
    step(b,dt)
    tick++
  }
}
