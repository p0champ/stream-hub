// In Dec 2026 JustWatch started answering GitHub's servers with "too many requests" a few seconds into the nightly
// read, and kept refusing while they kept asking: every realm after the first three, and every live check after
// it, failed. The read now keeps a steady pace, waits after a refusal and carries on; and when JustWatch won't
// answer at all, a realm is read through the site instead.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pace, walk } from '../api/realm.ts';
import { viaSite } from '../scripts/sync-justwatch.mjs';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** A tiny JustWatch: one package, one slice of two films; `refuse(n)` answers request n with 429. */
function fakeJustWatch(refuse) {
  let n = 0;
  const seen = [];
  const fetch = async (_url, init) => {
    n++;
    seen.push(Date.now());
    if (refuse(n)) return json({ error: 'rate limited' }, 429, { 'retry-after': '0.02' });
    const { query, variables } = JSON.parse(init.body);
    if (query.includes('packages(country')) return json({ data: { packages: [{ packageId: 8, shortName: 'nfx' }] } });
    if (query.includes('totalCount')) return json({ data: { popularTitles: { totalCount: variables.t[0] === 'MOVIE' ? 2 : 0 } } });
    const node = (id) => ({
      objectType: 'MOVIE',
      content: { title: `Film ${id}`, originalReleaseYear: 2000, posterUrl: null, externalIds: { tmdbId: String(id) }, scoring: null, genres: [] },
      offers: [{ monetizationType: 'FLATRATE', standardWebURL: `https://www.netflix.com/title/${id}`, dateCreated: null, availableToTime: null }],
    });
    return json({ data: { popularTitles: { pageInfo: { hasNextPage: false, endCursor: '' }, edges: [{ node: node(70000001) }, { node: node(70000002) }] } } });
  };
  return { fetch, seen, count: () => n };
}

async function withFetch(f, job) {
  const saved = globalThis.fetch;
  globalThis.fetch = f;
  try {
    return await job();
  } finally {
    globalThis.fetch = saved;
  }
}

test('a walk refused for too many requests waits, slows down and still reads the whole catalog', async () => {
  const jw = fakeJustWatch((n) => n === 2 || n === 3);
  const pace = new Pace();
  const r = await withFetch(jw.fetch, () => walk('DE', 'netflix', { deadline: Date.now() + 20_000, pace }));
  assert.deepEqual(Object.keys(r.titles).sort(), ['movie:70000001', 'movie:70000002']);
  assert.equal(r.seen, r.expected);
  assert.ok(pace.gap >= 500, 'requests are spaced out after a refusal');
  // The first try after a refusal comes when JustWatch says (retry-after); every one after it keeps the wider gap.
  const gaps = jw.seen.slice(4).map((t, i) => t - jw.seen[3 + i]);
  assert.ok(gaps.length && gaps.every((g) => g >= 450), `every request after the refusals waits its turn (${gaps})`);
});

test('the nightly pace keeps a steady gap from the first request', async () => {
  const jw = fakeJustWatch(() => false);
  await withFetch(jw.fetch, () => walk('DE', 'netflix', { deadline: Date.now() + 20_000, pace: new Pace({ base: 120 }), parallel: 2 }));
  const gaps = jw.seen.slice(1).map((t, i) => t - jw.seen[i]);
  assert.ok(gaps.every((g) => g >= 100), `${gaps}`);
});

test('a walk JustWatch keeps refusing gives up in time instead of hanging', async () => {
  const jw = fakeJustWatch(() => true);
  const started = Date.now();
  await assert.rejects(withFetch(jw.fetch, () => walk('DE', 'netflix', { deadline: Date.now() + 1500 })), /too many requests|limiting requests/);
  assert.ok(Date.now() - started < 5000);
});

test('a realm can be read through the site, and only a whole answer for that realm is taken', async () => {
  const file = { syncedAt: 1, country: 'DK', service: 'viaplay', count: 1, prefix: 'https://', titles: { 'movie:1': 'viaplay.dk/film/x' }, years: {}, added: {}, expires: {}, news: {} };
  assert.deepEqual(await viaSite('DK', 'viaplay', async () => json(file)), { offered: true, file });
  assert.deepEqual(await viaSite('DK', 'viaplay', async () => json({ error: 'Not offered there' }, 404)), { offered: false });
  await assert.rejects(viaSite('DK', 'viaplay', async () => json({ error: 'JustWatch: HTTP 429' }, 502), 1), /HTTP 429/);
  await assert.rejects(viaSite('DK', 'viaplay', async () => json({ ...file, country: 'SE' }), 1), /couldn't read it/);
});

test('refusals of requests sent together count once: one wait, not a growing one each', async () => {
  const pace = new Pace({ firstWait: 200 });
  const sent = await Promise.all(Array.from({ length: 6 }, () => pace.turn(Date.now() + 1000)));
  for (const at of sent) pace.refused(at, null);
  assert.equal(pace.gap, 500, 'the gap doubled once, not six times');
  const t0 = Date.now();
  await pace.turn(Date.now() + 10_000);
  const waited = Date.now() - t0;
  assert.ok(waited >= 180 && waited < 400, `one back-off of 200 ms (${waited})`);
});

test('a turn past the deadline throws without holding up the others', async () => {
  const pace = new Pace({ firstWait: 60_000 });
  pace.refused(await pace.turn(Date.now() + 1000), null);
  await assert.rejects(pace.turn(Date.now() + 1000), /out of time/);
  await assert.rejects(pace.turn(Date.now() + 1000), /out of time/);
});

test('the site’s live read gets past a brief limit within its 50 seconds', async () => {
  const { GET } = await import('../api/realm.ts');
  // A catalog in several slices, read six at a time; requests 10 to 15 are refused, five rounds in a row.
  let n = 0;
  const fetch = async (_u, init) => {
    const me = ++n;
    await new Promise((r) => setTimeout(r, 20));
    if (me >= 10 && me <= 15) return json({}, 429);
    const { query, variables: v } = JSON.parse(init.body);
    if (query.includes('packages(country')) return json({ data: { packages: [{ packageId: 8, shortName: 'nfx' }] } });
    const total = v.t[0] === 'MOVIE' ? (v.max - v.min + 1) * 15 : 0;
    if (query.includes('totalCount')) return json({ data: { popularTitles: { totalCount: total } } });
    const start = Number(v.after ?? 0);
    const end = Math.min(total, start + 100);
    const edges = [];
    for (let i = start; i < end; i++) {
      const id = v.min * 1000 + i;
      edges.push({ node: { objectType: 'MOVIE', content: { title: 'x', originalReleaseYear: 2000, posterUrl: null, externalIds: { tmdbId: String(id) }, scoring: null, genres: [] }, offers: [{ monetizationType: 'FLATRATE', standardWebURL: `https://www.netflix.com/title/${70000000 + id}`, dateCreated: null, availableToTime: null }] } });
    }
    return json({ data: { popularTitles: { pageInfo: { hasNextPage: end < total, endCursor: String(end) }, edges } } });
  };
  const started = Date.now();
  const r = await withFetch(fetch, () => GET(new Request('https://site/api/realm?country=DE&service=netflix')));
  const body = await r.json();
  assert.equal(r.status, 200, body.error);
  assert.equal(body.count, 149 * 15);
  assert.ok(Date.now() - started < 45_000);
});
