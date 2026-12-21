import { readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const target = process.argv[2]
if (!target?.endsWith('.html')) throw Error('Usage: npm run offline -- /path/to/new.html')

// Package the same production bytes. Fail closed if a future build adds
// unknown artifacts, lazy chunks, or media until we can inline those as well.
const ALLOWED_DIST_ROOT = new Set(['assets', 'icons', 'index.html', 'manifest.webmanifest', 'sw.js'])
const ALLOWED_ICONS = new Set([
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
])

const rootEntries = await readdir('dist')
for (const entry of rootEntries) {
  if (!ALLOWED_DIST_ROOT.has(entry)) {
    throw Error('Unexpected build artifact in dist/: ' + entry)
  }
}
for (const required of ALLOWED_DIST_ROOT) {
  if (!rootEntries.includes(required)) {
    throw Error('Missing expected build artifact in dist/: ' + required)
  }
}

const iconEntries = await readdir('dist/icons')
for (const icon of iconEntries) {
  if (!ALLOWED_ICONS.has(icon)) {
    throw Error('Unexpected icon artifact in dist/icons/: ' + icon)
  }
}
for (const required of ALLOWED_ICONS) {
  if (!iconEntries.includes(required)) {
    throw Error('Missing expected icon in dist/icons/: ' + required)
  }
}

const files = await readdir('dist/assets')
const script = files.find((name) => name.endsWith('.js'))
const style = files.find((name) => name.endsWith('.css'))
if (!script || !style || files.length !== 2) throw Error('Expected one script and one stylesheet')
const read = (name) => readFile(resolve('dist', name), 'utf8')
const [html, js, css] = await Promise.all([
  read('index.html'),
  read('assets/' + script),
  read('assets/' + style),
])
const page = html
  .replace(/^\s*<link [^>]*rel="manifest"[^>]*>\r?\n?/gm, '')
  .replace(/^\s*<link [^>]*rel="apple-touch-icon"[^>]*>\r?\n?/gm, '')
  .replace(
    /<script [^>]*src="[^"]+"><\/script>/,
    () => '<script type="module">' + js.replaceAll(/<\/script/gi, '<\\/script') + '</script>',
  )
  .replace(/<link [^>]*href="[^"]+\.css"[^>]*>/, () => '<style>' + css + '</style>')
if (
  page.includes('/assets/') ||
  page.includes('manifest.webmanifest') ||
  page.includes('apple-touch-icon') ||
  !page.includes('<style>') ||
  !page.includes('<script type="module">')
) {
  throw Error('Could not inline production assets cleanly')
}
await writeFile(target, page, { flag: 'wx' })
console.log(resolve(target))
