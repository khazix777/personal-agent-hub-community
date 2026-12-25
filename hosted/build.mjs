// Stage only the public UI dependencies. No development server, local settings or update client.
import { readFileSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const read = (path) => readFileSync(path, 'utf8')
assert.equal(
  JSON.parse(read('../package.json')).name,
  'personal-agent-hub-community',
  '仅可从干净的社区版构建',
)
const req = createRequire(resolve('../frontend/package.json'))
const { build } = await import(pathToFileURL(req.resolve('vite')).href)
const { default: vue } = await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href)
const root = resolve('.cache/web')
rmSync(root, { recursive: true, force: true })
function put(file, data) {
  const dest = resolve(root, file)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, data)
}
const original = (name) => read('../frontend/src/' + name)
const shell = original('Login.vue')
put(
  'src/Login.vue',
  read('ui/Login.vue').replace('<!-- card-art -->', shell.match(/<svg[^]*?<\/svg>/)[0]) +
    shell.slice(shell.indexOf('<style scoped>')),
)
put('src/session.ts', read('ui/session.ts'))
put('src/protection.ts', read('ui/protection.ts'))
put('src/Community.vue', read('ui/Community.vue'))
put('src/modules/ai/Settings.vue', read('ui/Settings.vue'))
put('index.html', read('../frontend/index.html'))
const files = [
  'App.vue',
  'Home.vue',
  'main.ts',
  'Catalog.vue',
  'registry.ts',
  'style.css',
  'modules/japanese/Fuji.vue',
  'modules/japanese/deck.ts',
  'modules/learning/DailyGoal.vue',
  'modules/learning/studio.css',
  'modules/bridge/Bridge.vue',
  'modules/bridge/bridge.css',
  'modules/japanese/Japanese.vue',
  'modules/learning/useCourse.ts',
  ...[
    'Poker.vue',
    'Rooms.vue',
    'CardFace.vue',
    'SeatAvatar.vue',
    'WalletSummary.vue',
    'poker.css',
    'cards.ts',
    'table.ts',
    'tableMotion.ts',
  ].map((f) => 'modules/poker/' + f),
]
for (const file of files) {
  let code = original(file)
    .replaceAll('本机', '云端')
    .replaceAll('本地', '单机')
    .replaceAll('离线单机', '单机')
  if (file === 'App.vue') {
    code = code
      .replace(', defineAsyncComponent', '')
      .replace(/^const LocalUpdate.*$/m, '')
      .replace(/^ +<LocalUpdate.*$/m, '')
      .replace(
        '<div class="account">',
        `<RouterLink v-if="can('community')" to="/settings/community">社区管理</RouterLink><div class="account">`,
      )
    assert(!code.includes('LocalUpdate') && code.includes('/settings/community'))
  }
  if (file === 'main.ts') {
    code = code.replace(
      'routes: [',
      `routes: [
      { path: '/settings/community', component: () => import('./Community.vue'), meta: { permission: 'community' } },`,
    )
    assert(code.includes('Community.vue'))
  }
  if (file === 'modules/poker/Poker.vue') {
    const target = 'const r = await requestApi(readUrl, {cache:'
    assert(code.includes(target))
    code = code.replace('pollRoom, 250', 'pollRoom, 1700').replace(
      target,
      `const tick = table.value && hand.value?.actor !== 0 && !(hand.value?.done && room.value?.member==='active')
      const r = await requestApi(tick ? api+'/tick'+(props.watchOnly?'?watch=true':'') : readUrl, {
      ...(tick ? {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),version:table.value!.version,action:'tick'})
      }:{}),cache:`,
    )
  }
  if (file === 'modules/poker/Rooms.vue') code = code.replace('refresh, 1500', 'refresh, 30000')
  put('src/' + file, code)
}
const cfg = JSON.parse(read('../frontend/tsconfig.json'))
cfg.compilerOptions.paths = {
  vue: [req.resolve('vue/package.json').replace('package.json', '')],
  'vue-router': [req.resolve('vue-router/package.json').replace('package.json', '')],
}
cfg.compilerOptions.typeRoots = [resolve('../frontend/node_modules/@types')]
cfg.compilerOptions.types = ['node']
put('tsconfig.json', JSON.stringify(cfg))
execFileSync(process.execPath, [req.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', root], {
  stdio: 'inherit',
})
await build({
  root,
  plugins: [vue()],
  configFile: false,
  envFile: false,
  publicDir: false,
  resolve: {
    alias: {
      vue: req.resolve('vue/dist/vue.runtime.esm-bundler.js'),
      'vue-router': req.resolve('vue-router/dist/vue-router.mjs'),
    },
  },
  build: { outDir: resolve('dist'), emptyOutDir: true, sourcemap: false },
})
for (const file of readdirSync('dist', { recursive: true })) {
  if (file === 'assets') continue
  const normalized = file.replaceAll('\\', '/')
  assert(/^(index\.html|assets\/[\w.-]+\.(js|css))$/.test(normalized))
  assert(
    !/sourceMappingURL|\/api\/(updates|admin)|127\.0\.0\.1|localhost:\d|ollama|oauth|LocalUpdate/i.test(
      read('dist/' + file),
    ),
    file,
  )
}
