// When a realm's nightly file is missing or old (the nightly read stopped, or a Hall just moved to a new country),
// the app reads that catalog live (/api/realm). It never falls back to TMDB: in Dec 2026 TMDB put Dune and The
// Godfather on Viaplay in Denmark. If the live read fails too, nothing is shown on that service.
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
const LIVE = { ...STALE, syncedAt: now - 60, titles: { [`movie:${VIAPLAY_TITLE}`]: 'viaplay.dk/film/the-real-one' } };
const asked = [];

globalThis.fetch = async (input) => {
  const url = new URL(String(input), 'http://app');
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  // Only a catalog last read ten days ago: no longer trusted.
  if (url.pathname === '/jw/index.json') return json({ syncedAt: STALE.syncedAt, files: { 'DK-viaplay': { syncedAt: STALE.syncedAt, count: 1 } } });
  if (url.pathname === '/jw/DK-viaplay.json') return json(STALE);
  if (url.pathname === '/api/realm') {
    asked.push(`${url.searchParams.get('country')}-${url.searchParams.get('service')}`);
    // Viaplay's catalog is read live; Netflix's can't be read just now.
    return url.searchParams.get('service') === 'viaplay' ? json(LIVE) : json({ error: 'JustWatch: HTTP 503' }, 502);
  }
  if (url.pathname === '/catalog.json' || url.pathname === '/verified.json') return json({ syncedAt: 0, titles: {}, removed: {}, services: {} });
  if (url.pathname === '/api/tmdb') {
    const path = url.searchParams.get('path');
    if (path === '/discover/movie')
      return json({ page: 1, total_pages: 1, results: [...WRONG, VIAPLAY_TITLE].map((id) => ({ id, title: `Film ${id}`, release_date: '2000-01-01' })) });
    const p = /^\/movie\/(\d+)\/watch\/providers$/.exec(path ?? '');
    // TMDB lists all of them on Viaplay and Netflix in Denmark.
    if (p) return json({ id: Number(p[1]), results: { DK: { flatrate: [76, 8].map((id) => ({ provider_id: id, provider_name: `P${id}`, logo_path: null })) } } });
  }
  return new Response('not found', { status: 404 });
};

const { discover, availability, myServicesFor, otherStreaming } = await import('../src/lib/tmdb.ts');

test('without a recent nightly file, the realm is read live, and only its titles are shown', async () => {
  const { items } = await discover({ type: 'movie', providers: [76] });
  assert.deepEqual(items.map((t) => t.id), [VIAPLAY_TITLE]);
  assert.ok(asked.includes('DK-viaplay'));
  for (const id of WRONG) assert.deepEqual(myServicesFor(await availability('movie', id), ['viaplay']), []);
  const a = await availability('movie', VIAPLAY_TITLE);
  assert.equal(a.services.viaplay?.link, 'https://viaplay.dk/film/the-real-one');
});

test('a service whose catalog can’t be read isn’t named as "elsewhere" on TMDB’s word', async () => {
  const a = await availability('movie', 27205);
  assert.deepEqual(otherStreaming(a, ['viaplay']), []);
  assert.ok(a.hidden.some((h) => h.service === 'netflix' && h.why === 'unchecked'));
  assert.deepEqual(a.unchecked, [], 'not one of Peter’s realms, so the page doesn’t mention it');
});
