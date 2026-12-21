// Install in the page before the first gesture. A CDP touchEnd acknowledgement
// and the browser's trusted click are separate signals. Never issue a second tap.
export function watchMapTaps() {
  const chart = document.getElementById('chart')
  const listeners = new AbortController()
  const gestures = []
  const label = (el) => el?.dataset.stage || el?.id || el?.tagName
  let current
  function record(event) {
    const { type, target } = event
    if (type === 'pointerdown') {
      current = undefined
      if (!chart.contains(target)) return
      const flag = target.closest('[data-stage]')
      const { promise, resolve } = Promise.withResolvers()
      current = { id: event.pointerId, flag, target, promise, resolve, trace: [] }
      gestures.push(current)
    }
    const gesture = type === 'touchend' ? current : gestures.find((g) => g.id === event.pointerId)
    if (!gesture) return
    const { clientX: x, clientY: y } = event.changedTouches?.[0] ?? event
    const hit = document.elementFromPoint(x, y)
    const { flag } = gesture
    const rect = flag?.getBoundingClientRect()
    const row = {
      type,
      time: performance.now(),
      x,
      y,
      focus: label(document.activeElement),
      target: label(target),
      sameNode: target === gesture.target,
      connected: gesture.target.isConnected && flag?.isConnected,
      stage: target.closest('[data-stage]')?.dataset.stage,
      sameFlag: !!flag && flag.contains(target) && flag.contains(hit),
      position: rect && [rect.x, rect.y],
      trusted: event.isTrusted,
    }
    gesture.trace.push(row)
    if (type === 'click') gesture.resolve()
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchend', 'click']) {
    document.addEventListener(type, record, { capture: true, passive: true, signal: listeners.signal })
  }
  return {
    async result() {
      const tap = current
      if (!tap) throw new Error('No map pointerdown for this gesture')
      const immediate = document.getElementById('brief-back').checkVisibility()
      let deadline
      try {
        await Promise.race([
          tap.promise,
          new Promise((resolve) => {
            deadline = setTimeout(resolve, 1500)
          }),
        ])
        return { immediate, id: tap.id, trace: tap.trace }
      } finally {
        clearTimeout(deadline)
      }
    },
    finish() {
      listeners.abort()
      return gestures.flatMap((g) => g.trace)
    },
  }
}
