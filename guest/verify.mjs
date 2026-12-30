// Linux fixture. Only this disposable copy sees a synthetic interface;
// production start:guest has no test flag or loopback exception.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const guest = import.meta.dirname
const root = resolve(guest, '..')
const host = '127.0.0.1'

function fixture(dir) {
  const source = readFileSync(resolve(guest, 'start.mjs'), 'utf8')
  const adapter = "import { networkInterfaces } from 'node:os'"
  const select = 'const site = selectSite({ bind, subnet, port }, networkInterfaces())'
  assert.equal(source.split(adapter).length, 2)
  assert.equal(source.split(select).length, 2)
  const mock = `
import { Server } from 'node:net'
const listen = Server.prototype.listen
Server.prototype.listen = function (...args) {
  if ((args[0]?.host ?? args[1]) !== '127.0.0.1') throw new Error('Test must stay on loopback')
  console.log('TEST_LISTEN')
  return listen.apply(this, args)
}
const networkInterfaces = () => ({ test: [{
  address: '192.168.1.20', netmask: '255.255.255.0', cidr: '192.168.1.20/24', family: 'IPv4', internal: false
}] })`
  const entry = source.replace(adapter, mock).replace(select,
    select + "\n  site.bind = '127.0.0.1'\n  site.allows = ip => ip === '127.0.0.1'")
  const server = readFileSync(resolve(guest, 'server.mjs'), 'utf8')
  assert(!/node:os/.test(entry + server))
  mkdirSync(resolve(dir, 'guest'))
  copyFileSync(resolve(root, 'package.json'), resolve(dir, 'package.json'))
  writeFileSync(resolve(dir, 'guest/start.mjs'), entry)
  writeFileSync(resolve(dir, 'guest/server.mjs'), server)
  symlinkSync(resolve(guest, 'build.mjs'), resolve(dir, 'guest/build.mjs'))
}

async function available(port = 0) {
  const probe = createServer()
  await new Promise((ok, fail) => probe.once('error', fail).listen({ port, host, exclusive: true }, ok))
  const chosen = probe.address().port
  await new Promise(ok => probe.close(ok))
  return chosen
}

async function launch(dir, port, approve) {
  const child = spawn('/usr/bin/script', ['-q', '-e', '-c', 'npm run start:guest', '/dev/null'], {
    cwd: dir, env: { ...process.env, npm_config_offline: 'true', npm_config_cache: resolve(dir, 'npm') },
  })
  let output = '', done = false, failure = false
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.resume()
  child.stdin.on('error', () => { failure = true })
  child.on('error', () => { failure = true })
  child.on('close', () => { done = true })
  async function wait(token, timeout = 10000) {
    const until = Date.now() + timeout
    while (token ? !output.includes(token) : !done) {
      if (done || failure || Date.now() >= until) throw new Error('Missing terminal event ' + (token || 'exit'))
      await sleep(40)
    }
    if (token) output = output.slice(output.indexOf(token) + token.length)
  }
  try {
    for (const [token, answer] of [['IPv4', '192.168.1.20'], ['CIDR', '192.168.1.0/24'], ['8443', port],
      ['APPROVED', approve ? 'APPROVED' : 'NO']]) {
      await wait(token)
      child.stdin.write(answer + '\n')
    }
    if (!approve) {
      await wait()
      assert.equal(child.exitCode, 0)
      assert(output.includes('已取消，未监听端口。') && !output.includes('TEST_LISTEN'))
      await available(port)
      console.log('PASS npm run start:guest refused without approval, no listen attempt')
      return
    }
    const origin = 'http://' + host + ':' + port
    await wait('TEST_LISTEN', 60000)
    await wait(origin + '/')
    console.log('PASS npm run start:guest accepted interactive approval and printed loopback address')
    execFileSync(process.execPath, [resolve(guest, 'browser.mjs'), origin], {
      cwd: root, stdio: 'inherit', timeout: 360000,
    })
    assert(!done)
    child.stdin.write('\x03')
    await wait()
    await available(port)
    console.log('PASS Ctrl+C released the selected port')
  } finally {
    if (!done) {
      child.stdin.write('\x03')
      await wait(null, 3000).catch(() => child.kill('SIGTERM'))
    }
    child.stdin.end()
  }
}

assert.equal(process.platform, 'linux')
const cache = resolve(root, '.cache')
mkdirSync(cache, { recursive: true })
const dir = mkdtempSync(resolve(cache, 'guest-test-'))
try {
  fixture(dir)
  const port = await available()
  await launch(dir, port, false)
  await launch(dir, port, true)
} catch (error) {
  console.error('FAIL guest launch fixture', error.message.startsWith('Missing terminal event') ? error.message : 'verification failed')
  process.exitCode = 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}
