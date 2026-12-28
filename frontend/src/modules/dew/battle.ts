import { beasts, boost, levels, plants } from './catalog.ts'

// Distances are in tiles, timers in seconds. The clock supplies one fixed
// simulation tick per call. No wall clock, rendering, network or storage here.
interface Point { x:number, y:number }
interface Body extends Point {
  id: number
  row: number
  hp: number
  maxHp: number
  flash: number
  action: number
  wait: number
}
export interface Unit extends Body { col:number }
export interface Enemy extends Body {
  armor: number
  hidden: boolean
  slow: number
  burn: number
  speed: number
  age: number
  ability: number
}
export interface Shot extends Point {
  id: number
  target: Enemy
  angle: number
}
export interface Drop extends Point { value:number, life:number }
export interface Effect extends Point { color:string, radius:number, duration:number, life:number }
export interface Battle {
  level: number
  deck: number[]
  time: number
  wave: number
  energy: number
  status: 'playing' | 'won' | 'lost'
  kills: number
  hearts: number
  units: Unit[]
  enemies: Enemy[]
  shots: Shot[]
  drops: Drop[]
  effects: Effect[]
  stormRow: number
  nextRow: number
  nextIn: number
  cd: number[]
  seed: number
  schedule: {at:number, wave:number, id:number, row:number}[]
  cursor: number
  supplyIn: number
}

export function createBattle(level:number, deck:number[], rank=0, seed=1): Battle {
  const stage = levels[level]
  const schedule = stage.waves.flatMap((wave,index) => wave.spawns.map(s =>
    ({at:wave.at + s.delay, wave:index+1, id:s.id, row:s.row})))
  return {
    level,deck:[...deck],seed:seed >>> 0,time:0,wave:0,status:'playing',kills:0,hearts:3,
    energy:stage.energy + boost * Math.min(5,Math.max(0,Math.floor(rank))),
    units:[],enemies:[],shots:[],drops:[],effects:[],cd:plants.map(() => 0),
    stormRow:stage.chapter === 3 ? level % 5 : -1, nextRow:schedule[0].row,nextIn:schedule[0].at,
    schedule,cursor:0,supplyIn:2.5,
  }
}

function random(b:Battle) {
  b.seed = (Math.imul(1664525,b.seed) + 1013904223) >>> 0
  return b.seed / 4294967296
}

function distanceSq(a:Point, b:Point) {
  return (a.x-b.x)**2 + (a.y-b.y)**2
}
function pulse(b:Battle, p:Point, color:string, radius=.45, duration=.27) {
  if (b.effects.length < 96) b.effects.push({x:p.x,y:p.y,color,radius,duration,life:duration})
}
function tick(t:number, dt:number) {
  return t > dt + 1e-9 ? t - dt : 0
}
function harvest(b:Battle, index:number, manual:boolean) {
  const d = b.drops[index]
  b.energy += d.value + (manual ? 5 : 0)
  pulse(b,d,'#fffabc')
  b.drops.splice(index,1)
}
export function collect(b:Battle, x:number, y:number) {
  if (b.status !== 'playing') return false
  let closest = -1, best = .49**2
  for (let i=0; i<b.drops.length; i++) {
    const d = distanceSq(b.drops[i],{x,y})
    if (d < best) { best = d; closest = i }
  }
  if (closest === -1) return false
  harvest(b,closest,true)
  return true
}

export function tileHint(b:Battle, id:number, row:number, col:number): string {
  if (b.status !== 'playing') return '本场已结束'
  if (!levels[b.level].rows.includes(row) || !Number.isInteger(col) || col < 0 || col >= 8) return '这块地未开放'
  if (!Number.isInteger(id) || !plants[id] || !b.deck.includes(id)) return '请先选择种子'
  if (b.units.some(u => u.col === col && u.row === row)) return '这里已有植物'
  if (b.cd[id] > 0) return '种子冷却中'
  if (b.energy < plants[id].cost) return '露水不足'
  if (b.enemies.some(e => e.row === row && Math.abs(e.x - (col+.5)) < .48)) return '变异兽占据了这里'
  return ''
}

export function plant(b:Battle, id:number, row:number, col:number) {
  if (tileHint(b,id,row,col)) return false
  const p = plants[id]
  b.energy -= p.cost
  b.cd[id] = p.cd * (levels[b.level].chapter === 4 ? 1.25 : 1)
  const unit = {id,row,col,x:col+.5,y:row+.5,hp:p.hp,maxHp:p.hp,wait:id === 0 ? p.interval : 0,flash:0,action:0}
  b.units.push(unit)
  pulse(b,unit,p.color)
  return true
}

export function remove(b:Battle, row:number, col:number) {
  if (b.status !== 'playing') return false
  const i = b.units.findIndex(u => u.row === row && u.col === col)
  if (i < 0) return false
  const [unit] = b.units.splice(i,1)
  b.energy += Math.floor(plants[unit.id].cost / 2)
  pulse(b,unit,'#c2df71')
  return true
}

function concealed(b:Battle, id:number, row:number, x:number) {
  return (id === 3 || id === 9 || id === 11) && x > (id === 9 ? 3 : 4)
    && !b.units.some(u => u.hp > 0 && u.id === 7 && Math.abs(u.row-row) <= 1)
}

// Only the butterfly and the summoning bosses need a periodic ability.
const cooldown: Partial<Record<number,number>> = {5:3, 11:6, 12:6, 14:7}

function spawn(b:Battle, id:number, row:number, x=7.95) {
  const info = beasts[id]
  const hp = Math.round(info.hp * (1 + .05 * levels[b.level].chapter))
  b.enemies.push({
    id,row,x,y:row+.5,hp,maxHp:hp,armor:info.armor,speed:info.speed * (.96 + random(b)*.08),
    slow:0,flash:0,action:0,age:0,wait:0,burn:0,hidden:concealed(b,id,row,x),ability:cooldown[id] ?? 0,
  })
}

function arrivals(b:Battle, dt:number) {
  const stage = levels[b.level]
  b.supplyIn = tick(b.supplyIn,dt)
  if (!b.supplyIn) {
    b.energy += stage.chapter === 1 ? 5 : 10
    b.supplyIn = 2.5
  }
  if (stage.chapter === 3) b.stormRow = (b.level + 2*Math.floor(b.time/8)) % 5
  let next = b.schedule[b.cursor]
  while (next && next.at <= b.time + 1e-9) {
    b.wave = next.wave
    spawn(b,next.id,next.row)
    next = b.schedule[++b.cursor]
  }
  b.nextRow = next?.row ?? -1
  b.nextIn = next ? next.at - b.time : 0
}

function hit(e:Enemy, damage:number, pierce=1) {
  const absorbed = Math.min(e.armor,damage*pierce)
  e.armor -= absorbed
  e.hp -= damage - absorbed/pierce
  e.flash = .1
}

function ability(b:Battle, e:Enemy) {
  e.ability = cooldown[e.id] ?? 0
  if (e.id === 5) {
    for (const ally of b.enemies) {
      if (ally !== e && ally.hp > 0 && distanceSq(e,ally) <= 4) ally.hp = Math.min(ally.maxHp,ally.hp+35)
    }
    pulse(b,e,'#ff9fda',2)
  } else if (e.id === 11) {
    spawn(b,3,(e.row + 1 + Math.floor(random(b)*4)) % 5)
  } else if (e.id === 12) {
    for (const row of levels[b.level].water) spawn(b,4,row)
  } else if (e.id === 14) {
    e.armor += 135
    spawn(b,9,Math.floor(random(b)*5))
    pulse(b,e,'#8fefff',1)
  }
}

function advanceEnemy(b:Battle, e:Enemy, dt:number) {
  e.age += dt
  e.flash = tick(e.flash,dt)
  e.action = tick(e.action,dt)
  e.wait = tick(e.wait,dt)
  e.slow = tick(e.slow,dt)
  if (e.burn) {
    e.hp -= 18 * Math.min(dt,e.burn)
    e.burn = tick(e.burn,dt)
    if (e.hp <= 0) return
  }
  if (e.ability) {
    e.ability = tick(e.ability,dt)
    if (!e.ability) ability(b,e)
  }
  // A unit is encountered on its right edge; placing behind a passing enemy
  // can never pull it backwards. Pick the rightmost blocker in the row.
  let blocker: Unit | undefined
  for (const u of b.units) {
    if (u.row !== e.row || u.hp <= 0 || u.x > e.x || e.x-u.x > .62) continue
    if (!blocker || blocker.x < u.x) blocker = u
  }
  if (blocker) {
    if (!e.wait) {
      const ram = e.id === 10 && (blocker.id === 2 || blocker.id === 9)
      blocker.hp -= beasts[e.id].damage * (ram ? 2 : 1)
      blocker.flash = .15
      e.wait = 1
      e.action = .21
      if (blocker.id === 9) hit(e,38)
    }
  } else {
    let speed = e.speed
    if (e.slow) speed *= e.id === 13 ? .775 : .55
    if (e.id === 4 && levels[b.level].water.includes(e.row)) speed *= 2
    if (e.id === 6 && e.age % 5 > 4) speed *= 2.8
    if (e.id === 13 && e.hp < e.maxHp / 2) speed *= 1.85
    if (e.row === b.stormRow) speed *= 1.5
    e.x -= speed*dt
    if (e.x <= 0) {
      b.hearts = beasts[e.id].boss ? 0 : Math.max(0,b.hearts-1)
      e.hp = 0
      return
    }
  }
  e.hidden = concealed(b,e.id,e.row,e.x)
}

function fire(b:Battle, u:Unit, target:Enemy) {
  b.shots.push({x:u.x,y:u.y,id:u.id,target,angle:Math.atan2(target.y-u.y,target.x-u.x)})
}
function aim(b:Battle, u:Unit) {
  if (u.id === 10) {
    let first: Enemy | undefined, second: Enemy | undefined
    for (const e of b.enemies) {
      if (e.hp <= 0 || e.hidden) continue
      if (!first || distanceSq(e,u) < distanceSq(first,u)) { second = first; first = e }
      else if (!second || distanceSq(e,u) < distanceSq(second,u)) second = e
    }
    if (!first) return false
    fire(b,u,first)
    fire(b,u,second ?? first)
    return true
  }
  const width = u.id === 15 ? 4 : u.id === 5 ? 1 : 0
  let fired = false
  for (let row=Math.max(0,u.row-width); row<=Math.min(4,u.row+width); row++) {
    let first: Enemy | undefined
    for (const e of b.enemies) {
      if (e.row !== row || e.hp <= 0 || e.hidden || (e.x < u.x && u.id !== 15)) continue
      if (!first || e.x < first.x) first = e
    }
    if (first) { fire(b,u,first); fired = true }
  }
  return fired
}

function adjacent(a:Unit, b:Unit) {
  return a !== b && Math.abs(a.row-b.row) <= 1 && Math.abs(a.col-b.col) <= 1
}

function act(b:Battle, u:Unit, dt:number) {
  u.flash = tick(u.flash,dt)
  u.action = tick(u.action,dt)
  u.wait = tick(u.wait,dt)
  const p = plants[u.id]
  if (u.wait || !p.interval || u.hp <= 0) return
  if (u.id === 0) {
    b.drops.push({x:u.x,y:u.y-.18,value:20,life:5})
  } else if (u.id === 6) {
    for (const ally of b.units) {
      if (ally.hp > 0 && ally.hp < ally.maxHp && adjacent(u,ally)) {
        ally.hp = Math.min(ally.maxHp,ally.hp+34)
        pulse(b,ally,p.color)
      }
    }
  } else if (!aim(b,u)) {
    // Stagger polling for new targets instead of searching every 120 Hz tick.
    u.wait = .08 + .01 * (u.col % 3)
    return
  }
  u.wait = p.interval
  u.action = .2
  if (p.damage && u.id !== 7 && u.id !== 11 && levels[b.level].water.includes(u.row)) u.wait *= 1.25
  if (b.units.some(ally => ally.hp > 0 && ally.id === 14 && adjacent(u,ally))) u.wait *= .7
}

function impact(b:Battle, shot:Shot) {
  const {id,target} = shot
  const {damage,color} = plants[id]
  if (id === 4 || id === 11) {
    const radius = id === 4 ? 1.4 : 1.6
    for (const e of b.enemies) {
      if (e.hp > 0 && distanceSq(target,e) <= radius**2) {
        hit(e,damage)
        if (id === 11) e.slow = 3
      }
    }
    pulse(b,target,color,radius)
  } else if (id === 13) {
    const struck: Enemy[] = []
    let current: Enemy | undefined = target
    while (current && struck.length < 4) {
      struck.push(current)
      hit(current,damage)
      pulse(b,current,color)
      const from: Enemy = current
      current = b.enemies.find(e => e.hp > 0 && !struck.includes(e) && distanceSq(e,from) <= 4)
    }
  } else {
    hit(target,damage,id === 8 ? 3 : 1)
    if (id === 3) target.slow = 3
    if (id === 12) target.burn = 3
    pulse(b,target,color,.29,.16)
  }
}
function moveShots(b:Battle, dt:number) {
  const stride = 8.5*dt
  for (let i=b.shots.length-1; i>=0; i--) {
    const s = b.shots[i], t = s.target
    if (t.hp <= 0) {
      b.shots.splice(i,1)
      continue
    }
    const dx = t.x-s.x, dy = t.y-s.y, distance = Math.sqrt(dx*dx+dy*dy)
    if (distance <= stride+.17) {
      impact(b,s)
      b.shots.splice(i,1)
    } else {
      s.x += stride*dx/distance
      s.y += stride*dy/distance
      s.angle = Math.atan2(dy,dx)
    }
  }
}

function clearFallen(b:Battle) {
  for (let i=b.units.length-1; i>=0; i--) {
    if (b.units[i].hp <= 0) {
      pulse(b,b.units[i],'#db9473')
      b.units.splice(i,1)
    }
  }
  for (let i=b.enemies.length-1; i>=0; i--) {
    const e = b.enemies[i]
    if (e.hp > 0) continue
    b.enemies.splice(i,1)
    if (e.x <= 0) continue
    b.kills++
    pulse(b,e,beasts[e.id].color,.66)
    if (random(b) < .25) b.drops.push({x:Math.max(.25,Math.min(7.75,e.x)),y:e.y,value:10,life:5})
    if (e.id === 8) {
      spawn(b,0,e.row,e.x)
      spawn(b,0,e.row,Math.min(7.95,e.x+.55))
    }
  }
}

export function step(b:Battle, dt:number) {
  if (b.status !== 'playing') return
  b.time += dt
  for (let i=0; i<b.cd.length; i++) b.cd[i] = tick(b.cd[i],dt)
  for (let i=b.effects.length-1; i>=0; i--) {
    const fx = b.effects[i]
    fx.life = tick(fx.life,dt)
    if (!fx.life) b.effects.splice(i,1)
  }
  for (let i=b.drops.length-1; i>=0; i--) {
    const d = b.drops[i]
    d.life = tick(d.life,dt)
    if (!d.life) harvest(b,i,false)
  }
  arrivals(b,dt)
  // Summoned reinforcements start moving on the following tick.
  for (let i=b.enemies.length-1; i>=0; i--) advanceEnemy(b,b.enemies[i],dt)
  for (const u of b.units) act(b,u,dt)
  moveShots(b,dt)
  clearFallen(b)
  if (!b.hearts) b.status = 'lost'
  else if (b.cursor === b.schedule.length && !b.enemies.length) b.status = 'won'
}
