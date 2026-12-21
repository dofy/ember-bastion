import { badge } from './hall.ts'
import type { Entry } from './catalog.ts'
type Bounds = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

export function mountToasts(main: HTMLElement, reduced: MediaQueryList) {
  const toast = document.getElementById('achievement-toast')!
  const queue: Entry[] = []
  let start = 0
  let next = 0
  let down = 0
  let layout = ''

  function dismiss() {
    if (toast.hidden) return
    queue.shift()
    toast.hidden = true
    next = performance.now() + 220
  }
  toast.onclick = dismiss
  toast.onpointerdown = (event) => {
    event.preventDefault()
    toast.setPointerCapture(event.pointerId)
    down = event.clientY
  }
  toast.onpointerup = (event) => {
    if (down - event.clientY >= 18) dismiss()
  }

  // Keep the whole card clear of controls and 44 px build targets, even after rotation.
  function position(targets: Bounds[]) {
    const field = main.getBoundingClientRect()
    const tl = document.getElementById('safe-probe-tl')
    const br = document.getElementById('safe-probe-br')
    const sTL = tl ? getComputedStyle(tl) : null
    const sBR = br ? getComputedStyle(br) : null
    const rootStyle = getComputedStyle(document.documentElement)
    const safeLeft = (sTL ? parseFloat(sTL.width) || 0 : 0) + (parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0)
    const safeTop = (sTL ? parseFloat(sTL.height) || 0 : 0) + (parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0)
    const safeRight = field.width - (sBR ? parseFloat(sBR.width) || 0 : 0) - (parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0)
    const safeBottom = field.height - (sBR ? parseFloat(sBR.height) || 0 : 0) - (parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0)
    const safeWidth = Math.max(1, safeRight - safeLeft)
    toast.style.width = ''
    const { offsetWidth: width, offsetHeight: h } = toast
    const top = safeTop + (h === 50 ? 8 : safeWidth < 541 ? 62 : 12)
    const hud = [...main.querySelectorAll<HTMLElement>(
      'header, :scope > button, #powers button, #scout, #input-hints, .panel button',
    )].filter((el) => el !== toast && el.checkVisibility({ visibilityProperty: true }))
      .map((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left - field.x, right: r.right - field.x, top: r.top - field.y, bottom: r.bottom - field.y }
      })
    const blocked = [...targets, ...hud].sort((a, b) => a.top - b.top)
    // Prefer the full-size, centered card. Small safe areas can lack even one
    // full-width gap. Try a compact seal before deferring to the next free spot.
    let best: { x: number; y: number; w: number; score: number } | undefined
    for (const w of [width, 208, 156, 122]) {
      if (w > width) continue // A fallback must not enlarge a sub-200 px card and bring its badge back.
      const middle = safeLeft + (safeWidth - w) / 2
      const starts = [middle, ...blocked.flatMap((r) => [r.right + 5, r.left - w - 5])]
      const centered = w === width ? [middle] : starts.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
      for (const x of centered) {
        if (x < safeLeft + 4 || x + w > safeRight - 4) continue
        let y = top
        for (const r of blocked) {
          if (r.left >= x + w + 4 || r.right <= x - 4) continue
          if (y + h + 4 <= r.top) break
          y = Math.max(y, r.bottom + 4)
        }
        if (y + h > safeBottom - 4) continue
        const score = y + Math.abs(x - middle) * 0.7 + (width - w) * 0.5
        if (!best || score < best.score) best = { x, y, w, score }
      }
    }
    if (!best) return false
    toast.style.width = best.w + 'px'
    toast.style.left = best.x + best.w / 2 + 'px'
    toast.style.top = best.y + 'px'
    toast.classList.toggle('compact', best.w < 200)
    return true
  }
  return {
    enqueue(entry: Entry) {
      if (!queue.some((item) => item.id === entry.id)) queue.push(entry)
    },
    hide() { toast.hidden = true },
    get pending() { return queue.length },
    render(suppressed: boolean, key: string, points: () => Bounds[]) {
      const entry = queue[0]
      if (!entry || suppressed) {
        if (!toast.hidden) toast.hidden = true
        return
      }
      const now = performance.now()
      if (now < next) return
      if (toast.hidden || layout !== key) {
        layout = key
        toast.innerHTML = badge(entry) + '<span>' +
          (entry.secret ? '隐藏成就解锁' : '成就解锁') + '<strong>' + entry.name + '</strong></span>'
        toast.dataset.secret = String(entry.secret)
        toast.classList.remove('leaving')
        toast.hidden = false
        if (!position(points())) {
          toast.hidden = true
          next = now + 250
          return
        }
        start = now
      }
      const age = now - start
      if (age >= (reduced.matches ? 3200 : 3680)) dismiss()
      else if (age >= 3460) toast.classList.add('leaving')
    },
  }
}
