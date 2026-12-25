// Generated for the HTML document at load/build time. The source digest also identifies
// uncommitted UI work and never changes in an already loaded document.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

export function documentRevision(root: string): Plugin {
  let lastDocument = ''
  return {
    name: 'hub-document-revision',
    transformIndexHtml(_html, context) {
      const digest = createHash('sha256')
      function addDirectory(dir: string) {
        const entries = readdirSync(join(root, dir), { withFileTypes: true })
        for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
          const relative = dir + '/' + entry.name
          if (entry.isDirectory()) addDirectory(relative)
          if (entry.isFile()) {
            digest.update(relative).update('\0').update(readFileSync(join(root, relative))).update('\0')
          }
        }
      }
      addDirectory('src')
      let commit = 'local'
      try {
        // Plain source exports may sit inside an unrelated checkout.
        const [prefix, head] = execFileSync('git', ['rev-parse', '--show-prefix', '--short=10', 'HEAD'], {
          cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500
        }).trimEnd().split(/\r?\n/)
        if (prefix.replaceAll('\\', '/') === 'frontend/' && /^[0-9a-f]{10,64}$/.test(head)) commit = head
      } catch { /* A source export can still display a content revision. */ }
      const revision = commit + '/' + digest.digest('hex').slice(0, 8)
      // A checkout can replace sources before the OS watcher delivers its events.
      // Revalidate the dev module graph before serving the new document and its imports.
      if (context.server && revision !== lastDocument) {
        context.server.environments.client.moduleGraph.invalidateAll()
        lastDocument = revision
      }
      return [{ tag: 'meta', attrs: { name: 'hub-ui', content: revision } }]
    }
  }
}
