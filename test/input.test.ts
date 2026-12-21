import { deepEqual, equal, notEqual, ok } from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import {
  AUDIO_UNLOCK_HINT,
  bindInput,
  canTurnAtlasChapter,
  createGamepadDriver,
  createSceneActionRouter,
  DRAG_THRESHOLD_PX,
  findRingNeighbor,
  findSpatialNeighbor,
  formatHintsText,
  GAMEPAD_BUTTON,
  getHintsFor,
  getModalFocusables,
  normalizeStickAxis,
  REPEAT_INITIAL_MS,
  REPEAT_INTERVAL_MS,
  resolveTopmostModal,
  stepModalFocus,
  STICK_DEADZONE,
  turnAtlasChapter,
  type GamepadButtonLike,
  type GamepadLike,
  type InputAction,
  type InputMode,
  type InputSceneKey,
} from '../src/input/index.ts'
import { point, sites, viewport } from '../src/world.ts'

class FakeTarget {
  private listeners = new Map<string, Set<{ fn: (e: unknown) => void; capture: boolean }>>()

  addEventListener(
    type: string,
    fn: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) {
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
    const handler = typeof fn === 'function' ? fn : (e: Event) => fn.handleEvent(e)
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add({ fn: handler as (e: unknown) => void, capture })
  }

  removeEventListener(
    type: string,
    fn: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) {
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
    const set = this.listeners.get(type)
    if (!set) return
    for (const entry of set) {
      if (entry.fn === (fn as unknown) && entry.capture === capture) {
        set.delete(entry)
      }
    }
  }

  listenerCount(type?: string): number {
    if (type) return this.listeners.get(type)?.size ?? 0
    let sum = 0
    for (const set of this.listeners.values()) sum += set.size
    return sum
  }

  dispatch(type: string, event: unknown = {}, phase: 'capture' | 'bubble' | 'both' = 'both') {
    const set = this.listeners.get(type)
    if (!set) return
    const entries = Array.from(set)
    if (phase === 'capture' || phase === 'both') {
      for (const entry of entries) if (entry.capture) entry.fn(event)
    }
    if (phase === 'bubble' || phase === 'both') {
      for (const entry of entries) if (!entry.capture) entry.fn(event)
    }
  }
}

class FakeElement extends FakeTarget {
  tagName: string
  id = ''
  className = ''
  type = ''
  value = ''
  min = '0'
  max = '100'
  step = '1'
  textContent = ''
  hidden = false
  disabled = false
  focused = false
  blurred = false
  dataset: Record<string, string> = {}
  style: Record<string, string> & { setProperty: (k: string, v: string) => void }
  attrs = new Map<string, string>()
  children: FakeElement[] = []
  parent: FakeElement | null = null
  rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }
  dispatchedEvents: string[] = []

  constructor(tag: string) {
    super()
    this.tagName = tag.toUpperCase()
    const bag: Record<string, string> = {}
    this.style = Object.assign(bag, {
      setProperty(k: string, v: string) {
        bag[k] = v
      },
    })
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value)
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
      this.dataset[key] = value
    }
  }

  getAttribute(name: string) {
    return this.attrs.get(name) ?? null
  }

  removeAttribute(name: string) {
    this.attrs.delete(name)
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
      delete this.dataset[key]
    }
  }

  append(...nodes: FakeElement[]) {
    for (const n of nodes) {
      n.parent = this
      this.children.push(n)
    }
  }

  replaceChildren(...nodes: FakeElement[]) {
    this.children = []
    this.append(...nodes)
  }

  remove() {
    if (!this.parent) return
    this.parent.children = this.parent.children.filter((c) => c !== this)
    this.parent = null
  }

  contains(target: unknown): boolean {
    if (target === this) return true
    return this.children.some((c) => c.contains(target))
  }

  focus() {
    this.focused = true
  }

  blur() {
    this.blurred = true
  }

  getBoundingClientRect() {
    return this.rect
  }

  dispatchEvent(ev: Event) {
    this.dispatchedEvents.push(ev.type)
    this.dispatch(ev.type, ev)
    return true
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = []
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (matchesSimpleSelector(child, selector)) out.push(child)
        walk(child)
      }
    }
    walk(this)
    return out
  }
}

function matchesSimpleSelector(el: FakeElement, selector: string): boolean {
  return selector.split(',').some((raw) => {
    const s = raw.trim()
    if (s === '[data-input-focus]') return el.attrs.has('data-input-focus')
    if (s === 'button[data-action]') return el.tagName === 'BUTTON' && el.dataset.action !== undefined
    if (s === 'button') return el.tagName === 'BUTTON'
    if (s.startsWith('button:not(')) return el.tagName === 'BUTTON' && !el.disabled && !el.hidden
    if (s.startsWith('input:not(')) return el.tagName === 'INPUT' && !el.disabled && !el.hidden
    if (s.startsWith('[tabindex]')) return el.attrs.has('tabindex') && el.attrs.get('tabindex') !== '-1'
    return false
  })
}

function makePad(
  overrides: {
    buttons?: Record<number, boolean | { pressed: boolean; value?: number }>
    axes?: number[]
    connected?: boolean
    mapping?: string
  } = {},
): GamepadLike {
  const buttons: GamepadButtonLike[] = Array.from({ length: 16 }, (_, i) => {
    const raw = overrides.buttons?.[i]
    if (typeof raw === 'boolean') return { pressed: raw, value: raw ? 1 : 0 }
    if (raw) return raw
    return { pressed: false, value: 0 }
  })
  return {
    id: 'Virtual Standard Controller',
    index: 0,
    connected: overrides.connected ?? true,
    mapping: overrides.mapping ?? 'standard',
    buttons,
    axes: overrides.axes ?? [0, 0, 0, 0],
  }
}

function createFakeDom() {
  const docTarget = new FakeTarget()
  const winTarget = new FakeTarget()
  const mainEl = new FakeElement('main')
  const canvasEl = new FakeElement('canvas')
  canvasEl.rect = { left: 20, top: 10, width: 1280, height: 720, right: 1300, bottom: 730 }
  const ringEl = new FakeElement('div')
  ringEl.id = 'ring'
  ringEl.hidden = true
  mainEl.append(canvasEl, ringEl)

  let hidden = false
  let activeElement: FakeElement | null = null

  const fakeDoc = {
    get hidden() {
      return hidden
    },
    set hidden(v: boolean) {
      hidden = v
    },
    get activeElement() {
      return activeElement
    },
    set activeElement(el: FakeElement | null) {
      activeElement = el
    },
    createElement: (tag: string) => new FakeElement(tag),
    getElementById: (id: string) => {
      if (id === 'ring') return ringEl
      return mainEl.children.find((c) => c.id === id) ?? null
    },
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    dispatch: docTarget.dispatch.bind(docTarget),
    listenerCount: docTarget.listenerCount.bind(docTarget),
  }

  return { docTarget, winTarget, mainEl, canvasEl, ringEl, fakeDoc }
}

test('spatial navigation moves intuitively across all 8 tower sites in landscape and rotated portrait', () => {
  const landscape = viewport(1280, 720, 1)
  const pts = sites.map((s) => landscape.screen(s))

  // From unset (-1): Right/Down starts at site 0 (ford)
  equal(findSpatialNeighbor(pts, -1, 1, 0), 0)
  equal(findSpatialNeighbor(pts, -1, 0, 1), 0)
  equal(findSpatialNeighbor(pts, -1, -1, 0), sites.length - 1)

  // ford(0) -> Right -> antler(1); ford(0) -> Down -> bank(3)
  equal(findSpatialNeighbor(pts, 0, 1, 0), 1)
  equal(findSpatialNeighbor(pts, 0, 0, 1), 3)
  // antler(1) -> Left -> ford(0); Up -> pine(2); Down -> bank(3); Right -> ridge(5)
  equal(findSpatialNeighbor(pts, 1, -1, 0), 0)
  equal(findSpatialNeighbor(pts, 1, 0, -1), 2)
  equal(findSpatialNeighbor(pts, 1, 0, 1), 3)
  equal(findSpatialNeighbor(pts, 1, 1, 0), 5)
  // gate(7) -> Down -> meadow(6); Left -> bend(4); Up -> ridge(5)
  equal(findSpatialNeighbor(pts, 7, 0, 1), 6)
  equal(findSpatialNeighbor(pts, 7, -1, 0), 4)
  equal(findSpatialNeighbor(pts, 7, 0, -1), 5)

  // Portrait (390x844) rotates world 90 deg: moving strictly right increases screen X
  const portrait = viewport(390, 844, 2)
  const pPts = sites.map((s) => portrait.screen(s))
  const start = 0
  const rightIdx = findSpatialNeighbor(pPts, start, 1, 0)
  notEqual(rightIdx, start)
  ok(pPts[rightIdx]!.x > pPts[start]!.x, 'portrait Right should increase screen X')
})

test('ring navigation moves spatially in 4-slot ring and falls back cyclically in vertical 2-slot ring', () => {
  const buildRing = [
    point(10, 10), // 0: bow (top-left)
    point(90, 10), // 1: camp (top-right)
    point(10, 90), // 2: magic (bottom-left)
    point(90, 90), // 3: mortar (bottom-right)
  ]
  equal(findRingNeighbor(buildRing, 0, 1, 0), 1)
  equal(findRingNeighbor(buildRing, 0, 0, 1), 2)
  equal(findRingNeighbor(buildRing, 1, 0, 1), 3)
  equal(findRingNeighbor(buildRing, 3, -1, 0), 2)
  equal(findRingNeighbor(buildRing, 2, 0, -1), 0)

  // Vertical-only ring (upgrade top, sell bottom): Left/Right still cycles cleanly
  const verticalRing = [point(50, 10), point(50, 90)]
  equal(findRingNeighbor(verticalRing, 0, 0, 1), 1)
  equal(findRingNeighbor(verticalRing, 0, 1, 0), 1)
  equal(findRingNeighbor(verticalRing, 1, -1, 0), 0)
})

test('modal focus stepping cycles buttons and adjusts range sliders on horizontal input', () => {
  const modal = new FakeElement('div')
  const closeBtn = new FakeElement('button')
  closeBtn.id = 'audio-close'
  const muteBtn = new FakeElement('button')
  const slider = new FakeElement('input')
  slider.type = 'range'
  slider.value = '50'
  slider.min = '0'
  slider.max = '100'
  slider.step = '1'
  const hiddenBtn = new FakeElement('button')
  hiddenBtn.hidden = true
  modal.append(closeBtn, muteBtn, slider, hiddenBtn)

  const first = stepModalFocus(modal as unknown as HTMLElement, 0, 1, null)
  equal(first, closeBtn as unknown as HTMLElement)
  equal(closeBtn.focused, true)

  const second = stepModalFocus(modal as unknown as HTMLElement, 0, 1, closeBtn as unknown as Element)
  equal(second, muteBtn as unknown as HTMLElement)

  const third = stepModalFocus(modal as unknown as HTMLElement, 0, 1, muteBtn as unknown as Element)
  equal(third, slider as unknown as HTMLElement)

  // Horizontal input adjusts range slider value and dispatches input/change
  stepModalFocus(modal as unknown as HTMLElement, 1, 0, slider as unknown as Element)
  equal(slider.value, '55')
  deepEqual(slider.dispatchedEvents, ['input', 'change'])

  // Wraps around skipping hidden button
  const wrapped = stepModalFocus(modal as unknown as HTMLElement, 0, 1, slider as unknown as Element)
  equal(wrapped, closeBtn as unknown as HTMLElement)
})

test('atlas directional focus only cycles unlocked stage flags and never jumps to map-back while Tab and Esc/B still work', () => {
  const atlas = new FakeElement('section')
  atlas.id = 'atlas'
  const chart = new FakeElement('div')
  chart.id = 'chart'

  const stage1 = new FakeElement('button')
  stage1.setAttribute('data-stage', 'stage-01')
  const stage2 = new FakeElement('button')
  stage2.setAttribute('data-stage', 'stage-02')
  stage2.disabled = true
  const stage3 = new FakeElement('button')
  stage3.setAttribute('data-stage', 'stage-03')
  stage3.disabled = true
  chart.append(stage1, stage2, stage3)

  const mapBack = new FakeElement('button')
  mapBack.id = 'map-back'
  atlas.append(chart, mapBack)

  // 1. Only stage-01 unlocked: any arrow direction keeps focus firmly on stage-01 (never #map-back)
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const) {
    const next = stepModalFocus(atlas as unknown as HTMLElement, dx, dy, stage1 as unknown as Element)
    equal(next, stage1 as unknown as HTMLElement)
  }
  // Initial directional focus (activeElement=null or #map-back) also lands on unlocked stage-01
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, -1, 0, null),
    stage1 as unknown as HTMLElement,
  )
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, 1, 0, mapBack as unknown as Element),
    stage1 as unknown as HTMLElement,
  )

  // #map-back remains enabled and reachable via getModalFocusables (native Tab pool)
  deepEqual(getModalFocusables(atlas as unknown as HTMLElement), [
    stage1 as unknown as HTMLElement,
    mapBack as unknown as HTMLElement,
  ])

  // 2. Multiple stages unlocked: directional focus cycles strictly among unlocked stage flags, skipping locked & #map-back
  stage2.disabled = false
  stage3.disabled = false
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, 1, 0, stage1 as unknown as Element),
    stage2 as unknown as HTMLElement,
  )
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, 1, 0, stage2 as unknown as Element),
    stage3 as unknown as HTMLElement,
  )
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, 1, 0, stage3 as unknown as Element),
    stage1 as unknown as HTMLElement,
  )
  equal(
    stepModalFocus(atlas as unknown as HTMLElement, -1, 0, stage1 as unknown as Element),
    stage3 as unknown as HTMLElement,
  )

  // 3. Cancel action (Esc / Gamepad B) on screen:map still triggers closeMap cleanly
  let closedCount = 0
  const router = createSceneActionRouter({
    resolveScene: () => 'screen:map',
    handlers: {
      'screen:map': (action) => {
        if (action.type === 'cancel') {
          closedCount++
          return true
        }
        return false
      },
    },
  })
  equal(router.dispatch({ type: 'cancel', source: 'keys' }, 'keys'), true)
  equal(router.dispatch({ type: 'cancel', source: 'gamepad' }, 'gamepad'), true)
  equal(closedCount, 2)
})

test('two-chapter atlas supports directional stage-only cycling and bidirectional LB/RB/Q/E chapter turning with focus restoration and hints', () => {
  const prevDoc = globalThis.document
  const { winTarget, mainEl, canvasEl, ringEl, fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const atlas = new FakeElement('section')
    atlas.id = 'atlas'
    const chart = new FakeElement('div')
    chart.id = 'chart'

    const mkStage = (id: string, unlocked: boolean, hidden = false) => {
      const b = new FakeElement('button')
      b.setAttribute('data-stage', id)
      b.disabled = !unlocked
      b.hidden = hidden
      b.focus = () => {
        b.focused = true
        fakeDoc.activeElement = b
      }
      return b
    }

    // Chapter 1: 01-03 unlocked; Chapter 2: 04 unlocked, 05-06 locked (initially hidden until turned)
    const ch1 = [mkStage('stage-01', true), mkStage('stage-02', true), mkStage('stage-03', true)]
    const ch2 = [mkStage('stage-04', true, true), mkStage('stage-05', false, true), mkStage('stage-06', false, true)]
    chart.append(...ch1, ...ch2)

    let activeChapter: 1 | 2 = 1
    const chapterTurn = new FakeElement('button')
    chapterTurn.id = 'chapter-turn'
    const applyChapter = (next: 1 | 2) => {
      activeChapter = next
      for (const b of ch1) b.hidden = next !== 1
      for (const b of ch2) b.hidden = next !== 2
    }
    chapterTurn.addEventListener('click', () => {
      applyChapter(activeChapter === 1 ? 2 : 1)
    })

    const mapBack = new FakeElement('button')
    mapBack.id = 'map-back'
    atlas.append(chart, chapterTurn, mapBack)

    // 1. Directional focus in Chapter 1 stays strictly on visible unlocked 01-03 (never #chapter-turn or #map-back)
    ch1[0]!.focus()
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch1[1] as unknown as HTMLElement,
    )
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch1[2] as unknown as HTMLElement,
    )
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch1[0] as unknown as HTMLElement,
    )
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, -1, 0, fakeDoc.activeElement as unknown as Element),
      ch1[2] as unknown as HTMLElement,
    )

    // 2. Wire router + bindInput to test keyboard Q/E/[/]/PageUp/PageDown and gamepad LB/RB chapter turns + hints
    const actions: { action: InputAction; mode: InputMode }[] = []
    const router = createSceneActionRouter({
      resolveScene: () => 'screen:map',
      handlers: {
        'screen:map': (action, mode) => {
          if (action.type === 'chapter.turn') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, action.delta)
          }
          if (mode === 'gamepad' && action.type === 'speed.toggle') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, -1)
          }
          if (mode === 'gamepad' && action.type === 'skill.cycle') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, action.delta > 0 ? 1 : -1)
          }
          if (action.type === 'focus.move') {
            return stepModalFocus(atlas as unknown as HTMLElement, action.dx, action.dy, fakeDoc.activeElement as unknown as Element) !== null
          }
          return false
        },
      },
    })

    const controller = bindInput({
      root: mainEl as unknown as HTMLElement,
      canvas: canvasEl as unknown as HTMLCanvasElement,
      getView: () => viewport(1280, 720, 1),
      getGame: () => new Battle(),
      isAiming: () => false,
      isRingOpen: () => false,
      getActiveSite: () => -1,
      getOpenModal: () => atlas as unknown as HTMLElement,
      getScreenContext: () => 'map',
      canTurnChapter: () => canTurnAtlasChapter(atlas as unknown as HTMLElement),
      getRingElement: () => ringEl as unknown as HTMLElement,
      onAction: (action, mode) => {
        actions.push({ action, mode })
        router.dispatch(action, mode)
      },
      gamepadEnv: {
        getGamepads: () => [],
        window: winTarget,
        document: fakeDoc,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      initialMode: 'gamepad',
    })

    const hintsEl = mainEl.children.find((c) => c.id === 'input-hints')!
    const collectText = (el: FakeElement): string =>
      el.textContent + el.children.map((c) => collectText(c)).join(' ')

    // Hints show LB/RB 切章 in gamepad mode and Q/E 切章 in keyboard mode when #chapter-turn is available
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), true)
    ok(collectText(hintsEl).includes('LB/RB'))
    ok(collectText(hintsEl).includes('切章'))
    ok(formatHintsText('gamepad', 'map', { canTurnChapter: true }).includes('LB/RB 切章'))
    ok(formatHintsText('keys', 'map', { canTurnChapter: true }).includes('Q/E 切章'))
    equal(formatHintsText('gamepad', 'map', { canTurnChapter: false }).includes('切章'), false)
    equal(formatHintsText('keys', 'map', { canTurnChapter: false }).includes('切章'), false)

    // Gamepad RB turns Ch1 -> Ch2 and focuses stage-04 automatically
    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), true)
    equal(activeChapter, 2)
    equal(fakeDoc.activeElement, ch2[0])

    // Single unlocked stage in Ch2 (only stage-04): all 4 directions stay firmly on stage-04
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      equal(
        stepModalFocus(atlas as unknown as HTMLElement, dx, dy, fakeDoc.activeElement as unknown as Element),
        ch2[0] as unknown as HTMLElement,
      )
      equal(fakeDoc.activeElement, ch2[0])
    }

    // Unlock 05 & 06: directional focus cycles strictly among 04-06 without hitting #chapter-turn or #map-back
    ch2[1]!.disabled = false
    ch2[2]!.disabled = false
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch2[1] as unknown as HTMLElement,
    )
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch2[2] as unknown as HTMLElement,
    )
    equal(
      stepModalFocus(atlas as unknown as HTMLElement, 1, 0, fakeDoc.activeElement as unknown as Element),
      ch2[0] as unknown as HTMLElement,
    )

    // Gamepad LB turns Ch2 -> Ch1 and focuses stage-01 automatically
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), true)
    equal(activeChapter, 1)
    equal(fakeDoc.activeElement, ch1[0])

    // Keyboard Q/E/[/]/PageUp/PageDown emit chapter.turn and turn bidirectionally
    const makeKey = (key: string) => ({
      key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      repeat: false,
      defaultPrevented: false,
      target: ch1[0],
      preventDefault() {},
    })
    fakeDoc.dispatch('keydown', makeKey('e'))
    deepEqual(actions.at(-1)?.action, { type: 'chapter.turn', delta: 1 })
    equal(activeChapter, 2)
    equal(fakeDoc.activeElement, ch2[0])
    ok(collectText(hintsEl).includes('Q/E'))

    fakeDoc.dispatch('keydown', makeKey('q'))
    deepEqual(actions.at(-1)?.action, { type: 'chapter.turn', delta: -1 })
    equal(activeChapter, 1)
    equal(fakeDoc.activeElement, ch1[0])

    fakeDoc.dispatch('keydown', makeKey(']'))
    deepEqual(actions.at(-1)?.action, { type: 'chapter.turn', delta: 1 })
    equal(activeChapter, 2)

    fakeDoc.dispatch('keydown', makeKey('['))
    deepEqual(actions.at(-1)?.action, { type: 'chapter.turn', delta: -1 })
    equal(activeChapter, 1)

    // When #chapter-turn is hidden or disabled (single-chapter), chapter-turn is a safe no-op and hints omit 切章
    chapterTurn.hidden = true
    controller.sync()
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), false)
    equal(collectText(hintsEl).includes('切章'), false)
    equal(router.dispatch({ type: 'chapter.turn', delta: 1 }, 'keys'), false)
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), false)
    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), false)
    equal(activeChapter, 1)

    chapterTurn.hidden = false
    chapterTurn.disabled = true
    controller.sync()
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), false)
    equal(router.dispatch({ type: 'chapter.turn', delta: 1 }, 'keys'), false)
    equal(activeChapter, 1)

    controller.dispose()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})

test('multi-chapter top-bar [data-chapter-turn="-1"/"1"] navigates strictly prev/next in 3-chapter atlas', () => {
  const prevDoc = globalThis.document
  const { fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const atlas = new FakeElement('section')
    atlas.id = 'atlas'
    const header = new FakeElement('div')
    header.id = 'atlas-header'
    const nav = new FakeElement('div')
    nav.id = 'chapter-nav'
    const prevBtn = new FakeElement('button')
    prevBtn.id = 'chapter-prev'
    prevBtn.setAttribute('data-chapter-turn', '-1')
    const nextBtn = new FakeElement('button')
    nextBtn.id = 'chapter-next'
    nextBtn.setAttribute('data-chapter-turn', '1')
    nav.append(prevBtn, nextBtn)
    header.append(nav)

    const chart = new FakeElement('div')
    chart.id = 'chart'
    const stageBtn = new FakeElement('button')
    stageBtn.setAttribute('data-stage', 'stage-01')
    stageBtn.focus = () => {
      stageBtn.focused = true
      fakeDoc.activeElement = stageBtn
    }
    chart.append(stageBtn)
    atlas.append(chart, header)

    let page = 0
    let prevClicks = 0
    let nextClicks = 0
    const syncButtons = () => {
      prevBtn.hidden = page <= 0
      nextBtn.hidden = page >= 2
      stageBtn.setAttribute('data-stage', page === 0 ? 'stage-01' : page === 1 ? 'stage-04' : 'stage-07')
    }
    prevBtn.addEventListener('click', () => {
      prevClicks++
      if (page > 0) page--
      syncButtons()
    })
    nextBtn.addEventListener('click', () => {
      nextClicks++
      if (page < 2) page++
      syncButtons()
    })
    syncButtons()

    // First chapter (only [data-chapter-turn="1"] visible): delta=-1 must be a no-op (never click next)
    equal(prevBtn.hidden, true)
    equal(nextBtn.hidden, false)
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), true)
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, -1), false)
    equal(page, 0)
    equal(prevClicks, 0)
    equal(nextClicks, 0)

    // First -> middle chapter
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, 1), true)
    equal(page, 1)
    equal(nextClicks, 1)
    equal(prevBtn.hidden, false)
    equal(nextBtn.hidden, false)
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), true)

    // Middle -> last chapter
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, 1), true)
    equal(page, 2)
    equal(nextClicks, 2)
    equal(prevBtn.hidden, false)
    equal(nextBtn.hidden, true)
    equal(canTurnAtlasChapter(atlas as unknown as HTMLElement), true)

    // Last chapter (only [data-chapter-turn="-1"] visible): delta=1 must be a no-op (never click prev)
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, 1), false)
    equal(page, 2)
    equal(prevClicks, 0)
    equal(nextClicks, 2)

    // Last -> middle -> first chapter
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, -1), true)
    equal(page, 1)
    equal(prevClicks, 1)
    equal(turnAtlasChapter(atlas as unknown as HTMLElement, -1), true)
    equal(page, 0)
    equal(prevClicks, 2)
    equal(stageBtn.dataset.stage, 'stage-01')
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})

test('gamepad LB/RB turns across four unlocked chapters and stops at both boundaries', () => {
  const prevDoc = globalThis.document
  const { fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const atlas = new FakeElement('section')
    atlas.id = 'atlas'
    const header = new FakeElement('div')
    header.id = 'atlas-header'
    const nav = new FakeElement('div')
    nav.id = 'chapter-nav'
    const prevBtn = new FakeElement('button')
    prevBtn.id = 'chapter-prev'
    prevBtn.setAttribute('data-chapter-turn', '-1')
    const nextBtn = new FakeElement('button')
    nextBtn.id = 'chapter-next'
    nextBtn.setAttribute('data-chapter-turn', '1')
    nav.append(prevBtn, nextBtn)
    header.append(nav)

    const chart = new FakeElement('div')
    chart.id = 'chart'
    const stageBtns = [0, 1, 2].map(() => {
      const btn = new FakeElement('button')
      btn.focus = () => {
        btn.focused = true
        fakeDoc.activeElement = btn
      }
      chart.append(btn)
      return btn
    })
    atlas.append(chart, header)

    const chapterStages = [
      ['stage-01', 'stage-02', 'stage-03'],
      ['stage-04', 'stage-05', 'stage-06'],
      ['stage-07', 'stage-08', 'stage-09'],
      ['stage-10', 'stage-11', 'stage-12'],
    ] as const
    let page = 0
    const sync = () => {
      prevBtn.hidden = page <= 0
      nextBtn.hidden = page >= 3
      stageBtns.forEach((btn, i) => btn.setAttribute('data-stage', chapterStages[page]![i]!))
      stageBtns[0]!.focus()
    }
    prevBtn.addEventListener('click', () => {
      if (page > 0) page--
      sync()
    })
    nextBtn.addEventListener('click', () => {
      if (page < 3) page++
      sync()
    })
    sync()

    const router = createSceneActionRouter({
      resolveScene: () => 'screen:map',
      handlers: {
        'screen:map': (action, mode) => {
          if (action.type === 'chapter.turn') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, action.delta)
          }
          if (mode === 'gamepad' && action.type === 'speed.toggle') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, -1)
          }
          if (mode === 'gamepad' && action.type === 'skill.cycle') {
            return turnAtlasChapter(atlas as unknown as HTMLElement, action.delta > 0 ? 1 : -1)
          }
          return false
        },
      },
    })

    // Ch1 LB boundary no-op
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-01')
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), false)
    equal(page, 0)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-01')

    // Ch1 -> Ch2 -> Ch3 via RB (skill.cycle delta=+1)
    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), true)
    equal(page, 1)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-04')
    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), true)
    equal(page, 2)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-07')

    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), true)
    equal(page, 3)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-10')
    // Ch4 RB boundary no-op
    equal(router.dispatch({ type: 'skill.cycle', delta: 1 }, 'gamepad'), false)
    equal(page, 3)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-10')
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), true)
    equal(page, 2)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-07')

    // Ch3 -> Ch2 -> Ch1 via LB (speed.toggle)
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), true)
    equal(page, 1)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-04')
    equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), true)
    equal(page, 0)
    equal(fakeDoc.activeElement?.getAttribute('data-stage'), 'stage-01')
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})

test('topmost modal resolution and hidden ancestor isolation support nested overlays (e.g. briefing inside dialog)', () => {
  const dialog = Object.assign(new FakeElement('dialog'), { open: true })
  const resumeBtn = new FakeElement('button')
  resumeBtn.id = 'resume'
  const briefing = new FakeElement('section')
  briefing.id = 'briefing'
  briefing.hidden = true
  const modeBtn = new FakeElement('button')
  const diffGroup = new FakeElement('div')
  diffGroup.id = 'difficulty'
  diffGroup.hidden = true
  const diffBtn = new FakeElement('button')
  diffGroup.append(diffBtn)
  const deployBtn = new FakeElement('button')
  deployBtn.id = 'deploy'
  briefing.append(modeBtn, diffGroup, deployBtn)
  dialog.append(resumeBtn, briefing)

  const audioPanel = new FakeElement('div')
  audioPanel.hidden = true
  const tipDialog = new FakeElement('div')
  tipDialog.hidden = true

  // Only dialog open (briefing hidden): topmost is dialog, and hidden briefing buttons are excluded
  equal(
    resolveTopmostModal([tipDialog, audioPanel, briefing, dialog] as unknown as HTMLElement[]),
    dialog as unknown as HTMLElement,
  )
  deepEqual(getModalFocusables(dialog as unknown as HTMLElement), [resumeBtn as unknown as HTMLElement])

  // Open briefing inside dialog: topmost is briefing, and hidden #difficulty children are excluded
  briefing.hidden = false
  equal(
    resolveTopmostModal([tipDialog, audioPanel, briefing, dialog] as unknown as HTMLElement[]),
    briefing as unknown as HTMLElement,
  )
  deepEqual(getModalFocusables(briefing as unknown as HTMLElement), [
    modeBtn as unknown as HTMLElement,
    deployBtn as unknown as HTMLElement,
  ])

  // Reveal #difficulty inside briefing: diffBtn becomes focusable
  diffGroup.hidden = false
  deepEqual(getModalFocusables(briefing as unknown as HTMLElement), [
    modeBtn as unknown as HTMLElement,
    diffBtn as unknown as HTMLElement,
    deployBtn as unknown as HTMLElement,
  ])

  // Fullscreen tip on top takes priority over briefing and dialog
  tipDialog.hidden = false
  equal(
    resolveTopmostModal([tipDialog, audioPanel, briefing, dialog] as unknown as HTMLElement[]),
    tipDialog as unknown as HTMLElement,
  )
})

test('scene action router isolates layers, runs global actions first, and supports dynamic screen registration (e.g. world map / title)', () => {
  let activeScene: InputSceneKey = 'screen:battle'
  const log: string[] = []

  const router = createSceneActionRouter({
    resolveScene: () => activeScene,
    globalHandler(action) {
      if (action.type === 'fullscreen.toggle') {
        log.push('global:fullscreen')
        return true
      }
      return false
    },
    handlers: {
      'screen:battle': (action) => {
        log.push('battle:' + action.type)
        return true
      },
      'layer:briefing': (action) => {
        log.push('briefing:' + action.type)
        return true
      },
    },
    fallbackHandler: (action) => {
      log.push('fallback:' + action.type)
      return true
    },
  })

  // Global fullscreen toggle runs regardless of active scene
  equal(router.dispatch({ type: 'fullscreen.toggle' }, 'keys'), true)
  // Battle receives battle actions
  equal(router.dispatch({ type: 'speed.toggle' }, 'gamepad'), true)
  // Switching to briefing layer routes exclusively to briefing (not battle)
  activeScene = 'layer:briefing'
  equal(router.dispatch({ type: 'confirm', source: 'gamepad' }, 'gamepad'), true)
  // Unregistered layer falls back cleanly
  activeScene = 'layer:achievements'
  equal(router.dispatch({ type: 'cancel', source: 'gamepad' }, 'gamepad'), true)
  // Future World Map registers screen:map handler cleanly and unregisters via cleanup
  const unregisterMap = router.register('screen:map', (action) => {
    log.push('map:' + action.type)
    return true
  })
  activeScene = 'screen:map'
  equal(router.dispatch({ type: 'focus.move', dx: 1, dy: 0, source: 'gamepad' }, 'gamepad'), true)
  unregisterMap()
  equal(router.dispatch({ type: 'confirm', source: 'gamepad' }, 'gamepad'), true)

  deepEqual(log, [
    'global:fullscreen',
    'battle:speed.toggle',
    'briefing:confirm',
    'fallback:cancel',
    'map:focus.move',
    'fallback:confirm',
  ])
})

test('gamepad driver handles standard buttons, stick deadzone, repeat throttling, aim continuous stick, hidden pause, fallback, and dispose', () => {
  // Deadzone helper
  equal(normalizeStickAxis(0), 0)
  equal(normalizeStickAxis(STICK_DEADZONE - 0.01), 0)
  equal(normalizeStickAxis(-(STICK_DEADZONE - 0.01)), 0)
  ok(normalizeStickAxis(0.8) > 0.6)
  equal(normalizeStickAxis(1), 1)
  equal(normalizeStickAxis(-1), -1)

  // Graceful fallback when getGamepads is unavailable or throws
  const noPadActions: InputAction[] = []
  const brokenDriver = createGamepadDriver({
    isAiming: () => false,
    onAction: (a) => noPadActions.push(a),
    env: {
      getGamepads: () => {
        throw new Error('blocked by permissions policy')
      },
      window: new FakeTarget(),
      document: Object.assign(new FakeTarget(), { hidden: false }),
    },
  })
  brokenDriver.poll(100)
  equal(brokenDriver.isConnected(), false)
  equal(noPadActions.length, 0)
  brokenDriver.dispose()

  // Full standard mapping + lifecycle
  const win = new FakeTarget()
  let docHidden = false
  const docTarget = new FakeTarget()
  const doc = {
    get hidden() {
      return docHidden
    },
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    dispatch: docTarget.dispatch.bind(docTarget),
    listenerCount: docTarget.listenerCount.bind(docTarget),
  }
  const rafQueue = new Map<number, (ts: number) => void>()
  let rafSerial = 0
  let currentPad: GamepadLike | null = null
  let aiming = false
  const actions: InputAction[] = []

  const driver = createGamepadDriver({
    isAiming: () => aiming,
    onAction: (a) => actions.push(a),
    env: {
      getGamepads: () => (currentPad ? [currentPad] : []),
      window: win,
      document: doc,
      requestAnimationFrame: (cb) => {
        const id = ++rafSerial
        rafQueue.set(id, cb)
        return id
      },
      cancelAnimationFrame: (id) => {
        rafQueue.delete(id)
      },
    },
  })

  // No gamepad connected -> not polling
  equal(driver.isConnected(), false)
  equal(driver.isPolling(), false)
  equal(rafQueue.size, 0)

  // Connect gamepad -> starts polling
  currentPad = makePad()
  win.dispatch('gamepadconnected')
  equal(driver.isConnected(), true)
  equal(driver.isPolling(), true)

  // Press A, B, X, Y, LB, RB, BACK, START (each edge-triggered once)
  currentPad = makePad({
    buttons: {
      [GAMEPAD_BUTTON.A]: true,
      [GAMEPAD_BUTTON.B]: true,
      [GAMEPAD_BUTTON.X]: true,
      [GAMEPAD_BUTTON.Y]: true,
      [GAMEPAD_BUTTON.LB]: true,
      [GAMEPAD_BUTTON.RB]: true,
      [GAMEPAD_BUTTON.BACK]: true,
      [GAMEPAD_BUTTON.START]: true,
    },
  })
  driver.poll(1000)
  deepEqual(
    actions.map((a) => a.type),
    [
      'confirm',
      'cancel',
      'context.secondary',
      'wave.launch',
      'speed.toggle',
      'skill.cycle',
      'fullscreen.toggle',
      'pause.toggle',
    ],
  )

  // Holding the same buttons on next frame must NOT re-fire
  actions.length = 0
  driver.poll(1016)
  equal(actions.length, 0)

  // Release then press A while aiming -> target.confirm
  currentPad = makePad()
  driver.poll(1032)
  aiming = true
  currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.A]: true } })
  driver.poll(1048)
  deepEqual(actions, [{ type: 'target.confirm', source: 'gamepad' }])

  // Left stick below deadzone produces zero movement
  actions.length = 0
  aiming = false
  currentPad = makePad({ axes: [0.3, -0.2] })
  driver.poll(1100)
  equal(actions.length, 0)

  // D-pad Right initial press fires immediately, then respects 300ms delay & 140ms repeat
  currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.DPAD_RIGHT]: true } })
  driver.poll(1200)
  equal(actions.length, 1)
  equal(actions[0]!.type, 'focus.move')
  if (actions[0]!.type === 'focus.move') {
    equal(actions[0]!.dx, 1)
    equal(actions[0]!.dy, 0)
  }

  // Before initial delay (1200 + 250 < 1500): no repeat
  driver.poll(1450)
  equal(actions.length, 1)
  // At initial delay (1200 + 300 = 1500): 2nd move
  driver.poll(1200 + REPEAT_INITIAL_MS)
  equal(actions.length, 2)
  // Before repeat interval (1500 + 100 < 1640): no repeat
  driver.poll(1200 + REPEAT_INITIAL_MS + 100)
  equal(actions.length, 2)
  // At repeat interval (1500 + 140 = 1640): 3rd move
  driver.poll(1200 + REPEAT_INITIAL_MS + REPEAT_INTERVAL_MS)
  equal(actions.length, 3)

  // Continuous smooth stick in aim mode fires every poll
  actions.length = 0
  aiming = true
  currentPad = makePad({ axes: [0.8, -0.5] })
  driver.poll(1700)
  driver.poll(1716)
  equal(actions.length, 2)
  ok(actions[0]!.type === 'focus.move' && actions[0]!.continuous === true)

  // document.hidden pauses polling; visible resumes polling and baselines any button held across hidden
  docHidden = true
  doc.dispatch('visibilitychange')
  equal(driver.isPolling(), false)
  equal(rafQueue.size, 0)
  actions.length = 0
  aiming = false
  currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.A]: true } })
  docHidden = false
  doc.dispatch('visibilitychange')
  equal(driver.isPolling(), true)
  // First poll after visibility return baselines held A without firing confirm
  driver.poll(1800)
  equal(actions.length, 0)
  // Holding A on next frame still does not fire
  driver.poll(1816)
  equal(actions.length, 0)
  // Releasing A then pressing A fresh fires confirm once
  currentPad = makePad()
  driver.poll(1832)
  currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.A]: true } })
  driver.poll(1848)
  deepEqual(actions, [{ type: 'confirm', source: 'gamepad' }])

  // Disconnect stops polling
  currentPad = null
  win.dispatch('gamepaddisconnected')
  equal(driver.isConnected(), false)
  equal(driver.isPolling(), false)

  // dispose() cleans up all listeners and cancels rAF
  driver.dispose()
  equal(win.listenerCount(), 0)
  equal(doc.listenerCount(), 0)
})

test('bindInput switches all 4 input modes, syncs dataset.input & hints, filters drag/multitouch, deduplicates buttons, and cleans up', () => {
  const prevDoc = globalThis.document
  const prevHtmlBtn = globalThis.HTMLButtonElement
  const { winTarget, mainEl, canvasEl, ringEl, fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  class FakeButton extends FakeElement {
    constructor() {
      super('button')
    }
  }
  Object.defineProperty(globalThis, 'HTMLButtonElement', { value: FakeButton, configurable: true })

  try {
    const view = viewport(1280, 720, 1)
    let game = new Battle()
    let aiming = false
    let openModal: HTMLElement | null = null
    let suppressPointer = false
    const modes: InputMode[] = []
    const actions: { action: InputAction; mode: InputMode }[] = []
    let currentPad: GamepadLike | null = null

    const controller = bindInput({
      root: mainEl as unknown as HTMLElement,
      canvas: canvasEl as unknown as HTMLCanvasElement,
      getView: () => view,
      getGame: () => game,
      isAiming: () => aiming,
      isRingOpen: () => !ringEl.hidden,
      getActiveSite: () => -1,
      getOpenModal: () => openModal,
      getRingElement: () => ringEl as unknown as HTMLElement,
      onAction: (action, mode) => actions.push({ action, mode }),
      onModeChange: (m) => modes.push(m),
      shouldSuppressPointer: () => suppressPointer,
      gamepadEnv: {
        getGamepads: () => (currentPad ? [currentPad] : []),
        window: winTarget,
        document: fakeDoc,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      initialMode: 'mouse',
    })

    const hintsEl = mainEl.children.find((c) => c.id === 'input-hints')!
    const focusEl = mainEl.children.find((c) => c.id === 'input-focus')!
    ok(hintsEl && focusEl, 'mounts #input-hints and #input-focus')
    equal(mainEl.dataset.input, 'mouse')
    equal(hintsEl.hidden, true)
    equal(focusEl.hidden, true)

    // 1. Touch mode hides hints & focus, suppresses drag > 10px and secondary finger
    mainEl.dispatch('pointerdown', { pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 100 })
    equal(mainEl.dataset.input, 'touch')
    equal(controller.getMode(), 'touch')
    equal(hintsEl.hidden, true)
    equal(focusEl.hidden, true)

    // Drag beyond threshold suppresses capture click
    mainEl.dispatch('pointermove', {
      pointerType: 'touch',
      clientX: 100 + DRAG_THRESHOLD_PX + 5,
      clientY: 100,
    })
    let prevented = false
    let stopped = false
    mainEl.dispatch(
      'click',
      {
        detail: 1,
        target: canvasEl,
        preventDefault: () => {
          prevented = true
        },
        stopPropagation: () => {
          stopped = true
        },
      },
      'capture',
    )
    equal(prevented, true)
    equal(stopped, true)

    // Secondary finger also suppresses tap
    mainEl.dispatch('pointerdown', { pointerType: 'touch', isPrimary: false, clientX: 200, clientY: 200 })
    prevented = false
    mainEl.dispatch(
      'click',
      {
        detail: 1,
        target: canvasEl,
        preventDefault: () => {
          prevented = true
        },
        stopPropagation: () => {},
      },
      'capture',
    )
    equal(prevented, true)

    // Clean mouse click on canvas translates to canvas-relative coordinates
    mainEl.dispatch('pointerdown', { pointerType: 'mouse', isPrimary: true, clientX: 120, clientY: 60 })
    equal(mainEl.dataset.input, 'mouse')
    canvasEl.dispatch('click', { clientX: 120, clientY: 60, pointerType: 'mouse' })
    deepEqual(actions.at(-1), {
      action: { type: 'pointer.select', x: 100, y: 50, pointerType: 'mouse' },
      mode: 'mouse',
    })

    // 2. Keyboard mode switches dataset.input, shows hints, handles Alt+F, X, F, Esc, and deduplicates focused button
    const makeKeyEvent = (key: string, extra: Record<string, unknown> = {}) => ({
      key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      repeat: false,
      defaultPrevented: false,
      target: canvasEl,
      preventDefault() {},
      ...extra,
    })

    fakeDoc.dispatch('keydown', makeKeyEvent('ArrowRight'))
    equal(mainEl.dataset.input, 'keys')
    equal(hintsEl.hidden, false)
    equal(actions.at(-1)?.action.type, 'focus.move')

    // Moving focus onto site 0 shows #input-focus
    controller.moveFocus(1, 0, 'keys')
    equal(controller.getFocus().siteIndex, 0)
    equal(focusEl.hidden, false)

    // Alt+F triggers fullscreen.toggle, V triggers speed.toggle, M triggers audio.mute (X is unbound)
    fakeDoc.dispatch('keydown', makeKeyEvent('f', { altKey: true }))
    equal(actions.at(-1)?.action.type, 'fullscreen.toggle')
    const countBeforeX = actions.length
    fakeDoc.dispatch('keydown', makeKeyEvent('x'))
    equal(actions.length, countBeforeX)
    fakeDoc.dispatch('keydown', makeKeyEvent('v'))
    equal(actions.at(-1)?.action.type, 'speed.toggle')
    fakeDoc.dispatch('keydown', makeKeyEvent('m'))
    equal(actions.at(-1)?.action.type, 'audio.mute')

    // Focused <button> pressing Enter/Space (repeat=false) must NOT emit duplicate confirm/wave.launch and leaves default browser activation intact
    const btn = new FakeButton()
    const beforeCount = actions.length
    let nonRepeatEnterPrevented = false
    let nonRepeatSpacePrevented = false
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent('Enter', {
        code: 'Enter',
        target: btn,
        repeat: false,
        preventDefault: () => {
          nonRepeatEnterPrevented = true
        },
      }),
    )
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent(' ', {
        code: 'Space',
        target: btn,
        repeat: false,
        preventDefault: () => {
          nonRepeatSpacePrevented = true
        },
      }),
    )
    equal(actions.length, beforeCount)
    equal(nonRepeatEnterPrevented, false)
    equal(nonRepeatSpacePrevented, false)

    // Repeat Enter/Space on focused <button> (outside and inside modal) MUST call preventDefault() to block native detail=0 click cascades
    let repeatEnterPrevented = false
    let repeatSpacePrevented = false
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent('Enter', {
        code: 'Enter',
        target: btn,
        repeat: true,
        preventDefault: () => {
          repeatEnterPrevented = true
        },
      }),
    )
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent(' ', {
        code: 'Space',
        target: btn,
        repeat: true,
        preventDefault: () => {
          repeatSpacePrevented = true
        },
      }),
    )
    equal(actions.length, beforeCount)
    equal(repeatEnterPrevented, true)
    equal(repeatSpacePrevented, true)

    // Repeat Arrow keys continue navigating smoothly outside modals
    const countBeforeRepeatArrow = actions.length
    fakeDoc.dispatch('keydown', makeKeyEvent('ArrowDown', { repeat: true }))
    equal(actions.length, countBeforeRepeatArrow + 1)
    equal(actions.at(-1)?.action.type, 'focus.move')

    // Topmost modal isolates battlefield keys, traps Tab, blocks repeat Enter/Space default, and allows fresh Enter on focused modal button
    const modalBox = new FakeElement('section')
    const modalBtn1 = new FakeButton()
    const modalBtn2 = new FakeButton()
    modalBox.append(modalBtn1, modalBtn2)
    openModal = modalBox as unknown as HTMLElement
    fakeDoc.activeElement = modalBtn1
    const beforeModal = actions.length
    let modalRepeatEnterPrevented = false
    let modalFreshEnterPrevented = false
    fakeDoc.dispatch('keydown', makeKeyEvent('v'))
    fakeDoc.dispatch('keydown', makeKeyEvent('f'))
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent('Enter', {
        code: 'Enter',
        target: modalBtn1,
        repeat: true,
        preventDefault: () => {
          modalRepeatEnterPrevented = true
        },
      }),
    )
    fakeDoc.dispatch(
      'keydown',
      makeKeyEvent('Enter', {
        code: 'Enter',
        target: modalBtn1,
        repeat: false,
        preventDefault: () => {
          modalFreshEnterPrevented = true
        },
      }),
    )
    equal(actions.length, beforeModal)
    equal(modalRepeatEnterPrevented, true)
    equal(modalFreshEnterPrevented, false)
    fakeDoc.dispatch('keydown', makeKeyEvent('Tab', { target: modalBtn1 }))
    equal(modalBtn2.focused, true)
    openModal = null

    // 3. Gamepad mode switches dataset.input to 'gamepad' and updates hints
    controller.setMode('gamepad')
    equal(mainEl.dataset.input, 'gamepad')
    equal(hintsEl.hidden, false)
    ok(formatHintsText('gamepad', 'battlefield').includes('LB 倍速'))
    ok(formatHintsText('gamepad', 'aim').includes('A 释放'))
    ok(formatHintsText('keys', 'battlefield').includes('Alt+F 全屏'))
    ok(formatHintsText('keys', 'battlefield').includes('V 倍速'))
    equal(getHintsFor('touch', 'battlefield').length, 0)
    equal(getHintsFor('mouse', 'battlefield').length, 0)

    // Switching back to touch clears site focus and hides #input-focus & #input-hints
    mainEl.dispatch('pointerdown', { pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50 })
    equal(mainEl.dataset.input, 'touch')
    equal(controller.getFocus().siteIndex, -1)
    equal(focusEl.hidden, true)
    equal(hintsEl.hidden, true)

    // Verify onModeChange captured all transitions cleanly
    deepEqual(modes, ['touch', 'mouse', 'keys', 'gamepad', 'touch'])

    // Pointer input in the pause dialog must not redirect the next thaw
    // to the first site. An actual battlefield selection still takes over.
    const id = game.field.sites[1]!.id
    ok(game.build(id, 'bow'))
    game.built.get(id)!.frozen = 3
    controller.setFocus({ siteIndex: 1 })
    openModal = modalBox as unknown as HTMLElement
    mainEl.dispatch('pointerdown', { pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50 })
    openModal = null
    controller.setMode('gamepad')
    equal(controller.getFocus().siteIndex, 1)
    equal(focusEl.hidden, false)
    canvasEl.dispatch('click', { clientX: 120, clientY: 60, pointerType: 'mouse' })
    equal(controller.getFocus().siteIndex, -1)

    // Rebuilding Battle via getGame() closure keeps controller working
    game = new Battle()
    controller.setMode('keys')
    equal(controller.getFocus().context, 'battlefield')

    // Suppress pointer flag works when modal open
    suppressPointer = true
    openModal = null
    aiming = false
    mainEl.dispatch('pointerdown', { pointerType: 'mouse', isPrimary: true, clientX: 10, clientY: 10 })
    prevented = false
    mainEl.dispatch(
      'click',
      {
        detail: 1,
        target: canvasEl,
        preventDefault: () => {
          prevented = true
        },
        stopPropagation: () => {},
      },
      'capture',
    )
    equal(prevented, true)

    // Callable cleanup interface works as a function as well as .dispose()
    controller()
    equal(fakeDoc.listenerCount('keydown'), 0)
    equal(mainEl.listenerCount(), 0)
    equal(canvasEl.listenerCount(), 0)
    equal(mainEl.children.find((c) => c.id === 'input-focus'), undefined)
    equal(mainEl.children.find((c) => c.id === 'input-hints'), undefined)
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
    Object.defineProperty(globalThis, 'HTMLButtonElement', { value: prevHtmlBtn, configurable: true })
  }
})

test('contract: zero synthetic MouseEvent/PointerEvent dispatch in src/input and src/main.ts, and single main > canvas', async () => {
  const inputFiles = await readdir('src/input')
  for (const file of inputFiles) {
    if (!file.endsWith('.ts')) continue
    const content = await readFile(join('src/input', file), 'utf8')
    equal(content.includes('new MouseEvent'), false, `${file} must not synthesize MouseEvent`)
    equal(content.includes('new PointerEvent'), false, `${file} must not synthesize PointerEvent`)
    equal(content.includes("createElement('canvas')"), false, `${file} must not create extra canvas`)
  }
  const mainTs = await readFile('src/main.ts', 'utf8')
  equal(mainTs.includes('new MouseEvent'), false, 'src/main.ts must not synthesize MouseEvent')
  equal(mainTs.includes('new PointerEvent'), false, 'src/main.ts must not synthesize PointerEvent')

  const html = await readFile('index.html', 'utf8')
  equal((html.match(/<canvas\b/g) ?? []).length, 1, 'index.html must keep exactly one canvas')
})

test('gamepad mode shows audio unlock hint while locked and clears it automatically after unlock', () => {
  const prevDoc = globalThis.document
  const { winTarget, mainEl, canvasEl, ringEl, fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const view = viewport(1280, 720, 1)
    const game = new Battle()
    let screen: 'intro' | 'title' | 'battle' = 'intro'
    let audioUnlocked = false

    const controller = bindInput({
      root: mainEl as unknown as HTMLElement,
      canvas: canvasEl as unknown as HTMLCanvasElement,
      getView: () => view,
      getGame: () => game,
      isAiming: () => false,
      isRingOpen: () => false,
      getActiveSite: () => -1,
      getOpenModal: () => null,
      getScreenContext: () => screen,
      isAudioUnlocked: () => audioUnlocked,
      getRingElement: () => ringEl as unknown as HTMLElement,
      onAction: () => {},
      gamepadEnv: {
        getGamepads: () => [],
        window: winTarget,
        document: fakeDoc,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      initialMode: 'mouse',
    })

    const hintsEl = mainEl.children.find((c) => c.id === 'input-hints')!
    const focusEl = mainEl.children.find((c) => c.id === 'input-focus')!
    const collectText = (el: FakeElement): string =>
      el.textContent + el.children.map((c) => collectText(c)).join(' ')

    // Intro + gamepad + audio locked -> shows skip hint AND audio unlock hint, hides site reticle
    controller.setMode('gamepad')
    equal(hintsEl.hidden, false)
    equal(focusEl.hidden, true)
    equal(hintsEl.dataset.context, 'intro')
    equal(hintsEl.dataset.audioLocked, 'true')
    ok(collectText(hintsEl).includes('跳过开场'))
    ok(collectText(hintsEl).includes(AUDIO_UNLOCK_HINT))

    // Title + gamepad + audio locked -> shows title selection hint AND audio unlock hint
    screen = 'title'
    controller.sync()
    equal(hintsEl.dataset.context, 'title')
    ok(collectText(hintsEl).includes('选择'))
    ok(collectText(hintsEl).includes(AUDIO_UNLOCK_HINT))

    // Once user unlocks audio, hint disappears immediately
    audioUnlocked = true
    controller.sync()
    equal(hintsEl.dataset.audioLocked, undefined)
    equal(collectText(hintsEl).includes(AUDIO_UNLOCK_HINT), false)
    ok(formatHintsText('gamepad', 'title', true).includes(AUDIO_UNLOCK_HINT))
    equal(formatHintsText('gamepad', 'title', false).includes(AUDIO_UNLOCK_HINT), false)

    // Touch mode keeps hints hidden even if audio is locked
    audioUnlocked = false
    controller.setMode('touch')
    equal(hintsEl.hidden, true)

    controller.dispose()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})

test('macOS Option+F / Alt+F triggers fullscreen.toggle across title, map, and battle with repeat and modifier guards', () => {
  const prevDoc = globalThis.document
  const { winTarget, mainEl, canvasEl, ringEl, fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const view = viewport(1280, 720, 1)
    const game = new Battle()
    const atlas = new FakeElement('section')
    atlas.id = 'atlas'
    const stage1 = new FakeElement('button')
    stage1.setAttribute('data-stage', 'stage-01')
    atlas.append(stage1)

    let screen: 'title' | 'map' | 'battle' = 'title'
    let openModal: HTMLElement | null = null
    const actions: { action: InputAction; mode: InputMode; screen: string }[] = []

    const controller = bindInput({
      root: mainEl as unknown as HTMLElement,
      canvas: canvasEl as unknown as HTMLCanvasElement,
      getView: () => view,
      getGame: () => game,
      isAiming: () => false,
      isRingOpen: () => false,
      getActiveSite: () => -1,
      getOpenModal: () => openModal,
      getScreenContext: () => screen,
      getRingElement: () => ringEl as unknown as HTMLElement,
      onAction: (action, mode) => actions.push({ action, mode, screen }),
      gamepadEnv: {
        getGamepads: () => [],
        window: winTarget,
        document: fakeDoc,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      initialMode: 'mouse',
    })

    const sendKey = (extra: Record<string, unknown>) => {
      let prevented = false
      fakeDoc.dispatch('keydown', {
        key: 'f',
        code: 'KeyF',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        repeat: false,
        defaultPrevented: false,
        target: canvasEl,
        preventDefault: () => {
          prevented = true
        },
        ...extra,
      })
      return prevented
    }

    const scenarios: { name: 'title' | 'map' | 'battle'; modal: HTMLElement | null }[] = [
      { name: 'title', modal: null },
      { name: 'map', modal: atlas as unknown as HTMLElement },
      { name: 'battle', modal: null },
    ]

    for (const s of scenarios) {
      screen = s.name
      openModal = s.modal
      const before = actions.length

      // Real macOS Option+F ('ƒ'), Shift+Option+F ('Ï'), standard Alt+F, and synthetic key-only Alt+F
      equal(sendKey({ key: 'ƒ', code: 'KeyF' }), true, `${s.name} Option+F prevents default`)
      equal(sendKey({ key: 'Ï', code: 'KeyF', shiftKey: true }), true, `${s.name} Shift+Option+F prevents default`)
      equal(sendKey({ key: 'f', code: 'KeyF' }), true, `${s.name} Alt+F prevents default`)
      equal(sendKey({ key: 'f', code: undefined }), true, `${s.name} synthetic Alt+f prevents default`)
      equal(actions.length, before + 4, `${s.name} triggers 4 fullscreen toggles`)
      for (const entry of actions.slice(before)) {
        deepEqual(entry.action, { type: 'fullscreen.toggle' })
        equal(entry.mode, 'keys')
        equal(entry.screen, s.name)
      }

      // Auto-repeat prevents default (no 'ƒ' typing / beep) without emitting another toggle
      equal(sendKey({ key: 'ƒ', code: 'KeyF', repeat: true }), true, `${s.name} repeat Option+F prevents default`)
      equal(actions.length, before + 4, `${s.name} repeat does not re-toggle`)

      // Ctrl / Meta chords must NOT trigger fullscreen toggle
      equal(sendKey({ key: 'ƒ', code: 'KeyF', ctrlKey: true }), false, `${s.name} Ctrl+Option+F ignored`)
      equal(sendKey({ key: 'ƒ', code: 'KeyF', metaKey: true }), false, `${s.name} Meta+Option+F ignored`)
      equal(actions.length, before + 4, `${s.name} Ctrl/Meta chords do not toggle`)
    }

    controller.dispose()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})

test('programmatic Tab / Shift+Tab cycles title, map, and battle controls, skips hidden/inert/closed-dialog/tabindex=-1, and respects editable targets', () => {
  const prevDoc = globalThis.document
  const { winTarget, mainEl, canvasEl, ringEl, fakeDoc } = createFakeDom()
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })

  try {
    const view = viewport(1280, 720, 1)
    const game = new Battle()

    const mkFocusable = (tag: string, id: string) => {
      const el = new FakeElement(tag)
      el.id = id
      el.focus = () => {
        el.focused = true
        fakeDoc.activeElement = el
      }
      return el
    }

    // Build title/battle/dialog DOM inside mainEl
    const audioToggle = mkFocusable('button', 'audio-toggle')
    const fullscreenBtn = mkFocusable('button', 'fullscreen-btn')
    const closedDialog = Object.assign(new FakeElement('dialog'), { open: false })
    const dialogResume = mkFocusable('button', 'resume')
    closedDialog.append(dialogResume)

    const inertWrap = new FakeElement('div')
    ;(inertWrap as unknown as { inert: boolean }).inert = true
    const inertBtn = mkFocusable('button', 'inert-btn')
    inertWrap.append(inertBtn)

    const hiddenWrap = new FakeElement('div')
    hiddenWrap.hidden = true
    const hiddenChildBtn = mkFocusable('button', 'hidden-child')
    hiddenWrap.append(hiddenChildBtn)

    const disabledBtn = mkFocusable('button', 'disabled-btn')
    disabledBtn.disabled = true
    const negTabBtn = mkFocusable('button', 'neg-tab-btn')
    negTabBtn.setAttribute('tabindex', '-1')

    const titleRoot = new FakeElement('section')
    titleRoot.id = 'title-screen'
    const titleStart = mkFocusable('button', 'title-start')
    const titleBriefing = mkFocusable('button', 'title-briefing')
    const titleReplay = mkFocusable('button', 'title-replay')
    const titleAchievements = mkFocusable('button', 'title-achievements')
    titleRoot.append(titleStart, titleBriefing, titleReplay, titleAchievements)

    const speedBtn = mkFocusable('button', 'speed')
    const pauseBtn = mkFocusable('button', 'pause')
    speedBtn.hidden = true
    pauseBtn.hidden = true

    const textInput = mkFocusable('input', 'note-input')
    textInput.type = 'text'
    textInput.hidden = true

    canvasEl.focus = () => {
      canvasEl.focused = true
      fakeDoc.activeElement = canvasEl
    }

    mainEl.append(
      closedDialog,
      inertWrap,
      hiddenWrap,
      disabledBtn,
      negTabBtn,
      speedBtn,
      pauseBtn,
      textInput,
      audioToggle,
      fullscreenBtn,
      titleRoot,
    )

    const atlas = new FakeElement('section')
    atlas.id = 'atlas'
    const stage1 = mkFocusable('button', 'stage-01')
    stage1.setAttribute('data-stage', 'stage-01')
    const talentsOpen = mkFocusable('button', 'talents-open')
    const mapBack = mkFocusable('button', 'map-back')
    atlas.append(stage1, talentsOpen, mapBack)

    let screen: 'title' | 'map' | 'battle' = 'title'
    let openModal: HTMLElement | null = null

    const controller = bindInput({
      root: mainEl as unknown as HTMLElement,
      canvas: canvasEl as unknown as HTMLCanvasElement,
      getView: () => view,
      getGame: () => game,
      isAiming: () => false,
      isRingOpen: () => false,
      getActiveSite: () => -1,
      getOpenModal: () => openModal,
      getScreenContext: () => screen,
      getRingElement: () => ringEl as unknown as HTMLElement,
      onAction: () => {},
      onModeChange: (nextMode) => {
        if ((nextMode === 'keys' || nextMode === 'gamepad') && screen === 'title' && !openModal) {
          if (!fakeDoc.activeElement || !titleRoot.contains(fakeDoc.activeElement)) {
            titleStart.focus()
          }
        }
      },
      gamepadEnv: {
        getGamepads: () => [],
        window: winTarget,
        document: fakeDoc,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      initialMode: 'mouse',
    })

    const pressTab = (shiftKey = false, target: FakeElement | null = fakeDoc.activeElement ?? canvasEl) => {
      let prevented = false
      fakeDoc.dispatch('keydown', {
        key: 'Tab',
        code: 'Tab',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey,
        repeat: false,
        defaultPrevented: false,
        target,
        preventDefault: () => {
          prevented = true
        },
      })
      return prevented
    }

    const activeId = () => fakeDoc.activeElement?.id ?? null

    // 1. Title screen from mouse mode (body / null): first Tab lands on #title-start (via onModeChange) without skipping ahead
    fakeDoc.activeElement = null
    equal(pressTab(false), true)
    equal(mainEl.dataset.input, 'keys')
    equal(activeId(), 'title-start')

    // Forward Tab cycles through title controls -> wraps to top-right utility controls -> back to #title-start
    const titleOrder = ['title-briefing', 'title-replay', 'title-achievements', 'audio-toggle', 'fullscreen-btn', 'title-start']
    for (const expectedId of titleOrder) {
      equal(pressTab(false), true)
      equal(activeId(), expectedId)
    }

    // Reverse Shift+Tab wraps cleanly backwards
    const titleReverse = ['fullscreen-btn', 'audio-toggle', 'title-achievements', 'title-replay', 'title-briefing', 'title-start']
    for (const expectedId of titleReverse) {
      equal(pressTab(true), true)
      equal(activeId(), expectedId)
    }

    // First Shift+Tab from mouse mode lands on last control (#title-achievements)
    controller.setMode('mouse')
    fakeDoc.activeElement = null
    equal(pressTab(true), true)
    equal(mainEl.dataset.input, 'keys')
    equal(activeId(), 'title-achievements')

    // Already in keys mode with focus lost (null): Tab -> first control, Shift+Tab -> last control
    fakeDoc.activeElement = null
    equal(pressTab(false), true)
    equal(activeId(), 'audio-toggle')
    fakeDoc.activeElement = null
    equal(pressTab(true), true)
    equal(activeId(), 'title-achievements')

    // Clicking #fullscreen-btn (mouse mode) then pressing Shift alone must NOT switch mode or steal focus;
    // subsequent Shift+Tab steps directly backward to #audio-toggle.
    const pressMod = (key: string, code: string, target: FakeElement) => {
      let prevented = false
      fakeDoc.dispatch('keydown', {
        key,
        code,
        altKey: key === 'Alt',
        ctrlKey: key === 'Control',
        metaKey: key === 'Meta',
        shiftKey: key === 'Shift',
        repeat: false,
        defaultPrevented: false,
        target,
        preventDefault: () => {
          prevented = true
        },
      })
      return prevented
    }
    controller.setMode('mouse')
    fakeDoc.activeElement = fullscreenBtn
    for (const [key, code] of [
      ['Shift', 'ShiftLeft'],
      ['Control', 'ControlLeft'],
      ['Alt', 'AltLeft'],
      ['Meta', 'MetaLeft'],
    ] as const) {
      equal(pressMod(key, code, fullscreenBtn), false)
      equal(mainEl.dataset.input, 'mouse')
      equal(activeId(), 'fullscreen-btn')
    }
    equal(pressTab(true, fullscreenBtn), true)
    equal(mainEl.dataset.input, 'keys')
    equal(activeId(), 'audio-toggle')

    // Clicking #fullscreen-btn (mouse mode) then pressing Tab preserves prevIdx and steps directly to #title-start
    controller.setMode('mouse')
    fakeDoc.activeElement = fullscreenBtn
    equal(pressTab(false, fullscreenBtn), true)
    equal(activeId(), 'title-start')

    // Clicking #audio-toggle (mouse mode) then pressing forward Tab steps directly to #fullscreen-btn
    // (must NOT be hijacked to #title-start or skip #fullscreen-btn even if onModeChange tries to refocus)
    controller.setMode('mouse')
    fakeDoc.activeElement = audioToggle
    equal(pressTab(false, audioToggle), true)
    equal(mainEl.dataset.input, 'keys')
    equal(activeId(), 'fullscreen-btn')

    // Editable target must NOT be swallowed by Tab handler
    textInput.hidden = false
    equal(pressTab(false, textInput), false)
    textInput.hidden = true

    // 2. Map screen (modal): Tab / Shift+Tab cycles strictly inside #atlas
    screen = 'map'
    openModal = atlas as unknown as HTMLElement
    fakeDoc.activeElement = stage1
    equal(pressTab(false, stage1), true)
    equal(activeId(), 'talents-open')
    equal(pressTab(false, talentsOpen), true)
    equal(activeId(), 'map-back')
    equal(pressTab(false, mapBack), true)
    equal(activeId(), 'stage-01')
    equal(pressTab(true, stage1), true)
    equal(activeId(), 'map-back')

    // 3. Battle screen: Tab / Shift+Tab cycles visible controls (canvas, speed, pause, audio, fullscreen), skips hidden/inert/closed dialog
    screen = 'battle'
    openModal = null
    titleRoot.hidden = true
    canvasEl.setAttribute('tabindex', '0')
    speedBtn.hidden = false
    pauseBtn.hidden = false
    fakeDoc.activeElement = null
    equal(pressTab(false), true)
    equal(activeId(), canvasEl.id)
    for (const expectedId of ['speed', 'pause', 'audio-toggle', 'fullscreen-btn', canvasEl.id]) {
      equal(pressTab(false), true)
      equal(activeId(), expectedId)
    }
    equal(pressTab(true), true)
    equal(activeId(), 'fullscreen-btn')

    controller.dispose()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
  }
})
