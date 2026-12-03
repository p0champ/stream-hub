/** TV mode (the Google TV app opens the site with ?tv=1): remote-friendly focus, arrow-key navigation between
 * whatever is on screen, Back handled by the app before leaving it. */
export const isTV = (() => {
  try {
    if (new URLSearchParams(location.search).get('tv') === '1') localStorage.setItem('dt.tv', '1')
    return localStorage.getItem('dt.tv') === '1' || /DontTryTV/.test(navigator.userAgent)
  } catch {
    return /DontTryTV/.test(navigator.userAgent)
  }
})()

declare global {
  interface Window {
    __dtBack?: () => boolean
    __dtKeys?: (e: KeyboardEvent) => boolean
  }
}

const FOCUSABLE = 'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input, textarea, [tabindex="0"]'

function visible(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return false
  const st = getComputedStyle(el)
  return st.visibility !== 'hidden' && st.display !== 'none' && !el.closest('[aria-hidden="true"]')
}

/** Move focus to the nearest focusable element in the arrow's direction. */
function move(dir: 'up' | 'down' | 'left' | 'right') {
  const cur = document.activeElement as HTMLElement | null
  const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el !== cur && visible(el))
  if (!cur || cur === document.body) {
    all[0]?.focus()
    return
  }
  // An element can name where a press goes (the video: Down goes to the lecture's own controls, not the side column).
  const named = cur.dataset?.[('tv' + dir[0].toUpperCase() + dir.slice(1)) as 'tvDown']
  const target = named ? [...document.querySelectorAll<HTMLElement>(named)].find(visible) : null
  if (target) {
    target.focus({ preventScroll: true })
    reveal(target)
    return
  }
  const a = cur.getBoundingClientRect()
  const ax = a.left + a.width / 2
  const ay = a.top + a.height / 2
  if (Number.isNaN(ax)) return
  const geo = all.map((el) => {
    const b = el.getBoundingClientRect()
    const along =
      dir === 'right' ? b.left - a.right + 1 : dir === 'left' ? a.left - b.right + 1 : dir === 'down' ? b.top - a.bottom + 1 : a.top - b.bottom + 1
    const across = dir === 'left' || dir === 'right' ? b.top + b.height / 2 - ay : b.left + b.width / 2 - ax
    const overlap =
      dir === 'left' || dir === 'right' ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left)
    return { el, along: Math.max(0, along), raw: along, across: Math.abs(across), overlap }
  }).filter((g) => g.raw >= -4)
  let best: HTMLElement | null = null
  if (dir === 'up' || dir === 'down') {
    // Always the next line first (never skip a short row), then the item in it closest to where we are.
    const near = Math.min(...geo.map((g) => g.along))
    const line = geo.filter((g) => g.along <= near + 40)
    line.sort((p, q) => p.across - q.across)
    best = line[0]?.el ?? null
  } else {
    // Sideways: stay on the same line; only leave it if nothing is left on it.
    const same = geo.filter((g) => g.overlap > 0)
    const pool = same.length ? same : geo
    pool.sort((p, q) => p.along + p.across * 2 - (q.along + q.across * 2))
    best = pool[0]?.el ?? null
  }
  if (best) {
    best.focus({ preventScroll: true })
    reveal(best)
  }
}

/** Scroll so the focused thing sits in a calm, predictable place: rows slide so the item lines up with the row's
 * left edge; the page puts the item's row a third of the way down (the top bar when at the top). Instant, so the
 * next press always measures the settled layout. */
function reveal(el: HTMLElement) {
  const row = el.closest<HTMLElement>('.row')
  if (row) {
    const pad = parseFloat(getComputedStyle(row).paddingLeft) || 0
    const r = el.getBoundingClientRect()
    const rr = row.getBoundingClientRect()
    row.scrollLeft += r.left - rr.left - pad
  }
  if (el.closest('.tabbar') || el.closest('.hero') || el.closest('.lecture-top')) {
    window.scrollTo(0, 0)
    return
  }
  // Below the video on a lecture page: never leave the video half on screen; move it fully away (it becomes
  // the small player in the corner).
  const top0 = document.querySelector<HTMLElement>('.lecture-top')
  if (top0 && el.closest('.lecture-body')) {
    const bottom = top0.getBoundingClientRect().bottom
    if (bottom > 0) window.scrollBy(0, bottom)
  }
  const vh = window.innerHeight
  const margin = 60 // keep focus well inside the picture (TVs crop the edges)
  // Sticky bars (tabs, chapter headings) cover the top of the page: count them as edge.
  const sticky = [...document.querySelectorAll<HTMLElement>('.tabs, .transcript .chap')].filter((x) => getComputedStyle(x).position === 'sticky' && x.getBoundingClientRect().top <= 1)
  const top = margin + sticky.reduce((h, x) => Math.max(h, x.getBoundingClientRect().bottom), 0)
  if (row) {
    // A row of cards: show the whole section, its heading near the top.
    const sec = row.closest<HTMLElement>('section') || row
    const b = sec.getBoundingClientRect()
    if (b.top < top - margin + 8 || b.bottom > vh - 8) window.scrollBy(0, b.top - (top - margin + 24))
    return
  }
  const r = el.getBoundingClientRect()
  if (r.top < top) window.scrollBy(0, r.top - top)
  else if (r.bottom > vh - margin) window.scrollBy(0, Math.min(r.bottom - (vh - margin), r.top - top))
}

let started = false
export function startTV(back: () => boolean) {
  if (!isTV) return
  window.__dtBack = back
  if (started) return
  started = true
  document.documentElement.classList.add('tv')
  window.addEventListener(
    'keydown',
    (e) => {
      if (window.__dtKeys?.(e)) {
        e.preventDefault()
        return
      }
      const target = e.target as HTMLElement
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
      const map: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
      const dir = map[e.key]
      const sideways = dir === 'left' || dir === 'right'
      if (dir && !(sideways && (typing || target.dataset?.tvLr))) {
        e.preventDefault()
        move(dir)
      }
    },
    true,
  )
  // Something always has focus, so the first press of the remote does something.
  const ensure = () => {
    const a = document.activeElement
    if (!a || a === document.body) {
      const first =
        [...document.querySelectorAll<HTMLElement>('.welcome button, main .solid-btn, .hero-open')].find(visible) ||
        [...document.querySelectorAll<HTMLElement>('main ' + FOCUSABLE.split(', ').join(', main '))].find(visible)
      first?.focus({ preventScroll: true })
    }
  }
  setInterval(ensure, 700)
}
