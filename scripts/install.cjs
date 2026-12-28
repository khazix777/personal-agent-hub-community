// Only the root "npm install" lifecycle syncs dependencies. No global installs.
const { spawnSync } = require('node:child_process')
const { existsSync, lstatSync, mkdirSync, realpathSync } = require('node:fs')
const { resolve } = require('node:path')

process.chdir(resolve(__dirname, '..'))
const windows = process.platform === 'win32'
const uv = resolve(windows ? '.tools/uv.exe' : '.tools/uv')
const python = resolve(windows ? '.venv/Scripts/python.exe' : '.venv/bin/python')
const managedHome = resolve('.tools/python/cpython-3.12.14-windows-x86_64-none')
const managed = resolve(managedHome, 'python.exe')
const tmp = resolve('.cache/tmp')
const env = {
  ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp,
  UV_CACHE_DIR: resolve('.cache/uv'), UV_PYTHON_INSTALL_DIR: resolve('.tools/python'),
  UV_PYTHON_BIN_DIR: resolve('.tools/bin'), UV_PYTHON_INSTALL_REGISTRY: '0', UV_VENV_CLEAR: '0',
  npm_config_cache: resolve('.cache/npm')
}
// A shell's uv target/prefix must never redirect the project sync.
for (const key of Object.keys(env)) {
  if (/^UV_(TARGET|PREFIX|SYSTEM_PYTHON|PROJECT_ENVIRONMENT|PYTHON)$/i.test(key)) delete env[key]
}
const invalid = '项目 .venv 不完整、含链接或不是独立的 Python 3.12 环境。已停止，请按 docs/windows-setup.md 核对并保留原目录。'

function stop(message) {
  console.error(message)
  process.exit(1)
}

function run(tool, args, message, capture = false) {
  const result = spawnSync(tool, args, { env, stdio: capture ? 'pipe' : 'inherit', encoding: 'utf8' })
  if (result.status !== 0) stop(message)
  return result.stdout
}

function samePath(value, expected) {
  return typeof value === 'string' && value.replaceAll('/', '\\').toLowerCase() === expected.toLowerCase()
}

// Check components before running either Windows interpreter. lstat also sees
// broken links which existsSync would mistake for a fresh installation.
function plain(path, directory = false) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  return stat && !stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile()) &&
    (!windows || samePath(realpathSync.native(path), resolve(path)))
}

function requireUv() {
  const setup = '请按 docs/windows-setup.md 核验 uv 0.13.9 并放到 ' + uv
  if (!plain('.tools', true) || !(windows ? plain(uv) : existsSync(uv)) ||
      (lstatSync('.tools/python', { throwIfNoEntry: false }) && !plain('.tools/python', true)) ||
      !/^uv 0\.13\.9(?:\s|$)/.test(run(uv, ['--version'], setup, true))) stop(setup)
}

// uv 0.13.9 writes the failed query to stderr. Never execute a path from
// diagnostics. Creation and sync must identify different interpreters.
function mappingVersion(result, creating) {
  if (!windows || result.error || result.signal || result.status !== 2 || !result.stderr) return
  const lines = result.stderr.trim().split(/\r?\n/).map(line => line.trim())
  const [label, json, warning] = lines.slice(-3)
  if (label !== '[stdout]' || warning !== 'Could not open file mapping object (2).') return
  const target = creating ? managed : python
  const details = lines.slice(0, -3)
  while (details[0] === '' || /^(Downloading|Downloaded) /.test(details[0])) details.shift()
  if (details.at(-1) === '') details.pop()

  // uv may report the query directly, or wrap it in a failed inspection.
  // Only the direct form may break immediately after the quoted path.
  const source = /^error: Failed to inspect Python interpreter(?: from .+)? at \x60([^\x60]+)\x60$/.exec(details[0])
  if (source && (details.length !== 2 || !samePath(resolve(source[1]), target))) return
  const query = source
    ? /^cause: Querying Python at \x60([^\x60]+)\x60 returned an invalid response: trailing characters at line 2 column 1$/.exec(details[1])
    : /^error: Querying Python at \x60([^\x60\n]+)\x60[ \n]returned an invalid response: trailing characters at line 2 column 1$/.exec(details.join('\n'))
  if (!query || !samePath(query[1], target)) return
  try {
    const probe = JSON.parse(json)
    const m = probe.markers
    if (probe.result !== 'success' || m.implementation_name !== 'cpython' || m.sys_platform !== 'win32' ||
        m.platform_machine !== 'AMD64' || m.python_version !== '3.12' || m.implementation_version !== m.python_full_version ||
        !/^3\.12\.\d+$/.test(m.python_full_version) || !samePath(probe.sys_executable, target) ||
        !samePath(probe.sys_prefix, creating ? managedHome : resolve('.venv'))) return
    if (creating && (m.python_full_version !== '3.12.14' || !samePath(probe.sys_base_prefix, managedHome) ||
        !samePath(probe.sys_base_executable, managed))) return
    return m.python_full_version
  } catch {
    return
  }
}

function uvStep(creating) {
  const args = creating ? ['venv', '--managed-python', '--python', '3.12.14', '.venv']
    : ['pip', 'sync', '--python', python, 'backend/requirements.lock']
  const result = spawnSync(uv, ['--no-config', ...args],
    { env, encoding: 'utf8', stdio: ['inherit', 'inherit', 'pipe'] })
  const version = mappingVersion(result, creating)
  if (version) {
    console.warn('检测到 Windows 文件映射提示干扰 uv 探测，将使用项目 .venv 内的 pip 安装锁定版本。')
    return version
  }
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.status !== 0) stop(creating ? '创建 .venv 失败，请检查网络和项目目录权限。'
    : '后端 uv 同步失败，请检查网络及 backend/requirements.lock。')
}

function syncBackend() {
  const fresh = !lstatSync('.venv', { throwIfNoEntry: false })
  let repairVersion
  if (fresh) {
    requireUv()
    repairVersion = uvStep(true)
    if (repairVersion) {
      if (lstatSync('.venv', { throwIfNoEntry: false }) || !plain('.tools/python', true) ||
          !plain(managedHome, true) || !plain(managed) || lstatSync(managed).nlink !== 1) stop(invalid)
      run(managed, ['-I', '-S', 'scripts/check_lock.py', '--create'], '无法用项目内的 Python 3.12.14 创建独立 .venv，请保留现场并核对环境。')
    }
  }
  if (!plain('.venv', true) || !plain('.venv/pyvenv.cfg') ||
      (windows && (!plain('.venv/Scripts', true) || !plain(python)))) stop(invalid)
  // Exit status is independent of the extra stdout emitted by some Windows hosts.
  const check = ['-I', 'scripts/check_lock.py']
  const probe = spawnSync(python, fresh ? [...check, '--fresh'] : check, { env, stdio: 'inherit' })
  if (probe.status === 0 && !fresh) {
    console.log('后端依赖已符合当前平台锁文件，跳过同步。')
    return
  }
  if (probe.status !== 10 && probe.status !== 0) stop(invalid)
  if (!fresh) requireUv()
  repairVersion ??= uvStep(false)
  if (repairVersion) {
    run(python, [...check, '--repair', repairVersion], '后端 pip 兼容安装失败，请检查项目 Python、网络及锁定的二进制包。')
  }
  run(python, check, '后端依赖复验失败，请核对 backend/requirements.lock 和 .venv。')
}

const [major, minor] = process.versions.node.split('.').map(Number)
if (!(major === 20 && minor >= 19 || major === 22 && minor >= 12 || major > 22)) {
  stop('请安装 Node.js 24 和 npm 后重试。')
}
run('git', ['--version'], '请先安装 Git 并检查 PATH。', true)
if (!process.env.npm_execpath) stop('请在仓库根目录执行 npm install。')
mkdirSync(tmp, { recursive: true })
syncBackend()
run(process.execPath, [process.env.npm_execpath, '--prefix', 'frontend', 'ci', '--include=dev', '--no-audit', '--no-fund'],
  '前端依赖同步失败，请检查网络及 frontend/package-lock.json。')
console.log('前后端依赖已就绪，请在仓库根目录运行 npm start。')
