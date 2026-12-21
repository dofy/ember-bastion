import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { renderServiceWorkerSource } from './src/pwa/sw-core.ts'

function resolveAppVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version?: unknown
  }
  return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '0.0.0'
}

function resolveBuildSha(): string {
  const envSha = process.env.GITHUB_SHA?.trim()
  if (envSha && /^[0-9a-f]{7,40}$/i.test(envSha)) return envSha.slice(0, 7).toLowerCase()
  try {
    const out = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return /^[0-9a-f]{7,40}$/i.test(out) ? out.slice(0, 7).toLowerCase() : ''
  } catch {
    return ''
  }
}

async function collectFiles(dir: string, root: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const out: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await collectFiles(full, root)))
    } else if (entry.isFile()) {
      const rel = relative(root, full).split('\\').join('/')
      if (rel !== 'sw.js') out.push(rel)
    }
  }
  return out.sort()
}

function emberServiceWorkerPlugin(): Plugin {
  let outDir = 'dist'
  return {
    name: 'ember-bastion-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const files = await collectFiles(outDir, outDir)
      const hash = createHash('sha256')
      for (const rel of files) {
        hash.update(rel)
        hash.update('\0')
        hash.update(await readFile(join(outDir, rel)))
        hash.update('\0')
      }
      const version = hash.digest('hex').slice(0, 12)
      const source = renderServiceWorkerSource(version, files)
      await writeFile(join(outDir, 'sw.js'), source, 'utf8')
    },
  }
}

export default defineConfig({
  base: '/ember-bastion/',
  define: {
    __APP_VERSION__: JSON.stringify(resolveAppVersion()),
    __BUILD_SHA__: JSON.stringify(resolveBuildSha()),
  },
  // A static same-origin preview needs no CORS. Vary: Origin makes the
  // precached JS and CSS miss on the first offline navigation in Chromium.
  preview: { cors: false },
  build: { modulePreload: false },
  plugins: [emberServiceWorkerPlugin()],
})
