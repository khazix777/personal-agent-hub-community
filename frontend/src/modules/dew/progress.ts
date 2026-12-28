import { levels, plants } from './catalog.ts'

export const campaign = levels.length - 1
export const chapterSize = 5
export { boost } from './catalog.ts'
export const prices = [40, 90, 150, 210, 280]
export const code = (i:number) => i === campaign ? '挑战' : `${1 + Math.floor(i / chapterSize)}-${1 + i % chapterSize}`

export function fresh() {
  return { amber:0, rank:0, cleared:0, stars:levels.map(() => 0), sound:true, deck:[] as number[] }
}
export type Profile = ReturnType<typeof fresh>

export function parse(raw:unknown):Profile {
  // The server validates the scalar ranges and the record shape. Drop
  // locked seeds and duplicates when reading a custom deck.
  const p = raw as Profile
  if (!Array.isArray(p.stars) || p.stars.length !== levels.length) throw new Error('stars')
  return { ...p, deck:[...new Set(p.deck)].filter(id => plants[id]?.unlock <= p.cleared) }
}

export function reward(profile:Profile, index:number, hearts:number) {
  const first = !profile.stars[index]
  const amount = first ? (levels[index].boss === null ? 35 : 60) : 10
  const amber = Math.min(999999-profile.amber, amount)
  profile.stars[index] = Math.max(hearts, profile.stars[index])
  if (index === profile.cleared && index < campaign) profile.cleared++
  profile.amber += amber
  return { amber, newSeed:first && index < campaign ? plants.findIndex(p => p.unlock === index + 1) : -1 }
}
