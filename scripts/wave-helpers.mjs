import assert from 'node:assert/strict'

/**
 * Tap #incoming on touch to open #scout without launching the wave.
 * Verifies #scout and #summon (>= 44x44) become visible and wave does not advance.
 */
export async function peekScout(page, touch, label = '') {
  const waveBefore = await page.locator('#wave').textContent()
  if (!(await page.locator('#scout').isVisible())) {
    await touch('#incoming')
  }
  assert(await page.locator('#scout').isVisible(), `${label} #scout did not open on #incoming tap`)
  assert.equal(
    await page.locator('#incoming').getAttribute('aria-expanded'),
    'true',
    `${label} #incoming aria-expanded should be true while #scout is open`,
  )
  const summonBox = await page.locator('#summon').boundingBox()
  assert(
    summonBox && summonBox.width >= 44 && summonBox.height >= 44,
    `${label} #scout #summon must be visible and >= 44x44`,
  )
  assert.equal(
    await page.locator('#wave').textContent(),
    waveBefore,
    `${label} first tap on #incoming must not launch wave`,
  )
  return summonBox
}

/**
 * Launch the next wave via the unified 2-step touch flow:
 * 1) Open #scout via #incoming (if not already open)
 * 2) Confirm via #summon inside #scout (or 2nd tap on #incoming when via === 'incoming')
 */
export async function launchWave(page, touch, { via = 'summon', label = '' } = {}) {
  const waveBefore = await page.locator('#wave').textContent()
  await peekScout(page, touch, label)
  await touch(via === 'incoming' ? '#incoming' : '#summon')
  assert(await page.locator('#scout').isHidden(), `${label} #scout should close after launch`)
  assert.notEqual(
    await page.locator('#wave').textContent(),
    waveBefore,
    `${label} wave should advance after confirm (${via})`,
  )
}
