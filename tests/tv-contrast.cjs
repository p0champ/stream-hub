// TV legibility: every focusable thing on the main TV pages, unfocused and focused, has readable text
// (contrast at least 4.5:1 against the solid colour behind it). Run with the dev server on 5181:
// node tests/tv-contrast.cjs
const { chromium } = require('playwright')

const PAGES = ['/', '/subjects', '/search', '/course/phil-176', '/course/phil-176/2', '/profile', '/quiz/phil-176/q1']
const MIN = 4.5

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 }, userAgent: 'X DontTryTV' })
  const state = { entered: true, saved: { 'phil-176': { on: true, at: 1 } }, progress: { 'phil-176/1': { pos: 600, dur: 2600, done: true, at: 1 } } }
  await ctx.addInitScript((s) => localStorage.setItem('dt.state.v1', s), JSON.stringify(state))
  await ctx.route(/youtube|ytimg|googlevideo/, (r) => r.abort())
  const page = await ctx.newPage()
  const problems = []
  for (const path of PAGES) {
    await page.goto('http://localhost:5181' + path + '?tv=1', { waitUntil: 'networkidle' })
    await page.waitForTimeout(900)
    const found = await page.evaluate((MIN) => {
      const parse = (c) => {
        const m = c.match(/rgba?\(([^)]+)\)/)
        if (!m) return null
        const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
        return { r, g, b, a }
      }
      const lum = ({ r, g, b }) => {
        const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
      }
      const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 })
      // The solid colour behind an element, blending translucent layers; null over pictures (can't judge).
      const behind = (el) => {
        const layers = []
        for (let n = el; n; n = n.parentElement) {
          const st = getComputedStyle(n)
          if (st.backgroundImage !== 'none' && !/gradient/.test(st.backgroundImage)) return null
          if (n.tagName === 'IMG' || n.classList.contains('cover')) return null
          const c = parse(st.backgroundColor)
          if (c && c.a > 0) {
            layers.push(c)
            if (c.a >= 0.99) break
          }
        }
        let base = { r: 255, g: 255, b: 255, a: 1 }
        if (!layers.length || layers[layers.length - 1].a < 0.99) base = parse(getComputedStyle(document.body).backgroundColor) || base
        return layers.reverse().reduce((acc, l) => mix(l, acc), base)
      }
      // Anything covering it that is a picture (a hero image under a transparent header) makes it unjudgeable.
      const overPicture = (el) => {
        const r = el.getBoundingClientRect()
        const stack = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return stack.some((n) => n.tagName === 'IMG' || n.classList.contains('cover') || n.classList.contains('hero'))
      }
      const check = (el, label) => {
        const out = []
        const texts = [el, ...el.querySelectorAll('*')].filter((n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))
        for (const t of texts) {
          const st = getComputedStyle(t)
          if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.5) continue
          if (overPicture(t)) continue
          const fg = parse(st.color)
          const bg = behind(t)
          if (!fg || !bg) continue
          const f = mix(fg, bg)
          const [hi, lo] = [lum(f), lum(bg)].sort((a, b) => b - a)
          const ratio = (hi + 0.05) / (lo + 0.05)
          if (ratio < MIN) out.push(`${label} "${t.textContent.trim().slice(0, 30)}" ${ratio.toFixed(2)}:1`)
        }
        return out
      }
      const sel = 'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), [tabindex="0"]'
      const els = [...document.querySelectorAll(sel)].filter((e) => {
        const r = e.getBoundingClientRect()
        return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[aria-hidden="true"]')
      })
      const out = []
      for (const e of els) {
        out.push(...check(e, 'unfocused'))
        e.focus({ preventScroll: true })
        out.push(...check(e, 'focused'))
      }
      return out
    }, MIN)
    for (const f of found) problems.push(`${path}: ${f}`)
  }
  await b.close()
  const unique = [...new Set(problems)]
  if (unique.length) {
    console.log('FAIL: hard-to-read text on the TV\n' + unique.slice(0, 60).join('\n'))
    process.exit(1)
  }
  console.log(`PASS: TV text is readable on ${PAGES.length} pages (≥ ${MIN}:1)`)
})()
