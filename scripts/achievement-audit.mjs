// Item 129: every achievement and discovery, first unlocked by real play on the unmodified 1.0.0 build,
// then reloaded online and offline from the same save and repeated. Headless, muted, no shared state.
// Public output is anonymous. Mapping, clues and raw saves stay under <out>/internal.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { entries } from '../src/achievements/catalog.ts'
import { waitingForEnemy } from '../src/battle/abilities.ts'
import { Battle } from '../src/battle/game.ts'
import { Clock } from '../src/clock.ts'
import { Discoveries, landmarks } from '../src/campaign/discoveries.ts'
import { localFinds, mainEggIds } from '../src/campaign/gates.ts'
import { chapterOf, chapters, playableStages } from '../src/campaign/rules.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { decode } from '../src/save/schema.ts'
import { viewport } from '../src/world.ts'
import pkg from '../package.json' with { type: 'json' }
import { openCampaign } from './campaign-fixture.mjs'
import { launchWave } from './wave-helpers.mjs'
import { gated, scenarios, seed, tour } from './achievement-audit-plan.mjs'

const baseline = '38137e0b001f8f145d6543b8f4970e000f8d9717'
const root = resolve(import.meta.dirname, '..')
const out = resolve(process.argv[2] ?? join(root, 'output/achievement-audit'))
const only = process.env.AUDIT_ONLY?.split(',')
const size = [1280, 720, 1, {}]
const product = ['src', 'public', 'index.html', 'vite.config.ts', 'package.json', 'package-lock.json',
  'tsconfig.json', 'docs', 'test/talent-results.json']
const started = Date.now()
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const stamp = (ms) => new Date(ms + 8 * 3600e3).toISOString().replace('Z', '+08:00')
const say = (...parts) => process.stdout.write(parts.join(' ') + '\n')

async function tree(dir) {
  const files = {}
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const full = join(entry.parentPath, entry.name)
    files[relative(dir, full)] = createHash('sha256').update(await readFile(full)).digest('hex')
  }
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
}

// Anonymous codes follow a hash order, never the catalog or map order.
const order = (ids) => ids.toSorted((a, b) => {
  const h = (id) => createHash('sha256').update('ember-129|' + id).digest('hex')
  return h(a).localeCompare(h(b))
})
const eggIds = [...mainEggIds, ...Object.values(localFinds)]
const codes = new Map([
  ...order(entries.map((e) => e.id)).map((id, i) => [id, 'A' + String(i + 1).padStart(2, '0')]),
  ...order(eggIds).map((id, i) => [id, 'C' + String(i + 1).padStart(2, '0')]),
])
const rows = new Map([...codes].map(([id, code]) => [id, {
  code, kind: code[0], scenario: null, status: '未测', category: '测试障碍', first: null, writeAt: null,
  online: null, offline: null, repeat: null, rematch: null, notes: [],
}]))
const audit = { item: 129, version: pkg.version, baseline, scenarios: [], tour: [], errors: [] }

function preflight() {
  const head = git('rev-parse', 'HEAD')
  execFileSync('git', ['merge-base', '--is-ancestor', baseline, 'HEAD'], { cwd: root })
  const drift = git('diff', '--name-only', baseline, '--', ...product)
  const loose = git('status', '--porcelain', '--', ...product)
  assert.equal(drift + loose, '', 'product files differ from the baseline')
  audit.git = { head, branch: git('rev-parse', '--abbrev-ref', 'HEAD'), dirty: git('status', '--porcelain') !== '' }
}

async function roster() {
  const doc = await readFile(join(root, 'docs/easter-eggs-achievements.md'), 'utf8')
  const pick = (kind) => [...doc.matchAll(new RegExp('^\\| \\**`(' + kind + '\\.[a-z0-9_.]+)`', 'gm'))].map((m) => m[1])
  const docAch = pick('ach'), docEgg = pick('egg')
  const minus = (a, b) => [...new Set(a)].filter((id) => !b.includes(id))
  const catalog = entries.map((e) => e.id)
  const toured = tour.flatMap((s) => s.finds.map((f) => f[0]))
  const targeted = [...scenarios.flatMap((s) => s.runs.flatMap((r) => r.targets)),
    ...tour.flatMap((s) => s.finds.flatMap((f) => f[2] ?? []))]
  const hotspots = new Set(tour.flatMap((s) => s.finds.flatMap((f) => f[1])))
  const report = {
    heading: doc.match(/^> \*\*版本\*\*：(v[\d.]+)/m)?.[1],
    achievements: { docRows: docAch.length, docUnique: new Set(docAch).size, runtime: catalog.length,
      docOnly: minus(docAch, catalog), runtimeOnly: minus(catalog, docAch) },
    discoveries: { docRows: docEgg.length, docUnique: new Set(docEgg).size, runtime: new Set(eggIds).size,
      docOnly: minus(docEgg, eggIds), runtimeOnly: minus(eggIds, docEgg), hotspots: hotspots.size,
      toured: new Set(toured).size, untoured: minus(eggIds, toured) },
    coverage: { targeted: new Set(targeted).size, duplicates: targeted.length - new Set(targeted).size,
      untargeted: minus(catalog, targeted) },
  }
  audit.roster = report
  const clean = (r) => !r.docOnly.length && !r.runtimeOnly.length
  assert(clean(report.achievements) && clean(report.discoveries), 'roster differs from the authoritative document')
  assert.equal(report.coverage.untargeted.length + report.coverage.duplicates + report.discoveries.untoured.length, 0)
  return report
}

// A precondition is legal when the 1.0.0 decoder and the store load it without a single write.
function legal(name) {
  const save = seed(name)
  const raw = JSON.stringify(save)
  assert.equal(JSON.stringify(decode(JSON.parse(raw))), raw, name + ' is not canonical')
  const memory = new Map([[saveKey, raw]])
  let writes = 0
  new CampaignStore(() => ({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => { writes++; memory.set(k, v) } }))
  assert.equal(writes, 0, name + ' writes on load')
  return save
}

// Same plans against the source modules, for expected outcomes and counterfactual repeats.
class Twin {
  constructor(save) {
    this.memory = new Map([[saveKey, JSON.stringify(save)]])
    this.store = new CampaignStore(() => ({ getItem: (k) => this.memory.get(k) ?? null, setItem: (k, v) => this.memory.set(k, v) }))
    this.view = viewport(...size)
  }
  async enter(o) {
    const hero = o.hero ?? this.store.data.selectedHero
    if (hero !== this.store.data.selectedHero) this.store.selectHero(hero)
    this.store.refresh()
    const game = new Battle((e) => { if (this.game === game) this.store.observe(game, e) },
      { mode: 'campaign', difficulty: 'normal', ...o, hero }, this.store.data)
    game.setView(this.view)
    Object.assign(this, { game, clock: new Clock(), now: 0, discoveries: new Discoveries(), waves: game.mission.waves.length })
  }
  async hud() {
    const { gold, lives, wave, phase } = this.game
    return { gold, lives, wave, result: phase === 'won' || phase === 'lost' ? phase : null }
  }
  async buy(index, action, cost) {
    const g = this.game, id = g.field.sites[index].id, before = g.gold
    const ok = ['bow', 'camp', 'magic', 'mortar'].includes(action) ? g.build(id, action) : g.upgrade(id, action)
    assert(ok && before - g.gold === cost, 'twin purchase')
  }
  async launch() {
    if (this.game.canLaunch) this.game.launch()
  }
  road(share) {
    return this.game.field.onRoad(this.game.field.routeLength * share)
  }
  async cast(power, p) {
    return this.game.hero.remaining(power) <= 0 && !waitingForEnemy(this.game, power) && this.game.cast(power, p)
  }
  async tap(key) {
    const found = this.discoveries.tap(this.game, key, performance.now())
    if (found) this.store.discover(found.id)
  }
  async frames(n) {
    for (let i = 0; i < n; i++)
      this.clock.advance(this.now += 100, (dt) => {
        this.discoveries.elapsed += dt
        for (let s = 0; s < 3 && !this.game.ended; s++) this.game.update(dt)
      })
  }
  async talent(track) {
    assert.equal(await this.store.changeTalents(track, this.store.data.talentRevision), 'ok')
  }
  async save() {
    return JSON.parse(this.memory.get(saveKey))
  }
}

function install() {
  if (window !== window.top) return
  const queue = new Map()
  let id = 0, now = 0
  window.requestAnimationFrame = (cb) => {
    queue.set(++id, cb)
    return id
  }
  window.cancelAnimationFrame = (n) => queue.delete(n)
  window.advanceFrames = (n) => {
    for (let i = 0; i < n; i++) {
      now += 100
      const pending = [...queue.values()]
      queue.clear()
      for (const cb of pending) cb(now)
    }
  }
}

// Observe writes only. Records wall-clock time of each write and what it added.
function ledger(key) {
  if (window !== window.top) return
  let last = null
  window.__ledger = []
  window.__arm = () => {
    last = JSON.parse(localStorage.getItem(key))
    window.__ledger = []
  }
  const write = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, v) {
    const result = write.call(this, k, v)
    if (k === key && last) {
      const next = JSON.parse(v)
      window.__ledger.push({
        at: Date.now(),
        unlocked: Object.fromEntries(Object.entries(next.unlocked).filter(([id]) => !(id in last.unlocked))),
        finds: next.easterEggsFound.filter((id) => !last.easterEggsFound.includes(id)),
      })
      last = next
    }
    return result
  }
}

class Page {
  constructor(page, context) {
    Object.assign(this, { page, context, view: viewport(...size) })
  }
  frames(n) {
    return this.page.evaluate((count) => window.advanceFrames(count), n)
  }
  text(sel) {
    return this.page.locator(sel).textContent({ timeout: 4000 })
  }
  visible(sel) {
    return this.page.locator(sel).isVisible()
  }
  touch({ x, y }) {
    return this.page.touchscreen.tap(x, y)
  }
  async press(sel) {
    const b = await this.page.locator(sel).boundingBox({ timeout: 4000 })
    assert(b, 'missing control')
    await this.touch({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  save() {
    return this.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  }
  raw() {
    return this.page.evaluate((k) => [localStorage.getItem(k), localStorage.getItem(k + ':backup')], saveKey)
  }
  writes() {
    return this.page.evaluate(() => window.writes)
  }
  arm() {
    return this.page.evaluate(() => window.__arm())
  }
  ledger() {
    return this.page.evaluate(() => window.__ledger)
  }
  async map() {
    if (await this.visible('#title-screen')) await this.press('#title-start')
    else {
      if (!(await this.visible('dialog'))) await this.press('#pause')
      await this.press('#map-open')
    }
  }
  async enter({ stage, mode = 'campaign', difficulty = 'normal', hero }) {
    await this.map()
    const goal = chapterOf(stage)
    for (let i = 0; i < 4; i++) {
      const title = await this.text('#chapter-title')
      if (title === chapters[goal].title) break
      await this.press(chapters.findIndex((c) => c.title === title) < goal ? '#chapter-next' : '#chapter-prev')
    }
    await this.press(`[data-stage="${stage}"]`)
    await this.press(mode === 'campaign' ? `[data-difficulty="${difficulty}"]` : `[data-mode="${mode}"]`)
    if (hero && await this.page.locator(`[data-hero="${hero}"]`).getAttribute('aria-pressed') !== 'true')
      await this.press(`[data-hero="${hero}"]`)
    await this.press('#deploy')
    for (let i = 0; i < 3 && await this.text('#speed') !== '3×'; i++) await this.press('#speed')
    assert.equal(await this.text('#speed'), '3×')
    this.field = playableStages[stage].field
    this.waves = Number((await this.text('#wave')).split('/')[1])
  }
  async hud() {
    const value = async (sel) => Number((await this.text(sel)).split('/')[0])
    let result = null
    if (await this.visible('dialog')) {
      const title = await this.text('dialog h1')
      result = title === '守卫成功' ? 'won' : title === '城门失守' ? 'lost' : null
    }
    return { gold: await value('#gold'), lives: await value('#lives'), wave: await value('#wave'), result }
  }
  async buy(index, action, cost) {
    const before = (await this.hud()).gold
    await this.touch(this.view.screen(this.field.sites[index]))
    for (let i = 0; i < 2; i++) await this.press(`#ring [data-action="${action}"]`)
    assert.equal((await this.hud()).gold, before - cost, 'purchase')
  }
  async launch() {
    if (await this.visible('#incoming')) await launchWave(this.page, (sel) => this.press(sel))
  }
  road(share) {
    return this.field.onRoad(this.field.routeLength * share)
  }
  async cast(power, p) {
    const sel = `[data-power="${power}"]`
    if (!(await this.visible(sel)) || await this.text(sel + ' i')) return false
    await this.press(sel)
    await this.touch(this.view.screen(p))
    return Boolean(await this.text(sel + ' i'))
  }
  async tap(key) {
    await this.touch(landmarks(this.view, this.field.theme).find((s) => s.key === key).screen)
  }
  async talent(track) {
    await this.map()
    await this.press('#talents-open')
    await this.press(`[data-talent="${track}"]`)
    const revision = (await this.save()).talentRevision + 1
    await this.press('#talent-buy')
    await this.page.waitForFunction(({ k, r }) => JSON.parse(localStorage.getItem(k)).talentRevision === r,
      { k: saveKey, r: revision }, { timeout: 4000, polling: 30 })
  }
  // Same save, new document. Offline proves the precached build serves it without the network.
  async reload(offline) {
    const before = await this.raw()
    if (offline) await this.context.setOffline(true)
    try {
      const response = await this.page.reload()
      await this.frames(4)
      const after = await this.raw()
      const result = {
        offline, cached: Boolean(response?.fromServiceWorker()), online: await this.page.evaluate(() => navigator.onLine),
        writes: await this.writes(), same: before[0] === after[0] && before[1] === after[1],
        footer: (await this.text('#title-footer')).includes('v' + pkg.version),
      }
      result.ok = result.same && result.writes === 0 && result.footer && result.online === !offline &&
        (!offline || result.cached)
      return result
    } finally {
      if (offline) await this.context.setOffline(false)
    }
  }
}

let browser, url
async function open(save) {
  const [width, height, deviceScaleFactor] = size
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, hasTouch: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.addInitScript(install)
  await page.addInitScript(ledger, saveKey)
  await openCampaign(page, url, saveKey, { raw: JSON.stringify(save) })
  const d = new Page(page, context)
  await d.frames(4)
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000, polling: 100 })
  assert.equal(await d.writes(), 0, 'seed load wrote')
  assert.equal(JSON.stringify(await d.save()), JSON.stringify(save), 'seed changed on load')
  return { context, page, d, errors }
}

const perRun = new Set(entries.filter((e) => e.scope === 'per_run').map((e) => e.id).concat('ach.combat.four_towers'))
const target = (id) => entries.find((e) => e.id === id).target
const progressOf = (save, id) => save.progress[id] ?? 0

async function play(d, run, again) {
  d.until = again && d.stoppedAt !== undefined ? ((stop) => (f) => f >= stop)(d.stoppedAt) : undefined
  if (!again) d.stoppedAt = undefined
  if (run.talent) {
    await d.talent(again ? run.repeat : run.talent)
    return 'bought'
  }
  await d.enter(run.order)
  return run.play(d)
}

async function scenario(sc, index) {
  const label = 'S' + String(index + 1).padStart(2, '0')
  const record = { label, name: sc.name, seed: sc.seed, runs: [] }
  audit.scenarios.push(record)
  const save = legal(sc.seed)
  record.seedSave = save
  const twin = new Twin(save)
  const { context, page, d, errors } = await open(save)
  try {
    for (const [n, run] of sc.runs.entries()) {
      const entry = { run: n + 1, order: run.order ?? { talent: run.talent }, targets: run.targets }
      record.runs.push(entry)
      for (const id of run.targets) Object.assign(rows.get(id), { scenario: label, status: '失败', category: '测试障碍' })
      const before = await d.save()
      entry.pre = run.targets.map((id) => ({ id, unlocked: id in before.unlocked, progress: progressOf(before, id), target: target(id) }))
      assert(entry.pre.every((p) => !p.unlocked && p.progress < p.target), 'target already met before the run')
      // Expected outcome from the same plan on the source modules.
      twin.until = undefined
      twin.stoppedAt = undefined
      const expected = await play(twin, run, false)
      const twinAfter = await twin.save()
      entry.twin = { result: expected, hud: run.talent ? null : await twin.hud(), stoppedAt: twin.stoppedAt,
        unlocked: Object.keys(twinAfter.unlocked).filter((id) => !(id in before.unlocked)) }
      await d.arm()
      const t0 = Date.now()
      entry.result = await play(d, run, false)
      entry.ms = Date.now() - t0
      entry.hud = run.talent ? null : await d.hud()
      entry.stoppedAt = d.stoppedAt
      const after = await d.save()
      entry.ledger = await d.ledger()
      entry.unlocked = Object.keys(after.unlocked).filter((id) => !(id in before.unlocked))
      entry.side = entry.unlocked.filter((id) => !run.targets.includes(id))
      entry.matchesTwin = entry.result === expected && entry.stoppedAt === twin.stoppedAt &&
        JSON.stringify(entry.unlocked.toSorted()) === JSON.stringify(entry.twin.unlocked.toSorted()) &&
        (run.talent || (entry.hud.lives === entry.twin.hud.lives && entry.hud.wave === entry.twin.hud.wave))
      const planned = !run.expect || entry.result === run.expect
      for (const id of run.targets) {
        const row = rows.get(id)
        if (!(id in after.unlocked)) {
          Object.assign(row, { status: '失败', category: planned ? '产品缺陷候选' : '测试障碍' })
          row.notes.push(planned ? '条件按计划达成但未解锁' : '实战计划未达成前置结果')
          continue
        }
        const write = entry.ledger.find((w) => id in w.unlocked)
        Object.assign(row, { first: after.unlocked[id], writeAt: write?.at ?? null })
        if (!write || write.unlocked[id] !== after.unlocked[id] || write.at < after.unlocked[id])
          row.notes.push('未观察到对应写盘')
      }
      // Leave the battle before reload; the reload itself must not write.
      entry.online = await d.reload(false)
      entry.offline = await d.reload(true)
      const kept = await d.save()
      for (const id of run.targets) {
        const row = rows.get(id)
        row.online = entry.online.ok && kept.unlocked[id] === after.unlocked[id]
        row.offline = entry.offline.ok && kept.unlocked[id] === after.unlocked[id]
      }
      // Repeat: same frames on the same save. A copy without per-run targets proves the condition recurs.
      const counterfactual = structuredClone(twinAfter)
      for (const id of run.targets) if (perRun.has(id)) delete counterfactual.unlocked[id]
      const probe = new Twin(counterfactual)
      probe.stoppedAt = twin.stoppedAt
      await play(probe, run, true)
      const recur = await probe.save()
      await d.arm()
      entry.repeat = { result: await play(d, run, true) }
      entry.repeat.hud = run.talent ? null : await d.hud()
      const again = await d.save()
      entry.repeat.ledger = await d.ledger()
      entry.repeat.final = await d.reload(false)
      for (const id of run.targets) {
        const row = rows.get(id)
        row.repeat = again.unlocked[id] === after.unlocked[id] && entry.repeat.final.ok
        row.rematch = perRun.has(id) ? id in recur.unlocked
          : id.includes('kill') || id.includes('militia') || id.includes('anti_air')
            ? progressOf(again, id === 'ach.combat.kill_100' ? 'ach.combat.kill_1000' : id) >
              progressOf(after, id === 'ach.combat.kill_100' ? 'ach.combat.kill_1000' : id)
            : run.expect ? entry.repeat.result === run.expect : entry.repeat.result === entry.result
        if (row.first && row.online && row.offline && row.repeat && !row.notes.length)
          Object.assign(row, { status: '通过', category: '' })
        else if (row.first) Object.assign(row, { status: '失败', category: '产品缺陷候选' })
      }
      say(label, 'run', n + 1, run.targets.map((id) => rows.get(id).code + ':' + rows.get(id).status).join(' '),
        entry.matchesTwin ? 'twin=ok' : 'twin=diff')
    }
  } catch (error) {
    record.error = error.stack
    await page.screenshot({ path: join(out, 'internal', label + '-failure.png') }).catch(() => {})
    for (const run of sc.runs) for (const id of run.targets) {
      const row = rows.get(id)
      if (row.status !== '通过') {
        row.status = '失败'
        if (!row.notes.length) row.notes.push('脚本中断（见内部证据）')
      }
    }
    say(label, 'error (details in internal evidence)')
  } finally {
    record.pageErrors = errors
    await context.close()
  }
}

async function discoveries() {
  const label = 'T01'
  const save = legal('tour')
  const record = { label, seedSave: save, stops: [] }
  audit.tour = record
  const { context, page, d, errors } = await open(save)
  try {
    for (const stop of tour) {
      const entry = { stage: stop.stage, finds: [] }
      record.stops.push(entry)
      await d.enter({ stage: stop.stage })
      const firsts = {}
      for (const find of stop.finds) {
        const [id, keys, targets = [], gate] = find
        for (const key of [id, ...targets]) Object.assign(rows.get(key), { scenario: label, status: '失败', category: '测试障碍' })
        const before = await d.save()
        assert(!before.easterEggsFound.includes(id) && targets.every((t) => !(t in before.unlocked)), 'find already recorded')
        await d.arm()
        if (gate) await gated(d, stop.stage, gate, find)
        else for (const key of keys) await d.tap(key)
        const whisper = await d.visible('#whisper')
        const after = await d.save()
        const ledgerRows = await d.ledger()
        const added = after.easterEggsFound.filter((x) => !before.easterEggsFound.includes(x))
        const write = ledgerRows.find((w) => w.finds.includes(id))
        entry.finds.push({ id, gate: gate ?? null, added, whisper, write, stoppedAt: d.stoppedAt ?? null,
          unlocked: Object.keys(after.unlocked).filter((x) => !(x in before.unlocked)) })
        firsts[id] = d.stoppedAt
        const row = rows.get(id)
        if (added.length === 1 && added[0] === id && write) Object.assign(row, { first: write.at, writeAt: write.at })
        else row.notes.push(added.length ? '写入标记与预期不符' : '未写入标记')
        if (!whisper) row.notes.push('未见发现提示')
        for (const t of targets) {
          const trow = rows.get(t)
          const w = ledgerRows.find((x) => t in x.unlocked)
          if (t in after.unlocked) Object.assign(trow, { first: after.unlocked[t], writeAt: w?.at ?? null })
          else trow.notes.push('发现已写入但成就未解锁')
          if (!w || w.unlocked[t] !== after.unlocked[t]) trow.notes.push('未观察到对应写盘')
        }
        await d.frames(10)
      }
      entry.online = await d.reload(false)
      entry.offline = await d.reload(true)
      const kept = await d.save()
      await d.enter({ stage: stop.stage })
      const writes = await d.writes()
      const replays = []
      for (const find of stop.finds) {
        const [id, keys, , gate] = find
        d.stoppedAt = firsts[id]
        d.until = gate ? ((s) => (f) => f >= s)(firsts[id]) : undefined
        if (gate) await gated(d, stop.stage, gate, find)
        else for (const key of keys) await d.tap(key)
        replays.push({ id, whisper: await d.visible('#whisper') })
        await d.frames(10)
      }
      d.until = undefined
      const again = await d.save()
      entry.repeat = { replays, quietTaps: stop.finds.some((f) => f[3]) ? null : await d.writes() === writes }
      entry.repeat.final = await d.reload(false)
      for (const find of stop.finds) {
        const [id, , targets = []] = find
        const replay = replays.find((r) => r.id === id)
        for (const key of [id, ...targets]) {
          const row = rows.get(key)
          const persisted = key === id ? kept.easterEggsFound.includes(id) : kept.unlocked[key] === row.first
          row.online = entry.online.ok && persisted
          row.offline = entry.offline.ok && persisted
          row.repeat = entry.repeat.final.ok && entry.repeat.quietTaps !== false &&
            again.easterEggsFound.filter((x) => x === id).length === 1 &&
            (key === id || again.unlocked[key] === row.first)
          row.rematch = replay.whisper
          if (row.first && row.online && row.offline && row.repeat && !row.notes.length)
            Object.assign(row, { status: '通过', category: '' })
          else if (row.first) Object.assign(row, { status: '失败', category: '产品缺陷候选' })
        }
      }
      say(label, stop.finds.map((f) => rows.get(f[0]).code + ':' + rows.get(f[0]).status).join(' '))
    }
    const final = await d.save()
    record.final = { finds: final.easterEggsFound.length, unique: new Set(final.easterEggsFound).size }
  } catch (error) {
    record.error = error.stack
    await page.screenshot({ path: join(out, 'internal', label + '-failure.png') }).catch(() => {})
    say(label, 'error (details in internal evidence)')
  } finally {
    record.pageErrors = errors
    await context.close()
  }
}

const yes = (v) => v === true ? '保持' : v === false ? '未保持' : '—'
function publish(meta) {
  const sorted = [...rows.values()].sort((a, b) => a.code.localeCompare(b.code))
  const time = (r) => r.first ? `${r.first}（${stamp(r.first)}）` : '—'
  const source = (r) => !r.first ? '—' : r.kind === 'A' ? '游戏存档首解时间原值' : '测试侧观测首次成功写盘（存档仅存标记）'
  const repeat = (r) => r.repeat === null ? '—' : (r.repeat ? '首解未变' : '首解被改') +
    (r.rematch === true ? '，条件再次满足' : r.rematch === false ? '，条件未再满足' : '')
  const result = (r) => r.status === '通过' ? '首次解锁成功' : r.status === '未测' ? '未测' :
    r.first ? '解锁但核验未过' : '未解锁'
  const count = (kind, status) => sorted.filter((r) => r.kind === kind && (!status || r.status === status)).length
  const lines = [
    '# 事项 129 · 成就与收集项 L1 验收汇总（无剧透）', '',
    `- 版本：${pkg.version}；基线：\`${baseline}\`（GitHub main）；被测包：基线源码只读构建，页脚 \`${meta.footer}\``,
    `- 测试代码提交：\`${meta.head}\`${audit.git.dirty ? '（另含未提交改动）' : ''}；运行：${stamp(started)}，耗时 ${Math.round((Date.now() - started) / 1000)} 秒`,
    `- 环境：Chromium ${meta.browser}（无头、静音）· Node ${process.version} · 视口 ${size[0]}×${size[1]}@${size[2]} 触控`,
    `- 名册核对（权威名册 ${meta.roster.heading ?? '设计规范'}）：成就 ${meta.roster.achievements.docUnique}/${meta.roster.achievements.runtime}，` +
      `差集 ${meta.roster.achievements.docOnly.length + meta.roster.achievements.runtimeOnly.length}；` +
      `收集项 ${meta.roster.discoveries.docUnique}/${meta.roster.discoveries.runtime}，` +
      `差集 ${meta.roster.discoveries.docOnly.length + meta.roster.discoveries.runtimeOnly.length}，` +
      `${meta.roster.discoveries.hotspots} 个热点去重为 ${meta.roster.discoveries.toured} 项`,
    `- 覆盖：成就 ${count('A', '通过')}/${count('A')} 通过，收集项 ${count('C', '通过')}/${count('C')} 通过；` +
      `失败 ${sorted.filter((r) => r.status === '失败').length}，未测 ${sorted.filter((r) => r.status === '未测').length}`,
    `- 双端一致：${meta.twins.same}/${meta.twins.total} 局浏览器结果与同源逻辑推演逐项一致；原版包只读：${meta.readOnly ? '运行前后哈希一致' : '哈希变化'}`,
    '', '| 编号 | 触发结果 | 首次时间（原值 ms / UTC+8） | 时间来源 | 在线重载 | 断网重载 | 重复触发 | 场景 | 状态 | 备注 |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...sorted.map((r) => `| ${r.code} | ${result(r)} | ${time(r)} | ${source(r)} | ${yes(r.online)} | ${yes(r.offline)} | ` +
      `${repeat(r)} | ${r.scenario ?? '—'} | ${r.status}${r.category ? '·' + r.category : ''} | ${r.notes.join('；') || '—'} |`),
    '', '## 方法', '',
    '- 每个场景新开隔离浏览器上下文，只在首个文档写入一次前置存档；该存档须经 1.0.0 解码器原样接受且加载零写入，目标均未达成。',
    '- 解锁与收集全部来自真实操作：触控建塔、升级、召唤波次、释放法术、点按地图热点，并以真实帧推进战斗，不改写存档、不注入解锁。',
    '- 写盘由只读监听记录；随后同档在线重载、断网（Service Worker 缓存）重载，均要求存档与备份逐字节不变且重载零写入。',
    '- 重复触发：同档按相同帧序重放同一操作；单局条件另以同源逻辑在去掉该成就的副本上反事实复算，确认条件再次满足。',
    '- 收集项存档只有标记、没有时间字段，表中时间为测试侧观测到的首次成功写盘时间，不是游戏原生时间戳。',
    '', '## 限制', '',
    '- 仅无头 Chromium 桌面横屏一个视口；未覆盖真机 iOS Safari、WebKit、实体手柄与多标签并发。',
    '- 前置存档为按 1.0.0 存档格式构造的聚合进度（如累计计数临界值、既有星级与徽章），未逐局重玩到临界点。',
    '- 断网重载依赖首访已安装的 Service Worker；冷启动断网首访不在本轮范围。',
    '- 映射、触发细节与未脱敏输出仅在内部证据目录，不随本表公开。', '',
  ]
  return lines.join('\n')
}

async function main() {
  preflight()
  await rm(out, { recursive: true, force: true })
  await mkdir(join(out, 'public'), { recursive: true })
  await mkdir(join(out, 'internal'), { recursive: true })
  const meta = { head: audit.git.head }
  meta.roster = await roster()
  const dist = await mkdtemp(join(tmpdir(), 'ember-audit-'))
  process.env.GITHUB_SHA = baseline
  await build({ root, logLevel: 'silent', build: { outDir: dist, emptyOutDir: true } })
  const manifest = await tree(dist)
  const server = await preview({ root, logLevel: 'silent', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, open: false } })
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
  meta.browser = browser.version()
  try {
    for (const [i, sc] of scenarios.entries()) if (!only || only.includes(sc.name)) await scenario(sc, i)
    if (!only || only.includes('tour')) await discoveries()
    const probe = await open(seed('fresh'))
    meta.footer = (await probe.d.text('#title-footer')).trim()
    await probe.context.close()
  } finally {
    await browser.close()
    server.httpServer.close()
  }
  meta.readOnly = JSON.stringify(await tree(dist)) === JSON.stringify(manifest)
  await rm(dist, { recursive: true, force: true })
  const runs = audit.scenarios.flatMap((s) => s.runs).filter((r) => 'matchesTwin' in r)
  meta.twins = { same: runs.filter((r) => r.matchesTwin).length, total: runs.length }
  audit.meta = { ...meta, manifest, started: stamp(started), finished: stamp(Date.now()), node: process.version }
  audit.mapping = Object.fromEntries([...codes].map(([id, code]) => [code, id]))
  audit.rows = Object.fromEntries([...rows].map(([id, row]) => [id, row]))
  const summary = publish(meta)
  const anonymous = [...rows.values()].map(({ code, status, category, first, writeAt, online, offline, repeat, rematch, scenario: s }) =>
    ({ code, status, category, first, writeAt, online, offline, repeat, rematch, scenario: s }))
  const files = {
    'public/summary.md': summary,
    'public/summary.json': JSON.stringify({ version: pkg.version, baseline, head: meta.head, rows: anonymous }, null, 2),
    'internal/audit.json': JSON.stringify(audit, null, 2),
  }
  for (const [name, body] of Object.entries(files)) await writeFile(join(out, name), body)
  const index = ['# 事项 129 证据索引', '', `基线 \`${baseline}\` · 测试提交 \`${meta.head}\``, '',
    '| 文件 | 公开 | SHA-256 |', '|---|---|---|',
    ...Object.entries(files).map(([name, body]) =>
      `| ${name} | ${name.startsWith('public') ? '可公开（无剧透）' : '仅内部'} | ${createHash('sha256').update(body).digest('hex')} |`), '']
  await writeFile(join(out, 'index.md'), index.join('\n'))
  const failed = [...rows.values()].filter((r) => r.status !== '通过')
  say('summary', join(out, 'public/summary.md'))
  say('passed', rows.size - failed.length + '/' + rows.size, failed.length ? 'open: ' + failed.map((r) => r.code).join(' ') : '')
  if (failed.length || !meta.readOnly) process.exitCode = 1
}

await main()
