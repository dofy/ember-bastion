import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

/** Minimal zero-dependency 8-bit RGB/RGBA PNG decoder for headless visual assertions. */
export function decodePng(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'invalid PNG header')
  let offset = 8
  let width = 0
  let height = 0
  let colorType = 6
  const idat = []
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
    const data = buf.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      const bitDepth = data[8]
      colorType = data[9]
      assert.equal(bitDepth, 8, 'only 8-bit PNG supported')
      assert(colorType === 2 || colorType === 6, 'only RGB/RGBA PNG supported')
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const raw = inflateSync(Buffer.concat(idat))
  const pixels = new Uint8Array(width * height * 4)
  const prev = new Uint8Array(stride)
  const curr = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const filter = raw[rowStart]
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i]
      const a = i >= bpp ? curr[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      let val = x
      if (filter === 1) val = (x + a) & 0xff
      else if (filter === 2) val = (x + b) & 0xff
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff
      else if (filter === 4) val = (x + paeth(a, b, c)) & 0xff
      curr[i] = val
    }
    for (let x = 0; x < width; x++) {
      const src = x * bpp
      const dst = (y * width + x) * 4
      pixels[dst] = curr[src]
      pixels[dst + 1] = curr[src + 1]
      pixels[dst + 2] = curr[src + 2]
      pixels[dst + 3] = bpp === 4 ? curr[src + 3] : 255
    }
    prev.set(curr)
  }
  return { width, height, pixels }
}

const FALLBACK_COLORS = [
  [0x17, 0x2d, 0x31], // Old teal fallback
  [0x14, 0x0e, 0x0e], // Root obsidian fallback
  [0x00, 0x00, 0x00], // Pure black letterbox
]

function isFallbackPixel(r, g, b) {
  return FALLBACK_COLORS.some(
    ([fr, fg, fb]) => Math.abs(r - fr) <= 2 && Math.abs(g - fg) <= 2 && Math.abs(b - fb) <= 2,
  )
}

function pixelAt(img, x, y) {
  const cx = Math.max(0, Math.min(img.width - 1, Math.round(x)))
  const cy = Math.max(0, Math.min(img.height - 1, Math.round(y)))
  const idx = (cy * img.width + cx) * 4
  return [img.pixels[idx], img.pixels[idx + 1], img.pixels[idx + 2]]
}

function rgbDist(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
}

/**
 * Pure pixel inspector over a decoded or raw PNG buffer.
 * Always verifies:
 *  1) All 4 outermost physical pixel lines (row 0, last row, col 0, last col)
 *  2) Narrow outer bands (0..5px & 0..24px CSS px) on all 4 sides regardless of insets
 *  3) Interior canvas color richness (rejects flat monochrome / all-gray canvas)
 *  4) Non-zero safe-area edge strips & seam continuity
 */
export function inspectFullBleedImage(pngBuf, { width, height, insets, scene, label, hudBoxes = [] }) {
  const safe = {
    top: insets?.top ?? 0,
    right: insets?.right ?? 0,
    bottom: insets?.bottom ?? 0,
    left: insets?.left ?? 0,
  }
  const img = Buffer.isBuffer(pngBuf) || pngBuf instanceof Uint8Array ? decodePng(pngBuf) : pngBuf
  const sx = img.width / width
  const sy = img.height / height
  const stats = { outermost: {}, bands: {}, interior: {}, safeStrips: {} }

  // 1. Outermost 4 physical pixel lines
  const checkLine = (name, horizontal, fixedCoord) => {
    const len = horizontal ? img.width : img.height
    const exact = new Set()
    let fallbackHits = 0
    for (let i = 0; i < len; i++) {
      const [r, g, b] = horizontal ? pixelAt(img, i, fixedCoord) : pixelAt(img, fixedCoord, i)
      exact.add((r << 16) | (g << 8) | b)
      if (isFallbackPixel(r, g, b)) fallbackHits++
    }
    const fallbackRatio = fallbackHits / Math.max(1, len)
    stats.outermost[name] = { exactColors: exact.size, fallbackRatio: Number(fallbackRatio.toFixed(3)) }
    assert(
      fallbackRatio < 0.85,
      `${label} ${scene} outer-${name}: uncovered fallback line detected (${(fallbackRatio * 100).toFixed(0)}% fallback)`,
    )
    assert(
      exact.size >= 4,
      `${label} ${scene} outer-${name}: flat solid outer pixel line detected (${exact.size} unique colors)`,
    )
  }
  checkLine('top', true, 0)
  checkLine('bottom', true, img.height - 1)
  checkLine('left', false, 0)
  checkLine('right', false, img.width - 1)

  // 2. Narrow outer bands (0..5 CSS px and 0..24 CSS px) on all 4 sides regardless of insets
  const checkOuterBand = (side, depthCss) => {
    const exact = new Set()
    let fallbackHits = 0
    let total = 0
    const samples = 24
    for (let i = 1; i <= samples; i++) {
      const fracAlong = i / (samples + 1)
      for (const fracDepth of [0.2, 0.5, 0.8]) {
        const d = Math.max(0.5, depthCss * fracDepth)
        let px = 0
        let py = 0
        if (side === 'top') {
          px = width * fracAlong * sx
          py = d * sy
        } else if (side === 'bottom') {
          px = width * fracAlong * sx
          py = (height - d) * sy
        } else if (side === 'left') {
          px = d * sx
          py = height * fracAlong * sy
        } else {
          px = (width - d) * sx
          py = height * fracAlong * sy
        }
        const [r, g, b] = pixelAt(img, px, py)
        total++
        exact.add((r << 16) | (g << 8) | b)
        if (isFallbackPixel(r, g, b)) fallbackHits++
      }
    }
    const fallbackRatio = fallbackHits / total
    const key = `${side}_${depthCss}px`
    stats.bands[key] = { exactColors: exact.size, fallbackRatio: Number(fallbackRatio.toFixed(3)) }
    assert(
      fallbackRatio < 0.85,
      `${label} ${scene} band-${key}: uncovered fallback band detected (${(fallbackRatio * 100).toFixed(0)}% fallback)`,
    )
    assert(
      exact.size >= 4,
      `${label} ${scene} band-${key}: flat solid band detected (${exact.size} unique colors)`,
    )
  }
  for (const depth of [5, 24]) {
    for (const side of ['top', 'bottom', 'left', 'right']) {
      checkOuterBand(side, depth)
    }
  }

  // 3. Interior color richness (reject flat all-gray / blank canvas)
  const interiorBins = new Set()
  const lumas = []
  for (let gx = 0; gx < 16; gx++) {
    for (let gy = 0; gy < 16; gy++) {
      const x = (0.08 + (0.84 * gx) / 15) * img.width
      const y = (0.08 + (0.84 * gy) / 15) * img.height
      const [r, g, b] = pixelAt(img, x, y)
      interiorBins.add(((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2))
      lumas.push(0.2126 * r + 0.7152 * g + 0.0722 * b)
    }
  }
  const meanLuma = lumas.reduce((s, v) => s + v, 0) / lumas.length
  const lumaStd = Math.sqrt(lumas.reduce((s, v) => s + (v - meanLuma) ** 2, 0) / lumas.length)
  stats.interior = { uniqueBins: interiorBins.size, lumaStd: Number(lumaStd.toFixed(1)) }
  assert(
    interiorBins.size >= 12 && lumaStd >= 4,
    `${label} ${scene} interior: flat/monochrome canvas detected (bins=${interiorBins.size}, lumaStd=${lumaStd.toFixed(1)})`,
  )

  // 4. Non-zero safe-area strips & seam continuity
  const hitsHud = (x, y) =>
    hudBoxes.some((b) => x >= b.left - 8 && x <= b.right + 8 && y >= b.top - 8 && y <= b.bottom + 8)

  const inspectHorizontalStrip = (name, y0, y1, seamY) => {
    let fallbackHits = 0
    let total = 0
    const unique = new Set()
    const outerSum = [0, 0, 0]
    const innerSum = [0, 0, 0]
    let seamSamples = 0
    const samples = 24
    for (let i = 1; i <= samples; i++) {
      const x = (width * i) / (samples + 1)
      const px = x * sx
      for (const frac of [0.25, 0.5, 0.75]) {
        const py = (y0 + (y1 - y0) * frac) * sy
        const [r, g, b] = pixelAt(img, px, py)
        total++
        if (isFallbackPixel(r, g, b)) fallbackHits++
        unique.add(((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2))
      }
      if (!hitsHud(x, seamY - 2) && !hitsHud(x, seamY + 2)) {
        const outer = pixelAt(img, px, (seamY - 2) * sy)
        const inner = pixelAt(img, px, (seamY + 2) * sy)
        outerSum[0] += outer[0]
        outerSum[1] += outer[1]
        outerSum[2] += outer[2]
        innerSum[0] += inner[0]
        innerSum[1] += inner[1]
        innerSum[2] += inner[2]
        seamSamples++
      }
    }
    const fallbackRatio = fallbackHits / total
    const seamMeanDelta = seamSamples
      ? rgbDist(
          outerSum.map((v) => v / seamSamples),
          innerSum.map((v) => v / seamSamples),
        )
      : 0
    stats.safeStrips[name] = {
      fallbackRatio: Number(fallbackRatio.toFixed(3)),
      uniqueBins: unique.size,
      seamMeanDelta: Number(seamMeanDelta.toFixed(1)),
      seamSamples,
    }
    assert(
      fallbackRatio < 0.85,
      `${label} ${scene} ${name}: uncovered fallback strip detected (${(fallbackRatio * 100).toFixed(0)}% fallback pixels)`,
    )
    assert(
      !(unique.size <= 3 && seamMeanDelta > 25),
      `${label} ${scene} ${name}: flat solid bar seam detected (uniqueBins=${unique.size}, mean RGB delta=${seamMeanDelta.toFixed(1)})`,
    )
    assert(
      seamMeanDelta < 95,
      `${label} ${scene} ${name}: sharp discontinuity seam at safe boundary (mean RGB delta=${seamMeanDelta.toFixed(1)})`,
    )
  }

  const inspectVerticalStrip = (name, x0, x1, seamX) => {
    let fallbackHits = 0
    let total = 0
    const unique = new Set()
    const outerSum = [0, 0, 0]
    const innerSum = [0, 0, 0]
    let seamSamples = 0
    const samples = 24
    for (let i = 1; i <= samples; i++) {
      const y = (height * i) / (samples + 1)
      const py = y * sy
      for (const frac of [0.25, 0.5, 0.75]) {
        const px = (x0 + (x1 - x0) * frac) * sx
        const [r, g, b] = pixelAt(img, px, py)
        total++
        if (isFallbackPixel(r, g, b)) fallbackHits++
        unique.add(((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2))
      }
      if (!hitsHud(seamX - 2, y) && !hitsHud(seamX + 2, y)) {
        const outer = pixelAt(img, (seamX - 2) * sx, py)
        const inner = pixelAt(img, (seamX + 2) * sx, py)
        outerSum[0] += outer[0]
        outerSum[1] += outer[1]
        outerSum[2] += outer[2]
        innerSum[0] += inner[0]
        innerSum[1] += inner[1]
        innerSum[2] += inner[2]
        seamSamples++
      }
    }
    const fallbackRatio = fallbackHits / total
    const seamMeanDelta = seamSamples
      ? rgbDist(
          outerSum.map((v) => v / seamSamples),
          innerSum.map((v) => v / seamSamples),
        )
      : 0
    stats.safeStrips[name] = {
      fallbackRatio: Number(fallbackRatio.toFixed(3)),
      uniqueBins: unique.size,
      seamMeanDelta: Number(seamMeanDelta.toFixed(1)),
      seamSamples,
    }
    assert(
      fallbackRatio < 0.85,
      `${label} ${scene} ${name}: uncovered fallback strip detected (${(fallbackRatio * 100).toFixed(0)}% fallback pixels)`,
    )
    assert(
      !(unique.size <= 3 && seamMeanDelta > 25),
      `${label} ${scene} ${name}: flat solid bar seam detected (uniqueBins=${unique.size}, mean RGB delta=${seamMeanDelta.toFixed(1)})`,
    )
    assert(
      seamMeanDelta < 95,
      `${label} ${scene} ${name}: sharp discontinuity seam at safe boundary (mean RGB delta=${seamMeanDelta.toFixed(1)})`,
    )
  }

  if (safe.top >= 8) inspectHorizontalStrip('top', 2, safe.top - 2, safe.top)
  if (safe.bottom >= 8)
    inspectHorizontalStrip('bottom', height - safe.bottom + 2, height - 2, height - safe.bottom)
  if (safe.left >= 8) inspectVerticalStrip('left', 2, safe.left - 2, safe.left)
  if (safe.right >= 8)
    inspectVerticalStrip('right', width - safe.right + 2, width - 2, width - safe.right)

  return stats
}

/**
 * Verify full-bleed coverage, safe-area HUD clearance, and real composited edge pixels
 * across any of the 4 core scenes: 'intro' | 'title' | 'atlas' | 'battle'.
 */
export async function assertFullBleed(page, { width, height, insets, scene, label, screenshotPath }) {
  const safe = {
    top: insets?.top ?? 0,
    right: insets?.right ?? 0,
    bottom: insets?.bottom ?? 0,
    left: insets?.left ?? 0,
  }
  const selectorMap = {
    splash: '#splash-canvas',
    intro: '#intro-canvas',
    title: '#title-canvas',
    atlas: '#atlas',
    battle: 'main > canvas',
  }
  const stageSelector = selectorMap[scene]
  assert(stageSelector, `Unknown scene: ${scene}`)

  const geom = await page.evaluate(
    ({ stageSelector, scene, safe, expectedWidth, expectedHeight }) => {
      const vw = Math.max(window.innerWidth, expectedWidth)
      const vh = Math.max(window.innerHeight, expectedHeight)
      const mainRect = document.querySelector('main')?.getBoundingClientRect()
      const stageRect = document.querySelector(stageSelector)?.getBoundingClientRect()
      const chartRect = scene === 'atlas' ? document.querySelector('#chart')?.getBoundingClientRect() : null
      const limit = {
        left: safe.left,
        top: safe.top,
        right: vw - safe.right,
        bottom: vh - safe.bottom,
      }
      const hudSelector =
        scene === 'splash'
          ? '.splash-crest,.splash-heading,#splash-prompt,#splash-mute'
          : scene === 'intro'
            ? '.intro-act-badge,#intro-skip,.intro-subtitle,#intro-progress'
            : scene === 'title'
              ? '.title-crest,.title-heading,#title-start,#title-briefing,#title-replay,#title-footer,#audio-toggle,#fullscreen-btn'
              : scene === 'atlas'
                ? '#atlas h2,#tally,#atlas .chapter-turn,#atlas .atlas-footer-btn,#chart [data-stage]'
                : 'header,#pause,#audio-toggle,#fullscreen-btn,#summon,#incoming,#incoming-pill,#scout,#powers button,#level,#cancel,output'
      const hudIssues = []
      const hudBoxes = []
      for (const el of document.querySelectorAll(hudSelector)) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue
        const b = el.getBoundingClientRect()
        if (b.width <= 0 || b.height <= 0) continue
        const name = el.id || el.dataset?.stage || el.className || el.tagName
        hudBoxes.push({ name, left: b.left, top: b.top, right: b.right, bottom: b.bottom })
        if (
          b.left < limit.left - 0.5 ||
          b.top < limit.top - 0.5 ||
          b.right > limit.right + 0.5 ||
          b.bottom > limit.bottom + 0.5
        ) {
          hudIssues.push(
            `${name} (${b.left.toFixed(1)},${b.top.toFixed(1)},${b.right.toFixed(1)},${b.bottom.toFixed(1)}) outside safe (${limit.left},${limit.top},${limit.right},${limit.bottom})`,
          )
        }
      }
      return {
        vw,
        vh,
        mainRect: mainRect
          ? { left: mainRect.left, top: mainRect.top, right: mainRect.right, bottom: mainRect.bottom }
          : null,
        stageRect: stageRect
          ? { left: stageRect.left, top: stageRect.top, right: stageRect.right, bottom: stageRect.bottom }
          : null,
        chartRect: chartRect
          ? { left: chartRect.left, top: chartRect.top, right: chartRect.right, bottom: chartRect.bottom }
          : null,
        hudIssues,
        hudBoxes,
        hudCount: hudBoxes.length,
      }
    },
    { stageSelector, scene, safe, expectedWidth: width, expectedHeight: height },
  )

  assert(geom.mainRect, `${label} ${scene}: missing <main>`)
  assert(
    geom.mainRect.left <= 0.5 &&
      geom.mainRect.top <= 0.5 &&
      geom.mainRect.right >= width - 0.5 &&
      geom.mainRect.bottom >= height - 0.5,
    `${label} ${scene}: <main> does not cover viewport: ${JSON.stringify(geom.mainRect)} vs ${width}x${height}`,
  )
  assert(geom.stageRect, `${label} ${scene}: missing ${stageSelector}`)
  assert(
    geom.stageRect.left <= 0.5 &&
      geom.stageRect.top <= 0.5 &&
      geom.stageRect.right >= width - 0.5 &&
      geom.stageRect.bottom >= height - 0.5,
    `${label} ${scene}: ${stageSelector} does not cover viewport: ${JSON.stringify(geom.stageRect)} vs ${width}x${height}`,
  )
  if (scene === 'atlas') {
    assert(
      geom.chartRect &&
        geom.chartRect.left <= 0.5 &&
        geom.chartRect.top <= 0.5 &&
        geom.chartRect.right >= width - 0.5 &&
        geom.chartRect.bottom >= height - 0.5,
      `${label} ${scene}: #chart does not cover viewport: ${JSON.stringify(geom.chartRect)}`,
    )
  }
  assert(geom.hudCount > 0, `${label} ${scene}: expected visible HUD controls`)
  assert.deepEqual(geom.hudIssues, [], `${label} ${scene}: HUD outside safe area`)

  const pngBuf = await page.screenshot({
    ...(screenshotPath ? { path: screenshotPath } : {}),
    animations: 'disabled',
  })
  const edgeStats = inspectFullBleedImage(pngBuf, {
    width,
    height,
    insets,
    scene,
    label,
    hudBoxes: geom.hudBoxes,
  })

  return { geom, edgeStats }
}
