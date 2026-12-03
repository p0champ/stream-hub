// Don't Try service worker: the app opens offline, and the catalogue and transcripts you've seen stay available.
// Downloaded lectures are kept separately (Cache 'dt-media-v1') and never touched here.
const SHELL = 'dt-shell-v1'
const DATA = 'dt-data-v1'
const IMAGES = 'dt-img-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('dt-') && ![SHELL, DATA, IMAGES, 'dt-media-v1'].includes(k)).map((k) => caches.delete(k))),
    ),
  )
  self.clients.claim()
})

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName)
  try {
    const res = await fetch(req)
    if (res.ok) cache.put(fallbackUrl || req, res.clone())
    return res
  } catch (err) {
    const hit = await cache.match(fallbackUrl || req)
    if (hit) return hit
    throw err
  }
}

async function cacheFirst(req, cacheName, max) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(req)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok || res.type === 'opaque') {
    cache.put(req, res.clone())
    if (max) cache.keys().then((keys) => keys.length > max && cache.delete(keys[0]))
  }
  return res
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') return e.respondWith(networkFirst(req, SHELL, '/'))
    if (url.pathname.startsWith('/assets/')) return e.respondWith(cacheFirst(req, SHELL))
    if (url.pathname.startsWith('/data/')) return e.respondWith(networkFirst(req, DATA))
    if (url.pathname.startsWith('/icons/')) return e.respondWith(cacheFirst(req, SHELL))
    return
  }
  if (url.hostname === 'i.ytimg.com' || url.hostname === 'oyc.yale.edu' && url.pathname.includes('/styles/') || url.hostname === 'ocw.mit.edu' && /\.(jpe?g|png)$/i.test(url.pathname)) {
    return e.respondWith(cacheFirst(req, IMAGES, 600))
  }
})
