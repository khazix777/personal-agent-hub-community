// Fixed public publisher endpoints only. Each scheduled invocation checks just one
// source to leave room for scheduling and storage within the 10 ms CPU target.
export const budgets = Object.freeze({ techxplore: 8192, govuk: 16384, mit: 65536 })
const feeds = {
  techxplore: {
    url: 'https://techxplore.com/rss-feed/machine-learning-ai-news/',
    link: /^https:\/\/techxplore\.com\/news\/\d{4}-(?:0[1-9]|1[0-2])-[a-z0-9-]+\.html$/,
  },
  govuk: {
    url: 'https://www.gov.uk/search/news-and-communications.atom?keywords=artificial+intelligence',
    link: /^https:\/\/www\.gov\.uk\/government\/(?:news|speeches|case-studies)\/[a-z0-9-]+\/?$/,
  },
  mit: {
    url: 'https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml',
    link: /^https:\/\/news\.mit\.edu\/\d{4}\/[A-Za-z0-9_-]+\/?$/,
  },
}
const topic = /\b(?:ai|genai|artificial intelligence|machine learning|neural networks?|large language models?|llms?|deep learning|openai|chatgpt)\b/i
const unsafe = /[\p{C}<>©]|::|##\[|\$\{\{|&(?:#\w+|[a-z]+);|javascript:|data:text\/html/iu
const maxAge = 30 * 86400000
const known = (id, now) => typeof id === 'string' && Object.hasOwn(budgets, id) && Number.isSafeInteger(now)
const inWindow = (ms, now) => ms <= now && ms >= now - maxAge

export class PublisherRefusal extends Error {}

function reject() {
  throw Error('Invalid or incomplete news feed')
}

function safeText(title, url, id) {
  return typeof title === 'string' && title.length > 0 && title.length <= 220 &&
    title === title.trim() && !unsafe.test(title) &&
    typeof url === 'string' && url.length <= 370 && feeds[id].link.test(url)
}

// The database boundary admits only this exact, canonical wire shape.
export function validItem(item, id, now) {
  if (!known(id, now) || !item || typeof item !== 'object' || Array.isArray(item) ||
      Object.keys(item).length !== 4 || !['source', 'title', 'url', 'time'].every(k => Object.hasOwn(item, k)) ||
      item.source !== id || !safeText(item.title, item.url, id) || !topic.test(item.title) ||
      typeof item.time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(item.time)) return false
  const ms = Date.parse(item.time)
  return inWindow(ms, now) && new Date(ms).toISOString().slice(0, 19) + 'Z' === item.time
}

const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
const iso = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d)$/
const rfc = /^(?:([A-Za-z]{3}), )?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d\d):(\d\d):(\d\d) ([+-]\d{4}|UTC|GMT|EDT|EST)$/i

function timestamp(value, now) {
  if (!value || value.length > 60) return
  const d = iso.exec(value)
  const r = d ? null : rfc.exec(value)
  if (!d && !r) return
  const year = Number(d ? d[1] : r[4])
  const month = d ? Number(d[2]) - 1 : months.indexOf(r[3])
  const day = Number(d ? d[3] : r[2])
  const h = Number(d ? d[4] : r[5]), m = Number(d ? d[5] : r[6]), s = Number(d ? d[6] : r[7])
  if (month < 0 || month > 11 || h > 23 || m > 59 || s > 59) return
  const date = new Date(Date.UTC(year, month, day, h, m, s))
  if (date.getUTCDate() !== day || date.getUTCFullYear() !== year ||
      (r?.[1] && r[1] !== weekdays[date.getUTCDay()])) return
  const zone = (d || r)[8].toUpperCase()
  let offset = zone === 'EDT' ? -240 : zone === 'EST' ? -300 : 0
  if (zone[0] === '+' || zone[0] === '-') {
    const hours = Number(zone.slice(1, 3)), minutes = Number(zone.slice(-2))
    if (hours > 23 || minutes > 59) return
    offset = (hours * 60 + minutes) * (zone[0] === '+' ? 1 : -1)
  }
  const ms = date.getTime() - offset * 60000
  if (!inWindow(ms, now) || (d?.[7] && ms + Number('0.' + d[7]) * 1000 > now)) return
  return new Date(ms).toISOString().slice(0, 19) + 'Z'
}

const entities = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" }
function decode(text) {
  if (!text.includes('&')) return text
  return text.replace(/&(?:(amp|quot|lt|gt|apos|#x[\da-fA-F]{1,6}|#\d{1,7});)?/g, (_, code) => {
    if (!code) reject()
    if (code[0] !== '#') return entities[code]
    const n = Number(code.slice(1).replace(/^x/, '0x'))
    if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || (n >= 0xd800 && n <= 0xdfff) ||
        n === 0xfffe || n === 0xffff || n > 0x10ffff) reject()
    return String.fromCodePoint(n)
  })
}

const attribute = /[ \r\n\t]+([A-Za-z_][\w.:-]*)[ \r\n\t]*=[ \r\n\t]*(?:"([^"<]*)"|'([^'<]*)')/y
function attributes(tag, start) {
  const attrs = Object.create(null)
  while (start < tag.length) {
    attribute.lastIndex = start
    const match = attribute.exec(tag)
    if (!match || Object.hasOwn(attrs, match[1])) reject()
    attrs[match[1]] = decode(match[2] ?? match[3])
    start = attribute.lastIndex
  }
  return attrs
}

// Restricted XML subset for these publishers. No DTD, custom entities, external
// resources or HTML parsing. Only direct children of a complete item are eligible.
function parser(id, now) {
  const atom = id === 'govuk'
  const root = atom ? 'feed' : 'rss'
  const record = atom ? 'entry' : 'item'
  const depth = atom ? 2 : 3
  const stack = [], rows = []
  let xml = '', seen = false, channel = false, started = false, tokens = 0
  let item, key = '', valid = 0, invalid = false

  function text(value, literal = false) {
    if (!value) return
    if (!stack.length && (literal || value.trim())) reject()
    if (!literal && value.includes(']]>')) reject()
    if (!key && !literal && value.includes('&')) decode(value)
    if (key) {
      if (item[key].length + value.length > 1024) reject()
      item[key] += literal ? value : decode(value)
    }
  }

  function finishItem() {
    const title = item.title?.trim(), url = item.url?.trim()
    const time = timestamp(item.time?.trim(), now)
    if (item.bad || !time || !safeText(title, url, id)) {
      invalid = true
    } else {
      valid++
      if (topic.test(title) && !rows.some(row => row.url === url || row.title === title))
        rows.push({ source: id, title, url, time })
    }
    item = undefined
  }

  function close(name) {
    if (stack.pop() !== name) reject()
    if (item && stack.length === depth - 1) finishItem()
    key = ''
  }

  function open(raw) {
    const empty = raw.endsWith('/')
    const tag = (empty ? raw.slice(0, -1) : raw).trimEnd()
    const name = /^[A-Za-z_][\w.:-]*/.exec(tag)?.[0]
    if (!name || key || stack.length >= 20 || name.toLowerCase() === 'script') reject()
    const attrs = attributes(tag, name.length)
    if (attrs.xmlns !== undefined && attrs.xmlns !== (atom ? 'http://www.w3.org/2005/Atom' : '')) reject()
    if (!stack.length) {
      if (seen || name !== root || (atom ? !attrs.xmlns : attrs.version !== '2.0')) reject()
      seen = true
      channel = atom
    } else if (!atom && stack.length === 1 && name === 'channel') {
      if (channel) reject()
      channel = true
    }
    stack.push(name)
    if (stack.length === depth && name === record && (atom || stack[1] === 'channel')) {
      item = {}
    } else if (item && stack.length === depth + 1) {
      if (atom && name === 'link') {
        if ((attrs.rel ?? 'alternate') === 'alternate' && (attrs.type ?? 'text/html') === 'text/html') {
          const href = attrs.href ?? ''
          if (item.url !== undefined) item.bad = true
          item.url = href.startsWith('/government/') ? 'https://www.gov.uk' + href : href
        }
      } else {
        if (name === 'title') key = 'title'
        else if (!atom && name === 'link') key = 'url'
        else if (atom ? name === 'updated' : name === 'pubDate' || name === 'dc:date') key = 'time'
        if (key) {
          if (item[key] !== undefined) item.bad = true
          item[key] = ''
        }
      }
    }
    if (empty) close(name)
  }

  function push(chunk) {
    xml += chunk
    let cursor = 0
    while (rows.length < 3) {
      const start = xml.indexOf('<', cursor)
      if (start < 0) break
      const cdata = xml.startsWith('<![CDATA[', start), comment = xml.startsWith('<!--', start)
      const terminator = cdata ? ']]>' : comment ? '-->' : '>'
      const end = xml.indexOf(terminator, start + (cdata ? 9 : comment ? 4 : 1))
      if (end < 0) break
      if (++tokens > 2048) reject()
      text(xml.slice(cursor, start))
      if (cdata) text(xml.slice(start + 9, end), true)
      else if (comment) {
        if (xml.slice(start + 4, end).includes('--')) reject()
      } else {
        if (end - start > 3072) reject()
        const tag = xml.slice(start + 1, end)
        if (tag[0] === '/') close(tag.slice(1).trimEnd())
        else if (/^\?xml\s/.test(tag)) {
          if (started || start !== 0 || !/^\?xml\s+version=["']1\.0["'](?:\s+encoding=["']utf-8["'])?(?:\s+standalone=["'](?:yes|no)["'])?\s*\?$/i.test(tag)) reject()
        } else if (!seen && tag.startsWith('?xml-stylesheet ') && tag.endsWith('?')) {
          // A stylesheet hint has no effect and never triggers another request.
        } else open(tag)
      }
      started = true
      cursor = end + terminator.length
    }
    xml = xml.slice(cursor)
    return rows.length === 3
  }

  return { push, rows, finish(prefix) {
    if (prefix) {
      if (!rows.length) reject()
    } else if (stack.length || xml.trim() || !channel || !valid || (!rows.length && invalid)) reject()
    return rows
  } }
}

async function consume(response, id, now, signal) {
  // Ask for identity and fail closed on encoded responses. Actual CDN/Worker
  // negotiation and wire size must still be checked in the target environment.
  const type = response.headers.get('content-type') || ''
  const media = type.split(';', 1)[0].trim().toLowerCase()
  if (response.status !== 200 || response.redirected || (response.url && response.url !== feeds[id].url) ||
      (response.headers.get('content-encoding') || 'identity').toLowerCase() !== 'identity' ||
      !['application/xml', 'text/xml', id === 'govuk' ? 'application/atom+xml' : 'application/rss+xml'].includes(media) ||
      !/^[^;]+(?:;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(type) || !response.body) {
    response.body?.cancel().catch(() => {})
    if (response.redirected || (response.status >= 300 && response.status < 500)) throw new PublisherRefusal()
    reject()
  }
  // Request no more than the remaining budget on byte streams. A default
  // reader may deliver a larger transport chunk, never decoded above budget.
  let reader, byob = false
  try {
    reader = response.body.getReader({ mode: 'byob' })
    byob = true
  } catch {
    reader = response.body.getReader()
  }
  const cancel = () => reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const state = parser(id, now)
  let left = budgets[id]
  try {
    // Bound async work as well as bytes. Workerd can coalesce fragmented byte
    // streams natively. Other readers stop on excessive fragmentation.
    for (let reads = 0; reads < 24; reads++) {
      let result
      if (byob) {
        const target = new Uint8Array(Math.min(left, 8192))
        result = typeof reader.readAtLeast === 'function'
          ? await reader.readAtLeast(Math.min(left,2048),target)
          : await reader.read(target)
      } else result = await reader.read()
      const { done, value } = result
      if (done) {
        if (state.push(decoder.decode())) return state.rows
        return state.finish(false)
      }
      const bytes = value.subarray(0, left)
      left -= bytes.length
      if (state.push(decoder.decode(bytes, { stream: true }))) return state.rows
      if (!left) return state.finish(true)
    }
    return state.finish(true)
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!signal.aborted) cancel()
  }
}

export async function readDaily(id, now, fetcher) {
  if (!known(id, now) || typeof fetcher !== 'function') reject()
  const controller = new AbortController()
  let timer
  const limit = new Promise((_, fail) => {
    timer = setTimeout(() => {
      controller.abort()
      fail(Error('News feed deadline exceeded'))
    }, 4000)
  })
  try {
    const response = await Promise.race([limit, fetcher(feeds[id].url, {
      method: 'GET', credentials: 'omit', redirect: 'manual', signal: controller.signal,
      headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', 'Accept-Encoding': 'identity' },
    })])
    return await Promise.race([limit, consume(response, id, now, controller.signal)])
  } finally {
    clearTimeout(timer)
  }
}
