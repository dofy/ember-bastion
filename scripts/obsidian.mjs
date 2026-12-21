// Internal fixtures only. No preview route, stage registration or save in the game.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import pkg from '../package.json' with { type: 'json' }
import { sites, viewport } from '../src/world.ts'

const folder = process.argv[2] ?? 'output/obsidian-internal'
const sizes = [
  [390, 844, 2, { top: 47, bottom: 34 }],
  [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
  [768, 1024, 2, { top: 24, bottom: 34 }],
  [1280, 720, 1, {}],
  [1280, 720, 2, {}],
]

async function renderFixtures([width, height, dpr, insets]) {
  const { Battle } = await import('/src/battle/game.ts')
  const { unitScale } = await import('/src/battle/path.ts')
  const { viewport, point } = await import('/src/world.ts')
  const { drawChart } = await import('/src/art/chart.ts')
  const { Brush } = await import('/src/art/brush.ts')
  const { drawEnemy } = await import('/src/art/units.ts')
  const { landscape } = await import('/src/art/scene.ts')
  const { combat } = await import('/src/art/battle.ts')
  const view = viewport(width, height, dpr, insets)
  const step = 1 / 60
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d', { willReadFrequently: true })
  const images = {}
  const clearance = {}
  const kinds = ['beetle', 'golem', 'shard', 'boss_valkorn']
  function spawn(kind) {
    const battle = new Battle()
    battle.setView(view)
    battle.mission.waves = [{ gap: 1, units: [kind] }]
    battle.launch()
    return battle
  }
  // Paint the entire sprite relative to the physical edge, including the title and weapon.
  canvas.width = canvas.height = 640
  const b = new Brush(c)
  const scale = view.scale * dpr * unitScale(view)
  for (const kind of kinds) {
    const battle = spawn(kind)
    const enemy = battle.approaching[0]
    const p = view.screen(enemy.pos)
    const anchor = dpr * (view.portrait ? p.y - height : -p.x)
    c.clearRect(0, 0, 640, 640)
    for (let frame = 0; frame < 36; frame++) {
      const t = frame / 6
      b.at(320, 320, scale, () => drawEnemy(b, enemy, t, false))
      if (!frame) battle.update(step)
    }
    const data = c.getImageData(0, 0, 640, 640).data
    let reach = 0
    for (let i = 0; i < 640 * 640; i++) {
      if (!data[4 * i + 3]) continue
      reach = Math.max(reach, view.portrait ? 320 - Math.floor(i / 640) : i % 640 + 1 - 320)
    }
    const next = view.screen(enemy.pos)
    const edge = dpr * (view.portrait ? next.y - height : -next.x)
    if (reach <= 0 || reach >= 320 || reach >= edge || edge >= anchor)
      throw Error(`${kind}: invalid reach ${reach}, edge ${edge}, spawn ${anchor}`)
    clearance[kind] = { reach, spawnGap: anchor - reach, firstTickGap: edge - reach }
  }
  const pins = view.portrait
    ? [point(0.32, 0.74), point(0.69, 0.51), point(0.32, 0.28)]
    : [point(0.2, 0.55), point(0.5, 0.42), point(0.8, 0.59)]
  images.chart = drawChart(width, height, pins, 'obsidian')
  if (images.chart !== drawChart(width, height, pins, 3)) throw Error('chart seed or theme mismatch')
  if (width === 1280 && dpr === 1) {
    const probe = spawn('beetle').approaching[0]
    const shell = (fraction, t, reduced = false) => {
      probe.hp = probe.maxHp * fraction
      c.clearRect(0, 0, canvas.width, canvas.height)
      b.at(60, 96, 3, () => drawEnemy(b, probe, t, false, true, reduced))
      return canvas.toDataURL()
    }
    if (shell(0.35, 0) !== shell(0.35, 0.08) || shell(0.34, 0) === shell(0.34, 0.08))
      throw Error('beetle pulse threshold')
    if (shell(0.34, 0, true) !== shell(0.34, 0.08, true)) throw Error('reduced motion pulse')
    canvas.width = 1200
    canvas.height = 540
    const sheet = new Brush(c)
    c.fillStyle = sheet.gradient(0, 540, '#e3bf94', '#b78165', '#734754')
    c.fillRect(0, 0, 1200, 540)
    for (const [i, kind] of ['beetle', ...kinds].entries()) {
      const e = spawn(kind).approaching[0]
      if (i === 1) e.hp = e.maxHp * 0.34
      sheet.at([96, 260, 490, 680, 944][i], 450, 3, () => drawEnemy(sheet, e, 0.64, false))
    }
    images.units = canvas.toDataURL()
  }
  canvas.width = view.pixelsX
  canvas.height = view.pixelsY
  c.scale(dpr, dpr)
  c.translate(view.left, view.top)
  c.scale(view.scale, view.scale)
  const game = spawn('boss_valkorn')
  const boss = game.approaching[0]
  boss.progress = 540
  boss.ash = step
  game.update(step)
  for (const [i, kind] of ['golem', 'shard', 'beetle'].entries()) {
    const e = spawn(kind).approaching[0]
    e.id = 10 + i
    e.progress = [305, 155, 85][i]
    if (kind === 'beetle') e.hp *= 0.3
    game.enemies.push(e)
  }
  function frame(label, ticks, reduced = false) {
    for (let n = 0; n < ticks; n++) game.update(step)
    landscape(c, view, game.field)
    combat(c, view, game, reduced ? 0 : game.time, -1, -1, null, reduced, null, null)
    images[label] = canvas.toDataURL()
  }
  frame('warning', 41)
  frame('reduced', 0, true)
  frame('falling', 39)
  frame('impact', 16)
  frame('scorch', 44)
  for (const e of game.enemies)
    if (e.kind === 'beetle' || e.kind === 'golem') game.hurt(e, 'spell', 9999, 0, 'rain')
  frame('split', 12)
  return { images, clearance }
}

async function checkLimit(page, [width, height, dpr, insets], label) {
  await page.evaluate(async () => {
    const { stages } = await import('/src/campaign/rules.ts')
    const { towerKinds } = await import('/src/battle/roster.ts')
    const fixture = stages['stage-01']
    fixture.levelCap = 10
    Object.assign(fixture.heroic, { maxTowerLevel: 3, towers: towerKinds })
    localStorage.setItem('ember-bastion:campaign:v2', JSON.stringify({
      version: 2, campaignStars: { 'stage-01': 3 }, heroXp: 90,
    }))
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
    await import('/src/main.ts')
  })
  const tap = (selector) => page.locator(selector).tap({ timeout: 4500 })
  const press = (index) => page.evaluate(async (i) => {
    const buttons = navigator.getGamepads()[0].buttons
    for (const pressed of [true, false]) {
      buttons[i] = { pressed, value: Number(pressed) }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }
  }, index)
  const shot = (name) => page.screenshot({ path: join(folder, `${label}-${name}.png`), animations: 'disabled' })
  await page.touchscreen.tap(width / 2, height * 0.72)
  await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 4000 })
  await tap('#intro-skip')
  await tap('#title-start')
  await tap('[data-stage="stage-01"]')
  assert.doesNotMatch(await page.locator('#warden-cap').textContent(), /防御塔/)
  await tap('[data-mode="heroic"]')
  assert.match(await page.locator('#warden-cap').textContent(), /凯兰上限 10 级.*防御塔上限 3 级/)
  assert(await page.locator('#warden-cap').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('briefing')
  await tap('#deploy')
  const p = viewport(width, height, dpr, insets).screen(sites[0])
  const select = () => page.touchscreen.tap(p.x, p.y)
  for (const action of ['camp', 'upgrade', 'upgrade']) {
    await select()
    const button = `#ring [data-action="${action}"]`
    await tap(button)
    await tap(button)
    assert(await page.locator('#ring').isHidden())
  }
  await select()
  const actions = () => page.locator('#ring [data-action]').evaluateAll((els) => els.map((el) => el.dataset.action))
  assert.deepEqual(await actions(), ['sell', 'rally'])
  const gold = await page.locator('#gold').textContent()
  await shot('capped')
  for (const key of ['u', 'a', 'b']) {
    await page.keyboard.press(key)
    await page.keyboard.press(key)
    assert.match(await page.locator('output').textContent(), /3级/)
    assert.equal(await page.locator('#gold').textContent(), gold)
  }
  assert.equal(await page.locator('main').getAttribute('data-input'), 'keys')
  await press(2)
  assert.equal(await page.locator('main').getAttribute('data-input'), 'gamepad')
  assert.match(await page.locator('output').textContent(), /集结/)
  await press(1)
  await press(0)
  assert.deepEqual(await actions(), ['sell', 'rally'])
  assert.equal(await page.locator('#gold').textContent(), gold)
  await shot('pad')
}

await mkdir(folder, { recursive: true })
const html = (await readFile('index.html', 'utf8')).replace('<script type="module" src="/src/main.ts"></script>', '')
const server = await createServer({
  configFile: false,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { host: '127.0.0.1', port: 0, hmr: false, open: false },
})
await server.listen()
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const report = { node: process.version, chromium: browser.version(), views: {} }
try {
  for (const size of sizes) {
    const [width, height, deviceScaleFactor, insets] = size
    const label = `${width}x${height}@${deviceScaleFactor}`
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    const url = server.resolvedUrls.local[0]
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: html }))
    await page.goto(url)
    const { images, clearance } = await page.evaluate(renderFixtures, size)
    for (const [name, data] of Object.entries(images))
      await writeFile(join(folder, `${label}-${name}.png`), Buffer.from(data.split(',')[1], 'base64'))
    await checkLimit(page, size, label)
    assert.deepEqual(errors, [])
    report.views[label] = { insets, clearance, capped: true }
    console.log(label, 'spawn, artwork, briefing, touch, keys and simulated pad passed')
    await page.close()
  }
  await writeFile(join(folder, 'report.json'), JSON.stringify(report, null, 2))
} finally {
  await browser.close()
  await server.close()
}
