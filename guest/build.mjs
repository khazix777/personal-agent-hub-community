// Assemble an isolated production page in memory. No dev server or disk output.
import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

import { windChunk, campaignFiles, images, inlineSvg, checkImage } from '../frontend/arcadeFiles.mjs'

const guest = import.meta.dirname
const frontend = resolve(guest, '../frontend')
const read = path => readFileSync(path, 'utf8')
const ui = ['index.html', 'main.ts', 'App.vue', 'home.css', 'storage.ts']
const modules = {
  arcade: ['CampaignCover.vue', 'Cover.vue', 'SaveNotice.vue', 'clock.ts', 'runtime.ts', 'sound.ts'],
  spark: [
    'Spark.vue', 'CampSky.vue', 'StrategyPicker.vue', 'spark.css',
    'art.ts', 'camp.ts', 'encounters.ts', 'paint.ts', 'riftFloor.ts', 'world.ts',
  ],
  aero: ['Aero.vue', 'aero.css', 'flight.ts', 'hangar.ts', 'illustration.ts', 'renderer.ts'],
  dew: [
    'Cover.vue', 'Dew.vue', 'Garden.vue', 'Icon.vue', 'Panel.vue', 'Portrait.vue',
    'battle.ts', 'catalog.ts', 'dew.css', 'landscape.ts', 'progress.ts', 'render.ts', 'sprites.ts',
  ],
}

function source(file) {
  const base = ui.includes(file) ? resolve(guest, 'ui') : resolve(frontend, 'src')
  const path = resolve(base, file)
  for (let dir = dirname(path); dir !== dirname(base); dir = dirname(dir)) assert(lstatSync(dir).isDirectory())
  assert(lstatSync(path).isFile())
  let code = read(path)
  if (file === 'modules/arcade/runtime.ts') {
    // Reuse the original animation and audio lifecycle, exclude the network profile.
    const split = code.split('export interface SaveNoticeState')
    assert(split.length === 2 && split[1].includes('export function useProfile'))
    code = split[0].replace(/^import .* from '\.\.\/\.\.\/session'\r?$/m, '') +
      "export { useProfile, type SaveNoticeState } from '../../storage'\n"
  }
  if (file === 'modules/spark/Spark.vue') {
    assert(code.includes('to="/apps" aria-label="应用中心"'))
    code = code.replace('to="/apps"', 'to="/"').replaceAll('应用中心', '返回主页')
  }
  assert(!/import\.meta\.env|process\.env|https?:\/\/|@import\b|\/api\/|fetch\s*\(|\b(?:WebSocket|XMLHttpRequest|sendBeacon|EventSource)\b/i.test(code), file)
  return code
}

const paths = new Map([
  ['assets/Crosswind.js', '/assets/Crosswind.js'],
  ['assets/engine.js', '/assets/engine.js'], ['assets/athlete.js', '/assets/athlete.js'],
  ...images.map(name => ['assets/' + name, '/assets/' + name]),
  ['index.html', '/'], ['assets/games.js', '/assets/games.js'], ['assets/games.css', '/assets/games.css'],
])

export function inspect(output) {
  const assets = new Map()
  for (const item of output) {
    const url = paths.get(item.fileName)
    assert(url && !assets.has(url), '构建中出现未许可资源')
    const data = Buffer.from(item.type === 'chunk' ? item.code : item.source)
    if (url.endsWith('.webp')) {
      checkImage(url.slice('/assets/'.length), data)
      assets.set(url, data)
      continue
    }
    const text = data.toString('utf8')
    const limit = url === '/assets/Crosswind.js' ? 128 * 1024 : 1024 * 1024
    assert(data.length > 0 && data.length <= limit, url + ': ' + data.length)
    const scanned = text.replaceAll(/http:\/\/www\.w3\.org\/(?:1999\/xlink|2000\/svg|1998\/Math\/MathML)|https:\/\/vuejs\.org\/error-reference\//g, '')
    // Three uses the XHTML namespace and the GLSL texture-read primitive. Neither is a network call.
    const code = url === "/assets/engine.js" ? scanned.replaceAll('createElementNS("http://www.w3.org/1999/xhtml",', "createElementNS(").replaceAll(/\btexelFetch\(/g, "textureRead(") : scanned
    assert(!/(?:https?|wss?):\/\/|(?:src|href)=["']\/\/|sourceMappingURL|__vite_dev|\/api\/|\/settings\/|\/login|localhost|127\.0\.0\.1|fetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b|账号|管理员|模型|德州|桥牌|日语|登录|注册|密码/i.test(code), url)
    if (url === '/assets/games.js') {
      for (const title of ['霆芽荒野', '星隼航线', '露庭守望', '霜线疾降', '潮碑守夜', '星炉对决', '潮痕', 'hub-guest:']) assert(text.includes(title))
    }
    assets.set(url, data)
  }
  assert.equal(assets.size, paths.size)
  return assets
}

export async function buildGuest() {
  assert.equal(JSON.parse(read(resolve(guest, '../package.json'))).name, 'personal-agent-hub-community')
  process.env.NODE_ENV = 'production'
  const req = createRequire(resolve(frontend, 'package.json'))
  const { build, normalizePath } = await import(pathToFileURL(req.resolve('vite')).href)
  const { default: vue } = await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href)
  const cache = resolve(frontend, '.cache')
  mkdirSync(cache, { recursive: true })
  assert(lstatSync(cache).isDirectory())
  const root = mkdtempSync(resolve(cache, 'guest-'))
  try {
    const inputs = [...ui, ...Object.entries(modules).flatMap(([dir, files]) =>
      files.map(file => 'modules/' + dir + '/' + file))]
    const approved = new Set()
    for (const file of inputs) {
      const path = resolve(root, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, source(file))
      approved.add(normalizePath(path))
    }
    for (const [file, bytes] of campaignFiles()) {
      const path = resolve(root, file)
      mkdirSync(dirname(path), { recursive: true })
      if (file.endsWith('.webp') || file.endsWith('.svg')) {
        // Pinned images were verified byte for byte by campaignFiles().
        writeFileSync(path, bytes)
      } else {
        const code = bytes.toString().replace('本机当前账号', '当前浏览器')
          .replaceAll('to="/apps"', 'to="/"').replaceAll('应用中心', '主页')
        assert(!/import\.meta\.env|process\.env|https?:\/\/|@import\b|\/api\/|fetch\s*\(|\b(?:WebSocket|XMLHttpRequest|sendBeacon|EventSource)\b/i.test(code), file)
        writeFileSync(path, code)
      }
      approved.add(normalizePath(path))
    }
    const config = JSON.parse(read(resolve(frontend, 'tsconfig.json')))
    writeFileSync(resolve(root, 'tsconfig.json'), JSON.stringify({ ...config, include: ['**/*.ts', '**/*.vue'] }))
    execFileSync(process.execPath, [req.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', root], {
      stdio: 'pipe',
    })
    const result = await build({
      root, configFile: false, publicDir: false, envDir: false, envPrefix: [],
      logLevel: 'silent', plugins: [vue(), windChunk],
      build: {
        write: false, sourcemap: false, assetsInlineLimit: inlineSvg, modulePreload: false, cssCodeSplit: false,
        rollupOptions: { output: {
          entryFileNames: 'assets/games.js', chunkFileNames: 'assets/[name].js',
          assetFileNames: a => a.names[0].endsWith('.webp') ? 'assets/[name][extname]' : 'assets/games.[ext]',
          manualChunks(id) {
            if (id.includes('/node_modules/three/')) return 'engine'
            if (id.endsWith('/frostline/athlete.ts')) return 'athlete'
          },
        } },
      },
    })
    const dependencies = normalizePath(resolve(frontend, 'node_modules')) + '/'
    for (const chunk of result.output.filter(o => o.type === 'chunk')) {
      for (const module of Object.keys(chunk.modules)) {
        const file = normalizePath(module.split('?')[0])
        if (approved.has(file) || file === '\0plugin-vue:export-helper') continue
        // Vite wraps the single async component even without modulepreload.
        if (file === '\0vite/preload-helper.js' && chunk.fileName === 'assets/games.js') continue
        if (file.startsWith(dependencies + 'three/')) {
          assert(['build/three.module.js', 'build/three.core.js', 'examples/jsm/utils/BufferGeometryUtils.js']
            .includes(file.slice(dependencies.length + 6)), '未许可的引擎模块')
          continue
        }
        assert(file.startsWith(dependencies) && /^(?:vue|vue-router|@vue\/[\w-]+)\//.test(file.slice(dependencies.length)),
          '构建中出现未许可模块')
      }
    }
    return inspect(result.output)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
