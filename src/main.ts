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
import { foes, towers, towerKinds } from './battle/roster.ts'
import { mountOrders, type BattleOrder } from './orders.ts'
import { powersOrder } from './battle/hero.ts'
import { Menu } from './menu.ts'
import { CampaignStore } from './save/campaign.ts'
import { first, restricted, modes, difficulties, type Orders } from './campaign/rules.ts'
import { Scenes } from './campaign/scene.ts'
import { mountBriefing } from './campaign/briefing.ts'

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
const scenes = new Scenes()
// The fullscreen guide is a non-native modal. Isolate its keyboard focus, too.
const behindTip: HTMLElement[] = []
const pwa = mountPwaControls({
  container: main,
  pauseDialog: dialog,
  onResize: resize,
  isBattleActive: () => scenes.screen === 'battle' && game.wave > 0 && !game.ended,
  onPlayUiSound: (sfx) => audio.play(sfx),
  onBeforeTipOpen: () => {
    menu.close()
    audioControl.close()
    scenes.open('fullscreen')
    if (dialog.open) {
      dialog.close()
    }
    for (const child of main.children) {
      if (child instanceof HTMLElement && child !== pwa.tipDialog && !child.inert) {
        child.inert = true
        behindTip.push(child)
      }
    }
    audio.setPaused(true)
    syncClock()
    if (view) render()
  },
  onTipClose: () => {
    for (const el of behindTip.splice(0)) el.inert = false
    scenes.back()
    if (scenes.top) dialog.showModal()
    audio.setPaused(!scenes.fighting && scenes.top !== 'result')
    syncClock()
  },
})

const store = new CampaignStore()
let speed = 1
const briefing = mountBriefing(store, restart, (ok) => audio.playSfx({ type: ok ? 'ui.click' : 'ui.deny' }))

function createBattle(orders: Orders): Battle {
  const instance = new Battle(
    (event) => {
      if (game !== instance) return
      audio.playSfx(event)
      if (event.type === 'wave.start') {
        audio.setMusicScene(event.isBoss ? 'boss' : 'battle')
      } else if (event.type === 'battle.win') {
        store.finish(instance)
        audio.setMusicScene('victory')
      } else if (event.type === 'battle.lose') {
        audio.setMusicScene('defeat')
      }
    },
    orders,
    store.data,
  )
  return instance
}

let game = createBattle(first)
audio.setMusicScene('battle')
let view: View
let hover = -1
let frameId = 0
let shownWave = -1
const updateOrders = mountOrders(sendOrder)
let lastTime = -1

function sendOrder(order: BattleOrder) {
  if (audioControl.isOpen() || pwa.isTipOpen() || game.ended) return
  if (order.type === 'speed.toggle') {
    if (!scenes.fighting && scenes.top !== 'pause') return
    speed = (speed % 3) + 1
    for (const id of ['speed', 'pause-speed']) {
      const button = byId(id)
      button.textContent = (id === 'speed' ? '' : '速度 ') + speed + '×'
      button.toggleAttribute('data-fast', speed > 1)
      button.setAttribute('aria-label', '战斗速度 ' + speed + ' 倍，点击切换')
    }
    audio.playSfx({ type: 'ui.click' })
    return
  }
  if (!scenes.fighting || dialog.open) return
  incoming.setAttribute('aria-expanded', 'false')
  if (order.type === 'target.confirm') {
    if (!menu.aimAt(game, order.point)) audio.playSfx({ type: 'ui.deny' })
  } else if (order.type === 'tower.upgrade') {
    if (!ring.hidden) ring.querySelector<HTMLButtonElement>('[data-action="' + order.choice + '"]')?.click()
  } else {
    const choices = powersOrder.filter((key) => !restricted(game.mission.mode, key))
    const index = choices.findIndex((k) => k === menu.aim)
    const power =
      order.type === 'hero.select'
        ? 'move'
        : order.type === 'skill.select'
          ? order.skill
          : choices[((index < 0 ? 0 : index) + order.direction + choices.length) % choices.length]!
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
  updateText(byId('wave'), game.wave + ' / ' + game.mission.waves.length)
  const hidden = !game.canLaunch
  if (summon.hidden !== hidden) summon.hidden = incoming.hidden = hidden
  if (game.wave !== shownWave) {
    shownWave = game.wave
    const next = game.mission.waves[game.wave]
    const list = next && [...new Set(next.units)].map((k) => foes[k].name).join('、')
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
  if (!scenes.fighting) return
  render(
    clock.advance(now, (dt) => {
      for (let i = 0; i < speed && !game.ended; i++) game.update(dt)
    }),
  )
  if (game.ended) showDialog()
  else frameId = requestAnimationFrame(frame)
}

function syncClock() {
  cancelAnimationFrame(frameId)
  clock.reset()
  if (!document.hidden && !dialog.open && !pwa.isTipOpen() && scenes.fighting)
    frameId = requestAnimationFrame(frame)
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
  if (dialog.open || pwa.isTipOpen() || !scenes.fighting) return
  menu.close()
  audioControl.close()
  scenes.open(game.ended ? 'result' : 'pause')
  briefing.hide()
  briefing.summary(game)
  byId('pause-speed').hidden = game.ended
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
  scenes.enter('battle')
  briefing.hide()
  dialog.close()
  audio.setPaused(false)
  syncClock()
}
dialog.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (scenes.top === 'briefing') {
    closeBriefing()
    return
  }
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
function openBriefing() {
  if (pwa.isTipOpen()) return
  if (!dialog.open) showDialog()
  scenes.open('briefing')
  briefing.show(game.mission)
  audio.playSfx({ type: 'ui.click' })
}
function closeBriefing() {
  scenes.back()
  briefing.hide()
  byId('brief-open').focus()
  audio.playSfx({ type: 'ui.cancel' })
}
byId('brief-back').onclick = closeBriefing
byId('brief-open').onclick = openBriefing
byId('level').onclick = openBriefing
byId('speed').onclick = byId('pause-speed').onclick = () => sendOrder({ type: 'speed.toggle' })
byId('retry').onclick = () => restart(game.mission)
function restart(orders: Orders) {
  game = createBattle(orders)
  const { name, mode, difficulty } = game.mission
  byId('level').textContent = name + ' · ' + (mode === 'campaign' ? difficulties[difficulty] : modes[mode])
  shownWave = -1
  lastTime = -1
  hover = -1
  audio.setPaused(false)
  audio.setMusicScene('battle')
  audio.playSfx({ type: 'ui.click' })
  pwa.notifyBattleStateChange()
  resume()
  render()
}
function launch() {
  if (!scenes.fighting || dialog.open || pwa.isTipOpen()) return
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
  if (!scenes.fighting || pwa.isTipOpen()) return
  if (menu.aim && e.pointerType !== 'touch') menu.cursor = view.world(position(e))
  else if (e.pointerType !== 'touch') highlight(hitSite(position(e)))
})
canvas.addEventListener('pointerleave', () => highlight(-1))
canvas.addEventListener('click', (e) => {
  if (!scenes.fighting || pwa.isTipOpen()) return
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
  if (
    !scenes.fighting ||
    dialog.open ||
    audioControl.isOpen() ||
    pwa.isTipOpen() ||
    e.defaultPrevented ||
    e.ctrlKey ||
    e.metaKey
  )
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
  if (key === 'v') {
    sendOrder({ type: 'speed.toggle' })
    e.preventDefault()
    return
  }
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
    if (!game.mission.towers.includes(kind)) {
      audio.playSfx({ type: 'ui.deny' })
      e.preventDefault()
      return
    }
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
