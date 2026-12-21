import { drawChart } from '../art/chart.ts'
import { DRAG_THRESHOLD_PX } from '../input/pointer.ts'
import { point, type Point } from '../world.ts'
import { available, chapters, chapterOf, first, stages, type StageId } from './rules.ts'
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
export function mountAtlas(store: CampaignStore, select: (id: StageId) => void) {
  let pan = point(0, 0)
  let limits = point(0, 0)
  let drag: { id: number; start: Point; origin: Point } | undefined
  let moved = false
  const turn = byId('chapter-turn')
  let page = 0
  const flags = chapters[0]!.stages.map((_, index) => {
    const button = document.createElement('button')
    button.onclick = (event) => {
      // Keyboard and controller activation has no pointer gesture.
      if (event.detail && moved) return
      const stage = chapters[page]!.stages[index]!
      if (available({ ...first, stage }, store.data)) select(stage)
    }
    chart.append(button)
    return button
  })
  let painted = ''
  function layout() {
    if (panel.hidden || !panel.clientWidth) return
    const { clientWidth: w, clientHeight: h } = chart
    // Compare in CSS pixels before rounding. The inset is symmetric on each axis.
    const map = chart.getBoundingClientRect()
    const frame = panel.getBoundingClientRect()
    const reach = (overflow: number) => (overflow > 1 ? overflow / 2 : 0)
    limits = point(reach(map.width - frame.width), reach(map.height - frame.height))
    chart.dataset.pannable = String(limits.x > 0 || limits.y > 0)
    // Leave room for the stars, chapter control and input hints at full pan.
    const low = turn.hidden ? 0.74 : Math.max(0.6, Math.min(0.74, (panel.clientHeight - 173) / h))
    const pins =
      panel.clientHeight > panel.clientWidth
        ? [point(0.32, low), point(0.69, (low + 0.28) / 2), point(0.32, 0.28)]
        : [point(0.2, 0.58), point(0.5, 0.42), point(0.8, h < 320 ? 0.5 : 0.59)]
    const key = [w, h, devicePixelRatio, page, low, limits.x, limits.y].join('/')
    if (painted !== key) {
      if (drag) moved = true
      drag = undefined
      pan = point(0, 0)
      chart.style.transform = ''
      chart.style.backgroundImage = 'url(' + drawChart(w, h, pins, page === 1) + ')'
      painted = key
    }
    flags.forEach((flag, i) => {
      const p = pins[i]!
      flag.style.left = p.x * 100 + '%'
      flag.style.top = p.y * 100 + '%'
    })
  }
  const resize = new ResizeObserver(layout)
  resize.observe(panel)
  resize.observe(chart)
  // Use the translation at pointerdown, independent of the chart's negative CSS inset.
  chart.onpointerdown = (e) => {
    moved = !e.isPrimary
    drag = e.isPrimary ? { id: e.pointerId, start: point(e.clientX, e.clientY), origin: pan } : undefined
  }
  chart.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.start.x
    const dy = e.clientY - drag.start.y
    if (!moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return
    // A drag must never activate a flag, even when the entire chart fits.
    moved = true
    if (!limits.x && !limits.y) return
    const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))
    pan = point(clamp(drag.origin.x + dx, limits.x), clamp(drag.origin.y + dy, limits.y))
    chart.style.transform = 'translate(' + pan.x + 'px,' + pan.y + 'px)'
  }
  // The chart owns a pan. Consume its native scrolling gesture so the next
  // tap does not get consumed as a fling stop. Leave taps to native click.
  chart.addEventListener(
    'touchmove',
    (event) => {
      if (moved && event.cancelable) event.preventDefault()
    },
    { passive: false },
  )
  function endDrag(e: PointerEvent) {
    if (e.pointerId !== drag?.id) return
    if (e.type === 'pointercancel') moved = true
    drag = undefined
  }
  chart.onpointerup = chart.onpointercancel = chart.onpointerleave = endDrag
  function show(current: StageId) {
    page = chapterOf(current)
    const { title, stages: chapter } = chapters[page]!
    const adjacent = chapters[page === 0 ? 1 : 0]!
    byId('chapter-title').textContent = title
    turn.hidden = !available({ ...first, stage: adjacent.stages[0]! }, store.data)
    turn.textContent = page === 0 ? adjacent.title + ' ›' : '‹ ' + adjacent.title
    panel.classList.toggle('winter', page === 1)
    const data = store.data
    let total = 0
    chapter.forEach((stage, i) => {
      const stars = data.campaignStars[stage] ?? 0
      total += stars
      const flag = flags[i]!
      flag.dataset.stage = stage
      const title = stages[stage]!.name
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
    byId('tally').textContent = '★ ' + total + ' / ' + chapter.length * 3
    panel.hidden = false
    layout()
    flags.find((b) => b.dataset.stage === current)?.focus({ preventScroll: true })
  }
  turn.onclick = () => {
    if (panel.hidden || turn.hidden) return
    show(page === 0 ? 'stage-04' : 'stage-03')
  }
  return {
    show,
    hide() {
      drag = undefined
      panel.hidden = true
    },
  }
}
