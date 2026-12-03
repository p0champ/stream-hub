// What the app shows on each service comes from that service's current catalog (src/lib/jw.ts), not TMDB's copy.
// The titles below are the real ones TMDB still put on Disney+ in Germany in Dec 2026 after they had left.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map([['ygg.current', '"bastian"']]);
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const now = Math.floor(Date.now() / 1000);
const DISNEY = {
  syncedAt: now - 3600,
  country: 'DE',
  service: 'disney',
  count: 3,
  prefix: 'https://www.disneyplus.com/browse/entity-',
  titles: {
    'movie:24428': '0c520152-b81f-4c20-9310-003debd1947e',
    'movie:299534': 'https://www.disneyplus.com/browse/entity-45e4a68f-d9df-45f7-8e81-01b4ca5524e9',
    'movie:118340': '295fb45a-c8bb-477e-816f-b0706b4d9984',
    'movie:777': '11111111-1111-4111-8111-111111111111',
    'movie:778': '22222222-2222-4222-8222-222222222222',
  },
  // 777: JustWatch's title under this ID came out in 2021; TMDB's 777 in 1990 (a different film). 778: no such TMDB title.
  years: { 'movie:777': 2021 },
  added: { 'movie:299534': now - 2 * 86400, 'movie:777': now - 86400, 'movie:778': now - 86400 },
  // 118340's last day was yesterday: gone, though the walk was before that.
  expires: { 'movie:24428': now + 20 * 86400, 'movie:118340': now - 60 },
  news: {
    'movie:299534': { title: 'Avengers: Endgame', year: '2019', poster: null, votes: 1200000, rating: 8.2, popularity: 90, genres: [28] },
    'movie:24428': { title: 'The Avengers', year: '2012', poster: null, votes: 1500000, rating: 7.7, popularity: 80, genres: [28] },
    'movie:777': { title: 'Some Film', year: '2021', poster: null, votes: 900000, rating: 8, popularity: 95, genres: [28] },
    'movie:778': { title: 'Gone From TMDB', year: '2021', poster: null, votes: 900000, rating: 8, popularity: 94, genres: [28] },
  },
};
const files = { 'DE-disney': DISNEY };
const LEFT = [550, 70160, 210577, 105]; // Fight Club, The Hunger Games, Gone Girl, Back to the Future
const tmdbListed = new Set([...LEFT, 24428, 299534, 118340]);
const requests = [];

globalThis.fetch = async (input) => {
  const url = new URL(String(input), 'http://app');
  requests.push(url.pathname + url.search);
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/jw/index.json')
    return json({ syncedAt: now, files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { syncedAt: f.syncedAt, count: f.count }])) });
  const m = /^\/jw\/([A-Z]{2}-\w+)\.json$/.exec(url.pathname);
  if (m) return files[m[1]] ? json(files[m[1]]) : new Response('<!doctype html>', { status: 200 });
  if (url.pathname === '/catalog.json' || url.pathname === '/verified.json') return json({ syncedAt: 0, titles: {}, removed: {}, services: {} });
  if (url.pathname === '/api/tmdb') {
    const path = url.searchParams.get('path');
    if (path === '/discover/movie')
      return json({ page: 1, total_pages: 1, results: [...tmdbListed].map((id) => ({ id, title: `Film ${id}`, release_date: '2000-01-01' })) });
    const p = /^\/movie\/(\d+)\/watch\/providers$/.exec(path ?? '');
    if (p) {
      const id = Number(p[1]);
      return json({ id, results: tmdbListed.has(id) ? { DE: { flatrate: [{ provider_id: 337, provider_name: 'Disney Plus', logo_path: null }] } } : {} });
    }
    const d = /^\/movie\/(\d+)$/.exec(path ?? '');
    if (d && d[1] !== '778') {
      const id = Number(d[1]);
      const year = { 299534: '2019', 24428: '2012', 777: '1990' }[id] ?? '2000';
      return json({ id, title: id === 299534 ? 'Avengers: Endgame (TMDB)' : `Film ${id}`, release_date: `${year}-04-24`, poster_path: `/p${id}.jpg` });
    }
  }
  return new Response('not found', { status: 404 });
};

const { discover, availability, myServicesFor, newOnMyServices, leavingMyServices } = await import('../src/lib/tmdb.ts');
const { exactLink, realmFile, judgeWalk, linkPrefix } = await import('../scripts/sync-justwatch.mjs');
const { realmLink, isFresh, REALM_MAX_AGE_DAYS } = await import('../src/lib/jw.ts');

test('a title TMDB still lists on Disney+ but Disney+ no longer has is never shown there', async () => {
  const { items } = await discover({ type: 'movie', providers: [337] });
  assert.deepEqual(items.map((t) => t.id).sort(), [24428, 299534]);
  for (const id of LEFT) {
    const a = await availability('movie', id);
    assert.deepEqual(myServicesFor(a, ['disney']), [], `movie ${id} is not offered on Disney+`);
  }
});

test('a title in the catalog opens its exact page, never a search', async () => {
  const a = await availability('movie', 299534);
  assert.deepEqual(myServicesFor(a, ['disney']).map((s) => s.id), ['disney']);
  assert.equal(a.services.disney?.link, 'https://www.disneyplus.com/browse/entity-45e4a68f-d9df-45f7-8e81-01b4ca5524e9');
  assert.ok(a.confirmed.includes('disney'), 'no live check needed');
  const b = await availability('movie', 24428);
  assert.equal(b.services.disney?.link, 'https://www.disneyplus.com/browse/entity-0c520152-b81f-4c20-9310-003debd1947e');
});

test('a title past its leaving date is hidden even before the next nightly read', async () => {
  assert.deepEqual(myServicesFor(await availability('movie', 118340), ['disney']), []);
  const { items } = await discover({ type: 'movie', providers: [337], page: 2 });
  assert.ok(!items.some((t) => t.id === 118340));
});

test('New in your realms and Leaving soon come from the current catalogs', async () => {
  // 777 and 778 would open a different title's page, or none: left out.
  const fresh = await newOnMyServices(['disney']);
  assert.deepEqual(fresh.map((r) => r.id), [299534]);
  assert.equal(fresh[0].title, 'Avengers: Endgame (TMDB)', 'shown as its page shows it');
  assert.equal(fresh[0].poster, '/p299534.jpg');
  const leaving = await leavingMyServices(['disney']);
  assert.deepEqual(leaving.map((r) => [r.id, r.services.map((s) => s.id)]), [[24428, ['disney']]]);
});

test('the walk keeps only links to one exact title in the service, in the form the apps open', () => {
  const cases = [
    ['netflix', 'https://www.netflix.com/de-en/title/81256740?source=35', 'https://www.netflix.com/title/81256740'],
    ['netflix', 'https://www.netflix.com/browse', null],
    ['prime', 'https://watch.amazon.de/detail?gti=amzn1.dv.gti.f06d6121-db79-4fad-b33b-ed1b4077385b', 'https://www.primevideo.com/detail/amzn1.dv.gti.f06d6121-db79-4fad-b33b-ed1b4077385b'],
    ['prime', 'https://www.amazon.de/-/en/dp/B0875T6PF9/ref=sr_1_1?crid=1', 'https://www.primevideo.com/detail/B0875T6PF9'],
    ['prime', 'https://www.amazon.de/', null],
    ['disney', 'https://www.disneyplus.com/en-de/browse/entity-833811d1-eafe-4cea-9dc1-094f6354836f', 'https://www.disneyplus.com/browse/entity-833811d1-eafe-4cea-9dc1-094f6354836f'],
    ['disney', 'https://disneyplus.bn5x.net/c/1/2/3?u=x', null],
    ['hbomax', 'https://www.hbomax.com/de/en/movie/c4c97352-a11b-4cda-96c4-b1c45131c1b3', 'https://play.hbomax.com/movie/c4c97352-a11b-4cda-96c4-b1c45131c1b3'],
    ['hbomax', 'https://www.hbomax.com/br/pt/shows/aeroporto/1aa09a48-04ec-4aa3-bb32-83cee3eac0de', 'https://play.hbomax.com/show/1aa09a48-04ec-4aa3-bb32-83cee3eac0de'],
    ['hbomax', 'https://play.hbomax.com/video/watch/a4dae3b3-c9cd-436e-88b0-90b75ea91a55?utm_source=universal_search', 'https://play.hbomax.com/video/watch/a4dae3b3-c9cd-436e-88b0-90b75ea91a55'],
    ['hbomax', 'https://evil.example/movie/c4c97352-a11b-4cda-96c4-b1c45131c1b3', null],
    ['appletv', 'https://tv.apple.com/de/movie/the-gorge/umc.cmc.26o403koqo2klixc0jtqy6tmc?at=1000l3V2&ct=app_tvplus', 'https://tv.apple.com/de/movie/the-gorge/umc.cmc.26o403koqo2klixc0jtqy6tmc'],
    ['appletv', 'https://tv.apple.com/de/episode/vorbereitung/umc.cmc.5hy7ld9fpee4pv4skq6vprzid?at=1&showId=umc.cmc.13c4zk3hpybm6u0cfk1x0vyi', 'https://tv.apple.com/de/episode/vorbereitung/umc.cmc.5hy7ld9fpee4pv4skq6vprzid?showId=umc.cmc.13c4zk3hpybm6u0cfk1x0vyi'],
    ['appletv', 'https://tv.apple.com/de', null],
    ['canal', 'https://www.canalplus.com/cinema/the-batman/h/18708416_50001', 'https://www.canalplus.com/cinema/the-batman/h/18708416_50001'],
    ['netflix', 'http://www.netflix.com/title/1234', null],
  ];
  for (const [svc, raw, want] of cases) assert.equal(exactLink(svc, raw), want, `${svc}: ${raw}`);
});

test('a realm file gives back every exact link as it was read', () => {
  const titles = { 'movie:1': 'https://www.disneyplus.com/browse/entity-833811d1-eafe-4cea-9dc1-094f6354836f', 'tv:2': 'https://elsewhere.example/x' };
  const f = realmFile('DE', 'disney', { titles, added: {}, expires: {}, meta: {} }, now);
  assert.equal(f.prefix, linkPrefix('disney', 'DE'));
  for (const [k, l] of Object.entries(titles)) assert.equal(realmLink(f, k), l);
  assert.equal(realmLink(f, 'movie:3'), null);
});

test('a bad night never replaces a realm’s catalog', () => {
  const titles = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`movie:${i}`, 'x']));
  assert.equal(judgeWalk({ titles, seen: 100, expected: 100 }, { count: 100 }), null);
  assert.match(judgeWalk({ titles, seen: 60, expected: 100 }, null), /kept the previous/, 'JustWatch stopped answering halfway');
  assert.match(judgeWalk({ titles: {}, seen: 0, expected: 0 }, null), /kept the previous/, 'nothing at all');
  assert.match(judgeWalk({ titles, seen: 100, expected: 100 }, { count: 200 }), /down from 200/, 'half the catalog gone overnight');
});

test('a catalog not read for a few days is no longer trusted', () => {
  assert.ok(isFresh({ syncedAt: now - 3600 }));
  assert.ok(!isFresh({ syncedAt: now - (REALM_MAX_AGE_DAYS + 1) * 86400 }));
});
