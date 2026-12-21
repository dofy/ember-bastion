import './style.css'
import { Clock, step } from './clock.ts'
import { point, siteAt, sites, spawn, viewport, type View } from './world.ts'
import { landscape, motion } from './art/scene.ts'
import { combat } from './art/battle.ts'
import { Battle } from './battle/game.ts'
import { foes, waves, towerKinds } from './battle/roster.ts'
import { Menu } from './menu.ts'

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { alpha: false })!
const cache = document.createElement('canvas')
const terrain = cache.getContext('2d', { alpha: false })!
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const clock = new Clock()
const menu = new Menu()
const main = document.querySelector('main')!
main.addEventListener('contextmenu', (e) => e.preventDefault())
// Use the native click (including keyboard activation) exactly once. A drag
// or a second finger must never turn into a confirmation on release.
let touchStart: ReturnType<typeof point> | null = null
let suppressTap = false
main.addEventListener('pointerdown', (e) => {
  const touch = e.pointerType === 'touch'
  main.dataset.input = touch ? 'touch' : 'mouse'
  suppressTap = touch && !e.isPrimary
  touchStart = touch ? point(e.clientX, e.clientY) : null
  if (touch) highlight(-1)
})
main.addEventListener('pointermove', (e) => {
  if (
    e.pointerType === 'touch' &&
    touchStart &&
    Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) > 10
  )
    suppressTap = true
})
main.addEventListener('pointercancel', () => {
  suppressTap = true
})
main.addEventListener(
  'click',
  (e) => {
    if (suppressTap && e.detail > 0) {
      e.preventDefault()
      e.stopPropagation()
    }
  },
  true,
)
const byId = (id: string) => document.getElementById(id)!
const dialog = document.querySelector('dialog')!
const summon = byId('summon')
const incoming = byId('incoming')
let game = new Battle()
let view: View
let hover = -1
let frameId = 0
let shownWave = -1

function updateText(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}

function hud() {
  updateText(byId('lives'), String(game.lives))
  updateText(byId('gold'), String(game.gold))
  updateText(byId('wave'), game.wave + ' / ' + waves.length)
  summon.hidden = incoming.hidden = !game.canLaunch
  if (game.wave !== shownWave) {
    shownWave = game.wave
    incoming.setAttribute('aria-expanded', 'false')
  }
  if (game.canLaunch) {
    const upcoming = waves[game.wave]!
    const list = [...new Set(upcoming.units)].map((k) => foes[k].name).join('、')
    const prompt =
      game.wave === 0 ? '迎战首波' : '提前召唤 +' + game.bonus + ' · ' + Math.ceil(game.untilWave) + '秒'
    updateText(summon, prompt)
    updateText(byId('scout'), '第 ' + (game.wave + 1) + ' 波 · ' + list)
    incoming.setAttribute('aria-label', '查看敌军 · ' + list)
    incoming.style.setProperty('--time', (game.wave === 0 ? 100 : (game.untilWave * 100) / 12) + '%')
  }
  menu.refresh(game)
}

function transform(c: CanvasRenderingContext2D) {
  c.setTransform(view.pixelsX / view.width, 0, 0, view.pixelsY / view.height, 0, 0)
  c.translate(view.left, view.top)
  c.scale(view.scale, view.scale)
}

function render(alpha = 0) {
  ctx.resetTransform()
  ctx.drawImage(cache, 0, 0)
  transform(ctx)
  const t = reduced.matches ? 0 : game.time + alpha * step
  motion(ctx, view, t)
  combat(ctx, view, game, t, menu.active, hover, menu.preview, reduced.matches)
  hud()
}

function resize() {
  const { width, height } = canvas.getBoundingClientRect()
  if (width < 1 || height < 1) return
  const next = viewport(width, height, devicePixelRatio)
  if (
    view &&
    view.width === width &&
    view.height === height &&
    next.pixelsX === view.pixelsX &&
    next.pixelsY === view.pixelsY
  )
    return
  view = next
  hover = -1
  canvas.style.cursor = 'default'
  canvas.width = cache.width = view.pixelsX
  canvas.height = cache.height = view.pixelsY
  transform(terrain)
  landscape(terrain, view)
  const mark = view.screen(spawn)
  if (view.portrait) {
    mark.x -= Math.max(54, view.scale * 69)
    mark.y -= 28 * view.scale
  } else {
    mark.x += 28 * view.scale
    mark.y += Math.max(42, view.scale * 66)
  }
  incoming.style.left = mark.x + 'px'
  incoming.style.top = mark.y + 'px'
  menu.position(view)
  render()
}

function frame(now: number) {
  render(clock.advance(now, (dt) => game.update(dt)))
  if (game.ended) showDialog()
  else frameId = requestAnimationFrame(frame)
}

function syncClock() {
  cancelAnimationFrame(frameId)
  clock.reset()
  if (!document.hidden && !dialog.open) frameId = requestAnimationFrame(frame)
}

// Commit price and inventory feedback in the same event, even between frames.
byId('ring').addEventListener('click', () => render())

function showDialog() {
  if (dialog.open) return
  menu.close()
  const message = game.phase === 'lost' ? '城门失守' : game.phase === 'won' ? '守卫成功' : '暂歇片刻'
  updateText(dialog.querySelector('h1')!, message)
  updateText(
    dialog.querySelector('p')!,
    '第 ' + game.wave + ' 波　击退 ' + game.kills + '　剩余生命 ' + game.lives,
  )
  byId('resume').hidden = game.ended
  dialog.showModal()
  syncClock()
}
function resume() {
  if (game.ended) return
  dialog.close()
  syncClock()
}
dialog.addEventListener('cancel', (event) => {
  event.preventDefault()
  resume()
})
byId('cancel').onclick = () => menu.close()
byId('pause').onclick = showDialog
byId('resume').onclick = resume
byId('retry').onclick = () => {
  game = new Battle()
  hover = -1
  resume()
  render()
}
function launch() {
  if (game.launch()) menu.close()
  hud()
}
summon.onclick = launch
incoming.onclick = () => {
  menu.close()
  incoming.setAttribute('aria-expanded', String(incoming.getAttribute('aria-expanded') !== 'true'))
}

function position(e: MouseEvent) {
  const box = canvas.getBoundingClientRect()
  return point(e.clientX - box.left, e.clientY - box.top)
}

function highlight(index: number) {
  if (index === hover) return
  hover = index
  canvas.style.cursor = index < 0 ? 'default' : 'pointer'
}
function hitSite(p: ReturnType<typeof point>) {
  const base = siteAt(view, p)
  if (base >= 0) return base
  return sites.findIndex((site) => {
    if (!game.built.has(site.id)) return false
    const foot = view.screen(site)
    return Math.abs(p.x - foot.x) <= 30 * view.scale && p.y < foot.y && p.y >= foot.y - 65 * view.scale
  })
}
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') highlight(hitSite(position(e)))
})
canvas.addEventListener('pointerleave', () => highlight(-1))
canvas.addEventListener('click', (e) => {
  incoming.setAttribute('aria-expanded', 'false')
  const p = position(e)
  const current = sites[menu.active]
  if (menu.rally && current) {
    game.moveRally(current.id, view.world(p))
    menu.close()
    return
  }
  const next = hitSite(p)
  menu.select(game, view, next === menu.active ? -1 : next)
})
document.addEventListener('keydown', (e) => {
  main.dataset.input = 'keys'
  highlight(-1)
  if (dialog.open || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
  if (menu.rally && e.key.toLowerCase() === 's') return
  const i = menu.active
  if (e.key === 'Enter' && i >= 0 && !(e.target instanceof HTMLButtonElement)) {
    document.querySelector<HTMLButtonElement>('#ring .confirm')?.click()
  } else if (e.key === 'Escape') {
    if (incoming.getAttribute('aria-expanded') === 'true') incoming.setAttribute('aria-expanded', 'false')
    else if (i >= 0) menu.close()
    else showDialog()
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') menu.select(game, view, (i + 1) % sites.length)
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
    menu.select(game, view, i <= 0 ? sites.length - 1 : i - 1)
  else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) launch()
  else if (i >= 0 && e.key.toLowerCase() === 'r') menu.choose(game, 'rally')
  else if (i >= 0 && e.key.toLowerCase() === 's') menu.choose(game, 'sell')
  else if (i >= 0 && towerKinds[Number(e.key) - 1]) menu.choose(game, towerKinds[Number(e.key) - 1]!)
  else return
  e.preventDefault()
  render()
})

function watchDensity() {
  const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  query.addEventListener(
    'change',
    () => {
      resize()
      watchDensity()
    },
    { once: true },
  )
}

document.addEventListener('visibilitychange', syncClock)
new ResizeObserver(resize).observe(canvas)
watchDensity()
resize()
syncClock()
