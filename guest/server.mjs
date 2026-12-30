import { createServer } from 'node:http'
import { isIPv4 } from 'node:net'

function requireValid(value) {
  if (!value) throw new Error('请核对获准的内网 IPv4、直连 CIDR 和端口。')
}

function number(ip) {
  requireValid(typeof ip === 'string' && isIPv4(ip))
  return ip.split('.').reduce((n, octet) => n * 256 + Number(octet), 0)
}

function range(cidr) {
  const parts = /^([\d.]+)\/([1-9]|[12]\d|30)$/.exec(cidr)
  requireValid(parts)
  const address = number(parts[1])
  const size = 2 ** (32 - Number(parts[2]))
  const start = Math.floor(address / size) * size
  return { address, start, end: start + size - 1, size }
}

const privateRanges = ['192.168.0.0/16', '172.16.0.0/12', '10.0.0.0/8'].map(range)

export function selectSite({ bind, subnet, port }, adapters) {
  const address = number(bind)
  const net = range(subnet)
  requireValid(net.address === net.start && net.start < address && address < net.end)
  requireValid(privateRanges.some(r => r.start <= net.start && net.end <= r.end))
  requireValid(Number.isInteger(port) && port >= 1024 && port <= 65535)
  const found = Object.values(adapters).flat().filter(a => a.address === bind && a.family === 'IPv4')
  requireValid(found.length === 1 && found[0].internal === false)
  const direct = range(found[0].cidr)
  requireValid(direct.address === address && number(found[0].netmask) === 2 ** 32 - direct.size)
  requireValid(direct.start <= net.start && net.end <= direct.end)
  return {
    bind, port,
    allows(ip) {
      if (!isIPv4(ip)) return false
      const peer = number(ip)
      return net.start < peer && peer < net.end
    },
  }
}

const types = new Map([
  ['/assets/Crosswind.js', 'text/javascript'],
  ['/assets/engine.js', 'text/javascript'], ['/assets/athlete.js', 'text/javascript'],
  ...['figure0','figure1','figure2','figure3','figure4','faces','portraits','outfits',
    'f0','f1','f2','f3','f4','f5','p0','p1','p2','p3','p4','p5','moon']
    .map(name => ['/assets/' + name + '.webp', 'image/webp']),
  ['/', 'text/html'], ['/assets/games.js', 'text/javascript'], ['/assets/games.css', 'text/css'],
])
const security = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY', 'X-DNS-Prefetch-Control': 'off',
}
// No cookies, authorization, proxy metadata, request body or custom headers.
const allowed = new Set([
  'host', 'connection', 'accept', 'accept-language', 'accept-encoding', 'user-agent',
  'origin', 'referer', 'cache-control', 'pragma', 'dnt', 'priority', 'upgrade-insecure-requests',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user', 'sec-gpc',
  'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'if-none-match', 'if-modified-since', 'te',
])
function permitted(req, host) {
  if (req.httpVersion !== '1.1' || !['GET', 'HEAD'].includes(req.method) || !types.has(req.url)) return false
  const h = req.headers
  if (h.host !== host || ('origin' in h && h.origin !== 'http://' + host) ||
      ('referer' in h && h.referer !== 'http://' + host + '/') ||
      ('sec-fetch-site' in h && !['none', 'same-origin'].includes(h['sec-fetch-site'])) ||
      ('connection' in h && !/^(close|keep-alive)$/i.test(h.connection))) return false
  return Object.entries(req.headersDistinct).every(([key, values]) => allowed.has(key) && values.length === 1)
}

export function guestServer(site, assets) {
  const host = site.bind + ':' + site.port
  const server = createServer({ maxHeaderSize: 12288, headersTimeout: 5000, requestTimeout: 8000,
    keepAliveTimeout: 3000, connectionsCheckingInterval: 1000 }, (req, res) => {
    if (!permitted(req, host) || !assets.has(req.url)) {
      res.writeHead(403, { ...security, Connection: 'close', 'Content-Length': 0 }).end()
      return
    }
    const data = assets.get(req.url)
    res.writeHead(200, { ...security, 'Content-Type': types.get(req.url) + (req.url.endsWith('.webp') ? '' : '; charset=utf-8'),
      'Content-Length': data.length })
    res.end(req.method === 'GET' ? data : undefined)
  })
  // Do not silently truncate duplicate or unrecognised headers at a count cap.
  server.maxHeadersCount = 0
  server.maxConnections = 64
  server.on('connection', socket => {
    if (socket.localAddress !== site.bind || socket.localPort !== site.port ||
        !site.allows(socket.remoteAddress)) socket.destroy()
  })
  server.on('checkContinue', (_req, res) => res.writeHead(403, { Connection: 'close' }).end())
  server.on('clientError', (_err, socket) => socket.destroy())
  return server
}
