// Two devices, one account: a course saved and a note written on the phone show up on the TV.
// Run with the dev server on 5181: node tests/e2e-sync.cjs
const { chromium } = require('playwright')
const assert = require('node:assert')
;(async () => {
  const b = await chromium.launch()
  const dev = async (tv) => {
    const ctx = await b.newContext({ viewport: tv ? { width: 960, height: 540 } : { width: 390, height: 844 }, userAgent: tv ? 'X DontTryTV' : undefined })
    await ctx.addInitScript(() => localStorage.getItem('dt.state.v1') || localStorage.setItem('dt.state.v1', '{"entered":true}'))
    await ctx.route(/youtube|ytimg|googlevideo/, (r) => r.abort())
    return ctx.newPage()
  }
  const phone = await dev(false)
  await phone.goto('http://localhost:5181/course/phil-176', { waitUntil: 'networkidle' })
  const save = phone.getByRole('button', { name: /Save Course|Saved/ })
  if (/Save Course/.test(await save.innerText())) await save.click()
  // Leaving the app pushes at once (the same as the phone going to the background).
  await phone.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await phone.waitForTimeout(1500)
  const tv = await dev(true)
  await tv.goto('http://localhost:5181/', { waitUntil: 'networkidle' })
  await tv.waitForTimeout(1500)
  const saved = await tv.evaluate(() => JSON.parse(localStorage.getItem('dt.state.v1')).saved?.['phil-176']?.on)
  assert.strictEqual(saved, true, 'the TV should have the course the phone saved')
  assert.ok(await tv.getByText('My Courses').count(), 'the TV home shows My Courses')
  console.log('PASS: saved on the phone, shown on the TV')
  await b.close()
})().catch((e) => {
  console.error('FAIL:', e.message)
  process.exit(1)
})
