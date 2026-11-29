// Checks for the rules that decide what Yggdrasil may claim is on each service.
// Run: npm run test:verify
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, isActive, isChecked, KNOWN_WRONG, listingKey } from '../src/lib/verify.ts';
import { access, crawl, crawlBudget, deepPopular, DEEP_PAGES, finishPass, pickService, prioritySweep, quota, recordShow, SWEEPS } from '../scripts/sync-catalog.mjs';

access.mode = 'key'; // the walk tests below answer every request with a mocked fetch

const DAY = 86400;
const nowS = Math.floor(Date.now() / 1000);
const entry = { l: 'https://play.hbomax.com/movie/x', p: null, d: Math.floor(nowS / DAY) };
const SERVICES = ['hbomax', 'appletv', 'disney', 'netflix', 'prime'];
/** The weekly and monthly popular checks already done, so a test sees only the walk. */
const walkOnly = (v) => ({
  ...v,
  sweptAt: nowS,
  deepAt: nowS,
  deep: Object.fromEntries(SERVICES.map((s) => [s, { pages: 1, cursor: null, done: true, fails: 0 }])),
});

test('while the second check runs, JustWatch alone never puts a title in a realm', () => {
  assert.deepEqual(decide({ justwatch: true, active: true }), { show: false, why: 'unconfirmed' });
});

test('found by the second check with an exact link → shown, even when JustWatch is late', () => {
  assert.deepEqual(decide({ justwatch: false, active: true, verified: entry }), { show: true, confirmed: true });
  assert.deepEqual(decide({ justwatch: true, active: true, feed: { link: 'https://www.netflix.com/title/1' } }), { show: true, confirmed: true });
});

test('a changes-feed entry without an exact link is not enough', () => {
  assert.equal(decide({ justwatch: true, active: true, feed: { link: null } }).show, false);
});

test('seen removed by the second check → hidden', () => {
  assert.deepEqual(decide({ justwatch: true, active: false, removedAt: nowS }), { show: false, why: 'removed' });
});

test('with no second-check data at all, the app falls back to JustWatch', () => {
  assert.deepEqual(decide({ justwatch: true, active: false }), { show: true, confirmed: false });
  assert.deepEqual(decide({ justwatch: false, active: false }), { show: false, why: null });
});

test('Breathless and The Graduate never show on HBO Max unless the second check finds them there', () => {
  for (const id of [269, 37247]) {
    const knownWrong = KNOWN_WRONG.has(listingKey(`movie:${id}`, 'hbomax'));
    assert.ok(knownWrong, `movie:${id} is a known wrong listing`);
    for (const active of [true, false]) assert.equal(decide({ justwatch: true, active, knownWrong }).show, false);
    // If HBO Max's German catalog really has it, the exact link takes you straight there.
    assert.equal(decide({ justwatch: true, active: true, knownWrong, verified: entry }).show, true);
  }
});

test('a known wrong listing stays hidden even when old feed data has a link-less entry for it', () => {
  assert.equal(decide({ justwatch: true, active: false, knownWrong: true, feed: { link: null } }).show, false);
  assert.equal(decide({ justwatch: true, active: false, removedAt: nowS, feed: { link: null } }).show, false);
  assert.equal(decide({ justwatch: false, active: false, feed: { link: null } }).show, true, 'other feed entries still count');
});

test('second-check data counts only while the nightly sync keeps it recent', () => {
  const v = { syncedAt: nowS, services: { hbomax: { complete: nowS - DAY } }, titles: {} };
  assert.equal(isActive(v), true);
  assert.equal(isActive({ ...v, syncedAt: 0 }), false);
  assert.equal(isActive({ ...v, syncedAt: nowS - 8 * DAY }), false);
  assert.equal(isChecked(v, 'hbomax'), true);
  assert.equal(isChecked(v, 'netflix'), false);
});

/* ---------- The nightly walk ---------- */

const show = (tmdbId, options) => ({
  tmdbId,
  title: tmdbId,
  streamingOptions: { de: options.map(([id, type, extra]) => ({ service: { id }, type, link: `https://x/${id}/${tmdbId}`, ...extra })) },
});

test('the walk records only what the subscription includes, never add-on channels or rentals', () => {
  const v = { syncedAt: 0, services: {}, titles: {} };
  recordShow(v, show('movie/269', [['prime', 'addon', { addon: { id: 'arthaus' } }], ['apple', 'rent'], ['hbo', 'subscription']]), 1);
  assert.deepEqual(Object.keys(v.titles['movie:269']), ['hbomax']);
  recordShow(v, show('movie/1', [['disney', 'subscription', { videoLink: 'https://x/play' }]]), 1);
  assert.equal(v.titles['movie:1'].disney.p, null, 'Disney+ play links are never used');
});

test('finishing a walk drops titles not seen since it began, but not after a hiccup', () => {
  const day = Math.floor(nowS / DAY);
  const v = {
    syncedAt: 0,
    services: {},
    titles: { 'movie:1': { hbomax: { l: 'a', p: null, d: day - 30 } }, 'movie:2': { hbomax: { l: 'b', p: null, d: day } } },
  };
  const state = { complete: null, count: 0, pass: { started: (day - 2) * DAY, pages: 1, seen: 1 } };
  assert.equal(finishPass(v, 'hbomax', state, day), true);
  assert.deepEqual(Object.keys(v.titles), ['movie:2']);
  assert.ok(state.complete);

  const shaky = { complete: 1, count: 1000, pass: { started: day * DAY, pages: 1, seen: 3 } };
  const before = JSON.stringify(v.titles);
  assert.equal(finishPass(v, 'hbomax', shaky, day), false);
  assert.equal(JSON.stringify(v.titles), before, 'nothing pruned');
});

test('the walk does smallest services first and finishes one before starting another', () => {
  assert.equal(pickService({ services: {} }), 'hbomax');
  assert.equal(pickService({ services: { hbomax: { finished: 100 } } }), 'appletv');
  assert.equal(pickService({ services: { hbomax: { finished: 100 }, netflix: { pass: { started: 1 } } } }), 'netflix');
});

test('a whole walk over several pages, with a title that left the service', async () => {
  const day = Math.floor(nowS / DAY);
  const v = walkOnly({
    syncedAt: nowS,
    services: { hbomax: { complete: null, finished: null, count: 0, pass: null } },
    titles: { 'movie:999': { hbomax: { l: 'old', p: null, d: day - 40 } } },
  });
  // Every other service was just checked, so only HBO Max is walked.
  for (const s of ['appletv', 'disney', 'netflix', 'prime']) v.services[s] = { complete: nowS, finished: day * DAY, count: 1, pass: null };
  const pages = [
    { shows: [show('movie/1', [['hbo', 'subscription']]), show('tv/2', [['hbo', 'subscription'], ['netflix', 'subscription']])], hasMore: true, nextCursor: 'c1' },
    { shows: [show('movie/3', [['hbo', 'subscription']])], hasMore: false },
  ];
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const page = pages[asked.length - 1];
    return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const read = await crawl(v);
    assert.equal(read, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.match(asked[0], /catalogs=hbo&/);
  assert.match(asked[1], /cursor=c1/);
  assert.ok(v.services.hbomax.complete, 'HBO Max now counts as fully checked');
  assert.equal(v.services.hbomax.count, 3);
  assert.deepEqual(Object.keys(v.titles).sort(), ['movie:1', 'movie:3', 'tv:2']);
  assert.ok(v.titles['tv:2'].netflix, 'other services seen on the way are recorded too');
});

test('the nightly budget never spends the monthly quota early', () => {
  // No quota headers: a small fixed amount that fits the free plan.
  assert.ok(crawlBudget({ remaining: null, resetSeconds: null }, '') * 31 + 8 * 31 < 1000);
  // A monthly quota with 20 days to go: spread out, well under half of what's left.
  assert.ok(crawlBudget({ remaining: 900, resetSeconds: 20 * DAY }, '') <= 40);
  assert.ok(crawlBudget({ remaining: 900, resetSeconds: 20 * DAY }, '') > 0);
  // A misleading 1-second reset can't spend more than half of what's left in one night.
  assert.ok(crawlBudget({ remaining: 900, resetSeconds: 1 }, '') <= 442);
  // A run started by hand never goes past the reserve.
  assert.equal(crawlBudget({ remaining: 50, resetSeconds: DAY }, '500'), 35);
});

test('a walk the API leaves stuck halfway never removes anything', async () => {
  const day = Math.floor(nowS / DAY);
  const v = walkOnly({
    syncedAt: nowS,
    services: { hbomax: { complete: null, finished: null, count: 0, pass: null } },
    titles: { 'movie:999': { hbomax: { l: 'old', p: null, d: day - 40 } } },
  });
  for (const s of ['appletv', 'disney', 'netflix', 'prime']) v.services[s] = { complete: nowS, finished: day * DAY, count: 1, pass: null };
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    // Says there's more, but hands back the same cursor every time.
    return new Response(JSON.stringify({ shows: [show('movie/1', [['hbo', 'subscription']])], hasMore: true, nextCursor: 'same' }), { status: 200 });
  };
  try {
    await crawl(v);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(v.titles['movie:999'], 'the unseen title is kept');
  assert.equal(v.services.hbomax.complete, null, 'HBO Max does not count as checked');
  assert.equal(calls, 2, 'stops for the night instead of burning the quota on restarts');
});

test('a failing page keeps the night’s progress instead of throwing it away', async () => {
  const v = walkOnly({ syncedAt: nowS, services: {}, titles: {} });
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ shows: [show('movie/1', [['hbo', 'subscription']])], hasMore: true, nextCursor: 'c1' }), { status: 200 });
    return new Response('bad gateway', { status: 502 });
  };
  try {
    const pages = await crawl(v);
    assert.equal(pages, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(v.titles['movie:1'].hbomax);
  assert.equal(v.services.hbomax.pass.cursor, 'c1', 'next night carries on from page 2');
});

/** A mocked API: every catalog page holds one title on the asked-for service, with more to come. */
function mockCatalogApi(asked, failOn = () => false) {
  return async (url) => {
    const u = new URL(String(url));
    asked.push(u);
    if (failOn(u, asked.length)) return new Response('bad gateway', { status: 502 });
    const svc = u.searchParams.get('catalogs').split('.')[0];
    const id = `movie/${asked.length}`;
    return new Response(JSON.stringify({ shows: [show(id, [[svc, 'subscription']])], hasMore: true, nextCursor: `c${asked.length}` }), { status: 200 });
  };
}

async function withFetch(fake, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('the weekly priority check confirms what the rows show first, for every service', async () => {
  const v = { syncedAt: 0, services: {}, titles: {} };
  const asked = [];
  const pages = await withFetch(mockCatalogApi(asked), () => prioritySweep(v, 1000));
  const perService = SWEEPS.reduce((n, s) => n + s.pages, 0);
  assert.equal(pages, 5 * perService);
  assert.equal(Object.keys(v.titles).length, 5 * perService);
  assert.ok(asked.some((u) => u.searchParams.get('order_by') === 'rating' && u.searchParams.get('year_max') === '1979'), 'Old Classics covered');
  assert.ok(asked.every((u) => u.searchParams.get('order_direction') === 'desc'));
  assert.ok(v.sweptAt && !v.sweep, 'finished, and not repeated until next week');
  assert.equal(await prioritySweep(v, 1000), 0);
});

test('the priority check picks up where it stopped, and skips a step that keeps failing', async () => {
  const v = { syncedAt: 0, services: {}, titles: {} };
  const asked = [];
  // Night 1: only 4 requests allowed.
  await withFetch(mockCatalogApi(asked), () => prioritySweep(v, 4));
  assert.equal(asked.length, 4);
  assert.equal(v.sweep.step, 4);
  assert.equal(v.sweep.cursor, 'c4', 'the next page carries on from the last one');
  // Nights 2 and 3: the 'rating' order fails each time; after two failures it is skipped.
  const failRating = (u) => u.searchParams.get('order_by') === 'rating' && !u.searchParams.get('year_max');
  await withFetch(mockCatalogApi(asked, failRating), () => prioritySweep(v, 1000));
  await withFetch(mockCatalogApi(asked, failRating), () => prioritySweep(v, 1000));
  const stuck = v.sweep.step;
  await withFetch(mockCatalogApi(asked, failRating), () => prioritySweep(v, 1000));
  assert.ok(v.sweep === null || v.sweep.step > stuck, 'moved past the failing step');
});

test('the deep popular check covers up to 500 titles per service still being walked, then stops', async () => {
  const v = { syncedAt: 0, services: { hbomax: { complete: nowS } }, titles: {} };
  const asked = [];
  const pages = await withFetch(mockCatalogApi(asked), () => deepPopular(v, 1000));
  assert.equal(pages, 4 * DEEP_PAGES, 'HBO Max is already fully walked, so 4 services');
  assert.ok(asked.every((u) => u.searchParams.get('order_by') === 'popularity_alltime'));
  assert.ok(!asked.some((u) => u.searchParams.get('catalogs') === 'hbo'));
  assert.equal(await withFetch(mockCatalogApi(asked), () => deepPopular(v, 1000)), 0, 'done until next month');
});

test('with a reported quota, a sweep night stays within that night’s budget', async () => {
  Object.assign(quota, { remaining: 600, resetSeconds: 20 * DAY });
  const budget = crawlBudget(quota, '');
  const v = { syncedAt: 0, services: {}, titles: {} };
  let remaining = 600;
  const asked = [];
  const fake = async (url) => {
    asked.push(String(url));
    remaining--;
    const svc = new URL(String(url)).searchParams.get('catalogs').split('.')[0];
    return new Response(JSON.stringify({ shows: [show(`movie/${asked.length}`, [[svc, 'subscription']])], hasMore: true, nextCursor: `c${asked.length}` }), {
      status: 200,
      headers: { 'x-ratelimit-requests-remaining': String(remaining), 'x-ratelimit-requests-reset': String(20 * DAY) },
    });
  };
  try {
    await withFetch(fake, () => crawl(v));
  } finally {
    Object.assign(quota, { remaining: null, resetSeconds: null });
  }
  assert.ok(asked.length <= budget, `${asked.length} requests, budget ${budget}`);
});

test('a listing found wrong in practice stays hidden against old second-check data, until a fresh check confirms it', () => {
  const feed = { link: 'https://app.primevideo.com/detail?gti=amzn1.dv.gti.x' };
  // The nightly check isn't running (old data): the report wins.
  assert.deepEqual(decide({ justwatch: true, active: false, feed, knownWrong: true }), { show: false, why: 'known-wrong' });
  assert.deepEqual(decide({ justwatch: true, active: false, verified: entry, knownWrong: true }), { show: false, why: 'known-wrong' });
  // The check is running and found it there with an exact link: shown again.
  assert.deepEqual(decide({ justwatch: true, active: true, feed, knownWrong: true }), { show: true, confirmed: true });
  // Not reported wrong: old second-check data still counts as before.
  assert.deepEqual(decide({ justwatch: true, active: false, feed }), { show: true, confirmed: true });
});
