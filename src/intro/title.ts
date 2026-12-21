import type { Save } from '../save/schema.ts'
import { renderTitleBackdrop } from './artwork.ts'
import { isShortLandscapeViewport, SHORT_LANDSCAPE_CASTLE_SHIFT_PX } from './splash.ts'

export const TITLE_COPYRIGHT = '© 2026 Ember Bastion'

export function formatTitleBuildFooter(version: string, buildSha?: string): string {
  const cleanVersion = version.trim().replace(/^v/i, '') || '0.0.0'
  const rawSha = (buildSha ?? '').trim()
  const cleanSha = /^[0-9a-f]{7,40}$/i.test(rawSha) ? rawSha.slice(0, 7).toLowerCase() : ''
  return cleanSha
    ? `v${cleanVersion} · ${cleanSha} · ${TITLE_COPYRIGHT}`
    : `v${cleanVersion} · ${TITLE_COPYRIGHT}`
}

export function resolveTitleBuildInfo(): { version: string; buildSha: string } {
  const version =
    typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim() ? __APP_VERSION__.trim() : '0.0.0'
  const buildSha = typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__.trim() : ''
  return { version, buildSha }
}

export type TitleProgressSummary = {
  hasProgress: boolean
  totalStars: number
  heroicCount: number
  ironCount: number
  ctaLabel: string
  badgeText: string
}

export function summarizeSaveProgress(save: Save): TitleProgressSummary {
  const totalStars = Object.values(save.campaignStars).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0)
  const heroicCount = save.challengeBadges.heroic.length
  const ironCount = save.challengeBadges.iron.length
  const xp = Math.max(save.heroXp, ...Object.values(save.heroXpById))
  const hasProgress = totalStars > 0 || heroicCount > 0 || ironCount > 0 || xp > 0

  const parts: string[] = []
  if (totalStars > 0) parts.push(`★ ${totalStars} / 36 星`)
  if (heroicCount > 0) parts.push(`银翼 ${heroicCount}`)
  if (ironCount > 0) parts.push(`钢铁 ${ironCount}`)
  if (parts.length === 0 && xp > 0) parts.push(`守望经验 ${xp}`)

  return {
    hasProgress,
    totalStars,
    heroicCount,
    ironCount,
    ctaLabel: hasProgress ? '继续征程' : '开始守卫',
    badgeText: parts.join(' · '),
  }
}

export type TitleScreenOptions = {
  container: HTMLElement
  reducedMotion?: () => boolean
  buildInfo?: { version: string; buildSha?: string }
  onStart: () => void
  onBriefing: () => void
  onReplayIntro: () => void
}

export type TitleScreenHandle = {
  root: HTMLDivElement
  startButton: HTMLButtonElement
  briefingButton: HTMLButtonElement
  replayButton: HTMLButtonElement
  footerElement: HTMLElement
  show(save: Save): void
  refresh(save: Save): void
  hide(): void
  resize(): void
  isVisible(): boolean
  focusPrimary(): void
  destroy(): void
}

export function buildCrestSvg(idPrefix: string, className: string): string {
  return (
    `<svg class="${className}" viewBox="0 0 120 128" aria-hidden="true">` +
    '<defs>' +
    `<linearGradient id="${idPrefix}-shield-gold" x1="0" y1="0" x2="0" y2="1">` +
    '<stop offset="0%" stop-color="#fff1a8"/>' +
    '<stop offset="52%" stop-color="#e5a93b"/>' +
    '<stop offset="100%" stop-color="#9a6314"/>' +
    '</linearGradient>' +
    `<linearGradient id="${idPrefix}-shield-red" x1="0" y1="0" x2="0" y2="1">` +
    '<stop offset="0%" stop-color="#cc4226"/>' +
    '<stop offset="100%" stop-color="#6d1c19"/>' +
    '</linearGradient>' +
    `<linearGradient id="${idPrefix}-flame-grad" x1="0" y1="0" x2="0" y2="1">` +
    '<stop offset="0%" stop-color="#fff8bf"/>' +
    '<stop offset="55%" stop-color="#ffbb38"/>' +
    '<stop offset="100%" stop-color="#e64d1c"/>' +
    '</linearGradient>' +
    '</defs>' +
    `<path d="M60 4C69 16 74 23 68 33C75 28 79 34 75 43C69 48 64 49 60 50C56 49 51 48 45 43C41 34 45 28 52 33C46 23 51 16 60 4Z" fill="url(#${idPrefix}-flame-grad)" stroke="#1e1714" stroke-width="3.2" stroke-linejoin="round"/>` +
    `<path d="M18 40L60 24L102 40L94 86L60 120L26 86Z" fill="url(#${idPrefix}-shield-gold)" stroke="#1e1714" stroke-width="4.5" stroke-linejoin="round"/>` +
    `<path d="M26 46L60 33L94 46L87 82L60 110L33 82Z" fill="url(#${idPrefix}-shield-red)" stroke="#1e1714" stroke-width="3" stroke-linejoin="round"/>` +
    '<path d="M60 48C69 57 65 65 61 70L68 64C72 78 64 88 60 93C56 88 48 78 52 64L59 70C55 65 51 57 60 48Z" fill="#ffe787" stroke="#5b2416" stroke-width="2.2" stroke-linejoin="round"/>' +
    '<path d="M60 63L65 74L60 85L55 74Z" fill="#fff8d6"/>' +
    '<circle cx="29" cy="48" r="2.6" fill="#ffe787" stroke="#1e1714" stroke-width="1.4"/>' +
    '<circle cx="91" cy="48" r="2.6" fill="#ffe787" stroke="#1e1714" stroke-width="1.4"/>' +
    '</svg>'
  )
}

export function mountTitleScreen(options: TitleScreenOptions): TitleScreenHandle {
  const root = document.createElement('section') as unknown as HTMLDivElement
  root.id = 'title-screen'
  root.setAttribute('aria-label', '余烬堡垒开始界面')
  root.hidden = true

  // Dynamic <canvas id="title-canvas"> is ONLY attached inside #title-screen while visible.
  const canvas = document.createElement('canvas')
  canvas.id = 'title-canvas'
  canvas.setAttribute('aria-hidden', 'true')

  const inner = document.createElement('div')
  inner.className = 'title-content'

  const brand = document.createElement('div')
  brand.className = 'title-brand'

  const crestWrap = document.createElement('div')
  crestWrap.className = 'title-crest'
  crestWrap.innerHTML = buildCrestSvg('eb-title', 'title-crest-svg')

  const heading = document.createElement('h1')
  heading.className = 'title-heading'
  heading.textContent = '余烬堡垒'

  const sub = document.createElement('div')
  sub.className = 'title-sub'
  sub.textContent = 'EMBER BASTION'

  const tagline = document.createElement('p')
  tagline.className = 'title-tagline'
  tagline.textContent = '初火未熄 · 守护奥瑞利亚最后的防线'

  const progressBadge = document.createElement('div')
  progressBadge.id = 'title-progress'
  progressBadge.className = 'title-progress panel'
  progressBadge.hidden = true

  brand.append(crestWrap, heading, sub, tagline, progressBadge)

  const actions = document.createElement('div')
  actions.className = 'title-actions'

  const startButton = document.createElement('button')
  startButton.id = 'title-start'
  startButton.type = 'button'
  startButton.className = 'title-cta-primary'
  startButton.textContent = '开始守卫'

  const secondaryRow = document.createElement('div')
  secondaryRow.className = 'title-secondary-row'

  const briefingButton = document.createElement('button')
  briefingButton.id = 'title-briefing'
  briefingButton.type = 'button'
  briefingButton.className = 'title-cta-secondary panel'
  briefingButton.textContent = '出战简报'

  const replayButton = document.createElement('button')
  replayButton.id = 'title-replay'
  replayButton.type = 'button'
  replayButton.className = 'title-cta-secondary panel'
  replayButton.textContent = '重看开场'

  secondaryRow.append(briefingButton, replayButton)
  actions.append(startButton, secondaryRow)

  const buildInfo = options.buildInfo ?? resolveTitleBuildInfo()
  const footerElement = document.createElement('footer')
  footerElement.id = 'title-footer'
  footerElement.className = 'title-footer'
  footerElement.setAttribute('aria-label', '版本与版权信息')
  footerElement.textContent = formatTitleBuildFooter(buildInfo.version, buildInfo.buildSha)

  inner.append(brand, actions)
  root.append(inner, footerElement)
  options.container.append(root)

  const ctx = canvas.getContext('2d', { alpha: false })
  let visible = false
  let frameId = 0
  let animTime = 0
  let lastNow: number | null = null
  let pixelW = 1
  let pixelH = 1
  let cssW = 1280
  let cssH = 720
  let currentDpr = 1

  const isReduced = () => options.reducedMotion?.() ?? false

  function paint() {
    if (!ctx || pixelW < 1 || pixelH < 1) return
    const shiftDeviceY = isShortLandscapeViewport(cssW, cssH)
      ? SHORT_LANDSCAPE_CASTLE_SHIFT_PX * currentDpr
      : 0
    renderTitleBackdrop(ctx, pixelW, pixelH, animTime, isReduced(), {
      castleOffsetDeviceY: shiftDeviceY,
    })
  }

  function stopLoop() {
    cancelAnimationFrame(frameId)
    frameId = 0
    lastNow = null
  }

  function detachCanvas() {
    if (canvas.parentElement === root) {
      canvas.remove()
    }
  }

  function resize() {
    if (!visible) return
    const rect = root.getBoundingClientRect()
    cssW = Math.max(1, rect.width || window.innerWidth || 1280)
    cssH = Math.max(1, rect.height || window.innerHeight || 720)
    currentDpr = Math.min(window.devicePixelRatio || 1, 2)
    const nextW = Math.max(1, Math.round(cssW * currentDpr))
    const nextH = Math.max(1, Math.round(cssH * currentDpr))
    if (nextW !== pixelW || nextH !== pixelH || canvas.width !== nextW || canvas.height !== nextH) {
      pixelW = canvas.width = nextW
      pixelH = canvas.height = nextH
    }
    paint()
  }

  function tick(now: number) {
    frameId = 0
    if (!visible || document.hidden) return
    if (lastNow === null) {
      lastNow = now
    } else {
      animTime += Math.max(0, Math.min(0.1, (now - lastNow) / 1000))
      lastNow = now
    }
    paint()
    if (visible && !document.hidden && !isReduced()) {
      frameId = requestAnimationFrame(tick)
    }
  }

  function syncLoop() {
    if (!visible || document.hidden) {
      stopLoop()
      return
    }
    paint()
    if (!isReduced() && !frameId) {
      lastNow = null
      frameId = requestAnimationFrame(tick)
    }
  }

  function refresh(save: Save) {
    const summary = summarizeSaveProgress(save)
    startButton.textContent = summary.ctaLabel
    startButton.setAttribute('aria-label', summary.ctaLabel)
    if (summary.badgeText) {
      progressBadge.textContent = summary.badgeText
      progressBadge.hidden = false
    } else {
      progressBadge.textContent = ''
      progressBadge.hidden = true
    }
  }

  const onVisibilityChange = () => {
    if (!visible) return
    syncLoop()
  }

  startButton.addEventListener('click', options.onStart)
  briefingButton.addEventListener('click', options.onBriefing)
  replayButton.addEventListener('click', options.onReplayIntro)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return {
    root,
    startButton,
    briefingButton,
    replayButton,
    footerElement,
    show(save) {
      refresh(save)
      visible = true
      root.hidden = false
      if (canvas.parentElement !== root) {
        root.prepend(canvas)
      }
      resize()
      syncLoop()
    },
    refresh,
    hide() {
      visible = false
      stopLoop()
      root.hidden = true
      detachCanvas()
    },
    resize,
    isVisible: () => visible,
    focusPrimary() {
      startButton.focus()
    },
    destroy() {
      visible = false
      stopLoop()
      startButton.removeEventListener('click', options.onStart)
      briefingButton.removeEventListener('click', options.onBriefing)
      replayButton.removeEventListener('click', options.onReplayIntro)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      detachCanvas()
      root.remove()
    },
  }
}
