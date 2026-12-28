// Simulate Windows around the real npm lifecycle script. No disk or network writes.
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join, win32 } = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')

const source = readFileSync(join(__dirname, 'install.cjs'), 'utf8')
const root = 'J:\\中文 测试 & games'
const resolve = (...paths) => win32.resolve(root, ...paths)
const python = resolve('.venv/Scripts/python.exe')
const home = resolve('.tools/python/cpython-3.12.14-windows-x86_64-none')
const managed = resolve(home, 'python.exe')
const warning = 'Could not open file mapping object (2).'

function diagnostic(create, edit = () => {}) {
  const exe = create ? managed : python
  const version = create ? '3.12.14' : '3.12.10'
  const data = {
    result: 'success', sys_prefix: create ? home : resolve('.venv'), sys_executable: exe,
    sys_base_prefix: home, sys_base_executable: managed,
    markers: { python_version: '3.12', python_full_version: version, implementation_version: version,
      implementation_name: 'cpython', sys_platform: 'win32', platform_machine: 'AMD64' }
  }
  edit(data)
  return [
    create ? ' Downloaded cpython-3.12.14-windows-x86_64-none' : '',
    'error: Failed to inspect Python interpreter from ' + (create ? 'managed installations' : 'provided path')
      + ' at \x60' + win32.relative(root, exe) + '\x60',
    '  cause: Querying Python at \x60' + exe + '\x60 returned an invalid response: trailing characters at line 2 column 1',
    '', '         [stdout]', '         ' + JSON.stringify(data), '         ' + warning, ''
  ].join('\r\n')
}

function install({ fresh = false, checks = [10, 0], failure = '', failCreate = '', repair = 0, build = 0,
  ci = 0, missing = '', link = '', redirect = '', partial = false, status = 2, platform = 'win32' } = {}) {
  const calls = [], messages = []
  const write = text => messages.push(text)
  const env = { npm_execpath: 'npm-cli.js', UV_TARGET: 'elsewhere', UV_VENV_CLEAR: '1' }
  const exit = new Error('installation stopped')
  let created = !fresh
  function spawnSync(tool, args, opts) {
    assert.equal(opts.env.UV_CACHE_DIR, resolve('.cache/uv'))
    assert.equal(opts.env.UV_VENV_CLEAR, '0')
    assert.equal(opts.env.UV_TARGET, undefined)
    if (tool === 'git') return { status: 0 }
    if (tool === managed) {
      assert.equal(created, false)
      assert.deepEqual([...args], ['-I', '-S', 'scripts/check_lock.py', '--create'])
      calls.push('venv')
      created = true
      return { status: build, stdout: warning }
    }
    if (tool === python) {
      assert.ok(created)
      assert.deepEqual([...args.slice(0, 2)], ['-I', 'scripts/check_lock.py'])
      const fix = args.includes('--repair')
      if (fix) assert.equal(args[3], failCreate ? '3.12.14' : '3.12.10')
      calls.push(fix ? 'repair' : args.includes('--fresh') ? 'fresh-check' : 'check')
      return { status: fix ? repair : checks.shift(), stdout: warning }
    }
    if (tool === resolve(platform === 'win32' ? '.tools/uv.exe' : '.tools/uv')) {
      if (args[0] === '--version') {
        calls.push('version')
        return { status: 0, stdout: 'uv 0.13.9 (x86_64-pc-windows-msvc)' }
      }
      if (args[1] === 'venv') {
        assert.deepEqual([...args], ['--no-config', 'venv', '--managed-python', '--python', '3.12.14', '.venv'])
        calls.push('create')
        created = !failCreate || partial
        return { status: failCreate ? status : 0, stderr: failCreate }
      }
      assert.deepEqual([...args], ['--no-config', 'pip', 'sync', '--python', python, 'backend/requirements.lock'])
      calls.push('sync')
      return { status: failure ? status : 0, stderr: failure }
    }
    assert.equal(tool, 'node.exe')
    assert.deepEqual([...args], [env.npm_execpath, '--prefix', 'frontend', 'ci', '--include=dev', '--no-audit', '--no-fund'])
    calls.push('ci')
    return { status: ci }
  }
  const modules = {
    'node:child_process': { spawnSync },
    'node:fs': {
      existsSync: path => path !== missing,
      lstatSync(path) {
        if (path === missing || (path === '.venv' && !created)) return
        const dir = !/\.(?:exe|cfg)$/.test(path) && !path.endsWith('\\uv')
        return { isSymbolicLink: () => path === link, isDirectory: () => dir, isFile: () => !dir, nlink: 1 }
      },
      realpathSync: { native: path => resolve(path === redirect ? 'wrong' : path) }, mkdirSync() {}
    },
    'node:path': { resolve }
  }
  try {
    runInNewContext(source, {
      __dirname: resolve('scripts'), require: id => modules[id],
      console: { log: write, error: write, warn: write },
      process: { env, versions: { node: '24.0.0' }, execPath: 'node.exe', platform,
        chdir() {}, stderr: { write }, exit() { throw exit } }
    })
  } catch (error) {
    if (error !== exit) throw error
  }
  return { calls, last: messages.at(-1) }
}

test('matching manual installation ignores extra stdout and needs no uv', () => {
  const result = install({ checks: [0], missing: resolve('.tools/uv.exe') })
  assert.deepEqual(result.calls, ['check', 'ci'])
  assert.match(result.last, /已就绪/)
})

test('ordinary first install and sync still verify the lock', () => {
  assert.deepEqual(install().calls, ['check', 'version', 'sync', 'check', 'ci'])
  assert.deepEqual(install({ fresh: true }).calls, ['version', 'create', 'fresh-check', 'sync', 'check', 'ci'])
  assert.deepEqual(install({ checks: [1] }).calls, ['check'])
})

test('fresh mapping failure uses only the fixed interpreter, creates once, verifies and seeds project pip', () => {
  const result = install({ fresh: true, failCreate: diagnostic(true) })
  assert.deepEqual(result.calls, ['version', 'create', 'venv', 'fresh-check', 'repair', 'check', 'ci'])
  assert.match(result.last, /已就绪/)
})

// The direct error can appear on the first managed download. The terminal
// may wrap it visually, or the actual stream may break just after the path.
function directError(create, separator = ' ') {
  const stdout = diagnostic(create).split('[stdout]')[1]
  return 'error: Querying Python at \x60' + (create ? managed : python) + '\x60' + separator
    + 'returned an invalid response: trailing characters at line 2 column 1\r\n\r\n         [stdout]' + stdout
}

test('direct Windows query failure matches both the screenshot and its exact continuation', () => {
  for (const separator of [' ', '\r\n  ']) {
    const failCreate = (separator === ' ' ? '' : ' Downloaded cpython-3.12.14-windows-x86_64-none\r\n\r\n') + directError(true, separator)
    assert.deepEqual(install({ fresh: true, failCreate }).calls,
      ['version', 'create', 'venv', 'fresh-check', 'repair', 'check', 'ci'])
    assert.deepEqual(install({ failure: directError(false, separator) }).calls,
      ['check', 'version', 'sync', 'repair', 'check', 'ci'])
  }
})

test('direct diagnostic rejects other breaks, extra errors and mismatched metadata', () => {
  const good = directError(true)
  for (const failCreate of [directError(true, '\r\nunrelated\r\n'), good.replace('invalid response', 'invalid\nresponse'),
    good.replace('error:', 'cause:'), 'error: unexpected\n' + good, good + 'another error',
    good.replace(managed, python), good.replace('success', 'failed'), good.replace('{"result"', '{'),
    good.replaceAll('3.12.14"', '3.12.13"'), good.replace('AMD64', 'ARM64'), good.replace(warning, 'other')]) {
    assert.deepEqual(install({ fresh: true, failCreate }).calls, ['version', 'create'])
  }
  assert.deepEqual(install({ fresh: true, failCreate: good, status: 1 }).calls, ['version', 'create'])
})

test('existing venv mapping failure uses only the venv, then independently verifies', () => {
  assert.deepEqual(install({ failure: diagnostic(false) }).calls, ['check', 'version', 'sync', 'repair', 'check', 'ci'])
})

for (const fresh of [true, false]) {
  test((fresh ? 'creation' : 'sync') + ' rejects incorrect diagnostics, interpreter or marker data', () => {
    const good = diagnostic(fresh)
    const bad = ['network error', warning, diagnostic(!fresh), good.replace(warning, 'unrelated'),
      good.replace('success', 'error'), good.replace('trailing characters', 'invalid type'),
      good.replace('Querying Python at ', 'Querying Python at different'), good.replace('{"result"', '{'),
      good.replace('AMD64', 'ARM64'), good.replace('win32', 'linux'), good + 'another failure',
      diagnostic(fresh, p => { p.sys_prefix = resolve('.other') }),
      diagnostic(fresh, p => { p.sys_executable = resolve('fake.exe') }),
      diagnostic(fresh, p => { p.markers.python_full_version = p.markers.implementation_version = '3.13.0' })]
    if (fresh) bad.push(diagnostic(true, p => { p.sys_base_prefix = root }),
      diagnostic(true, p => { p.sys_base_executable = python }), good.replaceAll('3.12.14"', '3.12.13"'))
    for (const log of bad) {
      const result = install({ fresh, [fresh ? 'failCreate' : 'failure']: log })
      assert.deepEqual(result.calls, fresh ? ['version', 'create'] : ['check', 'version', 'sync'])
      assert.match(result.last, /失败/)
    }
  })
}

test('no repair on a different platform, exit status, partial directory or linked interpreter', () => {
  for (const option of [{ platform: 'linux' }, { status: 1 }, { partial: true }, { missing: managed },
    { link: '.tools/python' }, { link: home }, { link: managed }, { redirect: managed }]) {
    const result = install({ fresh: true, failCreate: diagnostic(true), ...option })
    assert.deepEqual(result.calls, option.link === '.tools/python' ? [] : ['version', 'create'])
  }
  for (const option of [{ link: '.venv' }, { link: '.venv/Scripts' }, { link: python }, { missing: '.venv/pyvenv.cfg' }]) {
    assert.deepEqual(install(option).calls, [])
  }
})

test('failed creation, checks or repair stop before frontend ci', () => {
  for (const options of [{ fresh: true, failCreate: diagnostic(true), build: 1 },
    { fresh: true, failCreate: diagnostic(true), checks: [1] }, { failure: diagnostic(false), repair: 1 },
    { failure: diagnostic(false), checks: [10, 10] }, { checks: [10, 10] }]) {
    assert.ok(!install(options).calls.includes('ci'))
  }
})

test('frontend failure does not report success', () => {
  assert.match(install({ ci: 1 }).last, /前端依赖同步失败/)
})
