import { readDaily, validItem, PublisherRefusal } from './daily-feeds.mjs'
import { advance, unique } from './advance.mjs'

const dayMs = 86400000
const all = ['techxplore', 'govuk', 'mit']
const slots = ['0 23 * * *', '3 23 * * *', '7 23 * * *']
const day = time => new Date(time + 9 * 3600000).toISOString().slice(0, 10)
const iso = time => new Date(time).toISOString()

export function planned(plan) {
  if (plan === 'gov-mit' || plan === 'hold') return ['govuk','mit']
  // Historical synthetic harnesses only. The release builder rejects these plans.
  return all.slice(0, plan === 'techxplore' ? 1 : plan === 'pair' ? 2 : plan === 'all' ? 3 : 0)
}

export function schedule(plan) {
  return plan === 'hold' ? [] : planned(plan).map(id => slots[all.indexOf(id)])
}

export async function onCron(event, env, plan, now = Date.now(), fetcher = fetch, fallback = null) {
  if (!schedule(plan).includes(event.cron)) return
  const slot = slots.indexOf(event.cron)
  const time = event.scheduledTime
  // Reject unrelated, future and late deliveries before touching D1. One publisher per invocation.
  if (slot < 0 || !Number.isSafeInteger(time) || time > now || now - time > 15 * 60000 ||
      new Date(time).getUTCHours() !== 23 || new Date(time).getUTCMinutes() !== [0,3,7][slot]) return
  return runDaily(env.DB, all[slot], time, fetcher, fallback)
}

export async function runDaily(db, id, now, fetcher, fallback = null) {
  if (!all.includes(id) || !Number.isSafeInteger(now)) throw Error('Invalid daily job')
  const claim = await db.prepare(
    "INSERT INTO news_daily(id,day,checked,status) VALUES(?,?,?,'pending') " +
    "ON CONFLICT(id) DO UPDATE SET day=excluded.day,checked=excluded.checked,status='pending' " +
    "WHERE news_daily.day < excluded.day AND news_daily.day NOT LIKE '%:blocked' RETURNING id,success,items",
  ).bind(id, day(now), now).first()
  if (!claim) return 'duplicate'
  // A crash here leaves the last successful data intact. Do not reclaim the job on the same day.
  let state = 'failed', encoded = null, blocked = false
  try {
    const items = await readDaily(id, now, fetcher)
    const previous = claim.success && claim.success <= now ? safeItems(id,claim.items,now) : []
    const next = advance(id,now,items,[...previous,...backupItems(id,fallback,now)])
    if (next) {
      encoded = JSON.stringify(next)
      state = 'ok'
    } else state = 'empty' // No new titles, including replay and short prefixes.
  } catch (error) {
    // Persist explicit refusals across days and releases. Do not store response text.
    blocked = error instanceof PublisherRefusal
  }
  const result = await db.prepare(
    'UPDATE news_daily SET day=?,status=?,success=COALESCE(?,success),items=COALESCE(?,items) ' +
    "WHERE id=? AND checked=? AND status='pending'",
  ).bind(day(now) + (blocked ? ':blocked' : ''), state, state === 'ok' ? now : null, encoded, id, now).run()
  return result.meta?.changes === 0 ? 'superseded' : state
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

function backupItems(id, fallback, now) {
  return fallback && Date.parse(fallback.checked) <= now
    ? safeItems(id,fallback.items.filter(i => i.source === id),now) : []
}

export async function readEdition(db, now, fallback = null, plan = 'all') {
  const rows = (await db.prepare('SELECT id,day,checked,status,success,items FROM news_daily LIMIT 3').all()).results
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
    if (row?.day?.endsWith(':blocked')) status = 'blocked'
    const backup = backupItems(id,fallback,now)
    // A separately reviewed release may contain newer titles. Never replace
    // more recent D1 contents with an older embedded edition on redeploy.
    if ((plan === 'gov-mit' || plan === 'hold') && current.length && backup.length &&
        backup.some(item => current.every(old => old.time < item.time))) current.length = 0
    const origin = current.length ? 'daily' : backup.length ? 'snapshot' : 'none'
    items.push(...(current.length ? current : backup))
    sources.push({
      id, status, origin, checked: checked ? iso(checked) : null,
      success: success ? iso(success) : null, scheduled: plan === 'hold' || status === 'blocked' ? null : slots[all.indexOf(id)].split(' ')[0].padStart(2,'0'),
      stale: Boolean(checked && now - checked >= dayMs + 15 * 60000),
    })
  }
  if (plan === 'gov-mit' || plan === 'hold') {
    // Static archive only. This publisher never has a slot in either policy.
    const archive = backupItems('techxplore',fallback,now)
    if (archive.length) {
      items.push(...archive)
      sources.push({id:'techxplore',status:'archive',origin:'snapshot',checked:null,success:null})
    }
  }
  return {
    enabled: true, mode:'daily', paused:plan === 'hold', sources, items: unique(items),
    day: latest ? day(latest) : null, checked: latest ? iso(latest) : null,
    fallbackChecked: sources.some(row => row.origin === 'snapshot') ? fallback.checked : null,
  }
}
