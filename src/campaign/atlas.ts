import { drawChart } from '../art/chart.ts'
import { DRAG_THRESHOLD_PX } from '../input/pointer.ts'
import { point, type Point } from '../world.ts'
import {
  available, chapters, chapterOf, first, playableStages, secrets, type PlayableStageId, type SecretId,
} from './rules.ts'
import { computeAtlasPanClamp, computeAtlasPanRange, type AtlasRect } from './atlas-clamp.ts'
import type { CampaignStore } from '../save/campaign.ts'
import './atlas.css'

const byId = (id: string) => document.getElementById(id)!
const panel = byId('atlas')
const chart = byId('chart')
const symbols = `<svg viewBox="0 0 70 78" aria-hidden="true">
 <path d="M36 8V70" stroke-width="7"/><path d="M36 8V70" stroke="#b1854a" stroke-width="3"/>
 <path d="M12 10H59L56 46Q46 59 35 61Q21 56 14 46Z" fill="currentColor" stroke-width="4"/>
 <path d="M17 15H54L52 44Q42 54 35 55Q25 51 19 44Z" stroke="#f9ca63" fill="none"/>
 <path d="M6 9H64" stroke-width="7"/><path d="M6 9H64" stroke="#f8cf72" stroke-width="3"/>
 <circle cx="35" cy="6" r="4" fill="#ffed95"/>
 <g class="chief" fill="#ffe27b" stroke-width="1.5">
 <path d="M25 28L22 17L30 22L35 15L40 22L48 17L45 28Z"/>
 <path d="M30 48V43Q17 39 26 30Q35 25 44 30Q53 39 40 43V48Z"/>
 <path d="M27 34L33 36L31 40L27 39ZM43 34L37 36L39 40L43 39Z" fill="#361e0c"/></g>
 <path class="flame" d="M38 18Q38 26 28 33L27 27Q15 44 35 48Q53 44 38 18Z" fill="#ffefae"/>
</svg>`
function expeditionSymbol(id: SecretId, cleared: boolean) {
  const base = id === 'secret-01'
    ? '<path d="M2 61L19 38L29 46L45 32L68 61L42 66Z" fill="#7d6c81"/><path d="M34 45L45 32L57 47L45 43Z" fill="#fff8e1"/>'
    : '<path d="M6 56Q34 45 64 56L46 69L36 76L22 70Z" fill="#8870a8"/><ellipse cx="35" cy="56" rx="29" ry="7" fill="#91c4a6"/>'
  const emblem = cleared
    ? '<path d="M24 27L32 35L46 19" fill="none" stroke="#ffed9a" stroke-width="6"/>'
    : '<path d="M35 14L41 24L49 27L40 32L35 42L30 32L21 27L30 24Z" fill="#ffe787"/>'
  return `<svg viewBox="0 0 70 78" aria-hidden="true" stroke="#311b37" stroke-width="2.5" stroke-linejoin="round">
    ${base}<ellipse cx="35" cy="54" rx="31" ry="10" fill="none" stroke="#ffe787"/>
    <path d="M35 6V59" stroke-width="6"/><path d="M34 6V58" stroke="#efbb4b"/>
    <path d="M10 8H60L55 42L35 54L15 42Z" fill="#622d85" stroke-width="4"/>
    <path d="M12 10H58L53 40L35 51L17 40Z" fill="none" stroke="#ffd679"/>
    <path d="M5 7H65" stroke-width="7"/><path d="M5 7H65" stroke="#ffdf7d"/>
    ${emblem}</svg>`
}

export function mountAtlas(store: CampaignStore, select: (id: PlayableStageId) => void) {
  let pan = point(0, 0)
  let zoom = 1
  let pinch: { distance: number; zoom: number } | undefined
  let limits = point(0, 0)
  let pannable = false
  let drag: { id: number; start: Point; origin: Point } | undefined
  let moved = false
  const prevTurn = byId('chapter-prev') as HTMLButtonElement
  const nextTurn = byId('chapter-next') as HTMLButtonElement
  const chapterTitle = byId('chapter-title')
  const tally = byId('tally')
  const talentsOpen = byId('talents-open')
  const root = panel.closest('main')
  let watchedHints: HTMLElement | null = null
  const hintsResize = new ResizeObserver(syncHintsClearance)
  const hintsMutation = new MutationObserver(syncHintsClearance)
  let page = 0
  function setTurnButton(btn: HTMLButtonElement, delta: -1 | 1, title: string | null) {
    btn.hidden = !title
    if (!title) {
      btn.replaceChildren()
      btn.removeAttribute('aria-label')
      return
    }
    btn.setAttribute('aria-label', (delta < 0 ? '上一章：' : '下一章：') + title)
    const glyph = document.createElement('span')
    glyph.className = 'turn-glyph'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = delta < 0 ? '‹' : '›'
    const label = document.createElement('span')
    label.className = 'turn-label'
    label.textContent = title
    if (delta < 0) btn.replaceChildren(glyph, label)
    else btn.replaceChildren(label, glyph)
  }
  function clearDrag(markMoved = false) {
    if (drag && markMoved) moved = true
    drag = undefined
    delete chart.dataset.dragging
  }
  function measureLimits() {
    // Compare in CSS pixels before rounding. The inset is symmetric on each axis.
    const map = chart.getBoundingClientRect()
    const frame = panel.getBoundingClientRect()
    const reach = (overflow: number) => (overflow > 1 ? overflow / 2 : 0)
    return point(reach(map.width - frame.width), reach(map.height - frame.height))
  }
  const pending = new Set<SecretId>()
  const flags: HTMLButtonElement[] = []
  function makeFlag(stage: PlayableStageId) {
    const button = document.createElement('button')
    button.dataset.stage = stage
    button.onclick = (event) => {
      // Keyboard and controller activation has no pointer gesture.
      if (event.detail && moved) return
      store.refresh()
      if (available({ ...first, stage }, store.data)) select(stage)
      else show(chapters[page]!.stages[0]!)
    }
    chart.append(button)
    flags.push(button)
    return button
  }
  let painted = ''
  let lastInsetsKey = ''
  let holdClearance = false
  let releaseTimer = 0
  const releaseClearance = () => {
    if (releaseTimer) {
      clearTimeout(releaseTimer)
      releaseTimer = 0
    }
    if (!holdClearance) return
    holdClearance = false
    syncHintsClearance()
  }
  root?.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as Element | null)?.closest?.('#atlas .atlas-footer-btn, #talents-open, #achievements-open, #map-back')) {
        if (releaseTimer) {
          clearTimeout(releaseTimer)
          releaseTimer = 0
        }
        holdClearance = true
      } else {
        releaseClearance()
      }
    },
    true,
  )
  const scheduleRelease = (e: PointerEvent) => {
    if (!holdClearance) return
    if (releaseTimer) clearTimeout(releaseTimer)
    if (e.type === 'pointercancel') {
      releaseTimer = 0
      requestAnimationFrame(releaseClearance)
      return
    }
    // Keep #talents-open in place past pointerup until synthetic click completes.
    releaseTimer = window.setTimeout(releaseClearance, 150)
  }
  window.addEventListener('pointerup', scheduleRelease, true)
  window.addEventListener('pointercancel', scheduleRelease, true)
  window.addEventListener('click', () => setTimeout(releaseClearance, 0), true)
  function ensureHintsWatch() {
    const hints = document.getElementById('input-hints')
    if (!hints || hints === watchedHints) return hints
    watchedHints = hints
    hintsResize.observe(hints)
    hintsMutation.observe(hints, {
      attributes: true,
      attributeFilter: ['hidden', 'data-context', 'data-audio-locked'],
      childList: true,
    })
    return hints
  }
  function syncHintsClearance() {
    const hints = ensureHintsWatch()
    if (panel.hidden || !panel.clientWidth) return
    const input = root?.getAttribute('data-input')
    const active = (input === 'keys' || input === 'gamepad') && !!hints && !hints.hidden
    const hintsRect = active ? hints.getBoundingClientRect() : null
    const prev = panel.style.getPropertyValue('--atlas-footer-clear')
    if (!hintsRect || hintsRect.height <= 0 || hintsRect.width <= 0) {
      if (!holdClearance && prev) {
        panel.style.removeProperty('--atlas-footer-clear')
        reclamp(false)
      }
      return
    }
    const frame = panel.getBoundingClientRect()
    const safeBottom = readInsets().bottom
    // Leave 6px focus outline plus at least 6px clear gap above the actual hint bar.
    const needed = Math.ceil(frame.bottom - safeBottom - hintsRect.top + 13)
    const next = needed > 0 ? needed + 'px' : ''
    if (next === prev) return
    if (next) panel.style.setProperty('--atlas-footer-clear', next)
    else panel.style.removeProperty('--atlas-footer-clear')
    reclamp(false)
  }
  function readInsets() {
    const tl = document.getElementById('safe-probe-tl')
    const br = document.getElementById('safe-probe-br')
    const sTL = tl ? getComputedStyle(tl) : null
    const sBR = br ? getComputedStyle(br) : null
    const rootStyle = getComputedStyle(document.documentElement)
    const vvTop = parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0
    const vvRight = parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0
    const vvBottom = parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0
    const vvLeft = parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0
    return {
      left: (sTL ? parseFloat(sTL.width) || 0 : 0) + vvLeft,
      top: (sTL ? parseFloat(sTL.height) || 0 : 0) + vvTop,
      right: (sBR ? parseFloat(sBR.width) || 0 : 0) + vvRight,
      bottom: (sBR ? parseFloat(sBR.height) || 0 : 0) + vvBottom,
    }
  }
  function formatInsetsKey(insets: ReturnType<typeof readInsets>): string {
    return `${insets.top}/${insets.right}/${insets.bottom}/${insets.left}`
  }
  function flagBounds(flag: HTMLButtonElement) {
    const b = flag.getBoundingClientRect()
    let left = b.left
    let top = b.top
    let right = b.right
    let bottom = b.bottom
    for (const child of flag.children) {
      const cb = child.getBoundingClientRect()
      if (cb.width <= 0 || cb.height <= 0) continue
      if (cb.left < left) left = cb.left
      if (cb.top < top) top = cb.top
      if (cb.right > right) right = cb.right
      if (cb.bottom > bottom) bottom = cb.bottom
    }
    return {
      left: left - pan.x,
      top: top - pan.y,
      right: right - pan.x,
      bottom: bottom - pan.y,
    }
  }
  function visibleBox(el: HTMLElement): AtlasRect | null {
    if (el.hidden) return null
    const b = el.getBoundingClientRect()
    return b.width > 0 && b.height > 0
      ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
      : null
  }
  function panContext() {
    const rect = panel.getBoundingClientRect()
    const insets = readInsets()
    const safeRect: AtlasRect = {
      left: rect.left + insets.left,
      top: rect.top + insets.top,
      right: rect.right - insets.right,
      bottom: rect.bottom - insets.bottom,
    }
    const avoidBoxes: AtlasRect[] = []
    for (const el of [chapterTitle, prevTurn, nextTurn, tally]) {
      const box = visibleBox(el)
      if (box) avoidBoxes.push(box)
    }
    for (const el of panel.querySelectorAll<HTMLElement>('.atlas-footer-btn')) {
      const box = visibleBox(el)
      if (!box) continue
      avoidBoxes.push({
        left: box.left - 8,
        top: box.top - 8,
        right: box.right + 8,
        bottom: box.bottom + 8,
      })
    }
    return { safeRect, markers: flags.map(flagBounds), avoidBoxes }
  }
  function clampPan(next: Point): Point {
    const { safeRect, markers, avoidBoxes } = panContext()
    return computeAtlasPanClamp(next, limits, safeRect, markers, avoidBoxes)
  }
  function transform() {
    const shift = pan.x || pan.y ? `translate(${pan.x}px,${pan.y}px)` : ''
    chart.style.transform = zoom === 1 ? shift : `${shift} scale(${zoom})`
  }
  function fitZoom(requested: number) {
    const { safeRect, markers, avoidBoxes } = panContext()
    const frame = panel.getBoundingClientRect()
    const cx = frame.left + frame.width / 2
    const cy = frame.top + frame.height / 2
    let top = safeRect.top, bottom = safeRect.bottom
    for (const box of avoidBoxes) {
      if (box.bottom <= cy) top = Math.max(top, box.bottom + 5)
      if (box.top >= cy) bottom = Math.min(bottom, box.top - 5)
    }
    let next = Math.min(requested, 2)
    for (const m of markers) {
      if (m.left < cx) next = Math.min(next, zoom * (cx - safeRect.left) / (cx - m.left))
      if (m.right > cx) next = Math.min(next, zoom * (safeRect.right - cx) / (m.right - cx))
      if (m.top < cy) next = Math.min(next, zoom * (cy - top) / (cy - m.top))
      if (m.bottom > cy) next = Math.min(next, zoom * (bottom - cy) / (m.bottom - cy))
    }
    zoom = Math.max(1, next)
    transform()
  }
  function applyReclamp() {
    if (panel.hidden || !panel.clientWidth) return
    if (zoom > 1) fitZoom(zoom)
    limits = measureLimits()
    const { safeRect, markers, avoidBoxes } = panContext()
    const range = computeAtlasPanRange(limits, safeRect, markers, avoidBoxes)
    pannable = range.pannable
    chart.dataset.pannable = String(pannable)
    if (!pannable && drag) clearDrag(true)
    const next = computeAtlasPanClamp(pan, limits, safeRect, markers, avoidBoxes)
    if (next.x !== pan.x || next.y !== pan.y) {
      if (drag) clearDrag(true)
      pan = next
      transform()
    }
  }
  function reclamp(sync = true) {
    if (panel.hidden || !panel.clientWidth) return
    const insetsKey = formatInsetsKey(readInsets())
    if (insetsKey !== lastInsetsKey) {
      layout()
      return
    }
    if (sync) syncHintsClearance()
    applyReclamp()
  }
  function layout() {
    if (panel.hidden || !panel.clientWidth) return
    const { clientWidth: w, clientHeight: h } = chart
    if (zoom !== 1) {
      zoom = 1
      transform()
    }
    limits = measureLimits()
    const insets = readInsets()
    lastInsetsKey = formatInsetsKey(insets)
    const visibleHeight = Math.max(1, panel.clientHeight - insets.top - insets.bottom)
    syncHintsClearance()
    const panelRect = panel.getBoundingClientRect()
    const footerTop = [...panel.querySelectorAll<HTMLElement>('.atlas-footer-btn')].reduce((min, el) => {
      const box = visibleBox(el)
      return box ? Math.min(min, box.top) : min
    }, Infinity)
    const bottomReserve = Number.isFinite(footerTop)
      ? Math.max(173 + insets.bottom, Math.ceil(panelRect.bottom - footerTop) + 86)
      : 173 + insets.bottom
    const headerBottom = Math.max(
      visibleBox(chapterTitle)?.bottom ?? panelRect.top + insets.top,
      visibleBox(tally)?.bottom ?? panelRect.top + insets.top,
    )
    const topReserve = Math.ceil(headerBottom - panelRect.top) + 68
    const high = Math.max(0.28, Math.min(0.38, topReserve / h))
    const low = Math.max(Math.min(0.74, high + 0.24), Math.min(0.74, (panel.clientHeight - bottomReserve) / h))
    const leftY = Math.min(0.58, Math.max(0.34, (panel.clientHeight - insets.bottom - 182) / h))
    const rightY = visibleHeight <= 330 ? 0.39 : visibleHeight <= 420 ? 0.44 : 0.59
    let pins =
      panel.clientHeight > panel.clientWidth
        ? [point(0.32, low), point(0.69, (low + high) / 2), point(0.32, high)]
        : [point(0.2, leftY), point(0.5, visibleHeight <= 360 ? 0.4 : 0.42), point(0.8, rightY)]
    const portrait = panel.clientHeight > panel.clientWidth
    const shortPortrait = portrait && visibleHeight < 490
    const mini = shortPortrait && visibleHeight < 425
    chart.classList.toggle('compact-pins', flags.length > 3 && (shortPortrait || panel.clientHeight <= 330))
    chart.classList.toggle('mini-pins', flags.length > 3 && mini)
    if (flags.length > 3) {
      const width = panel.clientWidth - insets.left - insets.right
      const compact = visibleHeight <= 330
      const top = headerBottom - panelRect.top + (mini ? 32 : shortPortrait ? 39 : compact ? 43 : 65)
      const bottom = panel.clientHeight - insets.bottom - (mini ? 180 : shortPortrait ? 161 : compact ? 166 : 197)
      const anchor = (x: number, y: number) => point(
        (limits.x + insets.left + x * width) / w,
        (limits.y + top + (bottom - top) * y) / h,
      )
      if (shortPortrait) {
        pins = [anchor(0.71, 1), anchor(0.29, 0), anchor(0.71, 0), anchor(0.29, 1)]
      } else if (portrait) {
        pins = [anchor(0.71, 0.98), anchor(0.29, 0.16), anchor(0.71, 0.02), anchor(0.29, 0.92)]
      } else {
        pins = [anchor(0.38, 0.32), anchor(0.61, 0.12), anchor(0.85, 0.73), anchor(0.14, 0.93)]
      }
    }
    const key = [w, h, devicePixelRatio, page, ...pins.flatMap(({ x, y }) => [x, y])].join('/')
    if (painted !== key) {
      clearDrag(true)
      pan = point(0, 0)
      chart.style.transform = ''
      chart.style.backgroundImage = 'url(' + drawChart(w, h, pins.slice(0, 3), page) + ')'
      painted = key
    }
    flags.forEach((flag, i) => {
      const p = pins[i]!
      flag.style.left = p.x * 100 + '%'
      flag.style.top = p.y * 100 + '%'
    })
    applyReclamp()
  }
  const resize = new ResizeObserver(layout)
  resize.observe(panel)
  resize.observe(chart)
  if (root) {
    new MutationObserver(syncHintsClearance).observe(root, {
      attributes: true,
      attributeFilter: ['data-input'],
      childList: true,
    })
  }
  // Use the translation at pointerdown, independent of the chart's negative CSS inset.
  chart.onpointerdown = (e) => {
    moved = !e.isPrimary
    drag = e.isPrimary ? { id: e.pointerId, start: point(e.clientX, e.clientY), origin: pan } : undefined
    if (drag && pannable) chart.dataset.dragging = 'true'
    else delete chart.dataset.dragging
  }
  function separation(touches: TouchList) {
    const a = touches[0]!, b = touches[1]!
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }
  chart.ontouchstart = (event) => {
    if (event.touches.length !== 2) return
    pinch = { distance: Math.max(1, separation(event.touches)), zoom }
    clearDrag()
    moved = true
  }
  chart.ontouchend = chart.ontouchcancel = () => { pinch = undefined }
  chart.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.start.x
    const dy = e.clientY - drag.start.y
    if (!moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return
    // A drag must never activate a flag, even when the entire chart fits.
    moved = true
    if (!pannable) return
    chart.dataset.dragging = 'true'
    pan = clampPan(point(drag.origin.x + dx, drag.origin.y + dy))
    transform()
  }
  // The chart owns a pan. Consume its native scrolling gesture so the next
  // tap does not get consumed as a fling stop. Leave taps to native click.
  chart.addEventListener(
    'touchmove',
    (event) => {
      if (pinch && event.touches.length === 2) {
        fitZoom(pinch.zoom * separation(event.touches) / pinch.distance)
        applyReclamp()
      }
      if (moved && event.cancelable) event.preventDefault()
    },
    { passive: false },
  )
  function endDrag(e: PointerEvent) {
    if (e.pointerId !== drag?.id) return
    clearDrag(e.type === 'pointercancel')
  }
  chart.onpointerup = chart.onpointercancel = chart.onpointerleave = chart.onlostpointercapture = endDrag
  function extraOn(index: number) {
    return secrets.find((stage) => chapterOf(stage) === index && available({ ...first, stage }, store.data))
  }
  function accessible(index: number) {
    const chapter = chapters[index]
    return chapter && (available({ ...first, stage: chapter.stages[0]! }, store.data) || extraOn(index))
  }
  function show(current: PlayableStageId) {
    store.refresh()
    page = chapterOf(current)
    const { title, stages: chapter } = chapters[page]!
    const prevChapter = chapters[page - 1]
    const nextChapter = chapters[page + 1]
    chapterTitle.textContent = title
    setTurnButton(
      prevTurn,
      -1,
      prevChapter && accessible(page - 1)
        ? prevChapter.title
        : null,
    )
    setTurnButton(
      nextTurn,
      1,
      nextChapter && accessible(page + 1)
        ? nextChapter.title
        : null,
    )
    panel.classList.toggle('winter', page === 1)
    panel.classList.toggle('gloomwood', page === 2)
    panel.dataset.chapter = String(page)
    const data = store.data
    let total = 0
    chart.replaceChildren()
    flags.length = 0
    chapter.forEach((stage, i) => {
      const stars = data.campaignStars[stage] ?? 0
      total += stars
      const flag = makeFlag(stage)
      const title = playableStages[stage]!.name
      flag.disabled = !available({ ...first, stage }, data)
      flag.className = stars ? 'cleared' : ''
      flag.classList.toggle('stronghold', i === chapter.length - 1)
      flag.innerHTML = flag.disabled ? '<i></i>' : symbols
      const caption = document.createElement('strong')
      caption.textContent = title
      flag.append(caption)
      let label = title + (flag.disabled ? '，未解锁' : '，' + stars + ' 星')
      if (stars) {
        const progress = document.createElement('span')
        progress.textContent = '★'.repeat(stars)
        flag.append(progress)
        for (const mode of ['heroic', 'iron'] as const)
          if (data.challengeBadges[mode].includes(stage)) {
            const badge = document
              .querySelector('[data-mode="' + mode + '"] svg')!
              .cloneNode(true) as SVGElement
            badge.classList.add(mode)
            flag.append(badge)
            label += mode === 'heroic' ? '，银翼徽章' : '，钢铁徽章'
          }
      }
      flag.setAttribute('aria-label', label)
    })
    const extra = extraOn(page)
    if (extra) {
      const flag = makeFlag(extra)
      const cleared = data.secretStages.cleared.includes(extra)
      flag.className = 'expedition'
      flag.classList.toggle('cleared', cleared)
      if (pending.delete(extra)) flag.classList.add('revealed')
      flag.innerHTML = expeditionSymbol(extra, cleared)
      const caption = document.createElement('strong')
      caption.textContent = playableStages[extra].name
      flag.append(caption)
      flag.setAttribute('aria-label', caption.textContent + (cleared ? '，已通关' : '，可出战'))
    }
    tally.textContent = '★ ' + total + ' / ' + chapter.length * 3
    panel.hidden = false
    layout()
    const focus = flags.find((b) => b.dataset.stage === current && !b.disabled) ?? flags.find((b) => !b.disabled)
    focus?.focus({ preventScroll: true })
  }
  function turnBy(delta: -1 | 1) {
    if (panel.hidden) return
    store.refresh()
    const target = chapters[page + delta]
    if (!target || !accessible(page + delta)) return
    show(delta > 0 ? target.stages[0]! : target.stages.at(-1)!)
  }
  prevTurn.onclick = () => {
    if (!prevTurn.hidden) turnBy(-1)
  }
  nextTurn.onclick = () => {
    if (!nextTurn.hidden) turnBy(1)
  }
  return {
    show,
    reveal(stage: SecretId) {
      pending.add(stage)
    },
    resume(focusTarget: HTMLElement = talentsOpen) {
      show(chapters[page]!.stages[0]!)
      focusTarget.focus({ preventScroll: true })
    },
    hide() {
      if (releaseTimer) {
        clearTimeout(releaseTimer)
        releaseTimer = 0
      }
      holdClearance = false
      pinch = undefined
      clearDrag()
      panel.hidden = true
    },
    reclamp,
  }
}
