import assert from 'node:assert/strict'

function install({ key, fixture }) {
  if (window !== window.top) return
  if (fixture) {
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(key, fixture.raw)
    if (fixture.backup != null) localStorage.setItem(key + ':backup', fixture.backup)
  }
  window.writes = 0
  const write = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, v) {
    if (k.startsWith('ember-bastion:campaign:')) window.writes++
    return write.call(this, k, v)
  }
}

// Keep the seed out of every later document, even when session storage is lost.
export async function openCampaign(page, url, key, fixture, options) {
  const first = await page.addInitScript(install, { key, fixture })
  try {
    await page.goto(url, options)
  } finally {
    await first.dispose()
  }
  await page.addInitScript(install, { key })
}

export async function reloadCampaign(page, key, frames, options) {
  const snapshot = () => page.evaluate((k) => [
    localStorage.getItem(k), localStorage.getItem(k + ':backup'),
  ], key)
  const [raw, backup] = await snapshot()
  assert(raw !== null, 'missing save before reload')
  // Regression probe for the former session-scoped seed guard.
  await page.evaluate(() => sessionStorage.removeItem('seeded'))
  await page.reload(options)
  await frames(4)
  const after = await snapshot()
  assert.equal(await page.evaluate(() => window.writes), 0)
  assert(raw === after[0], 'save changed on reload')
  assert(backup === after[1], 'backup changed on reload')
}
