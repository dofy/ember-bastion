import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { renderServiceWorkerSource } from './src/pwa/sw-core.ts'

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
  build: { modulePreload: false },
  plugins: [emberServiceWorkerPlugin()],
})
