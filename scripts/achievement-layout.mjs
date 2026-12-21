import assert from 'node:assert/strict'
import { join } from 'node:path'

// Measure the focused control, including both strokes that are outside the DOM boxes.
export function titleBounds() {
  const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
  const mainRect = rect('main')
  const rootStyle = getComputedStyle(document.documentElement)
  const tl = getComputedStyle(document.getElementById('safe-probe-tl'))
  const br = getComputedStyle(document.getElementById('safe-probe-br'))
  const safe = {
    left: mainRect.left + (parseFloat(tl.width) || 0) + (parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0),
    top: mainRect.top + (parseFloat(tl.height) || 0) + (parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0),
    right: mainRect.right - (parseFloat(br.width) || 0) - (parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0),
    bottom: mainRect.bottom - (parseFloat(br.height) || 0) - (parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0),
  }
  const strip = document.querySelector('#input-hints')
  const hint = strip.getBoundingClientRect()
  const active = document.activeElement
  const activeRect = active.getBoundingClientRect()
  const style = getComputedStyle(active)
  const stroke = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
  const edge = getComputedStyle(strip).boxShadow.match(/0px 0px 0px ([\d.]+)px(?! inset)/)
  const rim = Number(edge?.[1])
  const errors = []
  if (hint.width && (hint.left - rim < safe.left - 0.5 || hint.right + rim > safe.right + 0.5 ||
      hint.top - rim < safe.top - 0.5 || hint.bottom + rim > safe.bottom + 0.5 || strip.scrollWidth > strip.clientWidth))
    errors.push('hints clipped')
  for (const item of strip.children) {
    const b = item.getBoundingClientRect()
    if (b.left < hint.left || b.right > hint.right || b.top < hint.top || b.bottom > hint.bottom)
      errors.push('hint item clipped')
  }
  const brand = rect('.title-brand')
  if (brand.top < safe.top - 0.5 || brand.bottom > rect('#title-start').top - stroke) errors.push('crest or progress')
  const footer = document.querySelector('#title-footer')
  const footerRect = footer && footer.checkVisibility() ? footer.getBoundingClientRect() : null
  if (footerRect && (footerRect.left < safe.left - 0.5 || footerRect.right > safe.right + 0.5 ||
      footerRect.top < safe.top - 0.5 || footerRect.bottom > safe.bottom + 0.5)) errors.push('footer clipped')
  const boxGap = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom))
  const hintBox = { left: hint.left - rim, top: hint.top - rim, right: hint.right + rim, bottom: hint.bottom + rim }
  const activeBox = { left: activeRect.left - stroke, top: activeRect.top - stroke, right: activeRect.right + stroke, bottom: activeRect.bottom + stroke }
  const boxes = [...document.querySelectorAll('#title-screen button')].map((button) => {
    const b = button.getBoundingClientRect()
    const label = document.createRange()
    label.selectNodeContents(button)
    const ink = label.getBoundingClientRect()
    if (b.width < 44 || b.height < 44 || b.left - stroke < safe.left - 0.5 || b.right + stroke > safe.right + 0.5 ||
        b.top - stroke < safe.top - 0.5 || b.bottom + stroke > safe.bottom + 0.5 ||
        ink.left < b.left || ink.right > b.right || ink.top < b.top || ink.bottom > b.bottom) errors.push(button.id)
    for (const dx of [-21.8, 0, 21.8]) for (const dy of [-21.8, 0, 21.8]) {
      if (document.elementFromPoint(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy)?.closest('button') !== button)
        errors.push(button.id + ' missed touch')
    }
    return [b.x, b.y, b.width, b.height]
  })
  if (footerRect && boxGap(footerRect, activeBox) < 6) errors.push('footer overlaps active')
  const brandParts = [...document.querySelectorAll('.title-crest-svg, .title-heading, .title-sub, .title-tagline')]
    .filter((el) => el.checkVisibility())
    .map((el) => el.getBoundingClientRect())
  const topLeftHints = innerHeight <= 480 && innerWidth > innerHeight && hintBox.bottom < activeBox.top
  const gap = topLeftHints
    ? Math.min(...brandParts.map((p) => boxGap(hintBox, p)), boxGap(hintBox, activeBox), footerRect ? boxGap(hintBox, footerRect) : Infinity)
    : hint.top - rim - activeRect.bottom - stroke
  return {
    input: document.querySelector('main').dataset.input, active: active.id, locked: !!strip.dataset.audioLocked,
    lines: new Set([...strip.querySelectorAll('.hint-item')].map((el) => el.offsetTop)).size,
    stroke, rim, gap, boxes, errors,
  }
}

export function pressPad(page, index) {
  return page.evaluate(async (index) => {
    if (!window.pad) {
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
      window.pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
      Object.defineProperty(navigator, 'getGamepads', { value: () => [window.pad] })
      window.dispatchEvent(new Event('gamepadconnected'))
      window.advance?.(2)
    }
    const frames = () => window.advance ? window.advance(2) :
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const button = window.pad.buttons[index]
    button.pressed = true
    button.value = 1
    await frames()
    button.pressed = false
    button.value = 0
    await frames()
  }, index)
}

export async function titleLayout(browser, url, folder, width, height, dpr, insets) {
  const label = width + 'x' + height + '@' + dpr
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true,
    isMobile: width !== 1280, offline: url.startsWith('file:'),
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  // A returning user who has not touched the screen yet sees the gamepad audio prompt.
  await page.addInitScript(() => localStorage.setItem('ember-bastion:intro-seen:v1', '1'))
  await page.goto(url)
  await page.locator('#title-start').waitFor()
  const pad = (index) => pressPad(page, index)
  const gaps = { locked: [], keys: [], gamepad: [], rotated: [] }
  const controls = ['title-briefing', 'title-replay', 'title-achievements', 'title-bestiary']
  const check = async (mode, active, group = mode) => {
    const info = await page.evaluate(titleBounds)
    assert.deepEqual([info.input, info.active, info.locked], [mode, active, group === 'locked'], label)
    assert.deepEqual(info.errors, [], label)
    assert.deepEqual([info.stroke, info.rim], [6, 3])
    assert(info.gap >= 8, label + ' ' + mode + ' gap ' + info.gap)
    gaps[group].push(info.gap)
    return info.boxes
  }
  const shot = (name) => page.screenshot({ path: join(folder, label + '-title-' + name + '.png') })
  for (const id of controls) {
    await pad(15)
    await check('gamepad', id, 'locked')
  }
  await shot('locked')
  const sweep = [[2, 'ArrowLeft', 14], [1, 'ArrowLeft', 14], [0, 'ArrowLeft', 14],
    [1, 'ArrowRight', 15], [2, 'ArrowRight', 15], [3, 'ArrowRight', 15]]
  for (const [index, key] of sweep) {
    await page.keyboard.press(key)
    await check('keys', controls[index])
  }
  await shot('keys')
  const keys = await page.evaluate(titleBounds)
  for (const [index, , dpad] of sweep) {
    await pad(dpad)
    assert.deepEqual(await check('gamepad', controls[index]), keys.boxes)
  }
  await pad(14)
  assert.deepEqual(await check('gamepad', controls[2]), keys.boxes)
  await shot('pad')
  if (width <= 390) {
    await page.setViewportSize({ width: height, height: width })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 24, right: 24, bottom: 12 } })
    await check('gamepad', controls[2], 'rotated')
    await page.setViewportSize({ width, height })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    assert.deepEqual(await check('gamepad', controls[2]), keys.boxes)
  }
  // Use physical coordinates from before pointerdown. A locator retry can hide a lost first click.
  const [x, y, w, h] = keys.boxes[3]
  await page.touchscreen.tap(x + w / 2, y + h / 2)
  assert(await page.locator('#achievements').isVisible())
  assert.equal(await page.locator('main').getAttribute('data-input'), 'touch')
  await page.keyboard.press('Escape')
  assert.deepEqual(await check('keys', controls[2]), keys.boxes)
  await page.mouse.click(x + w / 2, y + h / 2)
  assert(await page.locator('#achievements').isVisible())
  assert.equal(await page.locator('main').getAttribute('data-input'), 'mouse')
  await pad(1)
  assert(await page.locator('#achievements').isHidden())
  await pad(0)
  assert(await page.locator('#achievements').isVisible())
  await pad(1)
  assert(await page.locator('#achievements').isHidden())
  await page.keyboard.press('Enter')
  assert(await page.locator('#achievements').isVisible())
  console.log(label, 'title', JSON.stringify({ gaps, buttons: keys.boxes.slice(1), lines: keys.lines }))
  await page.close()
}

// Gameplay tests advance RAF manually. CSS animations still run on the document
// timeline. Wait for actual paint readiness, including the independently moving text.
export async function stableToast(page, path, reduced, expectedWidth) {
  const toast = page.locator('#achievement-toast')
  await toast.evaluate(async (el) => {
    const entrance = el.getAnimations({ subtree: true }).filter((a) =>
      a.animationName === 'seal-in' || a.animationName === 'seal-drop')
    await Promise.all(entrance.map((a) => a.finished))
  })
  const inspect = () => toast.evaluate((el) => {
    const card = el.getBoundingClientRect()
    const title = el.querySelector('strong').getBoundingClientRect()
    const icon = el.querySelector('svg').getBoundingClientRect()
    const css = getComputedStyle(el)
    return {
      opacity: css.opacity, fill: css.backgroundColor, rim: css.boxShadow,
      motion: css.animationName, leaving: el.classList.contains('leaving'),
      width: card.width, height: card.height, icon: [icon.width, icon.height],
      inside: title.left >= card.left && title.right <= card.right && title.bottom <= card.bottom &&
        (!icon.width || (icon.left >= card.left && icon.right < title.left &&
          icon.top >= card.top && icon.bottom <= card.bottom)),
    }
  })
  const state = await inspect()
  assert.equal(state.motion, reduced ? 'none' : 'seal-in')
  assert.equal(state.opacity, '1')
  assert.equal(state.leaving, false)
  assert.equal(state.fill, 'rgba(34, 24, 19, 0.94)')
  assert(state.rim.includes('rgb(229, 169, 59)'))
  assert.equal(state.width, expectedWidth)
  assert.deepEqual(state.icon, expectedWidth >= 200 ? [32, 32] : [0, 0])
  assert(state.inside)
  const png = await page.screenshot({ path })
  assert.deepEqual(await inspect(), state)
  // Sample the public first-blood card only. A visible DOM box alone can still
  // produce a nearly transparent screenshot during the first animation frame.
  const ink = await toast.evaluate(async (el, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const scale = canvas.width / innerWidth
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const count = (box, test) => {
      let n = 0
      for (let y = Math.ceil(box.top * scale); y < box.bottom * scale; y++)
        for (let x = Math.ceil(box.left * scale); x < box.right * scale; x++) {
          const i = (y * canvas.width + x) * 4
          if (test(data[i], data[i + 1], data[i + 2])) n++
        }
      return Math.round(n / (scale * scale))
    }
    const box = el.getBoundingClientRect()
    const icon = el.querySelector('svg').getBoundingClientRect()
    return {
      gold: count({ ...box.toJSON(), bottom: box.top + 5 }, (r, g, b) => r > 200 && g > 135 && b < 90),
      text: count(el.querySelector('strong').getBoundingClientRect(), (r, g, b) => r > 230 && g > 220 && b > 190),
      shield: count(icon, (r, g, b) => r > 180 && g < 75 && b < 70),
      swords: count(icon, (r, g, b) => r > 230 && g > 200 && b < 160),
    }
  }, png.toString('base64'))
  assert(ink.gold > expectedWidth / 2 && ink.text > 50, JSON.stringify(ink))
  if (expectedWidth >= 200) assert(ink.shield > 100 && ink.swords > 20, JSON.stringify(ink))
  console.log('stable', path, JSON.stringify({ ...state, ink }))
}
