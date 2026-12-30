import { defineConfig, normalizePath } from 'vite'
import { buildAtlas } from './atlasBuild'
import { mkdirSync, renameSync, writeFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { documentRevision } from './revision'
import vue from '@vitejs/plugin-vue'
// @ts-expect-error Build checks shared by the local, guest, LAN and Worker bundles.
import { windChunk, campaignFiles, assetFileNames } from './arcadeFiles.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  build: { rollupOptions: { output: { assetFileNames } } },
  plugins: [
    { name: 'check-arcade-assets', buildStart() { campaignFiles() } },
    vue(), windChunk, documentRevision(root),
    {
      name: 'isolated-atlas',
      async buildStart() {
        const page = await buildAtlas(root)
        const dir = root + '../.cache/'
        mkdirSync(dir, { recursive: true })
        const temp = dir + 'atlas-' + process.pid + '.tmp'
        writeFileSync(temp, page, { flag: 'wx' })
        renameSync(temp, dir + 'atlas.html')
      }
    },
    {
      name: 'hub-local-only',
      configureServer(server) {
        server.middlewares.use('/__open-in-editor', (_req, res) => { res.writeHead(404).end() })
      }
    }
  ],
  publicDir: false,
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true, cors: false,
    fs: {
      strict: true,
      allow: ['src', 'index.html', 'node_modules', realpathSync(root + 'node_modules')],
      deny: ['**/atlas/**', '**/atlasBuild.ts', '**/.cache/**/atlas.html', '**/.cache/atlas.html', '.env', '.env.*', '*.{crt,pem,key,sqlite*,db*}', '**/.git/**', normalizePath(root) + 'test-results/**']
    },
    headers: {
      'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.HUB_API_PORT || '8765'}`,
        changeOrigin: false,
        configure(proxy) {
          // Vite includes the request URL in proxy error logs.
          proxy.on('error', (_error, request) => { request.url = '/api' })
        }
      }
    }
  },
  preview: { host: '127.0.0.1', cors: false }
})
