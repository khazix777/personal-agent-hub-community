// Only the root "npm install" lifecycle syncs dependencies. No global installs.
const { spawnSync } = require('node:child_process')
const { existsSync, lstatSync, mkdirSync } = require('node:fs')
const { resolve } = require('node:path')

process.chdir(resolve(__dirname, '..'))
const windows = process.platform === 'win32'
const uv = resolve(windows ? '.tools/uv.exe' : '.tools/uv')
const python = resolve(windows ? '.venv/Scripts/python.exe' : '.venv/bin/python')
const tmp = resolve('.cache/tmp')
const env = {
  ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp,
  UV_CACHE_DIR: resolve('.cache/uv'), UV_PYTHON_INSTALL_DIR: resolve('.tools/python'),
  UV_PYTHON_BIN_DIR: resolve('.tools/bin'), UV_PYTHON_INSTALL_REGISTRY: '0',
  npm_config_cache: resolve('.cache/npm')
}

function stop(message) {
  console.error(message)
  process.exit(1)
}

function run(tool, args, message, capture = false) {
  const result = spawnSync(tool, args, { env, stdio: capture ? 'pipe' : 'inherit', encoding: 'utf8' })
  if (result.status !== 0) stop(message)
  return result.stdout
}

const [major, minor] = process.versions.node.split('.').map(Number)
if (!(major === 20 && minor >= 19 || major === 22 && minor >= 12 || major > 22)) {
  stop('请安装 Node.js 24 和 npm 后重试。')
}
run('git', ['--version'], '请先安装 Git 并检查 PATH。', true)
const setup = '请按 docs/windows-setup.md 核验 uv 0.13.9 并放到 ' + uv
if (!existsSync(uv) || !/^uv 0\.13\.9\b/.test(run(uv, ['--version'], setup, true))) stop(setup)
if (!process.env.npm_execpath) stop('请在仓库根目录执行 npm install。')

mkdirSync(tmp, { recursive: true })
if (!existsSync('.venv')) {
  run(uv, ['--no-config', 'venv', '--managed-python', '--python', '3.12.14', '.venv'],
    '创建 .venv 失败，请检查网络和项目目录权限。')
}
const invalid = '项目 .venv 不完整或不是 Python 3.12，请按 docs/windows-setup.md 核对。'
if (lstatSync('.venv').isSymbolicLink() || !existsSync('.venv/pyvenv.cfg')) stop(invalid)
run(python, ['-I', '-c', 'import sys, pathlib, sqlite3; sys.exit(sys.version_info[:2] != (3, 12) or pathlib.Path(sys.prefix) != pathlib.Path.cwd() / ".venv")'], invalid)
run(uv, ['--no-config', 'pip', 'sync', '--python', python, 'backend/requirements.lock'],
  '后端依赖同步失败，请检查网络及 backend/requirements.lock。')
run(process.execPath, [process.env.npm_execpath, '--prefix', 'frontend', 'ci', '--include=dev', '--no-audit', '--no-fund'],
  '前端依赖同步失败，请检查网络及 frontend/package-lock.json。')
console.log('前后端依赖已就绪，请在仓库根目录运行 npm start。')
