import { check, Fault } from './common.mjs'
import { identify, auth, limit } from './auth.mjs'
import { social } from './social.mjs'
import { games } from './games.mjs'
import { arcade } from './arcade.mjs'
import { ask } from './ai.mjs'
import { personal } from './personal.mjs'
import { getNews, scheduled } from './news.mjs'
import { eligibility } from './eligibility.mjs'
import wind from '../../frontend/windImages.json' with { type: 'json' }

// Full digests are checked at build time. Stream only the pinned paths
// without buffering or hashing a multi-megabyte body on each Worker request.
const windPaths = new Map(Object.entries(wind).map(([name, info]) =>
  ['/assets/' + name.slice(0, -5) + '-' + info.sha256.slice(0, 8) + '.webp', info.bytes]))

const security = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
  'Cache-Control': 'no-store',
}
// One small in-memory burst guard per isolate, independent of game / chat
// budgets. No database writes. No paths or content retained.
const reads = new Map()
function guardRead(user) {
  const minute = Math.floor(Date.now() / 60000)
  let budget = reads.get(user.hash)
  if (!budget || budget.minute !== minute) {
    if (reads.size >= 256) reads.delete(reads.keys().next().value)
    budget = { minute, count: 0 }
    reads.set(user.hash, budget)
  }
  check(++budget.count <= 30, 429, '读取过于频繁，请稍后再试。')
}

async function read(request, max) {
  check(
    request.headers.get('Content-Type')?.split(';')[0] === 'application/json',
    415,
    '仅接受 JSON',
  )
  check(
    !request.headers.has('Content-Encoding') &&
      Number(request.headers.get('Content-Length')) <= max,
    413,
    '请求过大',
  )
  const reader = request.body?.getReader()
  if (!reader) return {}
  const data = new Uint8Array(max)
  let used = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    check(used + value.length <= max, 413, '请求过大')
    data.set(value, used)
    used += value.length
  }
  if (!used) return {}
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, used)))
  } catch {}
  check(body && typeof body === 'object' && !Array.isArray(body), 400, '无效请求')
  return body
}

async function handle(request, env) {
  const { pathname, origin, search, protocol } = new URL(request.url)
  const post = request.method === 'POST'
  const put = request.method === 'PUT'
  const writing = post || put
  const game = /^\/api\/arcade\/(spark|aero|dew|frostline|ebbwatch|prism|tidebound)$/.exec(pathname)?.[1]
  check(
    origin === env.ORIGIN && (protocol === 'https:' || origin === 'http://localhost:8793'),
    403,
    '仅允许指定站点',
  )
  check(request.method === 'GET' || (game ? put : post), 405, '请求方法无效')
  if (pathname === '/api/atlas/workspace' || pathname === '/api/news') {
    check(!writing && !search && !request.body, 404, '无此接口')
  }
  if (!pathname.startsWith('/api/')) {
    const page =
      /^\/(apps(\/(japanese|bridge|spark|aero|dew|frostline|ebbwatch|prism|tidebound|atlas|news|poker(\/friends|\/rooms(\/(pine|lake|hill))?)?))?|settings\/ai)?$/.test(
        pathname,
      )
    const art = !search && (windPaths.has(pathname) || /^\/assets\/(?:figure[0-4]|portraits|faces|outfits)-[\w-]{8}\.webp$/.test(pathname))
    check(!post && (page || art || /^\/assets\/[\w.-]+\.(css|js)$/.test(pathname)), 404, '无此页面')
    const asset = await env.ASSETS.fetch(new Request(origin + (page ? '/index.html' : pathname)))
    check(asset.ok, 404, '无此文件')
    if (windPaths.has(pathname) && asset.headers.has('content-length')) {
      check(Number(asset.headers.get('content-length')) === windPaths.get(pathname), 404, '无此图片')
    }
    if (art) check(asset.headers.get('content-type')?.split(';')[0] === 'image/webp', 404, '无此图片')
    return new Response(asset.body, { headers: asset.headers })
  }
  const site = request.headers.get('Sec-Fetch-Site')
  check(!site || site === 'same-origin' || (!writing && site === 'none'), 403, '仅允许同源访问')
  if (writing || request.headers.has('Origin'))
    check(request.headers.get('Origin') === origin, 403, '仅允许同源访问')
  const path = pathname.slice(5)
  if (path === 'atlas/workspace') {
    // Browsers cannot add custom headers to iframe navigations. Require the
    // session cookie and same-origin iframe provenance. No dynamic data here.
    const user = await identify(request, env.DB, false)
    check(site === 'same-origin' && request.headers.get('Sec-Fetch-Dest') === 'iframe', 403, '请从应用中心进入')
    guardRead(user)
    const page = await env.ASSETS.fetch(new Request(origin + '/atlas-workspace.html'))
    check(page.ok, 503, '隔离页面未就绪')
    return new Response(page.body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  if (path === 'news') {
    const user = await identify(request, env.DB)
    check(site === 'same-origin', 403, '请从应用中心进入')
    guardRead(user)
    return getNews(request, env)
  }
  if (path === 'health' && !post && !search) {
    await identify(request, env.DB, false)
    return Response.json({ status: 'ok' })
  }
  if (path === 'ai/eligibility' || path === 'ai/personal') {
    check(!search && post === (path === 'ai/personal'), 404, '无此接口')
    // Same-origin GET fetches normally omit Origin. Require browser provenance in that case.
    check(site === 'same-origin' || request.headers.get('Origin') === origin, 403, '仅允许同源访问')
    const user = await identify(request, env.DB)
    check(protocol === 'https:', 503, '个人 API 仅限 HTTPS 站点使用。')
    const policy = eligibility(request)
    if (!post) return Response.json(policy)

    // This header selects a service, never a location. Check before reading any key
    // or charging a quota. A forged selector must also match the strict JSON body.
    const provider = request.headers.get('X-Hub-Provider')
    check(
      (provider === 'ds' && policy.ds) || (provider === 'gpt' && policy.gpt),
      403,
      '当前无法使用该供应商，请重新核对使用资格。',
    )
    const input = await read(request, 4096)
    check(input.provider === provider, 422, '供应商与请求不符。')
    return personal(request, env.DB, user, input)
  }
  const body = writing ? await read(request, path === 'auth/finish' ? 16384 : 2048) : null
  if (path.startsWith('auth/') && !search) return auth(request, env, path.slice(5), body)
  if (game) {
    check(!search, 404, '无此接口')
    check(site === 'same-origin' || request.headers.get('Origin') === origin, 403, '仅允许同源访问')
    const user = await identify(request, env.DB, true, game)
    return arcade(env.DB, user, game, body)
  }
  const user = await identify(request, env.DB)
  // Chat sends consume this same write budget inside their atomic D1 batch.
  const sending = !search && path === 'chat' && body?.action === 'send'
  if (post && !sending) await limit(env.DB, 'write', user.uid, 120, 60)
  if (!search && ['friends','friends/search','table','chat'].includes(path)) {
    check(site === 'same-origin' || request.headers.get('Origin') === origin,403,'仅允许同源访问')
    return social(request, env.DB, user, path, body)
  }
  if (path === 'ai/ask' && post && !search) return ask(env, user, body)
  return games(request, env.DB, user, path, body, search)
}

export default {
  scheduled,
  async fetch(request, env) {
    let response
    try {
      response = await handle(request, env)
    } catch (err) {
      const fault =
        err instanceof Fault
          ? err
          : new Fault(
              503,
              '云端查询或保存失败。若为每日免费额度耗尽，请在 UTC 00:00（日本 09:00）重置后刷新核对。',
            )
      response = Response.json({ detail: fault.message }, { status: fault.status })
    }
    for (const [name, value] of Object.entries(security)) response.headers.set(name, value)
    if (response.ok && new URL(request.url).pathname === '/api/atlas/workspace') {
      response.headers.set('Content-Security-Policy',
        "sandbox allow-scripts; frame-ancestors 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
      response.headers.set('X-Frame-Options', 'SAMEORIGIN')
      response.headers.set('X-DNS-Prefetch-Control', 'off')
      response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()')
    }
    return response
  },
}
