// Compare one publisher's metadata, never the time it happened to be checked.
import { validItem } from './daily-feeds.mjs'

const urlKey = row => row.url.replace(/\/$/, '')
const titleKey = row => row.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export function unique(items) {
  const urls = new Set(), titles = new Set()
  return items.sort((a,b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0).filter(row => {
    const key = titleKey(row)
    const url = urlKey(row)
    if (!key || urls.has(url) || titles.has(key)) return false
    urls.add(url)
    titles.add(key)
    return true
  })
}

// Both the compatibility probe and the scheduled handler use this decision.
// An empty result is a no-op. Existing metadata wins any same-time tie.
export function advance(id, now, incoming, baseline) {
  if (!Array.isArray(incoming) || incoming.length > 3 || !incoming.every(row => validItem(row,id,now)))
    throw Error('Unexpected feed metadata')
  const newer = []
  const prior = unique(baseline.filter(row => validItem(row,id,now))).slice(0,3)
  for (const row of incoming) {
    const previous = prior.find(item => urlKey(item) === urlKey(row))
    if (previous && previous.time === row.time && previous.title !== row.title)
      throw Error('Conflicting publisher timestamp')
    if (previous && row.time <= previous.time) continue
    if (!previous && prior.length && row.time < prior[0].time) continue
    if (!previous && prior.some(item => titleKey(item) === titleKey(row))) continue
    newer.push(row)
  }
  const next = unique([...prior,...newer]).slice(0,3)
  return next.some(item => newer.includes(item)) ? next : null
}
