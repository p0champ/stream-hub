// Nightly catalog sync from the Streaming Availability API (free plan: 1,000 requests/month;
// a nightly run uses about 7, so roughly 210 a month).
// Records titles added to, removed from and leaving the user's services in Germany, with exact
// play links, into public/catalog.json. The app merges this with TMDB/JustWatch data so titles
// one source misses or adds late still show up.
//
// Usage: MOTN_API_KEY=... TMDB_TOKEN=... node scripts/sync-catalog.mjs
// (TMDB_TOKEN is optional: it fills in TMDB posters, which load faster and don't expire.)

import { readFile, writeFile } from 'node:fs/promises';

const API = 'https://api.movieofthenight.com/v4';
const KEY = process.env.MOTN_API_KEY;
const TMDB_TOKEN = process.env.TMDB_TOKEN;
const FILE = new URL('../public/catalog.json', import.meta.url);
const COUNTRY = 'de';
const CATALOGS = 'netflix,prime.subscription,disney,hbo,apple.subscription';
/** Streaming Availability service id → Yggdrasil service id. */
const SERVICE = { netflix: 'netflix', prime: 'prime', disney: 'disney', hbo: 'hbomax', apple: 'appletv' };
const DAY = 86400;
const WINDOW = 31 * DAY - 600; // the API allows at most 31 days back or ahead
const MAX_REQUESTS = 40; // hard stop per run, to protect the monthly free quota
const FIRST_RUN_DAYS = 2; // TMDB/JustWatch usually has older additions by then
const LEAVING_DAYS = 7; // how far ahead to look for titles leaving (about 3 requests a night)

if (!KEY) {
  console.error('MOTN_API_KEY is not set');
  process.exit(1);
}

let requests = 0;

async function api(path, params) {
  if (++requests > MAX_REQUESTS) throw new Error(`Stopped after ${MAX_REQUESTS} requests to protect the free quota`);
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'X-API-Key': KEY } });
    if (res.ok) return res.json();
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 5000 * attempt));
      continue;
    }
    throw new Error(`${path} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

/** All changes of one type in a time window, following pagination. */
async function changes(changeType, from, to) {
  const all = [];
  const shows = {};
  let cursor;
  do {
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

function optionFor(show, saService) {
  return (show.streamingOptions?.[COUNTRY] ?? []).find((o) => o.service.id === saService && o.type === 'subscription');
}

function entryFor(catalog, key, show) {
  const poster = show.imageSet?.verticalPoster;
  catalog.titles[key] ??= { services: {} };
  Object.assign(catalog.titles[key], {
    title: show.title,
    year: String(show.releaseYear ?? show.firstAirYear ?? ''),
    poster: poster?.w240 ?? poster?.w360 ?? null,
  });
  return catalog.titles[key];
}

function serviceInfo(show, change, previous) {
  const option = optionFor(show, change.service.id);
  return {
    link: option?.link ?? change.link ?? previous?.link ?? null,
    // Disney+ play links reuse the page ID and can start a different film; keep only the title page there.
    play: change.service.id === 'disney' ? null : (option?.videoLink ?? previous?.play ?? null),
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

async function main() {
  let catalog;
  try {
    catalog = JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    catalog = { titles: {}, removed: {} };
  }
  const now = Math.floor(Date.now() / 1000);
  // Overlap the previous run by 6 hours so nothing slips between runs; the first run looks back a week.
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
    added++;
  }

  for (const { change, show } of await changes('removed', from, now)) {
    const key = keyOf(show);
    const svc = SERVICE[change.service.id];
    if (!key || !svc) continue;
    if (catalog.titles[key]) delete catalog.titles[key].services[svc];
    (catalog.removed[key] ??= {})[svc] = change.timestamp;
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

  // Prune: forget additions after 120 days (the main data source has them by then) unless leaving soon,
  // and removals after 45 days.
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

  await addTmdbPosters(catalog);

  catalog.syncedAt = now;
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  const out = { syncedAt: catalog.syncedAt, titles: sorted(catalog.titles), removed: sorted(catalog.removed) };
  await writeFile(FILE, JSON.stringify(out, null, 1) + '\n');
  console.log(
    `Synced: ${added} added, ${removed} removed, ${leaving} leaving soon. ` +
      `${Object.keys(out.titles).length} titles in catalog. ${requests} API requests used.`,
  );
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
