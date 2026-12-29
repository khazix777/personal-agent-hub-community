import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { build } from 'vite'

function digest(content: string) {
  return createHash('sha256').update(content).digest('base64')
}

// Separate build in both development and production. Do not inject the
// site's clients, dev server, service workers or environment variables.
export async function buildAtlas(frontendRoot: string): Promise<string> {
  const compiler = vue()
  const result = await build({
    root: frontendRoot, configFile: false, publicDir: false, envFile: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [compiler, {
      name: 'atlas-production-components',
      buildStart() {
        // A nested build during local development inherits NODE_ENV. Keep
        // Vue from embedding the machine's absolute SFC paths in __file.
        const api = compiler.api
        if (!api) throw Error('Atlas compiler unavailable')
        api.options = { ...api.options, isProduction: true, devToolsEnabled: false }
      },
    }],
    build: {
      lib: { entry: resolve(frontendRoot, 'atlas/main.ts'), formats: ['iife'], name: 'Atlas' },
      target: 'es2022', write: false, cssCodeSplit: false, minify: 'esbuild',
    }
  })
  if ('on' in result) throw Error('Unexpected Atlas watch mode')
  const files = [result].flat().flatMap(bundle => bundle.output)
  const js = files.find(file => file.type === 'chunk')
  const css = files.find(file => file.type === 'asset' && file.fileName.endsWith('.css'))
  if (files.length !== 2 || js?.type !== 'chunk' || js.imports.length || js.dynamicImports.length ||
      css?.type !== 'asset' || typeof css.source !== 'string') throw Error('Unexpected Atlas assets')
  const licenses = ['vue', 'three'].map(name =>
    readFileSync(resolve(frontendRoot, 'node_modules', name, 'LICENSE'), 'utf8'))
  const script = js.code.replace(/<\/script/gi, '<\\/script').replace(/\r\n?/g, '\n')
  if (/["']__file["']\s*,|sourceMappingURL=/.test(script) || script.includes(resolve(frontendRoot).replaceAll('\\', '/'))) {
    throw Error('Unexpected Atlas debug metadata')
  }
  const style = css.source.replace(/\r\n?/g, '\n')
  if (/<\/style/i.test(style) || licenses.some(text => text.includes('-->'))) throw Error('Invalid Atlas asset')
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
    "object-src 'none'", "worker-src 'none'", "frame-src 'none'",
    `script-src 'sha256-${digest(script)}'`, `style-src 'sha256-${digest(style)}'`,
  ].join('; ')
  return `<!doctype html><html lang="zh-CN" translate="no"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Code Atlas</title><style>${style}</style></head>
<body spellcheck="false" autocorrect="off"><div id="atlas"></div>
<script>${script}</script><!--${licenses.join('\n')}--></body></html>`
}
