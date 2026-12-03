// When a realm has no current catalog (the nightly read stopped, or a Hall just moved to a new country), the app
// falls back to TMDB, but never to TMDB's search alone: in Dec 2026 it put Dune and The Godfather on Viaplay in
// Denmark while those films' own TMDB pages didn't list Viaplay at all.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map([['ygg.current', '"peter"']]);
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const now = Math.floor(Date.now() / 1000);
const VIAPLAY_TITLE = 1022789;
const WRONG = [438631, 238, 27205]; // Dune, The Godfather, Inception
const STALE = { syncedAt: now - 10 * 86400, country: 'DK', service: 'viaplay', count: 1, prefix: 'https://', titles: { 'movie:438631': 'viaplay.dk/film/dune' }, added: {}, expires: {}, news: {} };

globalThis.fetch = async (input) => {
  const url = new URL(String(input), 'http://app');
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  // Only a catalog last read ten days ago: no longer trusted.
  if (url.pathname === '/jw/index.json') return json({ syncedAt: STALE.syncedAt, files: { 'DK-viaplay': { syncedAt: STALE.syncedAt, count: 1 } } });
  if (url.pathname === '/jw/DK-viaplay.json') return json(STALE);
  if (url.pathname === '/catalog.json' || url.pathname === '/verified.json') return json({ syncedAt: 0, titles: {}, removed: {}, services: {} });
  if (url.pathname === '/api/tmdb') {
    const path = url.searchParams.get('path');
    if (path === '/discover/movie')
      return json({ page: 1, total_pages: 1, results: [...WRONG, VIAPLAY_TITLE].map((id) => ({ id, title: `Film ${id}`, release_date: '2000-01-01' })) });
    const p = /^\/movie\/(\d+)\/watch\/providers$/.exec(path ?? '');
    if (p) {
      const id = Number(p[1]);
      const DK = id === VIAPLAY_TITLE ? { flatrate: [{ provider_id: 76, provider_name: 'Viaplay', logo_path: null }] } : { rent: [{ provider_id: 2, provider_name: 'Apple TV Store', logo_path: null }] };
      return json({ id, results: { DK } });
    }
  }
  return new Response('not found', { status: 404 });
};

const { discover, availability, myServicesFor } = await import('../src/lib/tmdb.ts');

test('without a current catalog, a title is shown only if its own listing has the service', async () => {
  const { items } = await discover({ type: 'movie', providers: [76] });
  assert.deepEqual(items.map((t) => t.id), [VIAPLAY_TITLE]);
  for (const id of WRONG) assert.deepEqual(myServicesFor(await availability('movie', id), ['viaplay']), []);
});
