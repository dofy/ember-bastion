import { readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const target = process.argv[2]
if (!target?.endsWith('.html')) throw Error('Usage: npm run offline -- /path/to/new.html')

// Package the same production bytes. Fail closed if a future build adds lazy
// chunks or media until we can inline those as well.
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
  .replace(
    /<script [^>]*src="[^"]+"><\/script>/,
    () => '<script type="module">' + js.replaceAll(/<\/script/gi, '<\\/script') + '</script>',
  )
  .replace(/<link [^>]*href="[^"]+\.css"[^>]*>/, () => '<style>' + css + '</style>')
if (page.includes('/assets/') || !page.includes('<style>') || !page.includes('<script type="module">')) {
  throw Error('Could not inline production assets')
}
await writeFile(target, page, { flag: 'wx' })
console.log(resolve(target))
