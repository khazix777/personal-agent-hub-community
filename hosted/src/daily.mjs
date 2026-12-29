import { readDaily, validItem } from './daily-feeds.mjs'

const dayMs = 86400000
const all = ['techxplore', 'govuk', 'mit']
const slots = ['0 23 * * *', '3 23 * * *', '7 23 * * *']
const day = time => new Date(time + 9 * 3600000).toISOString().slice(0, 10)
const iso = time => new Date(time).toISOString()

export function planned(plan) {
  return all.slice(0, plan === 'techxplore' ? 1 : plan === 'pair' ? 2 : plan === 'all' ? 3 : 0)
}

export function schedule(plan) {
  return slots.slice(0, planned(plan).length)
}

export async function onCron(event, env, plan, now = Date.now(), fetcher = fetch) {
  const slot = schedule(plan).indexOf(event.cron)
  const time = event.scheduledTime
  // Reject unrelated, future and late deliveries before touching D1. One publisher per invocation.
  if (slot < 0 || !Number.isSafeInteger(time) || time > now || now - time > 15 * 60000 ||
      new Date(time).getUTCHours() !== 23 || new Date(time).getUTCMinutes() !== [0,3,7][slot]) return
  return runDaily(env.DB, all[slot], time, fetcher)
}

export async function runDaily(db, id, now, fetcher) {
  if (!all.includes(id) || !Number.isSafeInteger(now)) throw Error('Invalid daily job')
  const claim = await db.prepare(
    "INSERT INTO news_daily(id,day,checked,status) VALUES(?,?,?,'pending') " +
    "ON CONFLICT(id) DO UPDATE SET day=excluded.day,checked=excluded.checked,status='pending' " +
    'WHERE news_daily.day < excluded.day RETURNING id',
  ).bind(id, day(now), now).first()
  if (!claim) return 'duplicate'
  // A crash here leaves the last successful data intact. Do not reclaim the job on the same day.
  let state = 'failed', encoded = null
  try {
    const items = await readDaily(id, now, fetcher)
    if (items.length > 3 || !items.every(row => validItem(row,id,now))) throw Error()
    if (items.length) {
      encoded = JSON.stringify(items)
      state = 'ok'
    } else state = 'empty'
  } catch {
    // Never store a response body, URL supplied by a caller or raw publisher error.
  }
  await db.prepare(
    'UPDATE news_daily SET status=?,success=COALESCE(?,success),items=COALESCE(?,items) ' +
    "WHERE id=? AND checked=? AND status='pending'",
  ).bind(state, state === 'ok' ? now : null, encoded, id, now).run()
  return state
}

function safeItems(id, data, now) {
  try {
    const rows = typeof data === 'string' ? JSON.parse(data) : data
    if (!Array.isArray(rows) || rows.length > 3) return []
    return rows.filter(row => validItem(row,id,now))
      .map(({title,url,time}) => ({source:id,title,url,time}))
  } catch {
    return []
  }
}

function unique(items) {
  const urls = new Set(), titles = new Set()
  return items.sort((a,b) => Date.parse(b.time) - Date.parse(a.time)).filter(row => {
    const key = row.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    const url = row.url.replace(/\/$/,'')
    if (!key || urls.has(url) || titles.has(key)) return false
    urls.add(url)
    titles.add(key)
    return true
  })
}

export async function readEdition(db, now, fallback = null, plan = 'all') {
  const rows = (await db.prepare('SELECT id,checked,status,success,items FROM news_daily LIMIT 3').all()).results
  const items = [], sources = []
  let latest = 0
  for (const id of planned(plan)) {
    const row = rows.find(r => r.id === id)
    const checked = row && Number.isSafeInteger(row.checked) && row.checked > 0 && row.checked <= now ? row.checked : 0
    latest = Math.max(latest,checked)
    const success = checked && Number.isSafeInteger(row.success) && row.success > 0 && row.success <= checked
      ? row.success : null
    const current = success ? safeItems(id,row.items,now) : []
    let status = !checked ? 'waiting' : ['ok','pending','empty','failed'].includes(row.status) ? row.status : 'failed'
    if (status === 'pending' && now - checked > 15 * 60000) status = 'failed'
    if (status === 'ok' && (!current.length || success !== checked)) status = 'failed'
    const backup = !current.length && fallback ? safeItems(id,fallback.items.filter(i => i.source === id),now) : []
    const origin = current.length ? 'daily' : backup.length ? 'snapshot' : 'none'
    items.push(...(current.length ? current : backup))
    sources.push({
      id, status, origin, checked: checked ? iso(checked) : null,
      success: success ? iso(success) : null, scheduled: slots[all.indexOf(id)].split(' ')[0].padStart(2,'0'),
      stale: Boolean(checked && now - checked >= dayMs + 15 * 60000),
    })
  }
  return {
    enabled: true, mode:'daily', sources, items: unique(items),
    day: latest ? day(latest) : null, checked: latest ? iso(latest) : null,
    fallbackChecked: sources.some(row => row.origin === 'snapshot') ? fallback.checked : null,
  }
}
