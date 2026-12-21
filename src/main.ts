import './style.css'
import './audio/audio.css'
import './pwa/pwa.css'
import { createAudioEngine, mountAudioControl } from './audio/index.ts'
import { mountPwaControls } from './pwa/index.ts'
import { Clock, step } from './clock.ts'
import { point, siteAt, sites, viewport, waveMarker, type View } from './world.ts'
import { landscape, motion } from './art/scene.ts'
import { combat } from './art/battle.ts'
import { Battle } from './battle/game.ts'
import { foes, towers, waves, towerKinds } from './battle/roster.ts'
import { mountOrders, type BattleOrder } from './orders.ts'
import { powersOrder } from './battle/hero.ts'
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
  suppressTap = audioControl.isOpen() || pwa.isTipOpen() || (touch && !e.isPrimary)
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
    if (
      suppressTap &&
      e.detail > 0 &&
      !audioControl.root.contains(e.target as Node) &&
      !pwa.tipDialog.contains(e.target as Node)
    ) {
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
const ring = byId('ring')
const audio = createAudioEngine()
const audioControl = mountAudioControl(audio, { container: main })
let restorePauseAfterTip = false
const pwa = mountPwaControls({
  container: main,
  pauseDialog: dialog,
  onResize: resize,
  isBattleActive: () => game.wave > 0 && !game.ended,
  onPlayUiSound: (sfx) => audio.play(sfx),
  onBeforeTipOpen: () => {
    menu.close()
    audioControl.close()
    restorePauseAfterTip = dialog.open && !game.ended
    if (dialog.open) {
      dialog.close()
    }
    audio.setPaused(!game.ended)
    syncClock()
    if (view) render()
  },
  onTipClose: () => {
    const shouldRestorePause = restorePauseAfterTip
    restorePauseAfterTip = false
    if (game.ended || shouldRestorePause) {
      showDialog()
    } else {
      audio.setPaused(false)
      syncClock()
    }
  },
})

function createBattle(): Battle {
  const instance = new Battle((event) => {
    if (game !== instance) return
    audio.playSfx(event)
    if (event.type === 'wave.start') {
      audio.setMusicScene(event.isBoss ? 'boss' : 'battle')
    } else if (event.type === 'battle.win') {
      audio.setMusicScene('victory')
    } else if (event.type === 'battle.lose') {
      audio.setMusicScene('defeat')
    }
  })
  return instance
}

let game = createBattle()
audio.setMusicScene('battle')
let view: View
let hover = -1
let frameId = 0
let shownWave = -1
const updateOrders = mountOrders(sendOrder)
const reads = waves.map((w) => [...new Set(w.units)].map((k) => foes[k].name).join('、'))
let lastTime = -1

function sendOrder(order: BattleOrder) {
  if (dialog.open || audioControl.isOpen() || pwa.isTipOpen() || game.ended) return
  incoming.setAttribute('aria-expanded', 'false')
  if (order.type === 'target.confirm') {
    if (!menu.aimAt(game, order.point)) audio.playSfx({ type: 'ui.deny' })
  } else if (order.type === 'tower.upgrade') {
    if (!ring.hidden) ring.querySelector<HTMLButtonElement>('[data-action="' + order.choice + '"]')?.click()
  } else {
    const index = powersOrder.findIndex((k) => k === menu.aim)
    const power =
      order.type === 'hero.select'
        ? 'move'
        : order.type === 'skill.select'
          ? order.skill
          : powersOrder[
              ((index < 0 ? 0 : index) + order.direction + powersOrder.length) % powersOrder.length
            ]!
    audio.playSfx({ type: menu.arm(game, power) })
    if (main.dataset.input === 'keys' && document.activeElement instanceof HTMLButtonElement)
      document.activeElement.blur()
  }
  render()
}

function updateText(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}

function hud() {
  updateText(byId('lives'), String(game.lives))
  updateText(byId('gold'), String(game.gold))
  updateText(byId('wave'), game.wave + ' / ' + waves.length)
  const hidden = !game.canLaunch
  if (summon.hidden !== hidden) summon.hidden = incoming.hidden = hidden
  if (game.wave !== shownWave) {
    shownWave = game.wave
    const list = reads[game.wave]
    if (list) {
      updateText(byId('scout'), '第 ' + (game.wave + 1) + ' 波 · ' + list)
      incoming.setAttribute('aria-label', '查看敌军 · ' + list)
    }
    incoming.setAttribute('aria-expanded', 'false')
  }
  if (game.canLaunch) {
    const prompt =
      game.wave === 0 ? '迎战首波' : '提前召唤 +' + game.bonus + ' · ' + Math.ceil(game.untilWave) + '秒'
    updateText(summon, prompt)
    const percent = game.wave === 0 ? 100 : Math.ceil((game.untilWave * 100) / 12)
    if (lastTime !== percent) {
      lastTime = percent
      incoming.style.setProperty('--time', percent + '%')
    }
  }
  menu.refresh(game)
  updateOrders(game, menu)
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
  combat(ctx, view, game, t, menu.active, hover, menu.preview, reduced.matches, menu.aim, menu.cursor)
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
  const mark = waveMarker(view)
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
  if (!document.hidden && !dialog.open && !pwa.isTipOpen()) frameId = requestAnimationFrame(frame)
}

// Commit price and inventory feedback in the same event, even between frames.
ring.addEventListener('click', (e) => {
  const button = (e.target as Element | null)?.closest('button')
  if (button?.classList.contains('close')) {
    audio.playSfx({ type: 'ui.cancel' })
  } else if (button?.matches('button[data-action]')) {
    if (button.getAttribute('aria-disabled') === 'true') {
      audio.playSfx({ type: 'ui.deny' })
    } else if (!ring.hidden || menu.rally) {
      audio.playSfx({ type: 'ui.click' })
    }
  }
  render()
})

function showDialog() {
  if (dialog.open) return
  menu.close()
  audioControl.close()
  pwa.closeTip()
  const message = game.phase === 'lost' ? '城门失守' : game.phase === 'won' ? '守卫成功' : '暂歇片刻'
  updateText(dialog.querySelector('h1')!, message)
  updateText(
    dialog.querySelector('p')!,
    '第 ' + game.wave + ' 波　击退 ' + game.kills + '　剩余生命 ' + game.lives,
  )
  byId('resume').hidden = game.ended
  audio.setPaused(!game.ended)
  dialog.showModal()
  if (game.ended) pwa.notifyBattleStateChange()
  syncClock()
}
function resume() {
  if (game.ended) return
  dialog.close()
  audio.setPaused(false)
  syncClock()
}
dialog.addEventListener('cancel', (event) => {
  event.preventDefault()
  audio.playSfx({ type: 'ui.cancel' })
  resume()
})
byId('cancel').onclick = () => {
  audio.playSfx({ type: 'ui.cancel' })
  menu.close()
  render()
}
byId('pause').onclick = () => {
  audio.playSfx({ type: 'ui.click' })
  showDialog()
}
byId('resume').onclick = () => {
  audio.playSfx({ type: 'ui.click' })
  resume()
}
byId('retry').onclick = () => {
  game = createBattle()
  hover = -1
  audio.setPaused(false)
  audio.setMusicScene('battle')
  audio.playSfx({ type: 'ui.click' })
  pwa.notifyBattleStateChange()
  resume()
  render()
}
function launch() {
  if (game.launch()) {
    menu.close()
    pwa.notifyBattleStateChange()
  }
  hud()
}
summon.onclick = launch
incoming.onclick = () => {
  audio.playSfx({ type: 'ui.click' })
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
  if (pwa.isTipOpen()) return
  if (menu.aim && e.pointerType !== 'touch') menu.cursor = view.world(position(e))
  else if (e.pointerType !== 'touch') highlight(hitSite(position(e)))
})
canvas.addEventListener('pointerleave', () => highlight(-1))
canvas.addEventListener('click', (e) => {
  if (pwa.isTipOpen()) return
  incoming.setAttribute('aria-expanded', 'false')
  const p = position(e)
  if (menu.aim) {
    sendOrder({ type: 'target.confirm', point: view.world(p) })
    return
  }
  const next = hitSite(p)
  if (
    next < 0 &&
    Math.max(
      Math.abs(p.x - view.screen(game.hero.pos).x),
      Math.abs(p.y - view.screen(game.hero.pos).y + 14 * view.scale),
    ) <= 22
  ) {
    sendOrder({ type: 'hero.select' })
    return
  }
  const target = next === menu.active ? -1 : next
  if (target >= 0) audio.playSfx({ type: 'ui.click' })
  else if (menu.active >= 0) audio.playSfx({ type: 'ui.cancel' })
  menu.select(game, view, target)
})
document.addEventListener('keydown', (e) => {
  main.dataset.input = 'keys'
  highlight(-1)
  if (dialog.open || audioControl.isOpen() || pwa.isTipOpen() || e.defaultPrevented || e.ctrlKey || e.metaKey)
    return
  const key = e.key.toLowerCase()
  if (e.altKey) {
    if (!e.repeat && key === 'f') {
      audio.play('ui.click')
      void pwa.toggleFullscreen()
      e.preventDefault()
    }
    return
  }
  const i = menu.active
  if (menu.aim && menu.cursor && key.startsWith('arrow')) {
    if (e.target instanceof HTMLButtonElement) e.target.blur()
    const cursor = view.screen(menu.cursor)
    cursor.x += key === 'arrowleft' ? -16 : key === 'arrowright' ? 16 : 0
    cursor.y += key === 'arrowup' ? -16 : key === 'arrowdown' ? 16 : 0
    menu.cursor = view.world(
      point(Math.max(0, Math.min(view.width, cursor.x)), Math.max(0, Math.min(view.height, cursor.y))),
    )
    render()
    e.preventDefault()
    return
  }
  if (e.repeat) return
  if (key === 'enter' && menu.aim && menu.cursor && !(e.target instanceof HTMLButtonElement)) {
    sendOrder({ type: 'target.confirm', point: menu.cursor })
  } else if (key === 'f') {
    sendOrder({ type: 'skill.cycle', direction: e.shiftKey ? -1 : 1 })
  } else if (i < 0 && ['1', '2', '3', 'q', 'e'].includes(key)) {
    sendOrder({ type: 'skill.select', skill: powersOrder[['1', '2', '3', 'q', 'e'].indexOf(key)]! })
  } else if (i >= 0 && !menu.aim && (key === 'u' || key === 'a' || key === 'b')) {
    sendOrder({ type: 'tower.upgrade', choice: key === 'u' ? 'upgrade' : key })
  } else if (menu.aim && key !== 'escape') return
  else if (e.key === 'Enter' && i >= 0 && !(e.target instanceof HTMLButtonElement)) {
    document.querySelector<HTMLButtonElement>('#ring .confirm')?.click()
  } else if (e.key === 'Escape') {
    if (incoming.getAttribute('aria-expanded') === 'true') {
      incoming.setAttribute('aria-expanded', 'false')
      audio.playSfx({ type: 'ui.cancel' })
    } else if (i >= 0 || menu.inspecting) {
      menu.close()
      audio.playSfx({ type: 'ui.cancel' })
    } else {
      audio.playSfx({ type: 'ui.click' })
      showDialog()
    }
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    menu.select(game, view, (i + 1) % sites.length)
    audio.playSfx({ type: 'ui.click' })
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    menu.select(game, view, i <= 0 ? sites.length - 1 : i - 1)
    audio.playSfx({ type: 'ui.click' })
  } else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) launch()
  else if (i >= 0 && e.key.toLowerCase() === 'r') {
    menu.choose(game, 'rally')
    if (menu.rally) audio.playSfx({ type: 'ui.click' })
  } else if (i >= 0 && e.key.toLowerCase() === 's') {
    menu.choose(game, 'sell')
    if (menu.active >= 0) audio.playSfx({ type: 'ui.click' })
  } else if (i >= 0 && towerKinds[Number(e.key) - 1]) {
    const kind = towerKinds[Number(e.key) - 1]!
    const site = sites[i]
    const unaffordable = !!site && !game.built.has(site.id) && towers[kind].cost > game.gold
    menu.choose(game, kind)
    if (unaffordable) audio.playSfx({ type: 'ui.deny' })
    else if (menu.active >= 0) audio.playSfx({ type: 'ui.click' })
  } else return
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
