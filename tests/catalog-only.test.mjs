// Only a realm's current catalog can put a title on a service. TMDB's listing, the second check's changes feed and
// the second check's walk can't add one; the second check can only take one away. The four titles below are the
// ones a review found still shown in Dec 2026 because the old changes feed (frozen since 27 Nov) said so.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map([['ygg.current', '"bastian"']]);
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const now = Math.floor(Date.now() / 1000);
const DAY = 86400;
const realm = (country, service, titles, extra = {}) => ({
  syncedAt: now - 3600,
  country,
  service,
  count: Object.keys(titles).length,
  prefix: 'https://',
  titles,
  years: {},
  added: {},
  expires: {},
  news: {},
  ...extra,
});

// Not in any catalog, yet listed by TMDB and by a fresh changes feed with exact links.
const FEED_ONLY = [
  [10585, "Child's Play", 'prime'],
  [1514026, 'Buddy', 'disney'],
  [218, 'The Terminator', 'prime'],
  [558449, 'Gladiator II', 'netflix'],
];
const MATRIX = 603; // in Prime's catalog; the feed saw it leave before the catalog was read (so it's back)
const DARK_KNIGHT = 155; // in Netflix's catalog; the feed saw it leave after the catalog was read
const HITCHCOCK = 339751; // in Prime's catalog, but a listing known to be wrong
const MISMATCH = 1000; // JustWatch's title under this TMDB ID is from 2015; TMDB's is from 1985
const ADS_ONLY = 2000; // TMDB lists it only under provider 119 (Amazon Prime Video), not in Prime's catalog

const files = {
  'DE-prime': realm('DE', 'prime', {
    [`movie:${MATRIX}`]: 'www.primevideo.com/detail/amzn1.dv.gti.matrix',
    [`movie:${HITCHCOCK}`]: 'www.primevideo.com/detail/amzn1.dv.gti.hitch',
    [`movie:${MISMATCH}`]: 'www.primevideo.com/detail/amzn1.dv.gti.other',
  }, { years: { [`movie:${MATRIX}`]: 1999, [`movie:${MISMATCH}`]: 2015 } }),
  'DE-netflix': realm('DE', 'netflix', { [`movie:${DARK_KNIGHT}`]: 'www.netflix.com/title/70079583' }),
  'DE-disney': realm('DE', 'disney', {}),
  'DE-hbomax': realm('DE', 'hbomax', {}),
  'DE-appletv': realm('DE', 'appletv', {}),
  'FR-canal': realm('FR', 'canal', {}),
};
const feed = {
  syncedAt: now - 600,
  titles: Object.fromEntries(
    FEED_ONLY.map(([id, title, svc]) => [
      `movie:${id}`,
      { title, year: '2020', poster: null, votes: 50000, rating: 7.5, popularity: 99, genres: [28], services: { [svc]: { link: `https://example.com/${svc}/${id}`, play: null, added: now - DAY, expires: null } } },
    ]),
  ),
  removed: { [`movie:${MATRIX}`]: { prime: now - 10 * DAY }, [`movie:${DARK_KNIGHT}`]: { netflix: now - 60 } },
};
const ALL = [...FEED_ONLY.map(([id]) => id), MATRIX, DARK_KNIGHT, HITCHCOCK, MISMATCH, ADS_ONLY];
const yearOf = (id) => (id === MISMATCH ? '1985' : id === MATRIX ? '1999' : '2020');
// TMDB says every one of these streams on Netflix, Prime (9 or 119) and Disney+.
const providers = (id) => ({
  DE: { flatrate: id === ADS_ONLY ? [{ provider_id: 119, provider_name: 'Amazon Prime Video', logo_path: null }] : [8, 9, 337].map((p) => ({ provider_id: p, provider_name: `P${p}`, logo_path: null })) },
});

globalThis.fetch = async (input) => {
  const url = new URL(String(input), 'http://app');
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/jw/index.json')
    return json({ syncedAt: now, files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { syncedAt: f.syncedAt, count: f.count }])) });
  const m = /^\/jw\/([A-Z]{2}-\w+)\.json$/.exec(url.pathname);
  if (m && files[m[1]]) return json(files[m[1]]);
  if (url.pathname === '/catalog.json') return json(feed);
  if (url.pathname === '/verified.json') return json({ syncedAt: 0, titles: {}, services: {} });
  if (url.pathname === '/api/tmdb') {
    const path = url.searchParams.get('path') ?? '';
    if (path === '/discover/movie')
      return json({ page: 1, total_pages: 1, results: ALL.map((id) => ({ id, title: `Film ${id}`, release_date: `${yearOf(id)}-01-01` })) });
    let p = /^\/movie\/(\d+)\/watch\/providers$/.exec(path);
    if (p) return json({ id: Number(p[1]), results: providers(Number(p[1])) });
    p = /^\/movie\/(\d+)$/.exec(path);
    if (p) {
      const id = Number(p[1]);
      return json({ id, title: `Film ${id}`, release_date: `${yearOf(id)}-01-01`, genres: [], 'watch/providers': { results: providers(id) } });
    }
  }
  return new Response('not found', { status: 404 });
};

const { availability, details, discover, myServicesFor, newOnMyServices, otherStreaming } = await import('../src/lib/tmdb.ts');
const MINE = ['netflix', 'prime', 'disney', 'hbomax', 'appletv', 'canal'];

for (const [id, name, svc] of FEED_ONLY)
  test(`${name} isn't shown on ${svc}: TMDB and the changes feed list it, the catalog doesn't`, async () => {
    const a = await availability('movie', id);
    assert.deepEqual(myServicesFor(a, MINE), []);
    assert.deepEqual(a.services, {});
  });

test('rows show only titles in the catalogs', async () => {
  const { items } = await discover({ type: 'movie', providers: [8, 9, 119, 2100, 337] });
  assert.deepEqual(items.map((t) => t.id), [MATRIX]);
});

test('New in your realms comes from the catalogs, not the changes feed', async () => {
  assert.deepEqual(await newOnMyServices(MINE), []);
});

test('the second check takes a title away only if it saw it leave after the catalog was read', async () => {
  assert.deepEqual(myServicesFor(await availability('movie', DARK_KNIGHT), MINE), []);
  const a = await availability('movie', MATRIX);
  assert.deepEqual(myServicesFor(a, MINE).map((s) => s.id), ['prime']);
  assert.equal(a.services.prime?.link, 'https://www.primevideo.com/detail/amzn1.dv.gti.matrix');
});

test('a listing known to be wrong stays hidden even though the catalog has it', async () => {
  const a = await availability('movie', HITCHCOCK);
  assert.deepEqual(myServicesFor(a, MINE), []);
  assert.ok(a.hidden.some((h) => h.service === 'prime' && h.why === 'known-wrong'));
});

test('a title JustWatch files under another title’s TMDB ID is not shown', async () => {
  assert.deepEqual(myServicesFor(await availability('movie', MISMATCH, { year: '1985' }), MINE), []);
  assert.deepEqual(myServicesFor(await availability('movie', MISMATCH), MINE), [], 'year looked up where not given');
  const d = await details('movie', MISMATCH);
  assert.deepEqual(myServicesFor(d.availability, MINE), [], 'the title page passes its year');
});

test('Amazon Prime Video under its other provider ID counts as Prime Video, so the catalog decides it too', async () => {
  const a = await availability('movie', ADS_ONLY);
  assert.deepEqual(myServicesFor(a, MINE), []);
  assert.deepEqual(otherStreaming(a, MINE), [], 'not offered as "elsewhere" either');
});

test('"Elsewhere" names a service that isn’t ours only if JustWatch confirms it live for this title', () => {
  const a = { streaming: [{ id: 1898, name: 'Joyn', logo: null }, { id: 30, name: 'WOW', logo: null }, { id: 8, name: 'Netflix', logo: null }], rentOrBuy: [], link: null, services: {}, confirmed: [], hidden: [], unchecked: [] };
  assert.deepEqual(otherStreaming(a, ['prime'], [1898, 613]).map((p) => p.name), ['Joyn', 'Netflix'], 'WOW isn’t confirmed; Netflix is from its catalog');
  assert.deepEqual(otherStreaming(a, ['prime']).map((p) => p.name), ['Joyn', 'WOW', 'Netflix'], 'without a live answer: as listed');
});
