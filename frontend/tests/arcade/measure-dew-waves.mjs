// Compare identical player-legal inputs with the pre-change schedules. The
// optional baseline reads two pinned, local Git blobs. No network or saves.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { STEP } from '../../src/modules/arcade/clock.ts'
import { fresh, prices, reward } from '../../src/modules/dew/progress.ts'
import { pilot } from './dew-pilot.mjs'

const root = resolve(import.meta.dirname, '../../..')
async function rules() {
  if (!process.argv.includes('--baseline')) {
    return { ...await import('../../src/modules/dew/catalog.ts'), ...await import('../../src/modules/dew/battle.ts') }
  }
  const ref = '82de0fb532de16c2fc99a78db6eb16eed28a1fb2'
  const cache = resolve(root,'.cache')
  mkdirSync(cache,{recursive:true})
  const dir = mkdtempSync(resolve(cache,'dew-reference-'))
  try {
    writeFileSync(resolve(dir,'package.json'),'{"type":"module"}')
    for (const name of ['catalog.ts','battle.ts']) {
      const file = ref + ':frontend/src/modules/dew/' + name
      writeFileSync(resolve(dir,name),execFileSync('git',['show',file],{cwd:root}))
    }
    const load = name => import(pathToFileURL(resolve(dir,name)).href)
    return { ...await load('catalog.ts'), ...await load('battle.ts') }
  } finally {
    rmSync(dir,{recursive:true,force:true})
  }
}

const game = await rules()
const manual = !process.argv.includes('--auto')
const seeds = process.argv.includes('--sweep') ? Array.from({length:20},(_,i)=>i+1) : [1,9,117]
// Optionally spend only the amber available from all preceding first clears.
const greenhouse = fresh()
const seconds = ticks => +(ticks*STEP).toFixed(2)
for (const [index,stage] of game.levels.entries()) {
  if (index) reward(greenhouse,index-1,3)
  while (greenhouse.rank < prices.length && greenhouse.amber >= prices[greenhouse.rank]) {
    greenhouse.amber -= prices[greenhouse.rank++]
  }
  const rank = process.argv.includes('--upgrade') ? greenhouse.rank : index === 25 ? 5 : 0
  const waves = stage.waves.map(w => w.spawns.length)
  for (const seed of seeds) {
    const b = game.createBattle(index,stage.recommended,rank,seed)
    const start = b.energy, peak = waves.map(()=>0), duration = waves.map(()=>0)
    let spent = 0, empty = 0, multi = 0
    const player = { ...game, plant(...args) {
      const planted = game.plant(...args)
      if (planted) spent += game.plants[args[1]].cost
      return planted
    } }
    const play = pilot(b,stage,player,manual)
    while (b.status==='playing' && b.time<220) {
      play(STEP)
      if (!b.wave) continue
      const i=b.wave-1
      duration[i]++
      peak[i]=Math.max(peak[i],b.enemies.length)
      if (!b.enemies.length) empty++
      let rows=0
      for (const e of b.enemies) rows |= 1 << e.row
      if (rows===31) multi++
    }
    console.log(JSON.stringify({
      stage:index+1, seed, rank, manual, result:b.status, hearts:b.hearts,
      waves, total:b.schedule.length, kills:b.kills, peak, duration:duration.map(seconds),
      seconds:+b.time.toFixed(2), empty:seconds(empty), fiveLanes:seconds(multi),
      start, income:b.energy+spent-start, spent, left:b.energy,
    }))
  }
}
