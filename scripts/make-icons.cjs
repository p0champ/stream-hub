// Renders the crest into the app icons (public/icons). Run: node scripts/make-icons.cjs (needs the dev server on 5181)
const { chromium } = require('playwright')
if (process.argv[2] !== 'tv')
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

// The Google TV launcher: banner (320×180) and icon for the TV app. Run: node scripts/make-icons.cjs tv
if (process.argv[2] === 'tv')
  (async () => {
    const b = await chromium.launch()
    const p = await b.newPage()
    await p.addInitScript(() => localStorage.setItem('dt.state.v1', JSON.stringify({ entered: true })))
    await p.goto('http://localhost:5181/')
    await p.waitForTimeout(1500)
    const svg = await p.evaluate(() => document.querySelector('.brandmark svg')?.outerHTML)
    const fit = (s) => s.replace(/width="[^"]+"/, 'width="100%"').replace(/height="[^"]+"/, 'height="100%"')
    const bg = 'background:radial-gradient(120% 90% at 30% 40%,#16283a 0%,#0b1620 70%);color:#ece5d6;--crest-bg:#0f1d2a'
    const garamond = 'http://localhost:5181/node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-500-normal.woff2'
    await p.setViewportSize({ width: 320, height: 180 })
    await p.setContent(`<html><head><style>@font-face{font-family:G;src:url(${garamond})}</style></head>
      <body style="margin:0;width:320px;height:180px;display:flex;align-items:center;gap:18px;padding:0 28px;box-sizing:border-box;${bg}">
      <div style="width:92px;height:118px;flex:none">${fit(svg)}</div>
      <div style="font-family:G,serif;font-size:31px;letter-spacing:.09em;line-height:1">DON'T<br>TRY</div></body></html>`)
    await p.waitForTimeout(600)
    await p.screenshot({ path: 'tv/app/src/main/res/drawable-xhdpi/banner.png' })
    await p.setViewportSize({ width: 96, height: 96 })
    await p.setContent(`<html><body style="margin:0;width:96px;height:96px;display:grid;place-items:center;${bg}"><div style="width:68px">${fit(svg)}</div></body></html>`)
    await p.waitForTimeout(300)
    await p.screenshot({ path: 'tv/app/src/main/res/mipmap-xhdpi/ic_launcher.png' })
    await b.close()
  })()
