import assert from 'node:assert/strict'
import { join } from 'node:path'

export function audit() {
  const tl = document.getElementById('safe-probe-tl')
  const br = document.getElementById('safe-probe-br')
  const sTL = tl ? getComputedStyle(tl) : null
  const sBR = br ? getComputedStyle(br) : null
  const main = {
    x: sTL ? parseFloat(sTL.width) || 0 : 0,
    y: sTL ? parseFloat(sTL.height) || 0 : 0,
    right: window.innerWidth - (sBR ? parseFloat(sBR.width) || 0 : 0),
    bottom: window.innerHeight - (sBR ? parseFloat(sBR.height) || 0 : 0),
  }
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
        if (walker.currentNode.parentElement && !walker.currentNode.parentElement.checkVisibility()) continue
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
    if (!el.dataset.stage) {
      const beforeRight = parseFloat(getComputedStyle(el, '::before').right)
      const hitPad = Number.isFinite(beforeRight) && beforeRight < 0 ? -beforeRight : 0
      if (el.scrollWidth > el.clientWidth + hitPad) {
        issues.push(name + ' button overflow ' + el.scrollWidth + '>' + el.clientWidth + '+' + hitPad)
      }
      const inLeft = rect.left + el.clientLeft
      const inRight = inLeft + el.clientWidth
      const minClear = el.closest('#constellation') ? 0 : el.id === 'talents-open' ? 5 : 3
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim()) continue
        if (walker.currentNode.parentElement && !walker.currentNode.parentElement.checkVisibility()) continue
        const text = document.createRange()
        text.selectNodeContents(walker.currentNode)
        const rects = text.getClientRects()
        if (rects.length !== 1) issues.push(name + ' wrapped button text ' + rects.length)
        for (const r of rects) {
          const lg = +(r.left - inLeft).toFixed(2)
          const rg = +(inRight - r.right).toFixed(2)
          if (lg < minClear || rg < minClear) {
            issues.push(name + ' text inner gap ' + lg + '/' + rg + ' < ' + minClear)
          }
        }
      }
      for (const child of el.querySelectorAll('*')) {
        if (!child.checkVisibility()) continue
        const cb = child.getBoundingClientRect()
        if (cb.width <= 0 || cb.height <= 0) continue
        const lg = +(cb.left - inLeft).toFixed(2)
        const rg = +(inRight - cb.right).toFixed(2)
        if (lg < minClear || rg < minClear) {
          issues.push(name + ' child ' + child.tagName.toLowerCase() + ' inner gap ' + lg + '/' + rg + ' < ' + minClear)
        }
      }
    }
    for (const dx of [-21.8, 0, 21.8])
      for (const dy of [-21.8, 0, 21.8]) {
        const hit = document.elementFromPoint(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy)
        if (hit?.closest('button') !== el) issues.push([name, dx, dy, hit?.id])
      }
  }
  if (!panel.hidden) {
    const preview = panel.querySelector('#talent-preview').getBoundingClientRect()
    const actions = [...panel.querySelectorAll('.talent-actions button')]
      .filter((b) => b.checkVisibility())
      .map((b) => b.getBoundingClientRect())
    if (actions.length >= 2) {
      const leftDiff = +(actions[0].left - preview.left).toFixed(2)
      const rightDiff = +(preview.right - actions.at(-1).right).toFixed(2)
      if (Math.abs(leftDiff) > 1 || Math.abs(rightDiff) > 1) {
        issues.push('talent-actions edge mismatch ' + leftDiff + '/' + rightDiff)
      }
      const span = (vals) => +(Math.max(...vals) - Math.min(...vals)).toFixed(2)
      const hDiff = span(actions.map((b) => b.height))
      const tDiff = span(actions.map((b) => b.top))
      const bDiff = span(actions.map((b) => b.bottom))
      const cyDiff = span(actions.map((b) => (b.top + b.bottom) / 2))
      if (hDiff > 1 || tDiff > 1 || bDiff > 1 || cyDiff > 1) {
        issues.push('talent-actions row mismatch h=' + hDiff + ' t=' + tDiff + ' b=' + bDiff + ' cy=' + cyDiff)
      }
    }
  }
  return issues
}

export function mapAudit() {
  const tl = document.getElementById('safe-probe-tl')
  const br = document.getElementById('safe-probe-br')
  const sTL = tl ? getComputedStyle(tl) : null
  const sBR = br ? getComputedStyle(br) : null
  const rootStyle = getComputedStyle(document.documentElement)
  const vvTop = parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0
  const vvRight = parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0
  const vvBottom = parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0
  const vvLeft = parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0
  const safeBottom = (sBR ? parseFloat(sBR.height) || 0 : 0) + vvBottom
  const main = {
    left: (sTL ? parseFloat(sTL.width) || 0 : 0) + vvLeft,
    top: (sTL ? parseFloat(sTL.height) || 0 : 0) + vvTop,
    right: window.innerWidth - ((sBR ? parseFloat(sBR.width) || 0 : 0) + vvRight),
    bottom: window.innerHeight - safeBottom,
  }
  const atlas = document.getElementById('atlas').getBoundingClientRect()
  const open = document.getElementById('talents-open')
  const rect = open.getBoundingClientRect()
  const hints = document.getElementById('input-hints').getBoundingClientRect()
  const input = document.querySelector('main').dataset.input
  const cs = getComputedStyle(open)
  const outline = parseFloat(cs.outlineWidth) > 0 ? parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset) : 6
  const gapBetween = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom))
  const issues = []
  if (rect.width < 44 || rect.height < 44) issues.push('talents-open too small')
  if (rect.left < main.left - 0.5 || rect.top < main.top - 0.5 || rect.right > main.right + 0.5 || rect.bottom > main.bottom + 0.5) {
    issues.push('talents-open outside safe area')
  }
  const hasHints = hints.width > 0 && hints.height > 0 && (input === 'keys' || input === 'gamepad')
  const hintsGap = hasHints ? +(hints.top - (rect.bottom + outline)).toFixed(2) : null
  if (hasHints) {
    if (rect.left < hints.right && rect.right > hints.left && rect.top < hints.bottom && rect.bottom > hints.top) {
      issues.push('talents-open under input hints')
    }
    if (hintsGap < 6) issues.push('talents-open focus hints gap ' + hintsGap + ' < 6')
  }
  const footerIds = ['talents-open', 'achievements-open', 'bestiary-open', 'map-back']
  const turnIds = ['chapter-prev', 'chapter-next']
  const bottomRow = []
  const turnBoxes = []
  const inspectControl = (id, isFooter) => {
    const el = document.getElementById(id)
    if (!el || !el.checkVisibility()) return null
    const b = el.getBoundingClientRect()
    const ecs = getComputedStyle(el)
    const eOutline =
      parseFloat(ecs.outlineWidth) > 0 ? parseFloat(ecs.outlineWidth) + parseFloat(ecs.outlineOffset) : 6
    if (b.width < 44 || b.height < 44) issues.push(id + ' too small')
    if (b.left < main.left - 0.5 || b.top < main.top - 0.5 || b.right > main.right + 0.5 || b.bottom > main.bottom + 0.5) {
      issues.push(id + ' outside safe area')
    }
    if (hasHints) {
      if (
        b.left - eOutline < main.left - 0.5 ||
        b.top - eOutline < main.top - 0.5 ||
        b.right + eOutline > main.right + 0.5 ||
        b.bottom + eOutline > main.bottom + 0.5
      ) {
        issues.push(id + ' focus outline outside safe area')
      }
      if (b.left < hints.right && b.right > hints.left && b.top < hints.bottom && b.bottom > hints.top) {
        issues.push(id + ' under input hints')
      }
      if (isFooter) {
        const g = +(hints.top - (b.bottom + eOutline)).toFixed(2)
        if (g < 6) issues.push(id + ' focus hints gap ' + g + ' < 6')
      }
    }
    const bCy = (b.top + b.bottom) / 2
    for (const child of el.children) {
      if (!child.checkVisibility()) continue
      const cb = child.getBoundingClientRect()
      if (cb.width <= 0 || cb.height <= 0) continue
      const cDiff = Math.abs((cb.top + cb.bottom) / 2 - bCy)
      if (cDiff > 1) issues.push(id + ' child ' + child.tagName.toLowerCase() + ' centerY diff ' + cDiff.toFixed(2) + ' > 1')
    }
    return { id, rect: b, outline: eOutline }
  }
  for (const id of footerIds) {
    const entry = inspectControl(id, true)
    if (!entry) issues.push(id + ' missing')
    else {
      bottomRow.push(entry)
      if (entry.rect.top <= atlas.top + atlas.height * 0.5) {
        issues.push(id + ' moved out of bottom row')
      }
    }
  }
  for (const id of turnIds) {
    const entry = inspectControl(id, false)
    if (entry) {
      turnBoxes.push(entry)
      if (entry.rect.top > atlas.top + atlas.height * 0.5) {
        issues.push(id + ' dropped out of top bar')
      }
    }
  }
  const diffOf = (list, pick) => {
    if (list.length < 2) return 0
    const vals = list.map(pick)
    return +(Math.max(...vals) - Math.min(...vals)).toFixed(2)
  }
  const rowHeightDiff = diffOf(bottomRow, (c) => c.rect.height)
  const rowTopDiff = diffOf(bottomRow, (c) => c.rect.top)
  const rowBottomDiff = diffOf(bottomRow, (c) => c.rect.bottom)
  const rowCenterYDiff = diffOf(bottomRow, (c) => (c.rect.top + c.rect.bottom) / 2)
  if (rowHeightDiff > 1) issues.push('row height diff ' + rowHeightDiff + ' > 1')
  if (rowTopDiff > 1) issues.push('row top diff ' + rowTopDiff + ' > 1')
  if (rowBottomDiff > 1) issues.push('row bottom diff ' + rowBottomDiff + ' > 1')
  if (rowCenterYDiff > 1) issues.push('row centerY diff ' + rowCenterYDiff + ' > 1')
  let minControlGap = Infinity
  for (let i = 0; i < bottomRow.length; i++) {
    for (let j = i + 1; j < bottomRow.length; j++) {
      const a = bottomRow[i]
      const b = bottomRow[j]
      const gap = gapBetween(a.rect, b.rect)
      if (a.id === 'talents-open' || b.id === 'talents-open') minControlGap = Math.min(minControlGap, gap)
      if (gap < 8) issues.push(a.id + ' too close to ' + b.id + ': ' + gap.toFixed(2))
    }
  }
  const tally = document.getElementById('tally')
  if (tally && tally.checkVisibility()) {
    const tb = tally.getBoundingClientRect()
    for (const c of bottomRow) {
      const gap = gapBetween(c.rect, tb)
      if (c.id === 'talents-open') minControlGap = Math.min(minControlGap, gap)
      if (gap < 8) issues.push(c.id + ' too close to tally: ' + gap.toFixed(2))
    }
  }
  const chromeBoxes = [...bottomRow]
  const checkRowAlign = (groupName, els) => {
    const boxes = els
      .filter((el) => el && el.checkVisibility())
      .map((el) => ({ id: el.id || el.tagName, r: el.getBoundingClientRect() }))
    for (let i = 1; i < boxes.length; i++) {
      const a = boxes[0]
      const b = boxes[i]
      if (Math.abs(a.r.height - b.r.height) > 1) {
        issues.push(`${groupName} height mismatch ${a.id}(${a.r.height.toFixed(1)}) vs ${b.id}(${b.r.height.toFixed(1)})`)
      }
      if (Math.abs(a.r.top - b.r.top) > 1) {
        issues.push(`${groupName} top mismatch ${a.id}(${a.r.top.toFixed(1)}) vs ${b.id}(${b.r.top.toFixed(1)})`)
      }
      if (Math.abs(a.r.bottom - b.r.bottom) > 1) {
        issues.push(`${groupName} bottom mismatch ${a.id}(${a.r.bottom.toFixed(1)}) vs ${b.id}(${b.r.bottom.toFixed(1)})`)
      }
      const aCy = (a.r.top + a.r.bottom) / 2
      const bCy = (b.r.top + b.r.bottom) / 2
      if (Math.abs(aCy - bCy) > 1) {
        issues.push(`${groupName} centerY mismatch ${a.id}(${aCy.toFixed(1)}) vs ${b.id}(${bCy.toFixed(1)})`)
      }
    }
  }
  // Top-bar group: visible chapter-turn buttons and #chapter-title share exact height/top/bottom/centerY (<= 1px)
  const titleEl = document.getElementById('chapter-title')
  const turnEls = [...document.querySelectorAll('#atlas .chapter-turn')]
  checkRowAlign('atlas-top', [titleEl, ...turnEls])
  // #chapter-title stays strictly horizontally centered inside #atlas-header
  const headerEl = document.getElementById('atlas-header')
  if (titleEl && headerEl && titleEl.checkVisibility()) {
    const tr = titleEl.getBoundingClientRect()
    const hr = headerEl.getBoundingClientRect()
    const titleMid = (tr.left + tr.right) / 2
    const headerMid = (hr.left + hr.right) / 2
    if (Math.abs(titleMid - headerMid) > 1.5) {
      issues.push(`chapter-title off-center: ${titleMid.toFixed(1)} vs ${headerMid.toFixed(1)}`)
    }
  }
  // All visible footer buttons share height/top/bottom/centerY (<= 1px).
  checkRowAlign('atlas-footer', [...document.querySelectorAll('#atlas .atlas-footer-btn')])
  // Narrow portrait (<=540px): #tally sits centered right below #chapter-title
  const tallyEl = document.getElementById('tally')
  if (window.innerWidth <= 540 && titleEl && tallyEl && tallyEl.checkVisibility()) {
    const tr = titleEl.getBoundingClientRect()
    const sr = tallyEl.getBoundingClientRect()
    if (sr.top < tr.bottom + 1.5) issues.push(`narrow tally overlaps title: ${sr.top.toFixed(1)} < ${tr.bottom.toFixed(1)}`)
    const tMid = (tr.left + tr.right) / 2
    const sMid = (sr.left + sr.right) / 2
    if (Math.abs(tMid - sMid) > 2) issues.push(`narrow tally not centered under title: ${sMid.toFixed(1)} vs ${tMid.toFixed(1)}`)
  }
  // No stage flag (including star bar / badges) may overlap visible top-bar controls
  const topChrome = [titleEl, tallyEl, ...turnEls].filter((el) => el && el.checkVisibility())
  for (const stage of document.querySelectorAll('#atlas [data-stage]')) {
    if (!stage.checkVisibility()) continue
    for (const part of [stage, ...stage.querySelectorAll('strong, span, .heroic, .iron')]) {
      if (!part.checkVisibility()) continue
      const pr = part.getBoundingClientRect()
      for (const chrome of topChrome) {
        const cr = chrome.getBoundingClientRect()
        if (pr.left < cr.right && pr.right > cr.left && pr.top < cr.bottom && pr.bottom > cr.top) {
          issues.push(`${stage.dataset.stage} overlaps ${chrome.id || chrome.tagName}`)
        }
      }
    }
  }
  let minStageGap = Infinity
  for (const stage of document.querySelectorAll('#atlas [data-stage]')) {
    if (!stage.checkVisibility()) continue
    for (const part of [stage, ...stage.querySelectorAll('strong, span, .heroic, .iron')]) {
      if (!part.checkVisibility()) continue
      const pb = part.getBoundingClientRect()
      for (const c of chromeBoxes) {
        const gap = gapBetween(c.rect, pb)
        if (c.id === 'talents-open') minStageGap = Math.min(minStageGap, gap)
        if (gap < 8) issues.push(c.id + ' too close to ' + stage.dataset.stage + ': ' + gap.toFixed(2))
      }
    }
  }
  return {
    issues,
    input,
    chapter: document.getElementById('chapter-title').textContent,
    size: [+rect.width.toFixed(2), +rect.height.toFixed(2)],
    bottomOffset: +(atlas.bottom - safeBottom - rect.bottom).toFixed(2),
    hintsGap,
    rowAlignment: {
      count: bottomRow.length,
      heightDiff: rowHeightDiff,
      topDiff: rowTopDiff,
      bottomDiff: rowBottomDiff,
      centerYDiff: rowCenterYDiff,
      topTurns: turnBoxes.length,
    },
    minControlGap: +minControlGap.toFixed(2),
    minStageGap: +minStageGap.toFixed(2),
  }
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
    if (sessionStorage.getItem('seeded')) return
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(saveKey, JSON.stringify(six))
    sessionStorage.setItem('seeded', '1')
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
  const dragLimit = async (dx, dy) => {
    const box = await page.locator('#atlas').boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const checkMap = async (tag, expectedInput, expectedBottom) => {
    const info = await page.evaluate(mapAudit)
    console.log('map', label, tag, JSON.stringify(info))
    assert.deepEqual(info.issues, [], label + ' ' + tag)
    assert.equal(info.input, expectedInput, label + ' ' + tag + ' input')
    if (expectedBottom !== undefined) assert(Math.abs(info.bottomOffset - expectedBottom) <= 0.5, label + ' ' + tag + ' bottom ' + info.bottomOffset)
    assert.deepEqual(await page.evaluate(audit), [], label + ' ' + tag + ' audit')
  }
  await checkMap('ch1-touch', 'touch', 10)
  await page.mouse.click(4, 4)
  await checkMap('ch1-mouse', 'mouse', 10)
  await page.keyboard.press('ArrowRight')
  await checkMap('ch1-keys', 'keys')
  await pad(page, 14)
  await checkMap('ch1-pad', 'gamepad')
  await tap('#chapter-next')
  await checkMap('ch2-touch', 'touch', 10)
  await page.mouse.click(4, 4)
  await checkMap('ch2-mouse', 'mouse', 10)
  await page.keyboard.press('ArrowRight')
  await checkMap('ch2-keys', 'keys')
  await pad(page, 14)
  await checkMap('ch2-pad', 'gamepad')
  for (const [dx, dy, tag] of [[-120, -120, 'pan-nw'], [120, 120, 'pan-se']]) {
    await dragLimit(dx, dy)
    await pad(page, 14)
    await checkMap('ch2-' + tag + '-pad', 'gamepad')
  }
  await tap('#chapter-prev')
  for (const [dx, dy, tag] of [[-120, -120, 'pan-nw'], [120, 120, 'pan-se']]) {
    await dragLimit(dx, dy)
    await pad(page, 14)
    await checkMap('ch1-' + tag + '-pad', 'gamepad')
  }
  await tap('#achievements-open')
  assert(await page.locator('#achievements').isVisible())
  await pad(page, 1)
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'achievements-open')
  await checkMap('returned-from-hall-pad', 'gamepad')
  await tap('#talents-open')
  await check('first')
  await pad(page, 14)
  await pad(page, 1)
  await checkMap('returned-from-dial-pad', 'gamepad')
  if (width === 568 && insets.bottom === 12) {
    await page.screenshot({ path: join(folder, '568x320-gamepad-map.png') })
  }
  await tap('#talents-open')
  await check('reopened')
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
  await tap('#talent-reset')
  assert.equal(await page.locator('#talent-buy').textContent(), '确认洗点')
  await check('confirm-reset')
  await tap('[data-talent=bow]')
  await pad(page, 1)
  await checkMap('end-pad', 'gamepad')
  if (width === 568 && insets.bottom === 21) {
    for (const [tag, swapped] of [
      ['swap-right-notch', { left: 0, right: 47, bottom: 21 }],
      ['swap-left-notch', { left: 47, right: 0, bottom: 21 }],
    ]) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: swapped })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      await checkMap(tag, 'gamepad')
    }
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  }
  await tap('#chapter-next')
  await checkMap('end-touch-restored', 'touch', 10)
  // Fullscreen tip branch real-input gate on #atlas and #talents
  await page.addInitScript(() => {
    for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
      Object.defineProperty(document, key, { value: false })
  })
  await page.reload()
  await tap('#title-start')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'bestiary-open')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'talents-open')
  await page.keyboard.press('Alt+f')
  await page.locator('#fullscreen-tip').waitFor({ state: 'visible', timeout: 2000 })
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'fullscreen-tip-close')
  await page.keyboard.press('Enter')
  await page.locator('#fullscreen-tip').waitFor({ state: 'hidden', timeout: 2000 })
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'talents-open')
  await checkMap('fs-tip-map-closed', 'keys')
  await tap('#talents-open')
  const beforeFsTalent = await page.evaluate(() => document.activeElement?.dataset.talent)
  await page.keyboard.press('Alt+f')
  await page.locator('#fullscreen-tip').waitFor({ state: 'visible', timeout: 2000 })
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'fullscreen-tip-close')
  await tap('#fullscreen-tip-close')
  await page.locator('#fullscreen-tip').waitFor({ state: 'hidden', timeout: 2000 })
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.talent), beforeFsTalent)
  assert.deepEqual(await page.evaluate(audit), [], label + ' fs-tip-dial-closed')
  assert.deepEqual(errors, [])
  await context.close()
}

export async function portraitAtlasChecks(browser, url, folder, six, saveKey) {
  const ch1Only = { version: 2, campaignStars: { 'stage-01': 3 }, challengeBadges: { heroic: [], iron: [] }, heroXp: 0 }
  const cases = [
    { label: '390x844-59-vv', width: 390, height: 844, insets: { top: 59, bottom: 34 }, vv: { offsetTop: 12, height: 760 }, save: six, twoChapters: true },
    { label: '390x520-47', width: 390, height: 520, insets: { top: 47, bottom: 0 }, vv: null, save: six, twoChapters: true },
    { label: '390x844-ch1-only', width: 390, height: 844, insets: { top: 47, bottom: 34 }, vv: null, save: ch1Only, twoChapters: false },
    { label: '320x568-twoch', width: 320, height: 568, insets: { top: 20, bottom: 16 }, vv: null, save: six, twoChapters: true },
    { label: '320x568-ch1-only', width: 320, height: 568, insets: { top: 20, bottom: 16 }, vv: null, save: ch1Only, twoChapters: false },
  ]
  for (const c of cases) {
    const context = await browser.newContext({
      viewport: { width: c.width, height: c.height },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      offline: url.startsWith('file:'),
    })
    const errors = []
    context.on('weberror', (e) => errors.push(e.error().message))
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: c.insets })
    await page.addInitScript(({ save, saveKey, vv }) => {
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(save))
      if (vv) {
        const listeners = { resize: [], scroll: [] }
        const fakeVv = {
          offsetTop: vv.offsetTop,
          offsetLeft: 0,
          width: window.innerWidth,
          height: vv.height,
          scale: 1,
          addEventListener(type, fn) {
            if (listeners[type]) listeners[type].push(fn)
          },
          removeEventListener(type, fn) {
            if (listeners[type]) listeners[type] = listeners[type].filter((f) => f !== fn)
          },
          dispatchEvent(ev) {
            for (const fn of listeners[ev.type] ?? []) fn(ev)
            return true
          },
        }
        Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fakeVv })
      }
    }, { save: c.save, saveKey, vv: c.vv })
    await page.goto(url)
    const tap = async (selector) => {
      const b = await page.locator(selector).boundingBox()
      assert(b && b.width >= 44 && b.height >= 44, c.label + ' hit box ' + selector)
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    }
    const checkMap = async (tag, expectedInput) => {
      const info = await page.evaluate(mapAudit)
      console.log('portrait-map', c.label, tag, JSON.stringify(info))
      assert.deepEqual(info.issues, [], c.label + ' ' + tag)
      assert.equal(info.input, expectedInput, c.label + ' ' + tag + ' input')
      assert.deepEqual(await page.evaluate(audit), [], c.label + ' ' + tag + ' audit')
    }
    const dragLimit = async (dx, dy) => {
      const box = await page.locator('#atlas').boundingBox()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await tap('#title-start')
    if (!c.twoChapters) {
      assert(await page.locator('#chapter-prev').isHidden(), c.label + ' expected chapter-prev hidden')
      assert(await page.locator('#chapter-next').isHidden(), c.label + ' expected chapter-next hidden')
    }
    await checkMap('ch1-touch', 'touch')
    await page.mouse.click(4, 4)
    await checkMap('ch1-mouse', 'mouse')
    await page.keyboard.press('ArrowRight')
    await checkMap('ch1-keys', 'keys')
    await pad(page, 14)
    await checkMap('ch1-pad', 'gamepad')
    if (c.twoChapters) {
      // First tap on #chapter-next from gamepad mode must switch chapter immediately.
      await tap('#chapter-next')
      assert.equal(await page.locator('#chapter-title').textContent(), '霜脊隘口')
      await checkMap('ch2-touch', 'touch')
      await page.mouse.click(4, 4)
      await checkMap('ch2-mouse', 'mouse')
      await page.keyboard.press('ArrowRight')
      await checkMap('ch2-keys', 'keys')
      await pad(page, 14)
      await checkMap('ch2-pad', 'gamepad')
      for (const [dx, dy, tag] of [[-120, -120, 'pan-nw'], [120, 120, 'pan-se']]) {
        await dragLimit(dx, dy)
        await pad(page, 14)
        await checkMap('ch2-' + tag + '-pad', 'gamepad')
      }
      if (c.label === '390x844-59-vv') {
        await page.screenshot({ path: join(folder, '390x844-59-vv-gamepad-ch2.png') })
      }
    } else {
      for (const [dx, dy, tag] of [[-120, -120, 'pan-nw'], [120, 120, 'pan-se']]) {
        await dragLimit(dx, dy)
        await pad(page, 14)
        await checkMap('ch1-' + tag + '-pad', 'gamepad')
      }
    }
    // First tap on #achievements-open from gamepad mode, then back returns focus to #achievements-open.
    await tap('#achievements-open')
    assert(await page.locator('#achievements').isVisible())
    await pad(page, 1)
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'achievements-open')
    await checkMap('returned-from-hall-pad', 'gamepad')
    // First tap on #talents-open from gamepad mode, then back returns focus to #talents-open.
    await tap('#talents-open')
    assert(await page.locator('#talents').isVisible())
    await pad(page, 1)
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'talents-open')
    await checkMap('returned-from-dial-pad', 'gamepad')
    // First tap on #map-back from keys mode returns to title and focuses #title-start.
    await page.keyboard.press('ArrowRight')
    await checkMap('before-back-keys', 'keys')
    await tap('#map-back')
    assert(await page.locator('#atlas').isHidden())
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'title-start')
    assert.deepEqual(errors, [])
    await context.close()
  }
}
