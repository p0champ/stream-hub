import { getState, mergeRemote, onLocalChange, type State } from './store'

/** Keeps this device in step with the others through /api/state: pulls on start, when the app comes back to the
 * front and every minute while open; pushes a part a few seconds after it changes here. */
const PARTS = ['progress', 'saved', 'notes', 'quiz'] as const
type Part = (typeof PARTS)[number]

let lastSent: Record<Part, string> = { progress: '', saved: '', notes: '', quiz: '' }
let timer = 0
let pulling: Promise<void> | null = null

export function pull(): Promise<void> {
  if (pulling) return pulling
  pulling = fetch('/api/state', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { parts?: Partial<Record<Part, Record<string, { at: number }>>> } | null) => {
      if (!d?.parts) return
      mergeRemote(d.parts as Partial<State>)
      // What came from the server needn't be sent back unless it changes here.
      const s = getState()
      for (const p of PARTS) lastSent[p] = JSON.stringify(s[p])
    })
    .catch(() => {})
    .finally(() => (pulling = null))
  return pulling
}

async function push() {
  const s = getState()
  for (const p of PARTS) {
    const body = JSON.stringify(s[p])
    if (body === lastSent[p]) continue
    try {
      const r = await fetch('/api/state', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ part: p, doc: s[p] }),
        keepalive: body.length < 60000,
      })
      if (r.ok) lastSent[p] = body
    } catch {
      /* offline: try again on the next change or when back online */
    }
  }
}

/** Send now (e.g. on pause), so another device resumes at exactly this spot. */
export function pushSoon() {
  clearTimeout(timer)
  timer = window.setTimeout(push, 800)
}

/** Fetch the latest from other devices, waiting at most `ms` (used before resuming a lecture). */
export function pullWithin(ms: number) {
  return Promise.race([pull(), new Promise<void>((r) => setTimeout(r, ms))])
}

export function startSync() {
  pull().then(push)
  onLocalChange(() => {
    clearTimeout(timer)
    timer = window.setTimeout(push, 12000)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull()
    else push()
  })
  window.addEventListener('online', () => pull().then(push))
  window.setInterval(() => document.visibilityState === 'visible' && pull(), 60000)
}
