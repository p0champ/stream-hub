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

const FOCUSABLE = 'a[href], button:not([disabled]), input, textarea, [tabindex="0"]'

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
  const a = cur.getBoundingClientRect()
  const ax = a.left + a.width / 2
  const ay = a.top + a.height / 2
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const el of all) {
    const b = el.getBoundingClientRect()
    const bx = b.left + b.width / 2
    const by = b.top + b.height / 2
    const dx = bx - ax
    const dy = by - ay
    let along: number
    let across: number
    if (dir === 'right') [along, across] = [b.left - a.right + 1, dy]
    else if (dir === 'left') [along, across] = [a.left - b.right + 1, dy]
    else if (dir === 'down') [along, across] = [b.top - a.bottom + 1, dx]
    else [along, across] = [a.top - b.bottom + 1, dx]
    if (along < -4) continue
    // Prefer things straight ahead; in rows, stay in the same row.
    const overlap =
      dir === 'left' || dir === 'right' ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const score = Math.max(0, along) + Math.abs(across) * (overlap > 0 ? 0.3 : 2.5)
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  if (best) {
    best.focus({ preventScroll: true })
    best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    // Keep a row's first item away from the screen edge.
    const row = best.closest('.row')
    if (row && (dir === 'left' || dir === 'right')) best.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
    if (dir === 'up' && best.getBoundingClientRect().top < 120 && !best.closest('.tabbar')) window.scrollBy({ top: -160, behavior: 'smooth' })
  }
}

export function startTV(back: () => boolean) {
  if (!isTV) return
  document.documentElement.classList.add('tv')
  window.__dtBack = back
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
      if (dir && !(typing && (dir === 'left' || dir === 'right'))) {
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
        [...document.querySelectorAll<HTMLElement>('.welcome button')].find(visible) ||
        [...document.querySelectorAll<HTMLElement>('main ' + FOCUSABLE.split(', ').join(', main '))].find(visible)
      first?.focus({ preventScroll: true })
    }
  }
  setInterval(ensure, 700)
}
