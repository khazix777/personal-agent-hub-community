// Do not pull, install packages, inherit model credentials or start the local UI.
const { spawn } = require('node:child_process')
const { existsSync, mkdirSync } = require('node:fs')
const { resolve } = require('node:path')
const { createInterface } = require('node:readline/promises')
const root = resolve(__dirname, '..')
const python = resolve(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')

async function start() {
  if (!existsSync(python)) {
    console.error('请先按 docs/lan.md 在独立社区目录安装依赖。')
    process.exitCode = 1
    return
  }
  const args = process.argv.slice(2)
  if (!args.length && process.stdin.isTTY && process.stdout.isTTY) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout })
    try {
      const answer = await prompt.question('仅当 IT 已批准本次监听、网卡、子网与证书时输入 APPROVED，其他输入取消。\n')
      if (answer === 'APPROVED') args.push('--it-approved')
    } finally {
      prompt.close()
    }
  }
  const temp = resolve(root, '.cache/tmp')
  mkdirSync(temp, { recursive: true })
  const env = { TEMP: temp, TMP: temp, TMPDIR: temp }
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'COMSPEC', 'LANG', 'LC_ALL']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const child = spawn(python, [
    '-I', '-B', '-X', 'utf8', 'lan/start.py', process.execPath, ...args,
  ], { cwd: root, stdio: ['pipe', 'inherit', 'inherit'], env })
  const stop = () => child.stdin.end()
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  if (process.platform === 'win32') process.on('SIGBREAK', stop)
  child.on('error', () => {
    console.error('启动失败，请检查社区版的 Python 环境。')
    process.exitCode = 1
  })
  child.on('exit', (code, signal) => {
    process.exitCode = code ?? (signal === 'SIGINT' ? 0 : 1)
  })
}

start().catch(() => {
  console.error('无法启动内网版。请检查工作目录与依赖。')
  process.exitCode = 1
})
