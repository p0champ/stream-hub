import { setDownload, getState } from './store'

/** Offline lectures live in the browser's Cache Storage, one entry per lecture, and only when you tap download. */
const CACHE = 'dt-media-v1'
const entry = (key: string) => `/offline/${key}`

/** Same-origin paths for sources that don't allow cross-site downloads (Vercel forwards them, see vercel.json). */
export function fetchableUrl(url: string): string {
  return url.replace(/^https?:\/\/oyc\.yale\.edu\/sites\/default\/files\//, '/media/yale/')
}

const objectUrls = new Map<string, string>()

export async function localFileUrl(key: string): Promise<{ url: string; kind: 'audio' | 'video' } | null> {
  const d = getState().downloads[key]
  if (!d || !('caches' in window)) return null
  try {
    if (objectUrls.has(key)) return { url: objectUrls.get(key)!, kind: d.kind }
    const cache = await caches.open(CACHE)
    const res = await cache.match(entry(key))
    if (!res) {
      setDownload(key, null)
      return null
    }
    const url = URL.createObjectURL(await res.blob())
    objectUrls.set(key, url)
    return { url, kind: d.kind }
  } catch {
    return null
  }
}

type Job = { progress: number; abort: AbortController }
const jobs = new Map<string, Job>()
const jobListeners = new Set<() => void>()
const emit = () => jobListeners.forEach((l) => l())
export const onJobs = (fn: () => void) => {
  jobListeners.add(fn)
  return () => {
    jobListeners.delete(fn)
  }
}
export const jobProgress = (key: string) => jobs.get(key)?.progress

export async function download(key: string, url: string, kind: 'audio' | 'video') {
  if (jobs.has(key)) return
  const abort = new AbortController()
  jobs.set(key, { progress: 0, abort })
  emit()
  try {
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
    const res = await fetch(fetchableUrl(url), { signal: abort.signal })
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
    const total = Number(res.headers.get('content-length')) || 0
    const type = res.headers.get('content-type') || (kind === 'audio' ? 'audio/mpeg' : 'video/mp4')
    // Stream straight to disk (a lecture can be hundreds of MB), counting bytes on the way for the progress ring.
    let got = 0
    const counted = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctl) {
          got += chunk.length
          const j = jobs.get(key)
          if (j && total) {
            const p = got / total
            if (p - j.progress > 0.01) {
              j.progress = p
              emit()
            }
          }
          ctl.enqueue(chunk)
        },
      }),
    )
    const cache = await caches.open(CACHE)
    await cache.put(entry(key), new Response(counted, { headers: { 'content-type': type } }))
    setDownload(key, { key, bytes: got, at: Date.now(), kind })
  } finally {
    jobs.delete(key)
    emit()
  }
}

export function cancelDownload(key: string) {
  jobs.get(key)?.abort.abort()
}

export async function removeDownload(key: string) {
  try {
    const cache = await caches.open(CACHE)
    await cache.delete(entry(key))
  } catch {
    /* already gone */
  }
  const u = objectUrls.get(key)
  if (u) URL.revokeObjectURL(u)
  objectUrls.delete(key)
  setDownload(key, null)
}

export function fmtBytes(n: number) {
  if (n > 1e9) return (n / 1e9).toFixed(1) + ' GB'
  return Math.round(n / 1e6) + ' MB'
}
