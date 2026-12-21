import assert from 'node:assert/strict'
import { join } from 'node:path'

export function audit() {
  const main = document.querySelector('main').getBoundingClientRect()
  const hints = document.getElementById('input-hints').getBoundingClientRect()
  const issues = []
  const dialog = document.querySelector('#battle-dialog')
  const frame = dialog.getBoundingClientRect()
  const top = frame.top + dialog.clientTop
  const left = frame.left + dialog.clientLeft
  const panel = document.querySelector('#talents')
  if (!panel.hidden) {
    if (dialog.scrollTop || dialog.scrollLeft || dialog.scrollHeight > dialog.clientHeight ||
        dialog.scrollWidth > dialog.clientWidth) issues.push('scrolled or overflowing dialog')
    const detail = panel.querySelector('#talent-detail').getBoundingClientRect()
    const title = panel.querySelector('#talent-title')
    const range = document.createRange()
    range.selectNodeContents(title)
    const glyphs = range.getBoundingClientRect()
    if (title.innerText !== '天赋星盘' || range.getClientRects().length !== 1 ||
        glyphs.top < top + 3 || glyphs.bottom > top + dialog.clientHeight - 3 ||
        glyphs.left < left || glyphs.right > left + dialog.clientWidth ||
        detail.top < top + 3 || detail.bottom > top + dialog.clientHeight - 3)
      issues.push(['clipped title or card', top, glyphs.top, detail.top, detail.bottom])
  }
  for (const el of document.querySelectorAll('dialog button,#talent-detail > :not(.talent-actions),#talent-preview > *')) {
    if (!el.checkVisibility()) continue
    const rect = el.getBoundingClientRect()
    const name = el.id || el.dataset.talent || el.dataset.stage
    if (rect.x < main.x || rect.y < main.y || rect.right > main.right || rect.bottom > main.bottom)
      issues.push(name + ' outside safe area')
    if (rect.x < hints.right && rect.right > hints.x && rect.top < hints.bottom && rect.bottom > hints.top)
      issues.push(name + ' under input hints')
    if (!panel.hidden && (rect.left < left || rect.right > left + dialog.clientWidth ||
        rect.top < top || rect.bottom > top + dialog.clientHeight)) issues.push(name + ' outside inner frame')
    if (!el.matches('button')) {
      // Font ascenders can exceed a visible line box. Check the clipping ancestor
      // and hint strip against actual text ranges, including each tier value.
      if (el.scrollWidth > el.clientWidth) issues.push(name + ' horizontal overflow')
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim()) continue
        const text = document.createRange()
        text.selectNodeContents(walker.currentNode)
        for (const r of text.getClientRects()) {
          if (r.left < left || r.right > left + dialog.clientWidth ||
              r.top < top || r.bottom > top + dialog.clientHeight) issues.push(name + ' clipped text')
          if (r.left < hints.right && r.right > hints.x && r.top < hints.bottom && r.bottom > hints.top)
            issues.push(name + ' text under hints')
        }
      }
      continue
    }
    if (rect.width < 44 || rect.height < 44) issues.push(name + ' too small')
    for (const dx of [-21.8, 0, 21.8])
      for (const dy of [-21.8, 0, 21.8]) {
        const hit = document.elementFromPoint(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy)
        if (hit?.closest('button') !== el) issues.push([name, dx, dy, hit?.id])
      }
  }
  return issues
}

export async function pad(page, index) {
  await page.evaluate(async (index) => {
    if (!window.testPad) {
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
      window.testPad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
      Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] })
      window.dispatchEvent(new Event('gamepadconnected'))
    }
    const frames = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)))
    const b = window.testPad.buttons[index]
    b.pressed = true
    b.value = 1
    await frames()
    b.pressed = false
    b.value = 0
    await frames()
  }, index)
}

// Read painted pixels at device scale. The line box and scrollHeight can both
// look plausible while the top of the first glyph is outside the scrollport.
export async function clearance(page, path) {
  const png = await page.screenshot({ path })
  return page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const dpr = width / innerWidth
    const el = (id) => document.getElementById(id)
    const bounds = (id) => el(id).getBoundingClientRect()
    const dialog = el('battle-dialog')
    const frame = bounds('talents')
    const title = bounds('talent-title')
    const rule = bounds('talent-rule')
    const hints = bounds('input-hints')
    const row = (y, x0, x1, match) => {
      for (let x = Math.floor(x0 * dpr); x < x1 * dpr; x++) {
        const i = (y * width + x) * 4
        if (match(data[i], data[i + 1], data[i + 2])) return true
      }
      return false
    }
    // The 3 px inset is #482919. Sample away from rounded corners and the hint strip.
    const stroke = (y) => row(y, frame.right - 55, frame.right - 32,
      (r, g, b) => Math.abs(r - 72) + Math.abs(g - 41) + Math.abs(b - 25) < 6)
    let top = Math.round(frame.top * dpr), bottom = Math.round(frame.bottom * dpr) - 1
    if (!stroke(top) || !stroke(bottom)) throw Error('Missing inner frame stroke')
    while (top < height && stroke(top)) top++
    while (bottom > 0 && stroke(bottom)) bottom--
    let first = top, last = Math.min(bottom, Math.ceil((rule.bottom + 1) * dpr))
    while (first < title.bottom * dpr &&
      !row(first, title.left, title.right, (r, g, b) => r > 190 && g > 165 && b < 215)) first++
    while (last > rule.top * dpr &&
      !row(last, rule.left, rule.right, (r, g, b) => r > 155 && g > 165 && b > 165)) last--
    if (first >= title.bottom * dpr || last <= rule.top * dpr) throw Error('Missing title or rule ink')
    return {
      input: document.querySelector('main').dataset.input,
      dpr, top, first, last, bottom, above: (first - top) / dpr, below: (bottom - last) / dpr,
      hints: hints.height ? +(hints.top - rule.bottom).toFixed(2) : null,
      scroll: [dialog.scrollTop, dialog.scrollHeight, dialog.clientHeight],
      targets: [...document.querySelectorAll('.talent-actions button')].map((b) => [b.offsetWidth, b.offsetHeight]),
    }
  }, png.toString('base64'))
}

export async function shortLandscape(browser, url, folder, six, saveKey, width, height, insets) {
  const label = width + 'x' + height + '-' + insets.bottom
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    offline: url.startsWith('file:'),
  })
  const errors = []
  context.on('weberror', (e) => errors.push(e.error().message))
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript(({ six, saveKey }) => {
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(saveKey, JSON.stringify(six))
  }, { six, saveKey })
  await page.goto(url)
  const tap = (selector) => page.locator(selector).tap()
  const check = async (stage, input = 'touch') => {
    const info = await clearance(page, join(folder, label + '-' + stage + '.png'))
    console.log('title', label, stage, JSON.stringify(info))
    assert(info.above >= 8 && info.below >= 6, label + ' ' + stage + ' frame clearance')
    assert.equal(info.input, input, label + ' ' + stage)
    if (input === 'keys' || input === 'gamepad') assert(info.hints > 0, label + ' missing or overlapping hints')
    else assert.equal(info.hints, null)
    assert.equal(info.targets.length, 3)
    assert.deepEqual(await page.evaluate(audit), [], label + ' ' + stage)
  }
  await tap('#title-start')
  await tap('#talents-open')
  await check('first')
  await page.keyboard.press('ArrowRight')
  await check('keys', 'keys')
  await pad(page, 14)
  await check('pad', 'gamepad')
  await page.locator('[data-talent=camp]').click()
  await check('mouse', 'mouse')
  for (const id of ['magic', 'mortar', 'rain', 'aid']) {
    await tap('[data-talent=' + id + ']')
    await check(id)
  }
  for (const track of ['bow', 'camp']) {
    for (let rank = 0; rank <= 3; rank++) {
      await tap('[data-talent=' + track + ']')
      if (rank) {
        await tap('#talent-buy')
        await page.waitForFunction((n) => document.querySelector('#talent-name').textContent.endsWith(n + ' 级'), rank)
      }
      await check(track + '-' + rank)
      if (rank === 1 && track === 'camp') {
        await page.setViewportSize({ width: height, height: width })
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 20, bottom: 16 } })
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
        await page.screenshot({ path: join(folder, label + '-portrait.png') })
        assert.deepEqual(await page.evaluate(audit), [], label + ' portrait')
        await page.setViewportSize({ width, height })
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
        await page.keyboard.press('Tab')
        await check('returned', 'keys')
      }
    }
  }
  assert.deepEqual(errors, [])
  await context.close()
}
