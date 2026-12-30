import { networkInterfaces } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { guestServer, selectSite } from './server.mjs'
import { buildGuest } from './build.mjs'

async function start() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2) {
    throw new Error('请在交互终端运行 npm run start:guest。')
  }
  console.log('游客版仅提供七款游戏。HTTP 无加密与防篡改保护，请勿输入敏感信息。')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let bind, subnet, port
  try {
    bind = (await prompt.question('IT 指定的内网 IPv4 地址：')).trim()
    subnet = (await prompt.question('获准访问的直连子网 CIDR（例如 192.168.1.0/24）：')).trim()
    const value = (await prompt.question('许可端口（回车使用 8443）：')).trim() || '8443'
    port = /^[1-9]\d{3,4}$/.test(value) ? Number(value) : NaN
    if (await prompt.question('已获 IT 许可在该地址、范围和端口开放 HTTP 游戏时输入 APPROVED，其他输入取消：') !== 'APPROVED') {
      console.log('已取消，未监听端口。')
      return
    }
  } finally {
    prompt.close()
  }
  selectSite({ bind, subnet, port }, networkInterfaces())
  console.log('正在构建游客版…')
  let assets
  try {
    assets = await buildGuest()
  } catch {
    throw new Error('游客版构建或检查未通过。请核对 Node.js 24 和社区前端依赖，参见 docs/guest.md。')
  }
  const site = selectSite({ bind, subnet, port }, networkInterfaces())
  const server = guestServer(site, assets)
  const stop = () => {
    server.close()
    server.closeAllConnections()
    process.stdin.pause()
  }
  server.on('error', () => {
    console.error('监听失败，请核对网卡、许可端口和占用情况。')
    process.exitCode = 1
    stop()
  })
  server.listen({ host: site.bind, port: site.port, exclusive: true }, () => {
    console.log('仅分享给获准的同事：http://' + site.bind + ':' + site.port + '/')
    console.log('保持此窗口开启。按 Ctrl+C 停止。')
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    if (process.platform === 'win32') process.once('SIGBREAK', stop)
    process.stdin.once('end', stop).resume()
  })
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
