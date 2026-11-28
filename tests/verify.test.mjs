// Checks for the rules that decide what Yggdrasil may claim is on each service.
// Run: npm run test:verify
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeReports, decide, isChecked, KNOWN_WRONG, reportKey } from '../src/lib/verify.ts';
import { crawl, crawlBudget, finishPass, pickService, recordShow } from '../scripts/sync-catalog.mjs';

const DAY = 86400;
const nowS = Math.floor(Date.now() / 1000);
const entry = { l: 'https://play.hbomax.com/movie/x', p: null, d: Math.floor(nowS / DAY) };

test('JustWatch alone is not enough once the service has been fully checked', () => {
  assert.deepEqual(decide({ justwatch: true, checked: true }), { show: false, why: 'not-in-catalog' });
});

test('before a full check, a JustWatch listing shows but is marked unconfirmed', () => {
  assert.deepEqual(decide({ justwatch: true, checked: false }), { show: true, confirmed: false });
});

test('the second source finding it confirms it, even when JustWatch is late', () => {
  assert.deepEqual(decide({ justwatch: false, checked: true, verified: entry }), { show: true, confirmed: true });
  assert.deepEqual(decide({ justwatch: false, checked: false, feed: { added: nowS } }), { show: true, confirmed: true });
});

test('seen removed by the second source → hidden', () => {
  assert.deepEqual(decide({ justwatch: true, checked: false, removedAt: nowS }), { show: false, why: 'removed' });
});

test("the household's report beats every source", () => {
  const reportedAt = Date.now();
  assert.deepEqual(decide({ justwatch: true, checked: true, verified: entry, reportedAt }), { show: false, why: 'reported' });
  assert.deepEqual(decide({ justwatch: true, checked: false, reportedAt }), { show: false, why: 'reported' });
});

test('a report is lifted only when the title is newly added after it', () => {
  const reportedAt = Date.now() - 5 * DAY * 1000;
  assert.deepEqual(decide({ justwatch: true, checked: false, feed: { added: nowS }, reportedAt }), { show: true, confirmed: true });
  assert.deepEqual(
    decide({ justwatch: true, checked: false, feed: { added: nowS - 10 * DAY }, reportedAt }),
    { show: false, why: 'reported' },
  );
});

test('Breathless and The Graduate are never shown on HBO Max, whatever JustWatch says', () => {
  const reports = activeReports([], {});
  for (const id of [269, 37247]) {
    const reportedAt = reports.get(reportKey(`movie:${id}`, 'hbomax'));
    assert.ok(reportedAt, `movie:${id} has a report`);
    for (const checked of [true, false]) assert.equal(decide({ justwatch: true, checked, reportedAt }).show, false);
  }
});

test('undoing a report removes it; reporting again brings it back', () => {
  const key = KNOWN_WRONG[0].key;
  assert.equal(activeReports([], { [key]: KNOWN_WRONG[0].addedAt + 1 }).has(key), false);
  const again = { key, addedAt: KNOWN_WRONG[0].addedAt + 5 };
  assert.equal(activeReports([again], { [key]: KNOWN_WRONG[0].addedAt + 1 }).has(key), true);
});

test('a full check only counts while the nightly sync is running', () => {
  const v = { syncedAt: nowS, services: { hbomax: { complete: nowS - DAY } }, titles: {} };
  assert.equal(isChecked(v, 'hbomax'), true);
  assert.equal(isChecked(v, 'netflix'), false);
  assert.equal(isChecked({ ...v, syncedAt: nowS - 8 * DAY }, 'hbomax'), false);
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
  const v = {
    syncedAt: nowS,
    services: { hbomax: { complete: null, finished: null, count: 0, pass: null } },
    titles: { 'movie:999': { hbomax: { l: 'old', p: null, d: day - 40 } } },
  };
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
  const v = {
    syncedAt: nowS,
    services: { hbomax: { complete: null, finished: null, count: 0, pass: null } },
    titles: { 'movie:999': { hbomax: { l: 'old', p: null, d: day - 40 } } },
  };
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
  const v = { syncedAt: nowS, services: {}, titles: {} };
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
