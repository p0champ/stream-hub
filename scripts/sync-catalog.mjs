// Nightly sync from the Streaming Availability API, the second source next to TMDB/JustWatch.
//
// 1. Changes feed (about 7 requests a night): titles added to, removed from and leaving the user's services
//    in Germany → public/catalog.json (powers "New across your realms" and "Leaving soon").
// 2. Full catalog check (the rest of the night's request budget): walks each service's whole German catalog,
//    a few pages a night, into public/verified.json. Once a service's catalog has been walked from start to
//    end, the app only shows a title on that service if this second source has it too (see src/lib/verify.ts).
//    The walk then starts again, so the check keeps refreshing.
//
// Usage: MOTN_API_KEY=... TMDB_TOKEN=... node scripts/sync-catalog.mjs
// (TMDB_TOKEN is optional: it fills in TMDB posters, which load faster and don't expire.)
// CRAWL_BUDGET=n sets how many catalog pages to read this run (otherwise worked out from the API's quota).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const API = 'https://api.movieofthenight.com/v4';
const KEY = process.env.MOTN_API_KEY;
const TMDB_TOKEN = process.env.TMDB_TOKEN;
const FILE = new URL('../public/catalog.json', import.meta.url);
const VERIFIED_FILE = new URL('../public/verified.json', import.meta.url);
const COUNTRY = 'de';
const CATALOGS = 'netflix,prime.subscription,disney,hbo,apple.subscription';
/** Streaming Availability service id → Yggdrasil service id. */
const SERVICE = { netflix: 'netflix', prime: 'prime', disney: 'disney', hbo: 'hbomax', apple: 'appletv' };
/** Yggdrasil service id → the Streaming Availability catalog that holds what the subscription includes. */
const CATALOG_OF = { netflix: 'netflix', prime: 'prime.subscription', disney: 'disney', hbomax: 'hbo', appletv: 'apple.subscription' };
/** Smallest catalogs first, so whole services are confirmed as early as possible. */
const CRAWL_ORDER = ['hbomax', 'appletv', 'disney', 'netflix', 'prime'];
const DAY = 86400;
const WINDOW = 31 * DAY - 600; // the API allows at most 31 days back or ahead
const FIRST_RUN_DAYS = 2; // TMDB/JustWatch usually has older additions by then
const LEAVING_DAYS = 7; // how far ahead to look for titles leaving (about 3 requests a night)
const CHANGES_MAX = 40; // hard stop for the changes feed per run
// Without quota headers, assume the free plan's 1,000 requests a month: (18 + 8) × 31 = 806, leaving room
// for a few manual runs.
const DEFAULT_CRAWL = 18; // catalog pages per night when the API doesn't say how much quota is left
const MAX_CRAWL = 400; // hard stop for catalog pages per run
const RESERVE = 15; // requests always left untouched
const NIGHTLY_CHANGES = 8; // requests a night set aside for the changes feed

const now = Math.floor(Date.now() / 1000);
const today = Math.floor(now / DAY);
let requests = 0;
/** What the API says about the quota, if it says anything. */
const quota = { remaining: null, resetSeconds: null };

class QuotaError extends Error {}

let quotaLogged = false;
/** Reads the request quota from the response headers, preferring ones about requests (not per-second rates). */
function readQuota(headers) {
  const rate = [...headers].filter(([name]) => /ratelimit/i.test(name));
  if (!quotaLogged && rate.length) {
    console.log(`Quota headers: ${rate.map(([n, v]) => `${n}=${v}`).join(', ')}`);
    quotaLogged = true;
  }
  const pick = (kind) => {
    const all = rate.filter(([n, v]) => new RegExp(kind, 'i').test(n) && Number.isFinite(Number(v)));
    const best = all.find(([n]) => /request/i.test(n)) ?? all[0];
    return best ? Number(best[1]) : null;
  };
  quota.remaining = pick('remaining') ?? quota.remaining;
  const reset = pick('reset');
  // Some APIs send the reset as a moment in time (Unix seconds) rather than seconds from now.
  if (reset !== null) quota.resetSeconds = reset > 1e9 ? Math.max(0, reset - Math.floor(Date.now() / 1000)) : reset;
}

async function api(path, params) {
  requests++;
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'X-API-Key': KEY } });
    readQuota(res.headers);
    if (res.ok) return res.json();
    if (res.status === 429) {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 5000 * attempt));
        continue;
      }
      throw new QuotaError(`${path} answered 429 (quota used up)`);
    }
    throw new Error(`${path} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

/* ---------------- Changes feed → catalog.json ---------------- */

/** All changes of one type in a time window, following pagination. */
async function changes(changeType, from, to) {
  const all = [];
  const shows = {};
  let cursor;
  do {
    if (requests >= CHANGES_MAX) throw new Error(`Stopped after ${CHANGES_MAX} requests to protect the free quota`);
    const params = { country: COUNTRY, change_type: changeType, item_type: 'show', catalogs: CATALOGS, from, to };
    if (cursor) params.cursor = cursor;
    const page = await api('/changes', params);
    all.push(...page.changes);
    Object.assign(shows, page.shows);
    cursor = page.hasMore ? page.nextCursor : undefined;
  } while (cursor);
  return all.sort((a, b) => a.timestamp - b.timestamp).map((c) => ({ change: c, show: shows[c.showId] }));
}

function keyOf(show) {
  const [type, id] = (show?.tmdbId ?? '').split('/');
  return (type === 'movie' || type === 'tv') && /^\d+$/.test(id) ? `${type}:${id}` : null;
}

/** The option for a service that's part of the subscription itself (not a paid add-on channel, not rent/buy). */
function optionFor(show, saService) {
  return (show?.streamingOptions?.[COUNTRY] ?? []).find((o) => o.service.id === saService && o.type === 'subscription' && !o.addon);
}

function entryFor(catalog, key, show) {
  const poster = show.imageSet?.verticalPoster;
  catalog.titles[key] ??= { services: {} };
  Object.assign(catalog.titles[key], {
    title: show.title,
    year: String(show.releaseYear ?? show.firstAirYear ?? ''),
    poster: catalog.titles[key].poster?.startsWith('/') ? catalog.titles[key].poster : (poster?.w240 ?? poster?.w360 ?? null),
  });
  return catalog.titles[key];
}

/** Disney+ play links reuse the page ID and can start a different film; keep only the title page there. */
const playLink = (svc, option) => (svc === 'disney' ? null : (option?.videoLink ?? null));

function serviceInfo(show, change, previous) {
  const option = optionFor(show, change.service.id);
  const svc = SERVICE[change.service.id];
  return {
    link: option?.link ?? change.link ?? previous?.link ?? null,
    play: playLink(svc, option) ?? (svc === 'disney' ? null : (previous?.play ?? null)),
    added: previous?.added ?? null,
    expires: option?.expiresOn ?? previous?.expires ?? null,
  };
}

/**
 * Adds TMDB details a few at a time: the poster (Streaming Availability's are signed URLs that expire),
 * plus rating, vote count and popularity, so the app can put recognisable titles first.
 */
async function addTmdbPosters(catalog) {
  if (!TMDB_TOKEN) return;
  const todo = Object.entries(catalog.titles).filter(([, t]) => !t.poster?.startsWith('/') || t.genres === undefined);
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(
      todo.slice(i, i + 8).map(async ([key, t]) => {
        const [type, id] = key.split(':');
        try {
          const res = await fetch(`https://api.themoviedb.org/3/${type}/${id}?language=en-US`, {
            headers: { Authorization: `Bearer ${TMDB_TOKEN}` },
          });
          if (!res.ok) return;
          const d = await res.json();
          if (d.poster_path) t.poster = d.poster_path;
          t.rating = Math.round((d.vote_average ?? 0) * 10) / 10;
          t.votes = d.vote_count ?? 0;
          t.popularity = Math.round((d.popularity ?? 0) * 10) / 10;
          t.genres = (d.genres ?? []).map((g) => g.id);
        } catch {
          /* keep the fallback poster */
        }
      }),
    );
  }
}

async function syncChanges(catalog, verified) {
  // Overlap the previous run by 6 hours so nothing slips between runs.
  const from = catalog.syncedAt ? Math.max(catalog.syncedAt - 6 * 3600, now - WINDOW) : now - FIRST_RUN_DAYS * DAY;
  let added = 0;
  let removed = 0;
  let leaving = 0;

  for (const { change, show } of await changes('new', from, now)) {
    const key = keyOf(show);
    const svc = SERVICE[change.service.id];
    if (!key || !svc || change.streamingOptionType !== 'subscription') continue;
    const entry = entryFor(catalog, key, show);
    entry.services[svc] = { ...serviceInfo(show, change, entry.services[svc]), added: change.timestamp };
    if (catalog.removed[key]) delete catalog.removed[key][svc];
    const info = entry.services[svc];
    // The feed says it's there now, so it counts as seen today (never earlier, or a walk could prune it).
    if (info.link) (verified.titles[key] ??= {})[svc] = { l: info.link, p: info.play, d: today };
    added++;
  }

  for (const { change, show } of await changes('removed', from, now)) {
    const key = keyOf(show);
    const svc = SERVICE[change.service.id];
    if (!key || !svc) continue;
    // A removal of a rent/buy or add-on option says nothing about the subscription.
    if (change.streamingOptionType && change.streamingOptionType !== 'subscription') continue;
    if (catalog.titles[key]) delete catalog.titles[key].services[svc];
    (catalog.removed[key] ??= {})[svc] = change.timestamp;
    if (verified.titles[key]) delete verified.titles[key][svc];
    removed++;
  }

  for (const { change, show } of await changes('expiring', now, now + LEAVING_DAYS * DAY)) {
    const key = keyOf(show);
    const svc = SERVICE[change.service.id];
    if (!key || !svc || change.streamingOptionType !== 'subscription') continue;
    const entry = entryFor(catalog, key, show);
    entry.services[svc] = { ...serviceInfo(show, change, entry.services[svc]), expires: change.timestamp };
    leaving++;
  }

  // Prune: forget additions after 120 days unless leaving soon, and removals after 45 days.
  for (const [key, entry] of Object.entries(catalog.titles)) {
    for (const [svc, info] of Object.entries(entry.services)) {
      const stale = (info.added ?? 0) < now - 120 * DAY && !(info.expires && info.expires > now);
      const gone = info.expires && info.expires < now - 2 * DAY;
      if (stale || gone) delete entry.services[svc];
    }
    if (!Object.keys(entry.services).length) delete catalog.titles[key];
  }
  for (const [key, services] of Object.entries(catalog.removed)) {
    for (const [svc, ts] of Object.entries(services)) if (ts < now - 45 * DAY) delete services[svc];
    if (!Object.keys(services).length) delete catalog.removed[key];
  }
  return { added, removed, leaving };
}

/* ---------------- Full catalog check → verified.json ---------------- */

/** Records every one of the user's services that streams this show in Germany as part of the subscription. */
export function recordShow(verified, show, day) {
  const key = keyOf(show);
  if (!key) return [];
  const found = [];
  for (const o of show.streamingOptions?.[COUNTRY] ?? []) {
    const svc = SERVICE[o.service?.id];
    if (!svc || o.type !== 'subscription' || o.addon || !o.link) continue;
    (verified.titles[key] ??= {})[svc] = { l: o.link, p: playLink(svc, o), d: day };
    found.push(svc);
  }
  return found;
}

/**
 * A service's walk reached the end: anything on that service not seen since the walk began is gone.
 * Refuses to prune when the walk saw far fewer titles than last time (an API hiccup, not a real change).
 */
export function finishPass(verified, svc, state, day) {
  const startDay = Math.floor(state.pass.started / DAY);
  const seen = state.pass.seen;
  const previous = state.count ?? 0;
  if (seen === 0 || (previous > 0 && seen < previous * 0.5)) {
    console.warn(`${svc}: walk saw ${seen} titles (last time ${previous}); not trusting it, starting again`);
    state.pass = null;
    return false;
  }
  let dropped = 0;
  for (const [key, services] of Object.entries(verified.titles)) {
    const info = services[svc];
    if (info && info.d < startDay) {
      delete services[svc];
      dropped++;
    }
    if (!Object.keys(services).length) delete verified.titles[key];
  }
  state.complete = state.pass.started;
  state.finished = day * DAY;
  state.count = seen;
  state.pass = null;
  console.log(`${svc}: whole German catalog checked, ${seen} titles, ${dropped} no longer there`);
  return true;
}

/** The service to work on: one mid-walk first, else the one checked longest ago (never checked = first). */
export function pickService(verified) {
  const st = (svc) => verified.services[svc] ?? {};
  const midWalk = CRAWL_ORDER.find((svc) => st(svc).pass);
  if (midWalk) return midWalk;
  return [...CRAWL_ORDER].sort((a, b) => (st(a).finished ?? 0) - (st(b).finished ?? 0))[0];
}

export function crawlBudget(q = quota, explicitBudget = process.env.CRAWL_BUDGET) {
  const explicit = Number(explicitBudget);
  const left = q.remaining === null ? Infinity : Math.max(0, q.remaining - RESERVE);
  // A run started by hand may ask for more (e.g. after upgrading the plan), but never past the reserve.
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(explicit, 2000, left);
  if (q.remaining === null) return DEFAULT_CRAWL;
  // Spread what's left evenly over the days until the quota resets, keeping room for the changes feed,
  // and never spend more than half of what's left in one night.
  const days = q.resetSeconds ? Math.min(31, Math.max(1, Math.ceil(q.resetSeconds / DAY))) : 30;
  const perDay = Math.floor((left - (days - 1) * NIGHTLY_CHANGES) / days);
  return Math.max(0, Math.min(MAX_CRAWL, perDay, Math.floor(left / 2)));
}

export async function crawl(verified) {
  const budget = crawlBudget();
  let pages = 0;
  while (pages < budget) {
    const svc = pickService(verified);
    const state = (verified.services[svc] ??= { complete: null, finished: null, count: 0, pass: null });
    // Every service checked within the last day: nothing to do tonight.
    if (!state.pass && state.finished && state.finished >= (today - 1) * DAY) break;
    state.pass ??= { started: now, cursor: null, pages: 0, seen: 0 };
    const params = { country: COUNTRY, catalogs: CATALOG_OF[svc], series_granularity: 'show', order_by: 'original_title' };
    if (state.pass.cursor) params.cursor = state.pass.cursor;
    let page;
    try {
      page = await api('/shows/search/filters', params);
    } catch (e) {
      // Keep tonight's progress; the walk carries on from the same place next night.
      console.warn(`Catalog check paused: ${e.message}`);
      break;
    }
    pages++;
    state.pass.pages++;
    for (const show of page.shows ?? []) if (recordShow(verified, show, today).includes(svc)) state.pass.seen++;
    if (!page.hasMore) {
      finishPass(verified, svc, state, today);
    } else if (page.nextCursor && page.nextCursor !== state.pass.cursor && state.pass.pages < 3000) {
      state.pass.cursor = page.nextCursor;
    } else {
      // The API says there's more but gives no way on: this walk can't be trusted to be complete.
      console.warn(`${svc}: walk stuck after ${state.pass.pages} pages; starting again tomorrow without removing anything`);
      state.pass = null;
      break;
    }
  }
  return pages;
}

/* ---------------- Files ---------------- */

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/** One title per line, so each night's commit is a small, readable diff. */
function verifiedText(v) {
  const titles = Object.entries(v.titles)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, s]) => `${JSON.stringify(k)}:${JSON.stringify(sorted(s))}`);
  return `{"syncedAt":${v.syncedAt},\n"services":${JSON.stringify(sorted(v.services))},\n"titles":{\n${titles.join(',\n')}\n}}\n`;
}

async function main() {
  if (!KEY) {
    console.error('MOTN_API_KEY is not set');
    process.exit(1);
  }
  const catalog = await readJson(FILE, { titles: {}, removed: {} });
  const verified = await readJson(VERIFIED_FILE, { syncedAt: 0, services: {}, titles: {} });

  let counts = { added: 0, removed: 0, leaving: 0 };
  let outOfQuota = false;
  try {
    counts = await syncChanges(catalog, verified);
  } catch (e) {
    if (!(e instanceof QuotaError)) throw e;
    // Out of quota: save what there is (the app keeps working on the last good data) and try again tomorrow.
    console.warn(`Changes feed paused: ${e.message}`);
    outOfQuota = true;
  }
  const changeRequests = requests;
  const pages = outOfQuota ? 0 : await crawl(verified);

  await addTmdbPosters(catalog);

  // After a quota stop, keep the old time so the next run looks back over the gap.
  if (!outOfQuota) {
    catalog.syncedAt = now;
    verified.syncedAt = now;
  }
  const out = { syncedAt: catalog.syncedAt, titles: sorted(catalog.titles), removed: sorted(catalog.removed) };
  await writeFile(FILE, JSON.stringify(out, null, 1) + '\n');
  await writeFile(VERIFIED_FILE, verifiedText(verified));

  console.log(
    `Changes: ${counts.added} added, ${counts.removed} removed, ${counts.leaving} leaving soon (${changeRequests} requests). ` +
      `Catalog check: ${pages} pages read.` +
      (quota.remaining !== null ? ` Quota left: ${quota.remaining}${quota.resetSeconds ? `, resets in ${Math.round(quota.resetSeconds / 3600)}h` : ''}.` : ''),
  );
  for (const svc of CRAWL_ORDER) {
    const s = verified.services[svc];
    const n = Object.values(verified.titles).filter((t) => t[svc]).length;
    const status = s?.complete
      ? `checked in full (${s.count} titles)${s.pass ? `, re-check ${s.pass.pages} pages in` : ''}`
      : s?.pass
        ? `first check ${s.pass.pages} pages in`
        : 'not started';
    console.log(`  ${svc}: ${n} titles confirmed, ${status}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
