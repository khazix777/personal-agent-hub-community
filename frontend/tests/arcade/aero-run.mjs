// Run from the repository root. Optional first argument points at another
// revision's aero directory, so the same pilot can be run against both engines.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { STEP } from '../../src/modules/arcade/clock.ts'

const dir = process.argv[2] || 'frontend/src/modules/aero'
const { Flight } = await import(pathToFileURL(resolve(dir, 'flight.ts')))
const { freshProfile, routes } = await import(pathToFileURL(resolve(dir, 'hangar.ts')))
const seeds = [7, 17, 42, 73, 131, 256, 399, 784, 913, 2026]

function trial(index, seed, level, hard, style, frame = 0, cannon = 0) {
  let damage = 0, hits = 0, peak = 0, spawned = 0
  const p = { ...freshProfile(), hard, frame, cannon, hull:level, gun:level, wing:level, rocket:level }
  const g = new Flight(p, index, seed, id => { if (id === 'hurt') hits++ })
  // Measure actual damage capped by remaining HP, including pulse and splash.
  const apply = g.damage.bind(g)
  g.damage = (enemy, amount) => {
    const before = Math.max(0, enemy.hp)
    apply(enemy, amount)
    damage += before - Math.max(0, enemy.hp)
  }
  while (g.status === 'playing' && g.time < g.length + 300) {
    if (style === 'bare') {
      // Counterfactual: discard only weapon upgrades, retaining repair drops.
      for (let i = g.drops.length - 1; i >= 0; i--)
        if (['gun','wing','rocket'].includes(g.drops[i].kind)) g.drops.splice(i, 1)
    }
    if (!g.charge && style !== 'idle') g.pulse()
    const x = g.boss?.x ?? 240 + 164 * Math.sin(1.5 * g.time)
    g.step(STEP, { dx:0, dy:0, target: style === 'idle' || style === 'stationary' ? undefined : { x,y:610 } })
    peak = Math.max(g.barrage.length, peak)
    if (!g.phase) spawned = g.uid
  }
  return { won: Number(g.status === 'victory'), kills:g.kills, seconds:g.time, hits, hp:g.hp, dps:damage/g.time,
    perMin: spawned * 60 / Math.min(g.length,g.time), peak, ranks: Object.values(g.power).reduce((a,b) => a+b) }
}

function report(index, level, hard, style, frame = 0, cannon = 0) {
  const results = seeds.map(seed => trial(index, seed, level, hard, style, frame, cannon))
  const mean = key => results.reduce((sum, r) => sum + r[key], 0) / seeds.length
  const round = key => Number(mean(key).toFixed(1))
  console.log([index + 1, hard ? 'raid' : 'easy', style, level, frame, cannon,
    results.filter(r => r.won).length + '/' + seeds.length,
    ...['kills','seconds','hits','hp','dps','perMin','peak','ranks'].map(round)].join('\t'))
}
console.log('stage\tmode\tpilot\tgear\tframe\tgun\twins\tkills\tsec\thits\thp\tdps\twave/min\tpeak\tranks')
for (const hard of [false,true]) {
  for (const style of ['idle','stationary','bare']) report(0,1,hard,style)
  for (const index of routes.keys()) {
    report(index,1,hard,'sweep')
    report(index,3,hard,'sweep')
  }
  for (const [frame,cannon] of [[1,0],[0,1],[1,1]]) report(2,3,hard,'sweep',frame,cannon)
}
