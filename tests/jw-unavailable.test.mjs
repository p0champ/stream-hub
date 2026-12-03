// If no catalog can be had at all (no nightly file, and the live read fails), nothing is shown on those services and
// the title page says it couldn't check, rather than guessing from TMDB. A failure isn't kept: the next try, half
// a minute later, can succeed.
// Run: npm test
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map([['ygg.current', '"bastian"']]);
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const now = Math.floor(Date.now() / 1000);
const TITLE = 27205;
let up = false;

globalThis.fetch = async (input) => {
  const url = new URL(String(input), 'http://app');
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  // The site's fallback page instead of the index (a missing file), and the live read failing until `up`.
  if (url.pathname === '/jw/index.json') return new Response('<!doctype html>', { status: 200 });
  if (url.pathname === '/api/realm') {
    const service = url.searchParams.get('service');
    if (!up) return json({ error: 'JustWatch: HTTP 503' }, 502);
    const titles = service === 'netflix' ? { [`movie:${TITLE}`]: 'www.netflix.com/title/70131314' } : {};
    return json({ syncedAt: now, country: url.searchParams.get('country'), service, count: 1, prefix: 'https://', titles, added: {}, expires: {}, news: {} });
  }
  if (url.pathname === '/catalog.json' || url.pathname === '/verified.json') return json({ syncedAt: 0, titles: {}, removed: {}, services: {} });
  if (url.pathname === '/api/tmdb') {
    const path = url.searchParams.get('path');
    if (path === '/discover/movie') return json({ page: 1, total_pages: 1, results: [{ id: TITLE, title: 'Inception', release_date: '2010-07-15' }] });
    if (/^\/movie\/\d+\/watch\/providers$/.test(path ?? ''))
      return json({ id: TITLE, results: { DE: { flatrate: [8, 9].map((id) => ({ provider_id: id, provider_name: `P${id}`, logo_path: null })) } } });
  }
  return new Response('not found', { status: 404 });
};

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
const { discover, availability, myServicesFor } = await import('../src/lib/tmdb.ts');
const { catalogVersion } = await import('../src/lib/jw.ts');
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
const MINE = ['netflix', 'prime', 'disney', 'hbomax', 'appletv', 'canal'];

test('nothing is shown when no catalog can be read, and the page says it couldn’t check', async () => {
  assert.deepEqual((await discover({ type: 'movie', providers: [8, 9] })).items, []);
  const a = await availability('movie', TITLE);
  assert.deepEqual(myServicesFor(a, MINE), []);
  assert.deepEqual([...a.unchecked].sort(), [...MINE].sort());
});

test('a failed read is tried again by itself, and the screens are told', async () => {
  const before = catalogVersion();
  up = true;
  mock.timers.tick(31_000); // the retry, without anyone asking
  await flush();
  mock.timers.tick(1);
  await flush();
  assert.ok(catalogVersion() > before, 'screens showing "couldn’t check" update');
  const a = await availability('movie', TITLE);
  assert.deepEqual(myServicesFor(a, MINE).map((s) => s.id), ['netflix']);
  assert.equal(a.services.netflix?.link, 'https://www.netflix.com/title/70131314');
  assert.deepEqual((await discover({ type: 'movie', providers: [8, 9] })).items.map((t) => t.id), [TITLE]);
});

test('a download that stalls halfway gives up instead of waiting forever', async () => {
  const { getJson } = await import('../src/lib/jw.ts');
  const saved = globalThis.fetch;
  // Headers arrive, then the body never finishes.
  globalThis.fetch = async (_url, init) =>
    new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"syncedAt":')); init?.signal?.addEventListener('abort', () => c.error(new Error('aborted'))); } }), { status: 200 });
  try {
    const p = getJson('/jw/DE-netflix.json', 30_000);
    await flush();
    mock.timers.tick(30_001);
    assert.equal(await p, null);
  } finally {
    globalThis.fetch = saved;
  }
});
