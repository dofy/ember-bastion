import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import {
  createFullscreenController,
  syncVisualViewport,
  type FullscreenDocumentLike,
  type FullscreenWindowLike,
} from '../src/pwa/index.ts'
import {
  defaultHudObstacles,
  distance,
  point,
  ringMenuLayout,
  scoutPanelLayout,
  sites,
  spawn,
  updateBannerLayout,
  viewport,
  waveMarker,
  waveMarkerLayout,
  type Rect,
  type RingButtonSlot,
  type SafeInsets,
} from '../src/world.ts'
import { isSecret, playableStages, secrets, stages, storyIds } from '../src/campaign/rules.ts'
import { landmarks, markerAvoidance } from '../src/campaign/discoveries.ts'
import { computeAtlasPanClamp, computeAtlasPanRange } from '../src/campaign/atlas-clamp.ts'
import { WaveScoutState } from '../src/wave-scout.ts'
import { approachOuterX } from '../src/art/ground.ts'
import { entrance, entryProgress, entryX, unitScale } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { step } from '../src/clock.ts'
import { marchTicks, waitForContact } from './entry-steps.ts'
import { inspectFullBleedImage } from '../scripts/fullbleed-check.mjs'

class FakeTarget {
  private listeners = new Map<string, Set<() => void>>()
  addEventListener(type: string, fn: () => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(fn)
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn)
  }
  dispatch(type: string) {
    for (const fn of Array.from(this.listeners.get(type) ?? [])) fn()
  }
}

test('index.html declares iPhone full-bleed viewport-fit=cover, #140e0e first-frame bg, and black-translucent PWA status bar', async () => {
  const html = await readFile('index.html', 'utf8')
  ok(
    /<meta\s+name="viewport"\s+content="[^"]*viewport-fit=cover[^"]*"/i.test(html),
    'index.html must include viewport-fit=cover',
  )
  ok(
    /<meta\s+name="theme-color"\s+content="#140e0e"/i.test(html),
    'index.html theme-color must match root background #140e0e',
  )
  ok(
    /<style>html,body\{margin:0;padding:0;background:#140e0e;\}<\/style>/i.test(html),
    'index.html head must inline synchronous first-frame #140e0e background style',
  )
  ok(
    /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"/i.test(html),
    'index.html must declare apple-mobile-web-app-capable=yes',
  )
  ok(
    /<meta\s+name="mobile-web-app-capable"\s+content="yes"/i.test(html),
    'index.html must declare mobile-web-app-capable=yes',
  )
  ok(
    /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="black-translucent"/i.test(html),
    'index.html must set apple-mobile-web-app-status-bar-style to black-translucent',
  )
})

test('CSS stage is full-bleed inset:0 with dual single-side probes, unified --safe-* variables, and zero double-deduction', async () => {
  const [styleCss, introCss, inputCss, atlasCss, dialCss, audioCss, pwaCss, briefingCss] = await Promise.all([
    readFile('src/style.css', 'utf8'),
    readFile('src/intro/intro.css', 'utf8'),
    readFile('src/input/input.css', 'utf8'),
    readFile('src/campaign/atlas.css', 'utf8'),
    readFile('src/campaign/dial.css', 'utf8'),
    readFile('src/audio/audio.css', 'utf8'),
    readFile('src/pwa/pwa.css', 'utf8'),
    readFile('src/campaign/briefing.css', 'utf8'),
  ])

  // Root fallback color and full-viewport lvh / standalone height
  ok(styleCss.includes('min-height: -webkit-fill-available;'), 'html/body must declare -webkit-fill-available')
  ok(styleCss.includes('min-height: 100lvh;'), 'html/body must declare min-height: 100lvh')
  ok(styleCss.includes('var(--ios-standalone-h, 100lvh)'), 'standalone root/main must honor --ios-standalone-h')
  ok(styleCss.includes('background: #140e0e;'), 'root fallback must be #140e0e')
  equal(styleCss.includes('#172d31'), false, 'old teal fallback #172d31 must be removed')

  // Dual independent single-side probes so same-sum left/right swaps trigger ResizeObserver
  ok(styleCss.includes('#safe-probe-tl'), 'missing #safe-probe-tl')
  ok(styleCss.includes('#safe-probe-br'), 'missing #safe-probe-br')

  // --safe-* and --vv-* folded into --top/--right/--bottom/--left; single env(safe-area-inset-*) contract across entire repo
  const vvMap: Record<string, string> = {
    top: 'var(--vv-top, 0px)',
    right: 'var(--vv-right-gap, 0px)',
    bottom: 'var(--vv-bottom-gap, 0px)',
    left: 'var(--vv-left, 0px)',
  }
  for (const side of ['top', 'right', 'bottom', 'left']) {
    ok(styleCss.includes(`--safe-${side}: env(safe-area-inset-${side}, 0px);`), `missing --safe-${side}`)
    ok(
      styleCss.includes(`--${side}: calc(${vvMap[side]} + var(--safe-${side}) + var(--pad-${side}));`),
      `missing --${side} composition with ${vvMap[side]}`,
    )
  }
  const allCss = [styleCss, introCss, inputCss, atlasCss, dialCss, audioCss, pwaCss, briefingCss].join('\n')
  equal(
    (allCss.match(/env\(safe-area-inset-/g) ?? []).length,
    4,
    'only the 4 :root --safe-* declarations in src/style.css may reference env(safe-area-inset-*)',
  )

  // <main> must be full-bleed inset: 0 and NEVER clipped by --vv-height / --vv-width
  const mainBlock = styleCss.match(/^main\s*\{[^}]*\}/m)?.[0] ?? ''
  ok(mainBlock.includes('inset: 0;'), 'main must be full-bleed inset: 0')
  ok(mainBlock.includes('min-height: 100lvh;'), 'main must stretch to 100lvh')
  equal(mainBlock.includes('safe-area-inset'), false, 'main must not be inset by safe-area-inset-*')
  equal(mainBlock.includes('--vv-height'), false, 'main must NEVER be clipped by --vv-height')
  equal(mainBlock.includes('--vv-width'), false, 'main must NEVER be clipped by --vv-width')

  // #summon moved inside #scout; fragile sibling selectors and floating bottom #summon removed
  const html = await readFile('index.html', 'utf8')
  ok(/<div id="scout"[^>]*>[\s\S]*?<button id="summon"/.test(html), '#summon must live inside #scout')
  ok(html.includes('id="incoming-pill"'), '#incoming must include #incoming-pill')
  equal(styleCss.includes('left: 52%;'), false, '#summon must not anchor to full-screen 52%')
  equal(styleCss.includes('#incoming[aria-expanded=\'true\'] + #scout'), false, 'fragile sibling selector must be removed')
  equal(styleCss.includes('#incoming:hover + #scout'), false, 'fragile hover sibling selector must be removed')
  const scoutBlock = styleCss.match(/^#scout\s*\{[^}]*\}/m)?.[0] ?? ''
  ok(
    scoutBlock.includes('pointer-events: none;'),
    '#scout container must pass non-button pointer events through to canvas',
  )
  ok(
    /#scout #summon\s*\{[^}]*pointer-events:\s*auto;/s.test(styleCss),
    '#scout #summon button must remain interactive',
  )
  ok(
    /#incoming\[data-pill='right'\] #incoming-pill\s*\{[^}]*left:\s*calc\(100%\s*\+\s*4px\)/s.test(styleCss),
    'right micro-pill must leave 4px clearance from #incoming countdown ring',
  )

  // World map dialog must be full-bleed and NEVER clipped by --vv-height / --vv-width
  const atlasDialog = atlasCss.match(/#battle-dialog:has\(#atlas:not\(\[hidden\]\)\)\s*\{[^}]*\}/)?.[0] ?? ''
  ok(atlasDialog.includes('inset: 0;'), 'atlas dialog must be full-bleed inset: 0')
  ok(atlasDialog.includes('min-height: 100lvh;'), 'atlas dialog must stretch to 100lvh')
  ok(atlasDialog.includes('max-width: none;'), 'atlas dialog must allow full-bleed width')
  ok(atlasDialog.includes('max-height: none;'), 'atlas dialog must allow full-bleed height')
  equal(atlasDialog.includes('--vv-height'), false, 'atlas dialog must NEVER be clipped by --vv-height')
  equal(atlasDialog.includes('--vv-width'), false, 'atlas dialog must NEVER be clipped by --vv-width')
  ok(
    atlasCss.includes('calc(var(--vv-top, 0px) + var(--safe-top) + var(--atlas-top-pad, 12px))'),
    'atlas header must respect --vv-top + --safe-top',
  )
  ok(
    atlasCss.includes('var(--vv-bottom-gap, 0px) + var(--safe-bottom)'),
    'atlas footer buttons must respect --vv-bottom-gap + --safe-bottom',
  )
  ok(
    atlasCss.includes('max(var(--atlas-footer-base, 16px), var(--atlas-footer-clear, 0px))'),
    'atlas footer buttons must share unified --atlas-footer-base and --atlas-footer-clear',
  )
  ok(
    atlasCss.includes('grid-template-columns: 1fr auto 1fr;'),
    'atlas chapter nav must keep #chapter-title strictly centered via symmetric 1fr auto 1fr grid',
  )
  ok(
    html.includes('data-chapter-turn="-1"') && html.includes('data-chapter-turn="1"'),
    'index.html must declare bidirectional top-bar [data-chapter-turn] buttons',
  )
  equal(html.includes('id="chapter-turn"'), false, 'legacy single #chapter-turn button must be removed')
  ok(
    atlasCss.includes("#chart[data-pannable='true'][data-dragging='true']"),
    'atlas grabbing cursor must bind to active drag state (not :active pseudo-class)',
  )
  equal(atlasCss.includes("#chart[data-pannable='true']:active"), false, 'remove :active grabbing cursor')

  // Visual viewport anchoring for overlays
  ok(inputCss.includes('--vv-bottom-gap'), '#input-hints must anchor to --vv-bottom-gap')
  ok(briefingCss.includes('--vv-height'), '#battle-dialog must constrain max-height to --vv-height')
  ok(audioCss.includes('--vv-height'), '#audio-panel must constrain max-height to --vv-height')

  // Anti-double-deduction checks across modules
  equal(
    inputCss.includes('calc(var(--bottom, 16px) + env(safe-area-inset-bottom'),
    false,
    '#input-hints popover must not double-add safe-area-inset-bottom on top of --bottom',
  )
  equal(
    inputCss.includes('calc(var(--vv-bottom-gap, 0px) + var(--bottom'),
    false,
    '#input-hints popover must not double-add --vv-bottom-gap on top of --bottom',
  )
  ok(introCss.includes('var(--vv-top, 0px) + var(--safe-top)'), 'title/splash content must combine --vv-top + --safe-top padding')
  ok(introCss.includes('var(--vv-bottom-gap, 0px) + var(--safe-bottom)'), 'title/splash content & footer must combine --vv-bottom-gap + --safe-bottom')
  ok(introCss.includes('.title-footer'), 'intro.css must style .title-footer')
  ok(
    /@media \(orientation: landscape\)\s*\{\s*:root\[data-vv-compact-h='true'\]/.test(introCss),
    'landscape vv-compact-h title/footer overrides must be scoped to @media (orientation: landscape) to stay symmetric with input.css',
  )
  ok(
    /@media \(orientation: portrait\)\s*\{\s*:root\[data-vv-compact-h='true'\]/.test(introCss),
    'portrait vv-compact-h must have dedicated stacked layout rules for title content and footer',
  )
  const splashContent = introCss.match(/\.splash-content\s*\{[^}]*\}/)?.[0] ?? ''
  ok(splashContent.includes('var(--safe-top)'), '.splash-content must apply --safe-top padding')
  ok(splashContent.includes('var(--safe-bottom)'), '.splash-content must apply --safe-bottom padding')
  ok(splashContent.includes('var(--safe-left)'), '.splash-content must apply --safe-left padding')
  ok(splashContent.includes('var(--safe-right)'), '.splash-content must apply --safe-right padding')
  ok(audioCss.includes('var(--safe-left)'), 'audio panel must use unified --safe-left')
  ok(pwaCss.includes('var(--vv-top, 0px) + var(--safe-top) + 16px'), 'fullscreen-tip must pad by --vv-* + --safe-*')

  // Root & stage overflow/scroll/touch-callout boundaries while preserving scrollable modals
  const htmlBodyBlock = styleCss.match(/html,\s*body\s*\{[^}]*\}/)?.[0] ?? ''
  ok(htmlBodyBlock.includes('overflow: hidden;'), 'html,body must enforce overflow: hidden')
  ok(htmlBodyBlock.includes('overscroll-behavior: none;'), 'html,body must enforce overscroll-behavior: none')
  ok(htmlBodyBlock.includes('touch-action: none;'), 'html,body must enforce touch-action: none')
  ok(htmlBodyBlock.includes('user-select: none;'), 'html,body must enforce user-select: none')
  ok(htmlBodyBlock.includes('-webkit-touch-callout: none;'), 'html,body must enforce -webkit-touch-callout: none')
  ok(mainBlock.includes('overflow: hidden;'), 'main must enforce overflow: hidden')
  ok(audioCss.includes('touch-action: pan-y;'), '#audio-panel must keep touch-action: pan-y for scrolling')
  ok(pwaCss.includes('touch-action: pan-y;'), '#fullscreen-tip card must keep touch-action: pan-y for scrolling')
  ok(briefingCss.includes('touch-action: pan-y;'), '#battle-dialog must keep touch-action: pan-y for scrolling')
  ok(/\.audio-range\s*\{[^}]*height:\s*44px;/s.test(audioCss), '.audio-range must be >= 44px tall')
  const pointerTs = await readFile('src/input/pointer.ts', 'utf8')
  ok(pointerTs.includes('root.ownerDocument ?? root'), 'contextmenu prevention must cover root document')
})

test('visualViewport sync tracks Safari toolbar, sets compact flags, and resizes viewport without rebuilding Battle', () => {
  const props = new Map<string, string>()
  const attrs = new Map<string, string>()
  const docTarget = new FakeTarget()
  const winTarget = new FakeTarget()
  const vvTarget = new FakeTarget()

  const vv = {
    width: 390,
    height: 844,
    offsetTop: 0,
    offsetLeft: 0,
    scale: 1,
    addEventListener: (t: string, fn: () => void) => vvTarget.addEventListener(t, fn),
    removeEventListener: (t: string, fn: () => void) => vvTarget.removeEventListener(t, fn),
  }

  const doc: FullscreenDocumentLike = {
    documentElement: {
      style: {
        setProperty: (k: string, v: string) => {
          props.set(k, v)
        },
        removeProperty: (k: string) => {
          props.delete(k)
        },
      },
      setAttribute: (k: string, v: string) => {
        attrs.set(k, v)
      },
      removeAttribute: (k: string) => {
        attrs.delete(k)
      },
    },
    addEventListener: (t, fn) => docTarget.addEventListener(t, fn),
    removeEventListener: (t, fn) => docTarget.removeEventListener(t, fn),
  }

  const win: FullscreenWindowLike = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: vv,
    addEventListener: (t, fn) => winTarget.addEventListener(t, fn),
    removeEventListener: (t, fn) => winTarget.removeEventListener(t, fn),
  }

  // Wire a live Battle + viewport resize handler to prove resize never rebuilds Battle
  const battle = new Battle()
  let view = viewport(390, 844, 2, { top: 59, bottom: 34 })
  battle.setView(view)
  ok(battle.build('ford', 'bow'))
  ok(battle.launch())
  waitForContact(battle)
  for (let i = 0; i < 5; i++) battle.update(0.1)
  const timeBeforeResize = battle.time
  ok(timeBeforeResize > 0)
  const battleRef = battle
  let resizes = 0
  let lastLayout = waveMarkerLayout(view)

  const controller = createFullscreenController({
    doc,
    win,
    onResize: () => {
      resizes++
      view = viewport(vv.width, vv.height, 2, { top: 0, bottom: 0 })
      battle.setView(view)
      lastLayout = waveMarkerLayout(view)
      // Verify live battle towers still map cleanly into the resized viewport
      for (const site of sites) {
        const sp = view.screen(site)
        ok(sp.x >= 0 && sp.x <= view.width && sp.y >= 0 && sp.y <= view.height)
      }
      equal(battle, battleRef)
    },
  })

  equal(props.size, 0)
  equal(attrs.has('data-vv-portrait-compact'), false)

  // Simulate Safari toolbar expanding (390x844 layout -> vv 390x664, offsetTop 12)
  vv.height = 664
  vv.offsetTop = 12
  vvTarget.dispatch('resize')
  equal(resizes, 1)
  deepEqual(Object.fromEntries(props), {
    '--vv-width': '390px',
    '--vv-height': '664px',
    '--vv-top': '12px',
    '--vv-left': '0px',
    '--vv-right-gap': '0px',
    '--vv-bottom-gap': '168px',
  })
  equal(attrs.get('data-vv-portrait-compact'), 'true')
  equal(view.height, 664)
  ok(lastLayout.bounds.bottom <= 664)
  const hud664 = defaultHudObstacles(view)
  equal(
    rectsOverlap(lastLayout.badge, {
      left: hud664.powers.left - 8,
      top: hud664.powers.top - 8,
      right: hud664.powers.right + 8,
      bottom: hud664.powers.bottom + 8,
    }),
    false,
  )

  // Simulate short landscape visualViewport (844x390 layout -> vv 844x280, offsetTop 6)
  win.innerWidth = 844
  win.innerHeight = 390
  vv.width = 844
  vv.height = 280
  vv.offsetTop = 6
  vvTarget.dispatch('scroll')
  equal(resizes, 2)
  equal(props.get('--vv-bottom-gap'), '104px')
  equal(attrs.get('data-vv-ultra-short'), 'true')
  equal(attrs.get('data-vv-short'), 'true')
  equal(attrs.get('data-vv-compact-h'), 'true')

  // Pinch-zoom clears --vv-* and flags
  vv.scale = 1.5
  syncVisualViewport({ doc, win })
  equal(props.size, 0)
  equal(attrs.size, 0)

  // Battle instance & simulation state intact across all viewport changes
  equal(battle, battleRef)
  equal(battle.wave, 1)
  ok(battle.gold >= 180)
  ok(battle.built.has('ford'))
  battle.update(0.5)
  ok(battle.time >= timeBeforeResize + 0.49)
  controller.destroy()
})

test('syncVisualViewport handles iOS standalone bottom-chin recovery, iPad Split View guard, and Safari floating bottom bar', () => {
  const makeEnv = (opts: {
    innerWidth: number
    innerHeight: number
    screenWidth: number
    screenHeight: number
    rootWidth?: number
    rootHeight?: number
    vvWidth?: number
    vvHeight?: number
    vvTop?: number
    standalone: boolean
    userAgent: string
  }) => {
    const props = new Map<string, string>()
    const attrs = new Map<string, string>()
    const doc: FullscreenDocumentLike = {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => {
            props.set(k, v)
          },
          removeProperty: (k: string) => {
            props.delete(k)
          },
        },
        setAttribute: (k: string, v: string) => {
          attrs.set(k, v)
        },
        removeAttribute: (k: string) => {
          attrs.delete(k)
        },
        getBoundingClientRect: () => ({
          width: opts.rootWidth ?? opts.innerWidth,
          height: opts.rootHeight ?? opts.innerHeight,
        }),
      },
      addEventListener() {},
      removeEventListener() {},
    }
    const win: FullscreenWindowLike = {
      innerWidth: opts.innerWidth,
      innerHeight: opts.innerHeight,
      screen: { width: opts.screenWidth, height: opts.screenHeight },
      matchMedia: (q) => ({ matches: opts.standalone && q.includes('standalone') }),
      visualViewport: {
        width: opts.vvWidth ?? opts.innerWidth,
        height: opts.vvHeight ?? opts.innerHeight,
        offsetTop: opts.vvTop ?? 0,
        offsetLeft: 0,
        scale: 1,
        addEventListener() {},
        removeEventListener() {},
      },
      addEventListener() {},
      removeEventListener() {},
    }
    const nav = { userAgent: opts.userAgent, standalone: opts.standalone }
    return { doc, win, nav, props, attrs }
  }

  const iosUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'

  // 1. iOS standalone WebKit bottom-chin shrink (screen 393x852, WebKit reports 393x750):
  // sets data-standalone="true", sets --ios-standalone-h: 852px, clears --vv-* gaps!
  const iphoneStandalone = makeEnv({
    innerWidth: 393,
    innerHeight: 750,
    screenWidth: 393,
    screenHeight: 852,
    rootWidth: 393,
    rootHeight: 750,
    vvWidth: 393,
    vvHeight: 750,
    standalone: true,
    userAgent: iosUa,
  })
  syncVisualViewport(iphoneStandalone)
  equal(iphoneStandalone.attrs.get('data-standalone'), 'true')
  equal(iphoneStandalone.props.get('--ios-standalone-h'), '852px')
  equal(iphoneStandalone.props.has('--vv-bottom-gap'), false)
  equal(iphoneStandalone.props.has('--vv-top'), false)
  equal(iphoneStandalone.attrs.has('data-vv-portrait-compact'), false)

  // Calling syncVisualViewport again after CSS applied 852px to rootRect stays idempotent (no oscillation!)
  iphoneStandalone.doc.documentElement!.getBoundingClientRect = () => ({ width: 393, height: 852 })
  syncVisualViewport(iphoneStandalone)
  equal(iphoneStandalone.props.get('--ios-standalone-h'), '852px')
  equal(iphoneStandalone.props.has('--vv-bottom-gap'), false)

  // 2. iOS standalone landscape (screen 393x852 rotated -> 852x393, WebKit reports 852x350)
  const iphoneLandscapeStandalone = makeEnv({
    innerWidth: 852,
    innerHeight: 350,
    screenWidth: 393,
    screenHeight: 852,
    vvWidth: 852,
    vvHeight: 350,
    standalone: true,
    userAgent: iosUa,
  })
  syncVisualViewport(iphoneLandscapeStandalone)
  equal(iphoneLandscapeStandalone.props.get('--ios-standalone-h'), '393px')
  equal(iphoneLandscapeStandalone.props.has('--vv-bottom-gap'), false)

  // 3. iPad Split View guard: width mismatch (500 vs 1024/768) MUST NOT set --ios-standalone-h
  const ipadSplit = makeEnv({
    innerWidth: 500,
    innerHeight: 700,
    screenWidth: 768,
    screenHeight: 1024,
    vvWidth: 500,
    vvHeight: 700,
    standalone: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  })
  syncVisualViewport(ipadSplit)
  equal(ipadSplit.attrs.get('data-standalone'), 'true')
  equal(ipadSplit.props.has('--ios-standalone-h'), false)

  // 4. Non-standalone Safari floating bottom bar: root 100lvh = 844, vv.height = 730 -> sets --vv-bottom-gap: 114px
  const safariBar = makeEnv({
    innerWidth: 390,
    innerHeight: 730,
    screenWidth: 390,
    screenHeight: 844,
    rootWidth: 390,
    rootHeight: 844,
    vvWidth: 390,
    vvHeight: 730,
    vvTop: 0,
    standalone: false,
    userAgent: iosUa,
  })
  syncVisualViewport(safariBar)
  equal(safariBar.attrs.has('data-standalone'), false)
  equal(safariBar.props.has('--ios-standalone-h'), false)
  equal(safariBar.props.get('--vv-bottom-gap'), '114px')
  equal(safariBar.props.get('--vv-height'), '730px')
})

test('inspectFullBleedImage rejects 5px root border, 24px single-side black bar, and flat monochrome canvas', () => {
  const w = 120
  const h = 200
  const makeRich = () => {
    const pixels = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        pixels[i] = 40 + ((x * 3 + y) % 140)
        pixels[i + 1] = 80 + ((x + y * 2) % 120)
        pixels[i + 2] = 50 + ((x * 2 + y * 3) % 130)
        pixels[i + 3] = 255
      }
    }
    return { width: w, height: h, pixels }
  }
  const paintRect = (img: { width: number; height: number; pixels: Uint8Array }, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * img.width + x) * 4
        img.pixels[i] = rgb[0]
        img.pixels[i + 1] = rgb[1]
        img.pixels[i + 2] = rgb[2]
      }
    }
  }

  // Positive control passes even with zero insets
  const rich = makeRich()
  const stats = inspectFullBleedImage(rich, { width: w, height: h, insets: { top: 0, bottom: 0 }, scene: 'battle', label: 'pos' })
  ok(stats.interior.uniqueBins >= 12)

  // Negative 1: 5px root obsidian border around all 4 sides
  const border5 = makeRich()
  paintRect(border5, 0, 0, w, 5, [0x14, 0x0e, 0x0e])
  paintRect(border5, 0, h - 5, w, h, [0x14, 0x0e, 0x0e])
  paintRect(border5, 0, 0, 5, h, [0x14, 0x0e, 0x0e])
  paintRect(border5, w - 5, 0, w, h, [0x14, 0x0e, 0x0e])
  throws(() => inspectFullBleedImage(border5, { width: w, height: h, insets: { top: 20, bottom: 16 }, scene: 'battle', label: 'neg-5px' }))

  // Negative 2: 24px black bar only on left side (even with left inset = 0)
  const leftBar = makeRich()
  paintRect(leftBar, 0, 0, 24, h, [0, 0, 0])
  throws(() => inspectFullBleedImage(leftBar, { width: w, height: h, insets: { top: 20, bottom: 16 }, scene: 'battle', label: 'neg-left24' }))

  // Negative 3: flat all-gray canvas (non-fallback color)
  const flatGray = makeRich()
  paintRect(flatGray, 0, 0, w, h, [77, 77, 77])
  throws(() => inspectFullBleedImage(flatGray, { width: w, height: h, insets: { top: 20, bottom: 16 }, scene: 'battle', label: 'neg-gray' }))
})

test('computeAtlasPanClamp immediately reclamps panned markers when safe area swaps from right:47 to left:47', () => {
  // 568x320 with inset:-4% -> chart headroom x=22.72, y=12.8
  const chartLimit = { x: 22.72, y: 12.8 }
  const markers = [
    { left: 60.19, top: 130, right: 139.75, bottom: 220 }, // stage-01
    { left: 244, top: 86, right: 324, bottom: 176 }, // stage-02
    { left: 428.25, top: 124, right: 507.81, bottom: 214 }, // stage-03
  ]
  const backRight = { left: 443, top: 245, right: 511, bottom: 289 }

  // 1. Under right:47, bottom:21, drag to bottom-left extreme (-22.72, +12.8)
  const safeRightOnly = { left: 0, top: 0, right: 521, bottom: 299 }
  const panned = computeAtlasPanClamp({ x: -145, y: 87 }, chartLimit, safeRightOnly, markers, backRight)
  ok(panned.x < -20, 'under left:0, panning left reaches chart headroom')
  ok(markers[0]!.left + panned.x < 47, 'pre-swap marker sits in 0..47 left zone')

  // 2. Swap safe area to left:47, bottom:21 (same total width, no resize, no further drag)
  const safeLeftOnly = { left: 47, top: 0, right: 568, bottom: 299 }
  const backLeft = { left: 490, top: 245, right: 558, bottom: 289 }
  const reclamped = computeAtlasPanClamp(panned, chartLimit, safeLeftOnly, markers, backLeft)
  for (const m of markers) {
    ok(m.left + reclamped.x >= 47 - 1e-6, `marker left ${m.left + reclamped.x} must be >= 47`)
    ok(m.right + reclamped.x <= 568 + 1e-6, `marker right ${m.right + reclamped.x} must be <= 568`)
    ok(m.bottom + reclamped.y <= 299 + 1e-6, `marker bottom ${m.bottom + reclamped.y} must be <= 299`)
  }

  // 3. computeAtlasPanRange reports pannable=false when safe area eliminates effective movable span
  const pannableRange = computeAtlasPanRange(chartLimit, safeLeftOnly, markers, backLeft)
  equal(pannableRange.pannable, true, 'pan headroom with markers inside safe area is pannable')
  const zeroRange = computeAtlasPanRange(
    { x: 0, y: 0 },
    { left: 0, top: 0, right: 1280, bottom: 720 },
    markers,
    null,
  )
  equal(zeroRange.pannable, false, 'fit-to-viewport chart is not pannable')
  const squeezedRange = computeAtlasPanRange(
    { x: 20, y: 0 },
    { left: 60, top: 0, right: 508, bottom: 320 },
    markers,
    null,
  )
  equal(squeezedRange.pannable, false, 'safe area squeezing markers to <= 1px span disables panning')

  // 4. Portrait 390x844 (top:59, bottom:34) keeps stage-01/04 star bar strictly above visible bottom-left #chapter-turn
  const portraitSafe = { left: 0, top: 59, right: 390, bottom: 810 }
  const portraitMarkers = [
    { left: 68.67, top: 612, right: 138.48, bottom: 696 }, // stage-01/04 with star bar at rest
    { left: 230, top: 430, right: 300, bottom: 514 },
    { left: 85, top: 220, right: 155, bottom: 304 },
  ]
  const chapterTurn = { left: 17, top: 712, right: 104.72, bottom: 756 }
  const mapBack = { left: 306, top: 712, right: 374, bottom: 756 }
  const dragged = computeAtlasPanClamp(
    { x: -85, y: 85 },
    { x: 15.6, y: 33.76 },
    portraitSafe,
    portraitMarkers,
    [mapBack, chapterTurn],
  )
  ok(
    portraitMarkers[0]!.bottom + dragged.y <= chapterTurn.top - 4 + 1e-6,
    `star bar bottom ${portraitMarkers[0]!.bottom + dragged.y} must stay >= 4px above #chapter-turn top ${chapterTurn.top}`,
  )
})

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

test('waveMarkerLayout maintains 0 overlap with all 4 classes across 14 stages and 49 viewports', () => {
  const cases: readonly { name: string; w: number; h: number; dpr: number; insets?: SafeInsets }[] = [
    { name: '320x568-0', w: 320, h: 568, dpr: 2 },
    { name: '320x568-safe', w: 320, h: 568, dpr: 2, insets: { top: 20, bottom: 16 } },
    { name: '320x568-notch', w: 320, h: 568, dpr: 2, insets: { top: 44, bottom: 34 } },
    { name: '390x844-0', w: 390, h: 844, dpr: 2 },
    { name: '390x844-safe', w: 390, h: 844, dpr: 2, insets: { top: 59, bottom: 34 } },
    { name: '390x664-0', w: 390, h: 664, dpr: 2 },
    { name: '390x664-safe', w: 390, h: 664, dpr: 2, insets: { top: 59, bottom: 34 } },
    { name: '568x280-0', w: 568, h: 280, dpr: 2 },
    { name: '568x280-sym47', w: 568, h: 280, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '568x280-r47', w: 568, h: 280, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '568x280-l47', w: 568, h: 280, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '568x320-0', w: 568, h: 320, dpr: 2 },
    { name: '568x320-24', w: 568, h: 320, dpr: 2, insets: { left: 24, right: 24, bottom: 12 } },
    { name: '568x320-sym47', w: 568, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '568x320-r47', w: 568, h: 320, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '568x320-l47', w: 568, h: 320, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '640x280-0', w: 640, h: 280, dpr: 2 },
    { name: '640x280-sym47', w: 640, h: 280, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '640x280-r47', w: 640, h: 280, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '640x280-l47', w: 640, h: 280, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '640x320-0', w: 640, h: 320, dpr: 2 },
    { name: '640x320-sym47', w: 640, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '640x320-r47', w: 640, h: 320, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '640x320-l47', w: 640, h: 320, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '641x280-0', w: 641, h: 280, dpr: 2 },
    { name: '641x280-sym47', w: 641, h: 280, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '641x280-r47', w: 641, h: 280, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '641x280-l47', w: 641, h: 280, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '641x320-0', w: 641, h: 320, dpr: 2 },
    { name: '641x320-sym47', w: 641, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '641x320-r47', w: 641, h: 320, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '641x320-l47', w: 641, h: 320, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '667x320-0', w: 667, h: 320, dpr: 2 },
    { name: '667x320-sym47', w: 667, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '667x320-r47', w: 667, h: 320, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '667x320-l47', w: 667, h: 320, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '844x320-0', w: 844, h: 320, dpr: 2 },
    { name: '844x320-sym47', w: 844, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '844x320-r47', w: 844, h: 320, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '844x320-l47', w: 844, h: 320, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '844x320-sym59', w: 844, h: 320, dpr: 2, insets: { left: 59, right: 59, bottom: 21 } },
    { name: '844x390-0', w: 844, h: 390, dpr: 2 },
    { name: '844x390-sym47', w: 844, h: 390, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '844x390-r47', w: 844, h: 390, dpr: 2, insets: { right: 47, bottom: 21 } },
    { name: '844x390-l47', w: 844, h: 390, dpr: 2, insets: { left: 47, bottom: 21 } },
    { name: '844x390-sym59', w: 844, h: 390, dpr: 2, insets: { left: 59, right: 59, bottom: 21 } },
    { name: '768x1024-0', w: 768, h: 1024, dpr: 2 },
    { name: '768x1024-safe', w: 768, h: 1024, dpr: 2, insets: { top: 24, bottom: 20 } },
    { name: '1280x720-0', w: 1280, h: 720, dpr: 1 },
  ]

  const stageEntries = [...storyIds, ...secrets].map((id) => [id, playableStages[id]!.field] as const)
  const ids = stageEntries.flatMap(([, f]) => f.sites.map(({ id }) => id))
  equal(ids.length, 102)
  equal(new Set(ids).size, ids.length)
  equal(new Set(stageEntries.map(([, f]) => JSON.stringify(f.route))).size, 14)
  equal(
    storyIds.reduce((sum, id) => sum + stages[id]!.field.sites.length, 0),
    90,
    'expected 90 total tower sites across all 12 stages',
  )
  // stage-08 Rotmire Causeway dry-bank abutments and road clearance > 74
  const s8 = stages['stage-08']!.field
  ok(s8.bridge, 'stage-08 must define Rotmire Causeway bridge')
  for (const x of [-96, 96])
    for (const y of [-36, 36]) {
      const footing = point(s8.bridge!.x + x, s8.bridge!.y + y)
      ok(s8.stream.every((p) => distance(p, footing) > 72 * p.widthScale + 22), `s8 footing ${x},${y} wet`)
    }
  for (const [id, f] of stageEntries) {
    for (const site of f.sites) {
      const clearance = distance(site, f.nearestRoad(site))
      // Pin the pre-existing 0.5.0 exception without changing a story replay.
      if (id === 'stage-02' && site.id === 'quay') ok(Math.abs(clearance - 68.9292195762) < 1e-6)
      else ok(clearance > 74, `${id}/${site.id} road distance`)
    }
  }
  let checked = 0

  for (const [stageId, field] of stageEntries) {
    for (const c of cases) {
      checked++
      const view = viewport(c.w, c.h, c.dpr, c.insets)
      const opts = markerAvoidance(view, field)
      const layout = waveMarkerLayout(view, field.sites, opts)
      const markerPt = waveMarker(view, field.sites, opts)
      const tag = `${stageId}@${c.name}`

      // Single coordinate source: waveMarker delegates directly to waveMarkerLayout
      equal(markerPt.x, layout.x, `${tag} waveMarker x matches waveMarkerLayout`)
      equal(markerPt.y, layout.y, `${tag} waveMarker y matches waveMarkerLayout`)

      // a) Joint bounds strictly inside view.safe and 0 overlap with header & top-right utility
      ok(layout.bounds.left >= view.safe.left - 1e-6, `${tag} bounds.left ${layout.bounds.left} < safe.left ${view.safe.left}`)
      ok(layout.bounds.top >= view.safe.top - 1e-6, `${tag} bounds.top ${layout.bounds.top} < safe.top ${view.safe.top}`)
      ok(layout.bounds.right <= view.safe.right + 1e-6, `${tag} bounds.right ${layout.bounds.right} > safe.right ${view.safe.right}`)
      ok(layout.bounds.bottom <= view.safe.bottom + 1e-6, `${tag} bounds.bottom ${layout.bounds.bottom} > safe.bottom ${view.safe.bottom}`)

      const overlapsMarker = (r: Rect) => rectsOverlap(layout.badge, r) || rectsOverlap(layout.pillBox, r)
      const hud = defaultHudObstacles(view)
      equal(overlapsMarker(hud.header), false, `${tag} overlaps header`)
      equal(overlapsMarker(hud.utility), false, `${tag} overlaps utility medallions`)
      if (isSecret(stageId) || stageId >= 'stage-10') {
        const hero = view.screen(field.onRoad(field.routeLength * field.startFraction))
        if (isSecret(stageId)) {
          const pads = field.sites.map((s) => ({ ...view.screen(s), radius: Math.max(23, 39 * view.scale) }))
          const extra = landmarks(view, field.theme).map((spot) => ({ ...spot.screen, radius: 22.5 }))
          const boxes = [...pads, ...extra, { ...hero, y: hero.y - 14 * view.scale, radius: 22 }]
          for (const [i, p] of boxes.entries()) {
            for (const q of boxes.slice(0, i))
              ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) >= p.radius + q.radius, `${c.name}: tap conflict`)
            const hit = { left: p.x - p.radius, right: p.x + p.radius, top: p.y - p.radius, bottom: p.y + p.radius }
            ok(!overlapsMarker(hit) && !Object.values(hud).some((r) => rectsOverlap(hit, r)), `${c.name}: UI conflict`)
          }
        }
        const targets = [
          ...field.sites.map((s) => ({ id: s.id, ...view.screen(s) })),
          ...landmarks(view, field.theme).map((s) => ({ id: s.key, ...s.screen })),
          { id: 'hero', ...hero },
        ]
        for (const [i, p] of targets.entries()) {
          const box = { left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 }
          ok(box.left >= view.safe.left && box.right <= view.safe.right &&
            box.top >= view.safe.top && box.bottom <= view.safe.bottom, `${tag} ${p.id} outside safe area`)
          for (const [name, rect] of Object.entries(hud))
            ok(!rectsOverlap(box, rect), `${tag} ${p.id} overlaps ${name}`)
          for (const q of targets.slice(0, i))
            ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) >= 44, `${tag} ${p.id} overlaps ${q.id}`)
        }
        for (const [kind, right, top] of [
          ['beetle', 48, 48], ['golem', 48, 68], ['shard', 48, 48], ['boss_valkorn', 76, 136],
        ] as const) {
          const p = view.screen(field.onRoad(entrance(view)(kind)))
          const reach = (view.portrait ? top : right) * unitScale(view) * view.scale
          ok(view.portrait ? p.y - reach > view.height : p.x + reach < 0, `${tag} ${kind} visible at spawn`)
        }
      }

      // b) >= 8px clearance from bottom-left #powers
      const powersPadded: Rect = {
        left: hud.powers.left - 8,
        top: hud.powers.top - 8,
        right: hud.powers.right + 8,
        bottom: hud.powers.bottom + 8,
      }
      equal(overlapsMarker(powersPadded), false, `${tag} violates 8px clearance from #powers`)

      // c) 0 overlap with all stage tower pads' 44x44 hitboxes
      for (const site of field.sites) {
        const sp = view.screen(site)
        const siteBox: Rect = { left: sp.x - 22, top: sp.y - 22, right: sp.x + 22, bottom: sp.y + 22 }
        equal(overlapsMarker(siteBox), false, `${tag} overlaps tower pad ${site.id}`)
      }

      // d) 0 overlap with Kaelen initial spawn 44x44 (foot & hit-center y - 14*scale) & all stage landmarks 44x44
      const heroStart = view.screen(field.onRoad(field.routeLength * field.startFraction))
      for (const [label, cy] of [
        ['foot', heroStart.y],
        ['hit-center', heroStart.y - 14 * view.scale],
      ] as const) {
        const heroBox: Rect = {
          left: heroStart.x - 22,
          top: cy - 22,
          right: heroStart.x + 22,
          bottom: cy + 22,
        }
        equal(overlapsMarker(heroBox), false, `${tag} overlaps Kaelen initial ${label}`)
      }

      for (const spot of landmarks(view, field.theme)) {
        const lmBox: Rect = {
          left: spot.screen.x - 22,
          top: spot.screen.y - 22,
          right: spot.screen.x + 22,
          bottom: spot.screen.y + 22,
        }
        equal(overlapsMarker(lmBox), false, `${tag} overlaps landmark ${spot.key}`)
      }

      // e) 0 overlap with combat-line foe path (x=74..85, y=413) & hero stationed at approach start (85, 413)
      // Enforced across all viewports with feasible approach corridor (including 568x320-l47/r47, 640/641x280, 844x320, 844x390, all portraits).
      if (c.name === '568x320-l47' || c.name === '568x320-r47' || c.w >= 640 || view.portrait) {
        const lineR = Math.max(8, 20 * view.scale)
        for (const wx of [74, 80, 85]) {
          const rp = view.screen(point(wx, spawn.y))
          const foeBox: Rect = { left: rp.x - lineR, top: rp.y - lineR, right: rp.x + lineR, bottom: rp.y + lineR }
          equal(overlapsMarker(foeBox), false, `${tag} overlaps combat line x=${wx}`)
        }
        const entryHero = view.screen(point(spawn.x, spawn.y))
        const entryHeroBox: Rect = {
          left: entryHero.x - 22,
          top: entryHero.y - 14 * view.scale - 22,
          right: entryHero.x + 22,
          bottom: entryHero.y - 14 * view.scale + 22,
        }
        equal(overlapsMarker(entryHeroBox), false, `${tag} overlaps hero stationed at approach start (85, 413)`)
      }

      // Dry-bank & approach side invariants
      ok(view.world(point(layout.x, layout.y)).x < spawn.x, `${tag} must stay on approach side (< spawn.x)`)
      for (const s of field.stream) {
        const bank = 72 * s.widthScale * view.scale
        ok(distance(point(layout.x, layout.y), view.screen(s)) > 23 + bank, `${tag} must stay dry of creek`)
      }

      // Expanded #scout panel (both ready & early variants) maintains strict 0 overlap with all 4 classes & #incoming
      for (const variant of ['ready', 'early'] as const) {
        const scout = scoutPanelLayout(view, field.sites, { ...opts, incoming: layout, variant })
        const stag = `${tag}[scout:${variant}]`
        ok(scout.bounds.left >= view.safe.left - 1e-6, `${stag} left outside safe`)
        ok(scout.bounds.top >= view.safe.top - 1e-6, `${stag} top outside safe`)
        ok(scout.bounds.right <= view.safe.right + 1e-6, `${stag} right outside safe`)
        ok(scout.bounds.bottom <= view.safe.bottom + 1e-6, `${stag} bottom outside safe`)
        equal(rectsOverlap(scout.bounds, hud.header), false, `${stag} overlaps header`)
        equal(rectsOverlap(scout.bounds, hud.utility), false, `${stag} overlaps utility`)
        equal(rectsOverlap(scout.bounds, hud.powers), false, `${stag} overlaps #powers`)
        equal(rectsOverlap(scout.bounds, layout.badge), false, `${stag} overlaps #incoming badge`)
        equal(rectsOverlap(scout.bounds, layout.pillBox), false, `${stag} overlaps #incoming pill`)
        for (const box of opts.obstacles ?? [])
          equal(rectsOverlap(scout.bounds, box), false, `${stag} overlaps full tower target`)
        for (const site of field.sites) {
          const sp = view.screen(site)
          const siteBox: Rect = { left: sp.x - 22, top: sp.y - 22, right: sp.x + 22, bottom: sp.y + 22 }
          equal(rectsOverlap(scout.bounds, siteBox), false, `${stag} overlaps tower pad ${site.id}`)
        }
        for (const [label, cy] of [
          ['foot', heroStart.y],
          ['hit-center', heroStart.y - 14 * view.scale],
        ] as const) {
          const heroBox: Rect = { left: heroStart.x - 22, top: cy - 22, right: heroStart.x + 22, bottom: cy + 22 }
          equal(rectsOverlap(scout.bounds, heroBox), false, `${stag} overlaps Kaelen ${label}`)
        }
        for (const spot of landmarks(view, field.theme)) {
          const lmBox: Rect = {
            left: spot.screen.x - 22,
            top: spot.screen.y - 22,
            right: spot.screen.x + 22,
            bottom: spot.screen.y + 22,
          }
          equal(rectsOverlap(scout.bounds, lmBox), false, `${stag} overlaps landmark ${spot.key}`)
        }
      }
    }
  }
  equal(checked, 14 * 49)
})

test('WaveScoutState enforces touch 2-step arming (including after mouse hover & #speed dismiss), non-launching dismiss, and direct mouse/keys launch', () => {
  const s = new WaveScoutState()

  // Touch: 1st tap opens & arms (never launches), outside dismiss closes without launch
  equal(s.clickIncoming('touch', 'touch'), 'open')
  equal(s.open, true)
  equal(s.armed, true)
  equal(s.dismiss(), true)
  equal(s.open, false)
  equal(s.armed, false)
  equal(s.dismiss(), false)

  // P1 regression: mouse hover opens unarmed (open=true, armed=false) -> 1st touch tap MUST arm without launching!
  equal(s.hoverEnter('mouse'), true)
  equal(s.open, true)
  equal(s.armed, false)
  equal(s.clickIncoming('touch', 'touch'), 'open')
  equal(s.open, true)
  equal(s.armed, true)
  // 2nd touch tap now launches
  equal(s.clickIncoming('touch', 'touch'), 'launch')
  equal(s.open, false)
  equal(s.armed, false)

  // P2 regression: dismiss (e.g. clicking #speed while armed) disarms so next touch tap only re-arms
  equal(s.clickIncoming('touch', 'touch'), 'open')
  equal(s.armed, true)
  equal(s.dismiss(), true)
  equal(s.armed, false)
  equal(s.clickIncoming('touch', 'touch'), 'open')
  equal(s.armed, true)
  equal(s.clickIncoming('touch', 'touch'), 'launch')

  // Touch: 1st tap opens -> tap #summon inside #scout launches & closes
  equal(s.clickIncoming('touch', 'touch'), 'open')
  equal(s.clickSummon(), 'launch')
  equal(s.open, false)
  equal(s.armed, false)

  // Touch hover events are ignored
  equal(s.hoverEnter('touch'), false)
  equal(s.open, false)

  // Mouse: hover opens unarmed, leave closes; direct click launches immediately
  equal(s.hoverEnter('mouse'), true)
  equal(s.open, true)
  equal(s.armed, false)
  equal(s.hoverLeave('mouse'), true)
  equal(s.open, false)
  equal(s.hoverEnter('mouse'), true)
  equal(s.clickIncoming('mouse', 'mouse'), 'launch')
  equal(s.open, false)

  // Keys/gamepad fallback launches directly
  equal(s.clickIncoming('', 'keys'), 'launch')
  equal(s.clickIncoming('', 'gamepad'), 'launch')
})

test('#15+#19 integration: asymmetric safe areas and side swaps align entrance(view) to physical visible.left, keep constant enemy speed, and extend approach road past furthest spawn', () => {
  const configs: readonly { name: string; w: number; h: number; dpr: number; insets?: SafeInsets }[] = [
    { name: 'ultrawide-2400x320-l120', w: 2400, h: 320, dpr: 2, insets: { left: 120, right: 0, bottom: 21 } },
    { name: 'ultrawide-2400x320-r120', w: 2400, h: 320, dpr: 2, insets: { left: 0, right: 120, bottom: 21 } },
    { name: 'ultrawide-2400x320-sym120', w: 2400, h: 320, dpr: 2, insets: { left: 120, right: 120, bottom: 21 } },
    { name: 'landscape-844x390-sym59', w: 844, h: 390, dpr: 2, insets: { left: 59, right: 59, bottom: 21 } },
    { name: 'landscape-844x320-r47', w: 844, h: 320, dpr: 2, insets: { left: 0, right: 47, bottom: 21 } },
    { name: 'landscape-844x320-l47', w: 844, h: 320, dpr: 2, insets: { left: 47, right: 0, bottom: 21 } },
    { name: 'portrait-390x844-safe', w: 390, h: 844, dpr: 2, insets: { top: 59, bottom: 34 } },
    { name: 'portrait-320x568-safe', w: 320, h: 568, dpr: 2, insets: { top: 20, bottom: 16 } },
    { name: 'tall-320x2400-safe', w: 320, h: 2400, dpr: 2, insets: { top: 59, bottom: 90 } },
  ]
  const allKinds = Object.keys(foes) as FoeKind[]

  for (const c of configs) {
    const view = viewport(c.w, c.h, c.dpr, c.insets)
    const reach = Math.max(view.width, view.height) / view.scale + 320
    const outerX = approachOuterX(reach, view.visible.left)
    const startOf = entrance(view)

    // Physical canvas outer edge aligns exactly with view.visible.left (never double-deducting safe insets)
    const physicalEdgeWorldX = view.world(point(0, view.height)).x
    ok(
      Math.abs(physicalEdgeWorldX - view.visible.left) < 1e-6,
      `${c.name}: physical edge ${physicalEdgeWorldX} != visible.left ${view.visible.left}`,
    )

    // Approach road extends at least to view.visible.left - 40 AND covers furthest boss offscreen spawn
    ok(
      outerX <= view.visible.left - 40 + 1e-6,
      `${c.name}: approachOuterX ${outerX} must be <= visible.left - 40 (${view.visible.left - 40})`,
    )
    const furthestSpawnWorldX = Math.min(...allKinds.map((k) => spawn.x + startOf(k)))
    ok(
      outerX <= furthestSpawnWorldX + 1e-6,
      `${c.name}: approachOuterX ${outerX} must cover furthest boss spawn ${furthestSpawnWorldX}`,
    )

    // Fixed x = 74 (entryProgress = -11) combat line, world/screen roundtrip, and normal per-kind constant march speed
    equal(entryX, 74)
    equal(entryProgress, -11)
    const entry = stages['stage-01']!.field.onRoad(entryProgress)
    ok(distance(view.world(view.screen(entry)), entry) < 1e-8, `${c.name}: view.world(view.screen(entry)) roundtrip`)
    for (const kind of allKinds) {
      const p0 = startOf(kind)
      const worldStartX = spawn.x + p0
      ok(
        worldStartX < view.visible.left - 1 / view.scale + 1e-6,
        `${c.name} ${kind}: spawn ${worldStartX} must start beyond physical visible.left ${view.visible.left}`,
      )
      const ticks = marchTicks(kind, view)
      const stride = foes[kind].speed * step
      ok(p0 + (ticks - 1) * stride < entryProgress, `${c.name} ${kind}: crosses early`)
      ok(p0 + ticks * stride >= entryProgress, `${c.name} ${kind}: fails to cross at marchTicks`)
      ok(unitScale(view) >= 1 && unitScale(view) <= 1.44)
    }

    // Battle respects awaitingFirstEnemy until the tick after the final approach stride reaches entryX = 74
    const game = new Battle()
    game.setView(view)
    ok(game.launch())
    const impTicks = marchTicks('imp', view)
    for (let i = 0; i < impTicks; i++) game.update(step)
    equal(game.awaitingFirstEnemy, true, `${c.name}: should stay awaiting during opening approach strides`)
    equal(game.time, 0, `${c.name}: combat clock stays 0 during opening march`)
    game.update(step)
    equal(game.awaitingFirstEnemy, false, `${c.name}: should activate on first combat tick after marchTicks`)
    ok(game.enemies[0]!.pos.x >= entryX - 1e-6, `${c.name}: first active enemy crossed x=74`)
  }
})

test('ringMenuLayout keeps action buttons and prices inside the safe area and clear of HUD across all 14 stages', () => {
  const configs: readonly { name: string; w: number; h: number; dpr: number; insets?: SafeInsets }[] = [
    { name: '568x320-L47-B34', w: 568, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 34 } },
    { name: '568x320-L47-B21', w: 568, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '568x320-L24-B12', w: 568, h: 320, dpr: 2, insets: { left: 24, right: 24, bottom: 12 } },
    { name: '320x568-T20-B16', w: 320, h: 568, dpr: 2, insets: { top: 20, bottom: 16 } },
    { name: '641x280-L47-B21', w: 641, h: 280, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '844x390-L47-B21', w: 844, h: 390, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '390x844-T47-B34', w: 390, h: 844, dpr: 2, insets: { top: 47, bottom: 34 } },
    { name: '1280x720', w: 1280, h: 720, dpr: 1 },
  ]
  const slotSets: readonly { label: string; slots: (compact: boolean) => RingButtonSlot[] }[] = [
    {
      label: 'empty',
      slots: () => [
        { leftPct: 11.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: 88.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: 11.5, topPct: 88.5, hasPriceTag: true },
        { leftPct: 88.5, topPct: 88.5, hasPriceTag: true },
      ],
    },
    {
      label: 'lv1-camp',
      slots: (compact) => [
        { leftPct: 50, topPct: -3, hasPriceTag: true },
        { leftPct: compact ? -3 : 50, topPct: compact ? 67 : 103, hasPriceTag: true },
        { leftPct: 103, topPct: compact ? 67 : 50, hasPriceTag: true },
      ],
    },
    {
      label: 'lv3-camp',
      slots: (compact) => [
        { leftPct: 11.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: 88.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: compact ? -3 : 50, topPct: compact ? 67 : 103, hasPriceTag: true },
        { leftPct: 103, topPct: 67, hasPriceTag: true },
      ],
    },
  ]

  for (const c of configs) {
    const view = viewport(c.w, c.h, c.dpr, c.insets)
    const { header, utility } = defaultHudObstacles(view)
    for (const [stageId, stage] of Object.entries(playableStages)) {
      for (const site of stage.field.sites) {
        const center = view.screen(site)
        const compact = view.safe.height < 430 || center.y > view.safe.bottom - 160
        for (const set of slotSets) {
          const layout = ringMenuLayout(view, center, {
            compact,
            slots: set.slots(compact),
            obstacles: [header, utility],
          })
          for (const rect of layout.buttonRects) {
            ok(
              rect.left >= view.safe.left - 0.1 &&
                rect.right <= view.safe.right + 0.1 &&
                rect.top >= view.safe.top - 0.1 &&
                rect.bottom <= view.safe.bottom + 0.1,
              `${c.name} ${stageId} ${site.id} ${set.label}: ring button outside safe area`,
            )
            equal(
              rectsOverlap(rect, header),
              false,
              `${c.name} ${stageId} ${site.id} ${set.label}: ring overlaps header`,
            )
            equal(
              rectsOverlap(rect, utility),
              false,
              `${c.name} ${stageId} ${site.id} ${set.label}: ring overlaps utility buttons`,
            )
          }
        }
      }
    }
  }
})

test('updateBannerLayout keeps the waiting banner clear of pads, hero, landmarks, HUD and scout across all 14 stages', () => {
  const configs: readonly { name: string; w: number; h: number; dpr: number; insets?: SafeInsets }[] = [
    { name: '568x320-L24-B12', w: 568, h: 320, dpr: 2, insets: { left: 24, right: 24, bottom: 12 } },
    { name: '568x320-L47-B34', w: 568, h: 320, dpr: 2, insets: { left: 47, right: 47, bottom: 34 } },
    { name: '641x280-L47-B21', w: 641, h: 280, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '320x568-T20-B16', w: 320, h: 568, dpr: 2, insets: { top: 20, bottom: 16 } },
    { name: '844x390-L47-B21', w: 844, h: 390, dpr: 2, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '1280x720', w: 1280, h: 720, dpr: 1 },
  ]

  for (const c of configs) {
    const view = viewport(c.w, c.h, c.dpr, c.insets)
    const { header, utility, powers } = defaultHudObstacles(view)
    for (const [stageId, stage] of Object.entries(playableStages)) {
      const avoid = markerAvoidance(view, stage.field)
      const incoming = waveMarkerLayout(view, stage.field.sites, avoid)
      const banner = updateBannerLayout(view, stage.field.sites, { ...avoid, incoming })
      ok(banner, `${c.name} ${stageId}: banner must be restored without scout`)
      ok(
        banner.bounds.left >= view.safe.left - 0.1 &&
          banner.bounds.right <= view.safe.right + 0.1 &&
          banner.bounds.top >= view.safe.top - 0.1 &&
          banner.bounds.bottom <= view.safe.bottom + 0.1,
        `${c.name} ${stageId}: banner outside safe area`,
      )
      for (const [name, obs] of [
        ['header', header],
        ['utility', utility],
        ['powers', powers],
        ['incoming-badge', incoming.badge],
        ['incoming-pill', incoming.pillBox],
      ] as const) {
        equal(rectsOverlap(banner.bounds, obs), false, `${c.name} ${stageId}: banner overlaps ${name}`)
      }
      for (const site of stage.field.sites) {
        const p = view.screen(site)
        const pad44: Rect = { left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 }
        equal(
          rectsOverlap(banner.bounds, pad44),
          false,
          `${c.name} ${stageId} ${site.id}: banner overlaps 44x44 pad`,
        )
      }
      for (const variant of ['ready', 'early'] as const) {
        const scout = scoutPanelLayout(view, stage.field.sites, { ...avoid, incoming, variant }).bounds
        const placed = updateBannerLayout(view, stage.field.sites, {
          ...avoid, incoming, scout, size: { mode: 'compact-stack', width: 124, height: 76 },
        })
        const label = `${c.name} ${stageId} ${variant}`
        if (c.w >= 844) ok(placed, `${label}: room for both overlays`)
        if (!placed) continue
        equal(rectsOverlap(placed.bounds, scout), false, `${label}: banner covers scout`)
        for (const obstacle of [header, utility, powers, incoming.badge, incoming.pillBox]) {
          equal(rectsOverlap(placed.bounds, obstacle), false, `${label}: banner covers HUD`)
        }
        for (const p of [
          ...stage.field.sites.map(view.screen),
          ...(avoid.avoidWorld ?? []).map(view.screen),
          ...(avoid.avoidScreen ?? []),
        ]) {
          const hit = { left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 }
          equal(rectsOverlap(placed.bounds, hit), false, `${label}: banner covers a field target`)
        }
      }
    }
  }
})

test('updateBannerLayout defers instead of overlapping when the scout leaves no safe space', () => {
  const view = viewport(568, 320, 2, { left: 47, right: 47, bottom: 34 })
  const field = stages['stage-01']!.field
  const avoid = markerAvoidance(view, field)
  const incoming = waveMarkerLayout(view, field.sites, avoid)
  const scout = scoutPanelLayout(view, field.sites, { ...avoid, incoming }).bounds
  const size = { width: 124, height: 76 }
  equal(updateBannerLayout(view, field.sites, { ...avoid, incoming, size, scout }), null)
  ok(updateBannerLayout(view, field.sites, { ...avoid, incoming, size }))
})
