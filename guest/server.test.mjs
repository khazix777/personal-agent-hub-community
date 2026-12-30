import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test } from 'node:test'
import { guestServer, selectSite } from './server.mjs'
import { campaignFiles, checkImage, assetFileNames, windChunk } from '../frontend/arcadeFiles.mjs'
import { inspect } from './build.mjs'

const config = { bind: '192.168.1.20', subnet: '192.168.1.0/24', port: 8443 }
const adapter = { address: config.bind, family: 'IPv4', internal: false, netmask: '255.255.255.0', cidr: '192.168.1.20/24' }
const select = (options = {}, interfaces = [adapter]) => selectSite({ ...config, ...options }, { test: interfaces })

test('requires exactly one active, private IPv4 and a valid port', () => {
  for (const bind of ['0.0.0.0', '::', 'localhost', '127.0.0.1', '192.168.1.21', '192.168.1.020']) {
    assert.throws(() => select({ bind }))
  }
  for (const block of ['127.0.0', '192.0.2', '169.254.1', '172.32.0', '100.64.0']) {
    const bind = block + '.20'
    assert.throws(() => select({ bind, subnet: block + '.0/24' }, [{ ...adapter, address: bind, cidr: bind + '/24' }]))
  }
  for (const interfaces of [[], [adapter, adapter], [{ ...adapter, internal: true }],
    [{ ...adapter, cidr: null }], [{ ...adapter, netmask: '255.255.0.0' }]]) assert.throws(() => select({}, interfaces))
  for (const port of [80, 0, 65536, 1234.5, NaN, '8443']) assert.throws(() => select({ port }))
  assert.equal(select({ port: 1024 }).port, 1024)
})

test('source scope must be canonical, directly connected and include the host', () => {
  for (const subnet of ['192.168.0.0/16', '192.168.1.20/24', '192.168.1.128/25', '192.168.1.20/31',
    '192.168.1.20/30', '192.168.1.0', '0.0.0.0/0', '192.168.1.0/24/25']) assert.throws(() => select({ subnet }))
  const { allows } = select({ subnet: '192.168.1.16/28' })
  for (const ip of ['192.168.1.16', '192.168.1.31', '192.168.1.32', '192.168.2.19', '::ffff:192.168.1.22', undefined]) {
    assert.equal(allows(ip), false)
  }
  assert(allows('192.168.1.23'))
})

test('the arena cannot leak into an eager entry or exceed its script budget', () => {
  const chunk = {
    name: 'Crosswind', type: 'chunk', isDynamicEntry: true, isEntry: false,
    modules: { '/src/modules/prism/wind/Crosswind.vue': {} }, code: 'export default {}',
  }
  const verify = bundle => windChunk.generateBundle({}, bundle)
  verify({ arena: chunk })
  assert.throws(() => verify({}))
  assert.throws(() => verify({ arena: { ...chunk, isDynamicEntry: false } }))
  assert.throws(() => verify({ arena: { ...chunk, code: 'x'.repeat(128 * 1024 + 1) } }))
  assert.throws(() => verify({ arena: chunk, main: {
    ...chunk, name: 'main', isEntry: true, modules: { '/src/modules/prism/wind/fight.ts': {} },
  } }))
})

test('production inspection requires exact scripts, reviewed art and no extra transport', () => {
  const output = [
    { fileName: 'index.html', source: '<div></div>' }, { fileName: 'assets/games.css', source: 'body{}' },
    { type: 'chunk', fileName: 'assets/games.js', code: '霆芽荒野 星隼航线 露庭守望 霜线疾降 潮碑守夜 星炉对决 潮痕 hub-guest:' },
    ...['engine', 'athlete', 'Crosswind'].map(name => ({ type:'chunk', fileName:'assets/' + name + '.js', code:'const ok = true' })),
    ...[...campaignFiles()].filter(([name]) => name.endsWith('.webp')).map(([name, source]) =>
      ({ fileName:'assets/' + name.split('/').pop(), source })),

  ]
  assert.equal(inspect(output).size, 27)
  const replaced = (file, change) => output.map(o => o.fileName === file ? { ...o, ...change } : o)
  for (const name of ['f6.webp', '../f0.webp', 'f0.webp.js', '%2ef0.webp', 'f0.WEBP']) {
    assert.throws(() => inspect(replaced('assets/f0.webp', { fileName: 'assets/' + name })))
  }
  const fake = Buffer.from(output.find(o => o.fileName === 'assets/f0.webp').source)
  fake[fake.length - 1] ^= 1
  assert.throws(() => inspect(replaced('assets/f0.webp', { source: fake })))
  assert.throws(() => inspect(replaced('assets/f0.webp', { source: fake.subarray(1) })))
  assert.throws(() => checkImage('figure0.webp', fake))
  assert.throws(() => checkImage('wind/f0.webp', fake))
  const real = output.find(o => o.fileName === 'assets/f0.webp').source
  checkImage('f0.webp', real, assetFileNames({ names: ['f0.webp'] }))
  assert.throws(() => checkImage('f0.webp', real, 'assets/f0-deadbeef.webp'))
  for (const code of ['fetch("/api/test")', 'x'.repeat(128 * 1024 + 1)]) {
    assert.throws(() => inspect(replaced('assets/Crosswind.js', { code })))
  }
  assert.throws(() => inspect(replaced('assets/games.js', { code: output[2].code + 'x'.repeat(1024 * 1024) })))
  assert.throws(() => inspect([...output.slice(0,-1), {...output.at(-1),source:'fake'}]))
  assert.throws(() => inspect([{...output[0],source:'x'.repeat(1024*1024+1)}, ...output.slice(1)]))
  assert.throws(() => inspect(output.slice(1)))
  assert.throws(() => inspect([...output, output[0]]))
  assert.throws(() => inspect([...output, { fileName: 'extra.js', source: 'x' }]))
  for (const marker of ['/api/health', 'fetch(', 'https://example.invalid/', 'sourceMappingURL', '登录']) {
    assert.throws(() => inspect([{ ...output[0], source: marker }, ...output.slice(1)]))
  }
})

const loopback = '127.0.0.1'
function get(site, path = '/', headers = {}, method = 'GET') {
  return new Promise((ok, fail) => {
    const req = request({ host: loopback, port: site.port, path, method, headers, agent: false, timeout: 2000 }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => ok({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }))
    })
    req.on('error', fail).on('timeout', () => req.destroy(new Error('timeout'))).end()
  })
}
async function fixture(t, allow = true) {
  const site = { bind: loopback, port: 0, allows: ip => allow && ip === loopback }
  const server = guestServer(site, new Map(['/', '/assets/games.js', '/assets/games.css', '/extra'].map(path =>
    [path, Buffer.from('asset')])))
  // Production fixes the approved port before server creation. This fixture
  // reserves a random loopback port, then reopens exactly the same address.
  server.listen(0, loopback)
  await once(server, 'listening')
  site.port = server.address().port
  await new Promise(ok => server.close(ok))
  const active = guestServer(site, new Map(['/', '/assets/games.js', '/assets/games.css', '/extra'].map(path =>
    [path, Buffer.from('asset')])))
  active.listen(site.port, loopback)
  await once(active, 'listening')
  t.after(() => new Promise(ok => active.close(ok)))
  return site
}

test('unknown peers receive no HTTP payload', async t => {
  const site = await fixture(t, false)
  await assert.rejects(get(site), { code: 'ECONNRESET' })
})

test('only static GET and HEAD work, with no cookies, CORS, network or caching', async t => {
  const site = await fixture(t)
  const origin = 'http://' + loopback + ':' + site.port
  for (const path of ['/', '/assets/games.js', '/assets/games.css']) {
    const res = await get(site, path, { origin })
    assert.equal(res.code, 200)
    assert.equal(res.body, 'asset')
    assert.match(res.headers['content-security-policy'], /connect-src 'none'/)
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.equal(res.headers['set-cookie'], undefined)
    assert.equal(res.headers['access-control-allow-origin'], undefined)
    assert.equal((await get(site, path, {}, 'HEAD')).body, '')
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE']) {
    assert.equal((await get(site, '/', {}, method)).code, 403)
  }
  for (const path of ['/extra', '/index.html', '/?', '//', '/.git/config', '/.env', '/data/hub.sqlite3',
    '/assets/f0.webp?x=1', '/assets/f6.webp', '/assets/wind/f0.webp', '/assets/unknown.js',
    '/api/health', '/api/auth/login', '/api/arcade/spark', '/@vite/client', '/src/main.ts', '/assets/games.js.map',
    '/assets/../', '/%2e%2e/', '/assets%2fgames.js', '/assets\\games.js', 'http://example.invalid/']) {
    assert.equal((await get(site, path)).code, 403, path)
  }
})

test('rejects wrong Host, provenance, credentials, duplicated headers and forwarding signals', async t => {
  const site = await fixture(t)
  for (const headers of [{ host: 'example.invalid' }, { host: loopback }, { origin: 'null' },
    { origin: 'http://example.invalid' }, { referer: 'http://example.invalid/' }, { 'sec-fetch-site': 'cross-site' },
    { origin: ['null', 'null'] }, { authorization: 'x' }, { cookie: 'test=1' }, { 'x-forwarded-for': loopback },
    { forwarded: 'for=unknown' }, { via: 'proxy' }, { 'x-real-ip': loopback }, { 'cf-connecting-ip': loopback }]) {
    assert.equal((await get(site, '/', headers)).code, 403)
  }
})
