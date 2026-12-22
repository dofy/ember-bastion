import './style.css'
import './audio/audio.css'
import './pwa/pwa.css'
import './input/input.css'
import './intro/intro.css'
import { createAudioEngine, mountAudioControl, type AudioChannel } from './audio/index.ts'
import { mountPwaControls } from './pwa/index.ts'
import {
  bindInput,
  canTurnAtlasChapter,
  createSceneActionRouter,
  getModalFocusables,
  resolveTopmostModal,
  stepModalFocus,
  turnAtlasChapter,
  type InputAction,
  type InputMode,
  type InputSceneKey,
} from './input/index.ts'
import {
  createSceneGate,
  hasSeenIntro,
  mountIntroCinematic,
  mountIntroSplash,
  mountTitleScreen,
  resolveInitialScene,
  type ReturnTarget,
} from './intro/index.ts'
import { Clock, step } from './clock.ts'
import {
  point,
  scoutPanelLayout,
  siteAt,
  updateBannerLayout,
  viewport,
  waveMarkerLayout,
  type BannerLayoutMode,
  type ResolvedSafeInsets,
  type UpdateBannerLayout,
  type View,
  type WaveMarkerLayout,
} from './world.ts'
import { landscape, motion } from './art/scene.ts'
import { Discoveries, landmarkAt, landmarks, markerAvoidance, type Landmark } from './campaign/discoveries.ts'
import { WaveScoutState, type WavePointerType } from './wave-scout.ts'
import { scenery } from './art/secrets.ts'
import { combat } from './art/battle.ts'
import { Battle } from './battle/game.ts'
import type { Upgrade } from './battle/growth.ts'
import { foes, isBoss, towers, towerKinds, type TowerKind } from './battle/roster.ts'
import { mountOrders, type BattleOrder } from './orders.ts'
import { Menu } from './menu.ts'
import { CampaignStore } from './save/campaign.ts'
import { mountRecoveryBanner } from './save/recovery-banner.ts'
import { available, first, restricted, modes, difficulties, victoryMapStage, type Orders, type PlayableStageId } from './campaign/rules.ts'
import { Scenes } from './campaign/scene.ts'
import { mountAtlas } from './campaign/atlas.ts'
import { mountTalents } from './campaign/dial.ts'
import { mountBriefing } from './campaign/briefing.ts'
import { mountHall } from './achievements/hall.ts'
import { mountToasts } from './achievements/toast.ts'
import { mountBook } from './bestiary/book.ts'

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { alpha: false })!
const cache = document.createElement('canvas')
const terrain = cache.getContext('2d', { alpha: false })!
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const clock = new Clock()
const menu = new Menu()
const main = document.querySelector('main')!
const safeProbeTL = document.createElement('div')
safeProbeTL.id = 'safe-probe-tl'
safeProbeTL.setAttribute('aria-hidden', 'true')
const safeProbeBR = document.createElement('div')
safeProbeBR.id = 'safe-probe-br'
safeProbeBR.setAttribute('aria-hidden', 'true')
document.body.append(safeProbeTL, safeProbeBR)

function readSafeInsets(): ResolvedSafeInsets {
  const tl = getComputedStyle(safeProbeTL)
  const br = getComputedStyle(safeProbeBR)
  const rootStyle = getComputedStyle(document.documentElement)
  const vvTop = parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0
  const vvRight = parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0
  const vvBottom = parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0
  const vvLeft = parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0
  return {
    top: (parseFloat(tl.height) || 0) + vvTop,
    right: (parseFloat(br.width) || 0) + vvRight,
    bottom: (parseFloat(br.height) || 0) + vvBottom,
    left: (parseFloat(tl.width) || 0) + vvLeft,
  }
}
const byId = (id: string) => document.getElementById(id)!
const dialog = document.querySelector('dialog')!
const briefingPanel = byId('briefing')
const summon = byId('summon')
const incoming = byId('incoming')
const incomingPill = byId('incoming-pill')
const scout = byId('scout')
const scoutInfo = byId('scout-info')
const ring = byId('ring')
const waveScout = new WaveScoutState()
let scoutHoverTimer = 0
let lastIncomingPointerType: WavePointerType = ''
let nextEnemyList = ''
let lastIncomingLayout: WaveMarkerLayout | undefined

function clearScoutHoverTimer() {
  if (scoutHoverTimer) {
    clearTimeout(scoutHoverTimer)
    scoutHoverTimer = 0
  }
}

function positionScout() {
  if (!view || scout.hidden) return
  const avoidance = markerAvoidance(view, game.field)
  const opts = {
    ...avoidance,
    variant: (game.wave === 0 ? 'ready' : 'early') as 'ready' | 'early',
    ...(lastIncomingLayout ? { incoming: lastIncomingLayout } : {}),
  }
  let placed = scoutPanelLayout(view, game.field.sites, opts)
  const apply = (p: typeof placed) => {
    if (scout.dataset.layout !== p.mode) scout.dataset.layout = p.mode
    const left = p.left + 'px'
    const top = p.top + 'px'
    const maxW = p.width + 'px'
    const maxH = p.height + 'px'
    if (scout.style.left !== left) scout.style.left = left
    if (scout.style.top !== top) scout.style.top = top
    if (scout.style.maxWidth !== maxW) scout.style.maxWidth = maxW
    if (scout.style.maxHeight !== maxH) scout.style.maxHeight = maxH
    const compact = p.mode === 'compact-row' || p.mode === 'compact-stack'
    const prompt =
      game.wave === 0 ? '迎战首波' : (compact ? '召唤 +' : '提前召唤 +') + game.bonus
    updateText(summon, prompt)
  }
  apply(placed)
  // Re-verify against actual rendered box (handles long multi-enemy wave names) so DOM never clips any pad.
  const actualW = scout.offsetWidth
  const actualH = scout.offsetHeight
  if (actualW > placed.width + 0.5 || actualH > placed.height + 0.5) {
    placed = scoutPanelLayout(view, game.field.sites, {
      ...opts,
      size: { width: actualW, height: actualH, mode: placed.mode },
    })
    apply(placed)
  }
  positionUpdateBanner()
}

function syncScoutDom() {
  const open = waveScout.open
  const wasOpen = !scout.hidden
  if (wasOpen !== open) scout.hidden = !open
  const expanded = String(open)
  if (incoming.getAttribute('aria-expanded') !== expanded) {
    incoming.setAttribute('aria-expanded', expanded)
  }
  if (open) {
    if (scout.dataset.open !== 'true') scout.dataset.open = 'true'
  } else if ('open' in scout.dataset) {
    delete scout.dataset.open
  }
  if (waveScout.armed) {
    if (incoming.dataset.armed !== 'true') incoming.dataset.armed = 'true'
  } else if ('armed' in incoming.dataset) {
    delete incoming.dataset.armed
  }
  if (wasOpen === open) return
  if (open) positionScout()
  else {
    if (document.activeElement === summon && !incoming.hidden) incoming.focus({ preventScroll: true })
    positionUpdateBanner()
  }
}

function closeScout(): boolean {
  clearScoutHoverTimer()
  const changed = waveScout.dismiss()
  syncScoutDom()
  return changed
}

function positionIncoming() {
  if (!view) return
  const mark = waveMarkerLayout(view, game.field.sites, markerAvoidance(view, game.field))
  lastIncomingLayout = mark
  const left = mark.x + 'px'
  const top = mark.y + 'px'
  if (incoming.style.left !== left) incoming.style.left = left
  if (incoming.style.top !== top) incoming.style.top = top
  if (incoming.dataset.pill !== mark.pill) incoming.dataset.pill = mark.pill
  if (scout.hidden) positionUpdateBanner()
  else positionScout()
}
const audio = createAudioEngine()
const audioControl = mountAudioControl(audio, { container: main })
const scenes = new Scenes()

function positionUpdateBanner() {
  const banner = pwa.updateBanner
  if (banner.hidden) return
  // Only the SW owns `hidden`; a layout deferral must not dismiss the pending update.
  banner.style.display = ''
  const textEl = banner.querySelector<HTMLElement>('.pwa-update-text')
  const fullText = banner.dataset.fullText ?? textEl?.textContent ?? ''
  if (!view || scenes.baseScreen !== 'battle') {
    delete banner.dataset.layout
    banner.style.left = ''
    banner.style.top = ''
    banner.style.maxWidth = ''
    if (textEl && fullText) textEl.textContent = fullText
    return
  }
  const opts = {
    ...markerAvoidance(view, game.field),
    ...(lastIncomingLayout ? { incoming: lastIncomingLayout } : {}),
  }
  const setMode = (mode: BannerLayoutMode) => {
    if (banner.dataset.layout !== mode) banner.dataset.layout = mode
    const compactText = banner.dataset.mode === 'battle' ? '新版本就绪' : '发现新版本'
    if (textEl) updateText(textEl, mode === 'row' ? fullText : compactText)
  }
  const apply = (p: UpdateBannerLayout) => {
    setMode(p.mode)
    banner.style.left = p.left + 'px'
    banner.style.top = p.top + 'px'
    banner.style.maxWidth = p.width + 'px'
  }
  const scoutBox = scout.hidden ? null : scout.getBoundingClientRect()
  if (scoutBox?.width) {
    banner.style.width = 'max-content'
    banner.style.maxWidth = 'none'
    let placed: UpdateBannerLayout | null = null
    for (const mode of ['row', 'compact-row', 'compact-stack'] as const) {
      setMode(mode)
      const { width, height } = banner.getBoundingClientRect()
      placed = updateBannerLayout(view, game.field.sites, {
        ...opts,
        scout: scoutBox,
        size: { width, height, mode },
      })
      if (placed) break
    }
    banner.style.width = ''
    if (placed) apply(placed)
    else {
      if (banner.contains(document.activeElement)) incoming.focus({ preventScroll: true })
      banner.style.display = 'none'
    }
  } else {
    const placed = updateBannerLayout(view, game.field.sites, opts)
    if (!placed) return
    apply(placed)
    const width = banner.offsetWidth
    const height = banner.offsetHeight
    if (width > placed.width + 0.5 || height > placed.height + 0.5) {
      const measured = updateBannerLayout(view, game.field.sites, {
        ...opts,
        size: { width, height, mode: placed.mode },
      })
      if (measured) apply(measured)
    }
  }
  if (menu.active >= 0) menu.position(view, game)
}
// The fullscreen guide is a non-native modal. Isolate its keyboard focus, too.
const behindTip: HTMLElement[] = []
let tipReturnFocus: HTMLElement | null = null
const pwa = mountPwaControls({
  container: main,
  pauseActions: dialog.querySelector('.dialog-actions'),
  onResize: resizeActiveScene,
  // A visit to the map can still return to a paused battle.
  isBattleActive: () => scenes.baseScreen === 'battle' && game.wave > 0 && !game.ended,
  onPlayUiSound: (sfx) => audio.play(sfx),
  onBannerLayout: () => positionUpdateBanner(),
  onBeforeTipOpen: () => {
    closeScout()
    menu.close()
    audioControl.close()
    scenes.open('fullscreen')
    if (dialog.open) {
      tipReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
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
    recoveryBanner.sync()
    if (view && scenes.baseScreen === 'battle') render()
  },
  onTipClose: () => {
    for (const el of behindTip.splice(0)) el.inert = false
    scenes.back()
    if (scenes.top) dialog.showModal()
    tipReturnFocus?.focus({ preventScroll: true })
    tipReturnFocus = null
    audio.setPaused(scenes.top === 'bestiary' ||
      (scenes.screen === 'battle' && !scenes.fighting && scenes.top !== 'result'))
    syncClock()
    recoveryBanner.sync()
    input.sync()
  },
})

const store = new CampaignStore()
let speed = 1
const briefing = mountBriefing(store, restart, (ok) => audio.playSfx({ type: ok ? 'ui.click' : 'ui.deny' }))
const recoveryBanner = mountRecoveryBanner({
  main,
  store,
  getScene: () => {
    if (scenes.screen === 'splash') return 'splash'
    if (scenes.screen === 'intro') return 'intro'
    if (scenes.top === 'map') return 'map'
    if (scenes.screen === 'title' && !scenes.top) return 'title'
    return 'other'
  },
  getMapRoot: () => byId('atlas'),
  onDismissSound: () => audio.playSfx({ type: 'ui.cancel' }),
  onRestoreFocus: () => {
    if (scenes.top === 'map') {
      const target =
        byId('atlas').querySelector<HTMLButtonElement>('[data-stage]:not(:disabled)') ??
        byId('map-back')
      target.focus({ preventScroll: true })
    } else if (scenes.screen === 'title') {
      titleScreen.focusPrimary()
    }
  },
})

let selectedStage: PlayableStageId = first.stage
let mapReturnTarget: ReturnTarget | null = null
let mapReturnFocus: HTMLElement | null = null
const atlas = mountAtlas(store, (stage) => {
  if (scenes.top !== 'map') return
  selectedStage = stage
  atlas.hide()
  openBriefing({ stage, mode: 'campaign', difficulty: game.mission.difficulty }, 'map')
})
function showMap(returnTo?: ReturnTarget) {
  if (pwa.isTipOpen()) return
  const origin: ReturnTarget =
    returnTo ?? (scenes.baseScreen === 'title' ? 'title' : game.ended ? 'result' : 'pause')
  if (origin === 'title') {
    closeScout()
    menu.close()
    audioControl.close()
    briefing.hide()
    mapReturnTarget = 'title'
    mapReturnFocus =
      document.activeElement instanceof HTMLElement && titleScreen.root.contains(document.activeElement)
        ? document.activeElement
        : titleScreen.startButton
    scenes.open('map')
    selectedStage = game.mission.stage
    if (!dialog.open) dialog.showModal()
    atlas.show(selectedStage)
    recoveryBanner.sync()
    input.sync()
    audio.setPaused(false)
    audio.setMusicScene('map')
    audio.playSfx({ type: 'ui.click' })
    return
  }
  if (scenes.fighting) showDialog()
  if (scenes.top !== 'pause' && scenes.top !== 'result') return
  mapReturnTarget = scenes.top
  mapReturnFocus = byId('map-open')
  scenes.open('map')
  selectedStage = game.phase === 'won' ? victoryMapStage(game.mission, store.data) : game.mission.stage
  atlas.show(selectedStage)
  recoveryBanner.sync()
  input.sync()
  audio.setPaused(false)
  audio.setMusicScene('map')
  audio.playSfx({ type: 'ui.click' })
}
function closeMap() {
  if (scenes.top !== 'map') return
  const target = mapReturnTarget ?? (scenes.baseScreen === 'title' ? 'title' : 'pause')
  const focusBack = mapReturnFocus
  mapReturnTarget = null
  mapReturnFocus = null
  scenes.back()
  atlas.hide()
  if (target === 'title' || scenes.baseScreen === 'title') {
    if (dialog.open) dialog.close()
    recoveryBanner.sync()
    if (input.getMode() === 'keys' || input.getMode() === 'gamepad') {
      const restore =
        focusBack && titleScreen.root.contains(focusBack) ? focusBack : titleScreen.startButton
      restore.focus({ preventScroll: true })
    }
    audio.setPaused(false)
    audio.setMusicScene('title')
    audio.playSfx({ type: 'ui.cancel' })
    input.sync()
    return
  }
  byId('map-open').focus({ preventScroll: true })
  recoveryBanner.sync()
  input.sync()
  audio.setPaused(!game.ended)
  const boss = game.mission.waves[game.wave - 1]?.units.some(isBoss)
  audio.setMusicScene(game.ended ? (game.phase === 'won' ? 'victory' : 'defeat') : boss ? 'boss' : 'battle')
  audio.playSfx({ type: 'ui.cancel' })
}
byId('map-open').onclick = () => showMap()
byId('map-back').onclick = closeMap

const dial = mountTalents(store, () => {
  if (scenes.top !== 'skills') return
  scenes.back()
  atlas.resume()
  recoveryBanner.sync()
  audio.playSfx({ type: 'ui.cancel' })
  input.sync()
})
function openTalents() {
  if (scenes.top !== 'map') return
  scenes.open('skills')
  atlas.hide()
  dial.show()
  recoveryBanner.sync()
  audio.playSfx({ type: 'ui.click' })
  input.sync()
}
byId('talents-open').onclick = openTalents

function createBattle(orders: Orders): Battle {
  const instance = new Battle(
    (event) => {
      if (game !== instance) return
      audio.playSfx(event)
      store.observe(instance, event)
      if (event.type === 'wave.start') {
        audio.setMusicScene(event.isBoss ? 'boss' : 'battle')
      } else if (event.type === 'battle.win') {
        audio.setMusicScene('victory')
      } else if (event.type === 'battle.lose') {
        audio.setMusicScene('defeat')
      }
    },
    orders,
    store.data,
  )
  if (view) instance.setView(view)
  return instance
}

let view: View
let game = createBattle(first)
let discoveries = new Discoveries()
let spots: Landmark[] = []
const whisper = byId('whisper')
let hover = -1
let frameId = 0
let shownWave = -1
const updateOrders = mountOrders(sendOrder)
let lastTime = -1

const introSplash = mountIntroSplash({
  container: main,
  reducedMotion: () => reduced.matches,
  getAudioSettings: () => audio.getSettings(),
  subscribeAudio: (listener) => audio.subscribe(listener),
  onToggleMute: () => {
    audio.toggleMute('master')
    input.sync()
  },
  onExitStart: () => {
    introCinematic.root.inert = true
  },
  onExitComplete: () => {
    introCinematic.root.inert = false
    input.sync()
  },
  onFocusChange: () => {
    input.sync()
  },
  onEmbark: (source) => {
    if (source === 'keys') input.setMode('keys')
    if (source !== 'gamepad') audio.unlock()
    sceneGate.setScene('intro')
  },
})

const introCinematic = mountIntroCinematic({
  container: main,
  reducedMotion: () => reduced.matches,
  canSkip: () => !introSplash.isExiting(),
  onSkipClick: () => audio.playSfx({ type: 'ui.click' }),
  onFinish: () => {
    sceneGate.setScene('title')
  },
})

const titleScreen = mountTitleScreen({
  container: main,
  reducedMotion: () => reduced.matches,
  onStart: () => {
    sceneGate.onStart()
  },
  onBriefing: () => {
    openBriefing(game.mission, 'title')
  },
  onReplayIntro: () => {
    audio.unlock()
    audio.playSfx({ type: 'ui.click' })
    sceneGate.setScene('intro')
  },
})

const toasts = mountToasts(main, reduced)
const hall = mountHall(store, titleScreen.root, () => openArchive('achievements'), closeArchive)
const book = mountBook(store, titleScreen.root, () => openArchive('bestiary'), closeArchive)
store.onUnlock = (entry) => {
  hall.updateCount()
  toasts.enqueue(entry)
}
store.onChange = () => {
  hall.updateCount()
  if (titleScreen.isVisible()) titleScreen.refresh(store.data)
  if (scenes.top === 'skills') dial.refresh()
}
function openArchive(layer: 'achievements' | 'bestiary') {
  if (pwa.isTipOpen() || audioControl.isOpen()) return
  if (scenes.top === 'map') atlas.hide()
  else if (scenes.top || scenes.baseScreen !== 'title') return
  scenes.open(layer)
  if (!dialog.open) dialog.showModal()
  if (layer === 'bestiary') {
    book.show()
    audio.setPaused(true)
  } else hall.show()
  recoveryBanner.sync()
  audio.playSfx({ type: 'ui.click' })
  syncClock()
  input.sync()
}
function closeArchive() {
  if (scenes.top !== 'achievements' && scenes.top !== 'bestiary') return
  const archive = scenes.top === 'bestiary' ? book : hall
  archive.panel.hidden = true
  scenes.back()
  if (scenes.screen === 'map') {
    atlas.resume(archive.opener)
  } else {
    dialog.close()
    archive.shortcut.focus({ preventScroll: true })
  }
  recoveryBanner.sync()
  audio.setPaused(false)
  audio.playSfx({ type: 'ui.cancel' })
  input.sync()
}

const sceneGate = createSceneGate({
  scenes,
  onEnterSplash: () => {
    closeScout()
    menu.close()
    audioControl.close()
    atlas.hide()
    briefing.hide()
    if (dialog.open) dialog.close()
    audio.setPaused(false)
    introSplash.show()
  },
  onLeaveSplash: (next) => {
    if (next === 'intro') introSplash.leave()
    else introSplash.hide()
  },
  onEnterIntro: () => {
    closeScout()
    menu.close()
    audioControl.close()
    atlas.hide()
    briefing.hide()
    if (dialog.open) dialog.close()
    audio.setPaused(false)
    introCinematic.root.inert = introSplash.isExiting()
    introCinematic.start()
  },
  onLeaveIntro: () => {
    introSplash.hide()
    introCinematic.root.inert = false
    introCinematic.hide()
  },
  onEnterTitle: () => {
    closeScout()
    menu.close()
    audioControl.close()
    atlas.hide()
    briefing.hide()
    if (dialog.open) dialog.close()
    audio.setPaused(false)
    titleScreen.show(store.data)
    if (input.getMode() === 'keys' || input.getMode() === 'gamepad') {
      titleScreen.focusPrimary()
    }
  },
  onLeaveTitle: () => {
    titleScreen.hide()
  },
  onEnterMap: (returnTo) => {
    showMap(returnTo)
    return scenes.top === 'map'
  },
  onEnterBattle: () => {
    atlas.hide()
    briefing.hide()
    if (dialog.open) dialog.close()
    audio.setPaused(false)
    if (game.ended) {
      store.refresh()
      game = createBattle(first)
      discoveries = new Discoveries()
      whisper.hidden = true
      shownWave = -1
      lastTime = -1
      hover = -1
      byId('level').textContent =
        game.mission.name +
        ' · ' +
        (game.mission.mode === 'campaign' ? difficulties[game.mission.difficulty] : modes[game.mission.mode])
    }
    resize()
    positionIncoming()
    if (view) render()
  },
  onMusicScene: (scene) => audio.setMusicScene(scene),
  onSyncClock: syncClock,
  onSceneChanged: (scene) => {
    main.dataset.scene = scene
    canvas.tabIndex = scene === 'battle' ? 0 : -1
    pwa.notifyBattleStateChange()
    positionUpdateBanner()
    recoveryBanner.sync()
    input.sync()
  },
})

function resizeActiveScene() {
  resize()
  positionUpdateBanner()
  if (introSplash.isVisible()) introSplash.resize()
  if (introCinematic.isActive()) introCinematic.resize()
  if (titleScreen.isVisible()) titleScreen.resize()
  if (scenes.top === 'map') atlas.reclamp()
  recoveryBanner.sync()
}

type RingAction = TowerKind | Upgrade | 'sell' | 'rally'

function getOpenModal(): HTMLElement | null {
  return resolveTopmostModal([
    pwa.isTipOpen() ? pwa.tipDialog : null,
    audioControl.isOpen() ? audioControl.panel : null,
    scenes.top === 'skills' ? dial.panel : null,
    scenes.top === 'briefing' && !briefingPanel.hidden ? briefingPanel : null,
    scenes.top === 'achievements' ? hall.panel : null,
    scenes.top === 'bestiary' ? book.panel : null,
    scenes.top === 'map' ? byId('atlas') : null,
    dialog.open ? dialog : null,
  ])
}

function resolveActiveScene(): InputSceneKey {
  if (introSplash.isExiting()) return 'screen:splash'
  if (pwa.isTipOpen()) return 'layer:fullscreen'
  if (audioControl.isOpen()) return 'layer:audio'
  if (scenes.top === 'map') return 'screen:map'
  if (scenes.top) return `layer:${scenes.top}`
  return `screen:${scenes.screen}`
}

function sendOrder(order: BattleOrder) {
  if (audioControl.isOpen() || pwa.isTipOpen() || game.ended) return
  if (order.type === 'speed.toggle') {
    if (!scenes.fighting && scenes.top !== 'pause') return
    closeScout()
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
  closeScout()
  if (order.type === 'target.confirm') {
    if (!menu.aimAt(game, order.point)) audio.playSfx({ type: 'ui.deny' })
  } else if (order.type === 'tower.upgrade') {
    commitRingAction(order.choice, input.getMode())
    return
  } else {
    const choices = game.hero.order.filter((key) => !restricted(game.mission.mode, key))
    const index = choices.findIndex((k) => k === menu.aim)
    const power =
      order.type === 'hero.select'
        ? 'move'
        : order.type === 'skill.select'
          ? order.skill
          : choices[((index < 0 ? 0 : index) + order.direction + choices.length) % choices.length]!
    audio.playSfx({ type: menu.arm(game, power) })
    if (
      (main.dataset.input === 'keys' || main.dataset.input === 'gamepad') &&
      document.activeElement instanceof HTMLButtonElement
    ) {
      document.activeElement.blur()
    }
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
  if (incoming.hidden !== hidden) incoming.hidden = hidden
  if (hidden) closeScout()
  const waveState = game.wave === 0 ? 'ready' : 'early'
  if (incoming.dataset.wave !== waveState) incoming.dataset.wave = waveState
  if (game.wave !== shownWave) {
    shownWave = game.wave
    main.classList.toggle('long-campaign', game.mission.waves.length >= 10)
    const next = game.mission.waves[game.wave]
    nextEnemyList = next ? [...new Set(next.units)].map((k) => foes[k].name).join('、') : ''
    if (nextEnemyList) {
      incoming.setAttribute(
        'aria-label',
        (game.wave === 0 ? '查看首波敌军 · ' : '查看下波敌军 · ') + nextEnemyList,
      )
    }
    closeScout()
  }
  if (game.canLaunch) {
    updateText(incomingPill, game.wave === 0 ? '迎战 ▶' : '+' + game.bonus)
    const info =
      game.wave === 0
        ? '第 1 波 · ' + nextEnemyList
        : '第 ' + (game.wave + 1) + ' 波 · ' + nextEnemyList + ' · ' + Math.ceil(game.untilWave) + '秒'
    const prevInfo = scoutInfo.textContent
    const prevPrompt = summon.textContent
    updateText(scoutInfo, info)
    const compact = scout.dataset.layout === 'compact-row' || scout.dataset.layout === 'compact-stack'
    const prompt = game.wave === 0 ? '迎战首波' : (compact ? '召唤 +' : '提前召唤 +') + game.bonus
    updateText(summon, prompt)
    if (!scout.hidden && (prevInfo !== info || prevPrompt !== prompt)) positionScout()
    const percent = game.wave === 0 ? 100 : Math.ceil((game.untilWave * 100) / 12)
    if (lastTime !== percent) {
      lastTime = percent
      incoming.style.setProperty('--time', percent + '%')
    }
  }
  menu.refresh(game)
  updateOrders(game, menu)
  input.sync()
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
  const impact = !reduced.matches && game.ashfalls.length > 0 &&
    game.effects.find((e) => e.kind === 'ashImpact' && e.age < 0.14)
  if (impact) {
    const dy = Math.sin(impact.age * 142) * 2 * (1 - impact.age / 0.14)
    ctx.translate(0, dy / view.scale)
    const { left, top, width, height, scale } = view
    ctx.drawImage(cache, -left / scale, -top / scale, width / scale, height / scale)
  }
  const t = reduced.matches ? 0 : game.time + game.entryElapsed + alpha * step
  motion(ctx, view, t, game.field, reduced.matches ? Infinity : game.time - game.lastDelivery)
  const age = discoveries.age
  scenery(ctx, spots, discoveries, age, t, reduced.matches, view.portrait, game.wave)
  if (!whisper.hidden && age >= 2.6) whisper.hidden = true
  else if (!whisper.hidden && !reduced.matches && age > 2.3) whisper.style.opacity = String((2.6 - age) / 0.3)
  combat(ctx, view, game, t, menu.active, hover, menu.preview, reduced.matches, menu.aim, menu.cursor)
  hud()
  if (toasts.pending)
    toasts.render(
      !scenes.fighting ||
        !whisper.hidden ||
        !ring.hidden ||
        !!menu.aim ||
        audioControl.isOpen() ||
        incoming.getAttribute('aria-expanded') === 'true',
      [view.width, view.height, game.wave, game.canLaunch, input.getMode()].join('/'),
      () => {
        const radius = Math.max(24, 39 * view.scale)
        const pads = game.field.sites.map((site) => {
          const { x, y } = view.screen(site)
          const head = game.built.has(site.id) ? Math.max(radius, 65 * view.scale) : radius
          return { left: x - radius, right: x + radius, top: y - head, bottom: y + radius }
        })
        return [
          ...pads,
          ...spots.map(({ screen: { x, y } }) => ({ left: x - 23, right: x + 23, top: y - 23, bottom: y + 23 })),
        ]
      },
    )
}

function paintField() {
  cache.width = view.pixelsX
  cache.height = view.pixelsY
  transform(terrain)
  landscape(terrain, view, game.field)
  positionIncoming()
  spots = landmarks(view, game.field.theme)
  whisper.hidden = true
}

function resize() {
  const { width, height } = canvas.getBoundingClientRect()
  if (width < 1 || height < 1) return
  const next = viewport(width, height, devicePixelRatio, readSafeInsets())
  if (
    view &&
    view.width === width &&
    view.height === height &&
    next.pixelsX === view.pixelsX &&
    next.pixelsY === view.pixelsY &&
    next.insets.top === view.insets.top &&
    next.insets.right === view.insets.right &&
    next.insets.bottom === view.insets.bottom &&
    next.insets.left === view.insets.left
  )
    return
  view = next
  game.setView(view)
  const compactSafe = view.portrait && view.safe.height < 705
  if (compactSafe) main.dataset.safeCompact = 'true'
  else delete main.dataset.safeCompact
  hover = -1
  canvas.style.cursor = 'default'
  canvas.width = view.pixelsX
  canvas.height = view.pixelsY
  paintField()
  menu.position(view, game)
  render()
}

function frame(now: number) {
  if (!scenes.fighting) return
  const box = canvas.getBoundingClientRect()
  if (box.width >= 1 && box.height >= 1 && (!view || box.width !== view.width || box.height !== view.height)) {
    resizeActiveScene()
  }
  const alpha = clock.advance(now, (dt) => {
    // Reuse the three-note chime when the pins fall, without emitting a sale.
    const impact = discoveries.active === 'ball' && discoveries.age < 0.6
    discoveries.elapsed += dt
    if (impact && discoveries.age >= 0.6) audio.play('tower.sell', { gain: 0.65 })
    for (let i = 0; i < speed && !game.ended; i++) game.update(dt)
  })
  // Ice invalidates even a pending sale. Keep the site for the next confirm.
  const site = game.field.sites[menu.active]
  if (!ring.hidden && site && game.built.get(site.id)?.frozen) closeRingOnSite(menu.active)
  render(alpha)
  if (game.ended) showDialog()
  else frameId = requestAnimationFrame(frame)
}

function syncClock() {
  if (!scenes.fighting) toasts.hide()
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
  closeScout()
  menu.close()
  audioControl.close()
  scenes.open(game.ended ? 'result' : 'pause')
  briefing.hide()
  briefing.summary(game)
  if (game.ended && toasts.pending) byId('battle-caption').textContent += '　成就 +' + toasts.pending
  byId('pause-speed').hidden = game.ended
  const message = game.phase === 'lost' ? '城门失守' : game.phase === 'won' ? '守卫成功' : '暂歇片刻'
  updateText(dialog.querySelector('h1')!, message)
  updateText(
    dialog.querySelector('p')!,
    '第 ' + game.wave + ' 波　击退 ' + game.kills + '　剩余生命 ' + game.lives,
  )
  byId('resume').hidden = game.ended
  // Native dialog focus, Tab and the controller all follow DOM order.
  if (game.phase === 'won') byId('resume').before(byId('map-open'))
  else byId('return-title').after(byId('map-open'))
  audio.setPaused(!game.ended)
  dialog.showModal()
  if (game.ended) pwa.notifyBattleStateChange()
  syncClock()
  if (input.getMode() === 'gamepad' || input.getMode() === 'keys') {
    getModalFocusables(dialog)[0]?.focus()
  }
  input.sync()
}

function resume() {
  if (game.ended) return
  scenes.enter('battle')
  atlas.hide()
  briefing.hide()
  dialog.close()
  // Native dialog focus restoration can otherwise send Enter back to Pause.
  const site = game.field.sites[input.getFocus().siteIndex]
  if (site && game.built.get(site.id)?.frozen && document.activeElement === byId('pause'))
    byId('pause').blur()
  audio.setPaused(false)
  syncClock()
  input.sync()
}

dialog.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (scenes.top === 'achievements') return closeArchive()
  if (scenes.top === 'bestiary') return book.back()
  if (scenes.top === 'skills') {
    dial.back()
    return
  }
  if (scenes.top === 'map') {
    closeMap()
    return
  }
  if (scenes.top === 'briefing') {
    closeBriefing()
    return
  }
  audio.playSfx({ type: 'ui.cancel' })
  resume()
})
byId('cancel').onclick = () => {
  closeScout()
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
let briefingReturnTarget: ReturnTarget | null = null
let briefingReturnFocus: HTMLElement | null = null

function openBriefing(orders: Orders = game.mission, returnTo?: ReturnTarget) {
  if (pwa.isTipOpen()) return
  store.refresh()
  if (!available(orders, store.data)) {
    audio.playSfx({ type: 'ui.deny' })
    return
  }
  closeScout()
  const target: ReturnTarget =
    returnTo ??
    (scenes.top === 'map'
      ? 'map'
      : scenes.baseScreen === 'title'
        ? 'title'
        : game.ended
          ? 'result'
          : 'pause')
  briefingReturnTarget = target
  briefingReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (target === 'title') {
    audioControl.close()
    scenes.open('briefing')
    byId('deploy').textContent = '开始出战'
    briefing.show(orders)
    if (!dialog.open) dialog.showModal()
    recoveryBanner.sync()
    audio.playSfx({ type: 'ui.click' })
    input.sync()
    return
  }
  if (!dialog.open) showDialog()
  scenes.open('briefing')
  byId('deploy').textContent = scenes.screen === 'map' ? '出战' : '重新出战'
  briefing.show(orders)
  recoveryBanner.sync()
  audio.playSfx({ type: 'ui.click' })
  input.sync()
}

function closeBriefing() {
  if (scenes.top !== 'briefing') return
  const target =
    briefingReturnTarget ??
    (scenes.screen === 'map' ? 'map' : scenes.baseScreen === 'title' ? 'title' : 'pause')
  const focusBack = briefingReturnFocus
  briefingReturnTarget = null
  briefingReturnFocus = null
  scenes.back()
  briefing.hide()
  if (scenes.screen === 'map') {
    atlas.show(selectedStage)
  } else if (target === 'title' || scenes.baseScreen === 'title') {
    if (dialog.open) dialog.close()
    if (input.getMode() === 'keys' || input.getMode() === 'gamepad') {
      const restore =
        focusBack && titleScreen.root.contains(focusBack) ? focusBack : titleScreen.briefingButton
      restore.focus({ preventScroll: true })
    }
  } else {
    byId('brief-open').focus({ preventScroll: true })
  }
  recoveryBanner.sync()
  audio.playSfx({ type: 'ui.cancel' })
  input.sync()
}

byId('brief-back').onclick = closeBriefing
byId('brief-open').onclick = () => openBriefing()
byId('level').onclick = () => openBriefing()
byId('return-title').onclick = () => {
  audio.playSfx({ type: 'ui.click' })
  sceneGate.setScene('title')
}
byId('speed').onclick = byId('pause-speed').onclick = () => sendOrder({ type: 'speed.toggle' })
byId('retry').onclick = () => restart(game.mission)

function restart(orders: Orders) {
  store.refresh()
  if (!available(orders, store.data)) {
    audio.playSfx({ type: 'ui.deny' })
    closeBriefing()
    return
  }
  closeScout()
  const previous = game.field
  game = createBattle(orders)
  discoveries = new Discoveries()
  whisper.hidden = true
  if (previous !== game.field) paintField()
  positionIncoming()
  const { name, mode, difficulty } = game.mission
  byId('level').setAttribute('aria-label', name + '出战简报')
  canvas.setAttribute('aria-label', name + '战场')
  document.title = name + ' · 余烬堡垒'
  byId('level').textContent = name + ' · ' + (mode === 'campaign' ? difficulties[difficulty] : modes[mode])
  shownWave = -1
  lastTime = -1
  hover = -1
  input.setFocus({ siteIndex: -1, ringIndex: -1 })
  briefing.hide()
  if (dialog.open) dialog.close()
  audio.playSfx({ type: 'ui.click' })
  sceneGate.setScene('battle')
}

function launch() {
  if (!scenes.fighting || dialog.open || pwa.isTipOpen()) return
  closeScout()
  if (game.launch()) {
    menu.close()
    pwa.notifyBattleStateChange()
  }
  hud()
}
summon.onclick = () => {
  clearScoutHoverTimer()
  waveScout.clickSummon()
  syncScoutDom()
  launch()
}
incoming.addEventListener('pointerdown', (event) => {
  lastIncomingPointerType = (event.pointerType as WavePointerType) || ''
})
incoming.onclick = () => {
  if (!scenes.fighting || dialog.open || pwa.isTipOpen() || !game.canLaunch) return
  clearScoutHoverTimer()
  const outcome = waveScout.clickIncoming(lastIncomingPointerType, input.getMode())
  lastIncomingPointerType = ''
  if (outcome === 'open') {
    menu.close()
    syncScoutDom()
    audio.playSfx({ type: 'ui.click' })
    render()
  } else if (outcome === 'launch') {
    syncScoutDom()
    launch()
  }
}
const onScoutPointerEnter = (event: PointerEvent) => {
  if (!scenes.fighting || dialog.open || pwa.isTipOpen() || !game.canLaunch) return
  clearScoutHoverTimer()
  if (waveScout.hoverEnter((event.pointerType as WavePointerType) || '')) {
    syncScoutDom()
  }
}
const onScoutPointerLeave = (event: PointerEvent) => {
  const pt = (event.pointerType as WavePointerType) || ''
  if (pt === 'touch') return
  clearScoutHoverTimer()
  scoutHoverTimer = window.setTimeout(() => {
    scoutHoverTimer = 0
    if (waveScout.hoverLeave(pt)) syncScoutDom()
  }, 200)
}
incoming.addEventListener('pointerenter', onScoutPointerEnter)
incoming.addEventListener('pointerleave', onScoutPointerLeave)
summon.addEventListener('pointerenter', onScoutPointerEnter)
summon.addEventListener('pointerleave', onScoutPointerLeave)
audioControl.root.addEventListener('pointerdown', () => {
  closeScout()
})
audioControl.root.addEventListener('click', () => {
  closeScout()
})
const fullscreenBtn = document.getElementById('fullscreen-btn')
fullscreenBtn?.addEventListener('pointerdown', () => {
  closeScout()
})
fullscreenBtn?.addEventListener('click', () => {
  closeScout()
})

function highlight(index: number) {
  if (index === hover) return
  hover = index
  canvas.style.cursor = index < 0 ? 'default' : 'pointer'
}

function hitSite(p: ReturnType<typeof point>) {
  const base = siteAt(view, p, game.field.sites)
  if (base >= 0) return base
  return game.field.sites.findIndex((site) => {
    if (!game.built.has(site.id)) return false
    const foot = view.screen(site)
    return Math.abs(p.x - foot.x) <= 30 * view.scale && p.y < foot.y && p.y >= foot.y - 65 * view.scale
  })
}

function closeRingOnSite(siteIndex: number) {
  menu.close()
  input.setFocus({ siteIndex, ringIndex: -1 })
}

function thawSite(index: number) {
  const site = game.field.sites[index]
  if (!site || !game.thaw(site.id)) return false
  closeRingOnSite(index)
  render()
  return true
}

function ensureRingForFocus(): boolean {
  if (!ring.hidden && menu.active >= 0) return true
  const focused = input.getFocus().siteIndex
  if (focused < 0 || focused >= game.field.sites.length || !view) return false
  if (thawSite(focused)) return false
  menu.select(game, view, focused)
  return menu.active >= 0
}

function syncRingFocusToAction(action: RingAction) {
  const buttons = Array.from(ring.querySelectorAll<HTMLButtonElement>('button[data-action]'))
  const idx = buttons.findIndex((b) => b.dataset.action === action)
  if (idx >= 0) input.setFocus({ ringIndex: idx })
}

function commitRingAction(action: RingAction, mode: InputMode) {
  if (!ensureRingForFocus()) return
  const site = game.field.sites[menu.active]
  if (!site) return
  const tower = game.built.get(site.id)
  const closedSite = menu.active

  let unaffordable = false
  if (action === 'upgrade' || action === 'a' || action === 'b') {
    const next = tower ? game.upgradeOffer(tower, action) : null
    if (!next) return
    unaffordable = next.cost > game.gold
  } else if (action !== 'sell' && action !== 'rally') {
    if (tower) return
    if (!game.mission.towers.includes(action)) {
      audio.playSfx({ type: 'ui.deny' })
      return
    }
    unaffordable = towers[action].cost > game.gold
  } else if (action === 'sell' && !tower) {
    return
  } else if (action === 'rally' && tower?.kind !== 'camp') {
    return
  }

  menu.choose(game, action)

  if (unaffordable) {
    audio.playSfx({ type: 'ui.deny' })
    syncRingFocusToAction(action)
  } else if (menu.rally) {
    audio.playSfx({ type: 'ui.click' })
  } else if (menu.active >= 0) {
    audio.playSfx({ type: 'ui.click' })
    syncRingFocusToAction(action)
  } else {
    input.setFocus({ siteIndex: mode === 'gamepad' ? closedSite : -1, ringIndex: -1 })
  }
  render()
}

function activateModalControl(modal: HTMLElement) {
  const controls = getModalFocusables(modal)
  if (!controls.length) return
  const active = document.activeElement
  const target =
    active instanceof HTMLElement && modal.contains(active) && controls.includes(active)
      ? active
      : controls[0]!

  if (target.id === 'resume') {
    audio.playSfx({ type: 'ui.click' })
    resume()
  } else if (target.id === 'retry') {
    restart(game.mission)
  } else if (target.id === 'pause-speed') {
    sendOrder({ type: 'speed.toggle' })
  } else if (target.id === 'brief-open') {
    openBriefing()
  } else if (target.id === 'brief-back') {
    closeBriefing()
  } else if (target.id === 'dialog-fullscreen-btn') {
    audio.playSfx({ type: 'ui.click' })
    void pwa.toggleFullscreen()
  } else if (target.id === 'fullscreen-tip-close') {
    audio.playSfx({ type: 'ui.cancel' })
    pwa.closeTip()
  } else if (target.id === 'audio-close') {
    audio.playSfx({ type: 'ui.click' })
    audioControl.close()
  } else if (target.dataset.mute) {
    audio.unlock()
    audio.toggleMute(target.dataset.mute as AudioChannel)
    audio.playSfx({ type: 'ui.click' })
  } else if (target instanceof HTMLButtonElement) {
    target.click()
  }
}

function handleModalLayer(modal: HTMLElement, action: InputAction, onCancel?: () => void) {
  if (action.type === 'focus.move') {
    if (input.moveFocus(action.dx, action.dy, action.source)) {
      audio.playSfx({ type: 'ui.click' })
    }
    return true
  }
  if (action.type === 'confirm') {
    activateModalControl(modal)
    return true
  }
  if (action.type === 'cancel' && onCancel) {
    onCancel()
    return true
  }
  return false
}

function handleBattleAction(action: InputAction, mode: InputMode) {
  if (!scenes.fighting) return false
  switch (action.type) {
    case 'pointer.select': {
      if (pwa.isTipOpen()) return true
      closeScout()
      const p = point(action.x, action.y)
      if (menu.aim) {
        sendOrder({ type: 'target.confirm', point: view.world(p) })
        return true
      }
      const next = hitSite(p)
      if (thawSite(next)) return true
      if (
        next < 0 &&
        Math.max(
          Math.abs(p.x - view.screen(game.hero.pos).x),
          Math.abs(p.y - view.screen(game.hero.pos).y + 14 * view.scale),
        ) <= 22
      ) {
        sendOrder({ type: 'hero.select' })
        return true
      }
      if (next < 0 && menu.active < 0) {
        const spot = landmarkAt(spots, p)
        if (spot) {
          const found = discoveries.tap(game, spot.key, performance.now())
          if (found) {
            for (const id of store.discover(found.id)) atlas.reveal(id)
            whisper.hidden = false
            whisper.textContent = found.line
            const x = Math.max(
              view.safe.left + 6,
              Math.min(spot.screen.x - whisper.offsetWidth / 2, view.safe.right - whisper.offsetWidth - 6),
            )
            const y =
              spot.screen.y < view.safe.top + 130
                ? spot.screen.y + 29
                : spot.screen.y - whisper.offsetHeight - 32
            whisper.style.left = x + 'px'
            whisper.style.top =
              Math.max(view.safe.top + 6, Math.min(view.safe.bottom - whisper.offsetHeight - 6, y)) + 'px'
            whisper.style.opacity = ''
            audio.playSfx({ type: 'ui.click' })
          }
          render()
          return true
        }
      }
      const target = next === menu.active ? -1 : next
      if (target >= 0) audio.playSfx({ type: 'ui.click' })
      else if (menu.active >= 0) audio.playSfx({ type: 'ui.cancel' })
      menu.select(game, view, target)
      render()
      return true
    }

    case 'focus.move': {
      if (menu.aim && menu.cursor) {
        const cursor = view.screen(menu.cursor)
        if (action.continuous) {
          const stepPx = 340 * (action.dt ?? 1 / 60)
          cursor.x += (action.axisX ?? action.dx) * stepPx
          cursor.y += (action.axisY ?? action.dy) * stepPx
        } else {
          cursor.x += action.dx * 16
          cursor.y += action.dy * 16
        }
        menu.cursor = view.world(
          point(Math.max(0, Math.min(view.width, cursor.x)), Math.max(0, Math.min(view.height, cursor.y))),
        )
        render()
        return true
      }
      if (input.moveFocus(action.dx, action.dy, action.source)) {
        audio.playSfx({ type: 'ui.click' })
        render()
      }
      return true
    }

    case 'confirm': {
      if (!ring.hidden) {
        const focusedAction = input.getFocusedRingAction() as RingAction | null
        if (focusedAction) {
          commitRingAction(focusedAction, mode)
        } else {
          menu.close()
          audio.playSfx({ type: 'ui.cancel' })
          render()
        }
        return true
      }
      const focused = input.getFocus().siteIndex
      const target = focused >= 0 ? focused : 0
      closeScout()
      if (thawSite(target)) return true
      input.setFocus({ siteIndex: target, ringIndex: 0 })
      menu.select(game, view, target)
      audio.playSfx({ type: 'ui.click' })
      render()
      return true
    }

    case 'cancel': {
      if (closeScout()) {
        audio.playSfx({ type: 'ui.cancel' })
        render()
        return true
      }
      if (menu.active >= 0 || menu.inspecting || menu.aim) {
        const keepSite =
          action.source === 'gamepad' ? (menu.active >= 0 ? menu.active : input.getFocus().siteIndex) : -1
        menu.close()
        input.setFocus({ siteIndex: keepSite, ringIndex: -1 })
        audio.playSfx({ type: 'ui.cancel' })
        render()
        return true
      }
      if (input.getFocus().siteIndex >= 0) {
        input.setFocus({ siteIndex: -1, ringIndex: -1 })
        audio.playSfx({ type: 'ui.cancel' })
        render()
      }
      return true
    }

    case 'target.confirm': {
      if (menu.aim && menu.cursor) {
        sendOrder({ type: 'target.confirm', point: menu.cursor })
      }
      return true
    }

    case 'tower.choose': {
      const kind = towerKinds[action.slot - 1]
      if (kind) commitRingAction(kind, mode)
      return true
    }

    case 'tower.upgrade': {
      if (action.choice) {
        commitRingAction(action.choice, mode)
      } else if (ensureRingForFocus()) {
        const btn = ring.querySelector<HTMLButtonElement>(
          'button[data-action="upgrade"], button[data-action="a"]',
        )
        if (btn?.dataset.action) commitRingAction(btn.dataset.action as Upgrade, mode)
      }
      return true
    }

    case 'tower.sell': {
      commitRingAction('sell', mode)
      return true
    }

    case 'tower.rally': {
      commitRingAction('rally', mode)
      return true
    }

    case 'hero.select': {
      sendOrder({ type: 'hero.select' })
      return true
    }

    case 'skill.select': {
      const skill = game.hero.order[action.index]
      if (skill) sendOrder(skill === 'move' ? { type: 'hero.select' } : { type: 'skill.select', skill })
      return true
    }

    case 'skill.cycle': {
      if (game.phase === 'ready' && menu.aim === null) {
        sendOrder({ type: 'hero.select' })
      } else {
        sendOrder({ type: 'skill.cycle', direction: action.delta })
      }
      return true
    }

    case 'speed.toggle': {
      sendOrder({ type: 'speed.toggle' })
      return true
    }

    case 'wave.launch': {
      launch()
      return true
    }

    case 'pause.toggle': {
      audio.playSfx({ type: 'ui.click' })
      showDialog()
      return true
    }

    case 'retry': {
      restart(game.mission)
      return true
    }

    case 'context.secondary': {
      if (menu.aim && menu.cursor) {
        sendOrder({ type: 'target.confirm', point: menu.cursor })
        return true
      }
      const activeIdx = !ring.hidden ? menu.active : input.getFocus().siteIndex
      const site = activeIdx >= 0 ? game.field.sites[activeIdx] : undefined
      const tower = site ? game.built.get(site.id) : undefined
      if (tower?.kind === 'camp') {
        commitRingAction('rally', mode)
      } else if (tower) {
        commitRingAction('sell', mode)
      } else if (!ring.hidden) {
        const focusedAction = input.getFocusedRingAction() as RingAction | null
        if (focusedAction) commitRingAction(focusedAction, mode)
      } else {
        handleBattleAction({ type: 'skill.cycle', delta: 1 }, mode)
      }
      return true
    }

    default:
      return false
  }
}

const sceneRouter = createSceneActionRouter({
  resolveScene: resolveActiveScene,
  globalHandler(action) {
    if (introSplash.isExiting()) return true
    if (action.type === 'fullscreen.toggle') {
      if (scenes.screen === 'splash') return true
      closeScout()
      audio.play('ui.click')
      void pwa.toggleFullscreen()
      return true
    }
    if (action.type === 'audio.mute') {
      closeScout()
      audio.unlock()
      audio.toggleMute('master')
      audio.play('ui.click')
      return true
    }
    return false
  },
  handlers: {
    'layer:fullscreen': (action) =>
      handleModalLayer(pwa.tipDialog, action, () => {
        audio.playSfx({ type: 'ui.cancel' })
        pwa.closeTip()
      }),
    'layer:audio': (action) =>
      handleModalLayer(audioControl.panel, action, () => {
        audio.playSfx({ type: 'ui.cancel' })
        audioControl.close()
      }),
    'layer:achievements': (action) => {
      if (action.type === 'focus.move') hall.move(action.dx, action.dy)
      else handleModalLayer(hall.panel, action, closeArchive)
      return true
    },
    'layer:bestiary': (action) => {
      if (action.type === 'focus.move') book.move(action.dx, action.dy)
      else handleModalLayer(book.panel, action, book.back)
      return true
    },
    'layer:briefing': (action) => handleModalLayer(briefingPanel, action, closeBriefing),
    'layer:skills': (action) => handleModalLayer(dial.panel, action, dial.back),
    'layer:pause': (action) => {
      if (action.type === 'pause.toggle') {
        audio.playSfx({ type: 'ui.click' })
        resume()
        return true
      }
      if (action.type === 'speed.toggle') {
        sendOrder({ type: 'speed.toggle' })
        return true
      }
      return handleModalLayer(dialog, action, () => {
        audio.playSfx({ type: 'ui.cancel' })
        resume()
      })
    },
    'layer:result': (action) => {
      if (action.type === 'retry') {
        restart(game.mission)
        return true
      }
      return handleModalLayer(dialog, action)
    },
    'screen:splash': (action, mode) => {
      if (introSplash.isExiting()) return true
      if (action.type === 'focus.move') {
        const next =
          document.activeElement === introSplash.muteButton
            ? introSplash.promptElement
            : introSplash.muteButton
        next.focus({ preventScroll: true })
        audio.playSfx({ type: 'ui.click' })
        input.sync()
        return true
      }
      if (action.type === 'context.secondary') {
        audio.toggleMute('master')
        input.sync()
        return true
      }
      if (mode === 'gamepad' && action.type === 'confirm') {
        if (document.activeElement === introSplash.muteButton) {
          audio.toggleMute('master')
          input.sync()
          return true
        }
        introSplash.embark('gamepad')
        return true
      }
      if (mode === 'gamepad' && action.type === 'pause.toggle') {
        introSplash.embark('gamepad')
        return true
      }
      return true
    },
    'screen:intro': (action) => {
      if (
        action.type === 'confirm' ||
        action.type === 'cancel' ||
        action.type === 'pause.toggle' ||
        action.type === 'wave.launch'
      ) {
        audio.playSfx({ type: 'ui.click' })
        introCinematic.skip()
        return true
      }
      return false
    },
    'screen:title': (action) => {
      if (action.type === 'focus.move') {
        if (stepModalFocus(titleScreen.root, action.dx, action.dy, document.activeElement)) {
          audio.playSfx({ type: 'ui.click' })
        }
        return true
      }
      if (action.type === 'confirm') {
        const active = document.activeElement
        if (active === recoveryBanner.dismissButton && !recoveryBanner.element.hidden) {
          recoveryBanner.dismissButton.click()
          return true
        }
        const controls = getModalFocusables(titleScreen.root)
        const target =
          active instanceof HTMLElement && titleScreen.root.contains(active) && controls.includes(active)
            ? active
            : titleScreen.startButton
        target.click()
        return true
      }
      if (action.type === 'cancel') return true
      return false
    },
    'screen:battle': handleBattleAction,
  },
  fallbackHandler(action) {
    const modal = getOpenModal()
    if (!modal) return false
    return handleModalLayer(modal, action)
  },
})

sceneRouter.register('screen:map', (action, mode) => {
  if (mode === 'gamepad' && action.type === 'wave.launch') {
    openArchive('bestiary')
    return true
  }
  if (action.type === 'context.secondary') {
    openTalents()
    return true
  }
  const atlasEl = byId('atlas')
  if (action.type === 'chapter.turn') {
    if (turnAtlasChapter(atlasEl, action.delta)) {
      audio.playSfx({ type: 'ui.click' })
      input.sync()
    }
    return true
  }
  if (mode === 'gamepad' && action.type === 'speed.toggle') {
    if (turnAtlasChapter(atlasEl, -1)) {
      audio.playSfx({ type: 'ui.click' })
      input.sync()
    }
    return true
  }
  if (mode === 'gamepad' && action.type === 'skill.cycle') {
    if (turnAtlasChapter(atlasEl, action.delta > 0 ? 1 : -1)) {
      audio.playSfx({ type: 'ui.click' })
      input.sync()
    }
    return true
  }
  return handleModalLayer(atlasEl, action, closeMap)
})

const input = bindInput({
  root: main,
  canvas,
  getView: () => view,
  getGame: () => game,
  isAiming: () => menu.aim !== null,
  isRingOpen: () => !ring.hidden,
  getActiveSite: () => menu.active,
  getOpenModal,
  getScreenContext: () => (introSplash.isExiting() ? 'splash' : scenes.screen),
  isAudioUnlocked: () => audio.isUnlocked(),
  canTurnChapter: () => canTurnAtlasChapter(byId('atlas')),
  isSplashMuteFocused: () => document.activeElement === introSplash.muteButton,
  getRingElement: () => ring,
  onAction: (action, mode) => {
    sceneRouter.dispatch(action, mode)
  },
  onModeChange: (nextMode) => {
    if (nextMode === 'touch' || nextMode === 'keys' || nextMode === 'gamepad') highlight(-1)
    // A touch may land on the hovered summon button. Let its click resolve before moving the banner.
    if (waveScout.open && !waveScout.armed && (nextMode === 'keys' || nextMode === 'gamepad')) closeScout()
    if ((nextMode === 'keys' || nextMode === 'gamepad') && scenes.screen === 'title' && !getOpenModal()) {
      const active = document.activeElement
      if (!(active instanceof HTMLElement && getModalFocusables(main).includes(active))) {
        titleScreen.focusPrimary()
      }
    }
  },
  onPointerHover: (x, y, pointerType) => {
    if (!scenes.fighting || pwa.isTipOpen() || pointerType === 'touch') return
    const p = point(x, y)
    if (menu.aim) menu.cursor = view.world(p)
    else highlight(hitSite(p))
  },
  onPointerLeave: () => highlight(-1),
  shouldSuppressPointer: () => audioControl.isOpen() || pwa.isTipOpen(),
  isExcludedFromTapSuppression: (target) =>
    audioControl.root.contains(target as Node) || pwa.tipDialog.contains(target as Node),
})

audio.subscribeUnlock(() => {
  input.sync()
})

Object.defineProperty(window, '__emberState', {
  configurable: true,
  get: () => ({
    scene: scenes.screen,
    baseScreen: scenes.baseScreen,
    topLayer: scenes.top ?? null,
    battleTime: game.time,
    introTime: introCinematic.getTime(),
    splashVisible: introSplash.isVisible(),
    splashExiting: introSplash.isExiting(),
    audioUnlocked: audio.isUnlocked(),
    audioMuted: audio.getSettings().muted.master,
    audioContextState: audio.getContextState(),
    audioCurrentTime: audio.getCurrentTime(),
    musicPlaying: audio.isMusicPlaying(),
    musicTrack: audio.getActiveTrack(),
  }),
})

function watchDensity() {
  const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  query.addEventListener(
    'change',
    () => {
      resizeActiveScene()
      watchDensity()
    },
    { once: true },
  )
}

document.addEventListener('visibilitychange', syncClock)
const stageObserver = new ResizeObserver(resizeActiveScene)
stageObserver.observe(main)
stageObserver.observe(safeProbeTL)
stageObserver.observe(safeProbeBR)
watchDensity()
resize()
sceneGate.setScene(resolveInitialScene(hasSeenIntro()))
