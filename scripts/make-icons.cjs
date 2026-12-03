// Renders the crest into the app icons (public/icons). Run: node scripts/make-icons.cjs (needs the dev server on 5181)
const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage()
  await p.addInitScript(() => localStorage.setItem('dt.state.v1', JSON.stringify({ entered: true })))
  await p.goto('http://localhost:5181/')
  await p.waitForTimeout(1500)
  const svg = await p.evaluate(() => {
    const el = document.querySelector('.brandmark svg')
    return el ? el.outerHTML : null
  })
  if (!svg) throw new Error('crest not found (home page brandmark)')
  for (const [name, size, scale] of [['icon-512', 512, 0.7], ['icon-192', 192, 0.7], ['apple-touch-icon', 180, 0.72], ['icon-maskable-512', 512, 0.56]]) {
    await p.setViewportSize({ width: size, height: size })
    await p.setContent(`<html><body style="margin:0;background:radial-gradient(120% 90% at 50% 40%,#16283a 0%,#0b1620 65%);width:${size}px;height:${size}px;display:grid;place-items:center;color:#ece5d6;--crest-bg:#0f1d2a">
      <div style="width:${size * scale}px">${svg.replace(/width="[^"]+"/, 'width="100%"').replace(/height="[^"]+"/, 'height="100%"')}</div></body></html>`)
    await p.waitForTimeout(300)
    await p.screenshot({ path: `public/icons/${name}.png` })
  }
  await b.close()
})()
