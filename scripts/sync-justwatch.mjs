// Nightly: every realm's whole current catalog, from JustWatch's live data (no key needed).
//
// Why: the app finds titles through TMDB, whose copy of JustWatch's streaming data runs behind. In Dec 2026 it
// still put Fight Club, Gone Girl, Back to the Future and four Hunger Games films on Disney+ in Germany, and Dune,
// The Godfather and Inception on Viaplay in Denmark, none of which were there. The app now shows a title on a
// service only if it is in that service's current catalog here, and Play uses the exact page given here.
//
// Writes, per country and service the household uses, public/jw/<COUNTRY>-<service>.json (see realmFile below):
// every title in the service's current catalog with its exact link, and the newest and soonest-leaving titles with
// what the "New in your realms" and "Leaving soon" rows need to show them; and public/jw/index.json listing them.
//
// A walk that comes back incomplete (JustWatch failing, or far fewer titles than last time) keeps the previous file
// and makes the run fail, so a bad night never empties a realm. Files older than 4 days are ignored by the app.
//
// Usage: node --experimental-strip-types scripts/sync-justwatch.mjs [COUNTRY-service ...]   (default: the household's)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SERVICES, serviceCountry } from '../src/lib/services.ts';

const OUT = new URL('../public/jw/', import.meta.url).pathname;
const SITE = 'https://yggdrasil-gray.vercel.app';
const GRAPHQL = 'https://apis.justwatch.com/graphql';
/** JustWatch package IDs that count as each service's subscription (the same as TMDB's provider IDs). */
export const PACKAGES = {
  netflix: [8, 1796, 175],
  prime: [9, 119, 2100],
  disney: [337],
  hbomax: [1899],
  appletv: [350],
  canal: [381],
  viaplay: [76],
};
/** Countries always kept, whatever the household's settings say right now. */
const BASE_COUNTRIES = ['DE', 'BR', 'DK'];
const DAY = 86400;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(query, variables) {
  let last;
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(GRAPHQL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'Yggdrasil catalog sync (personal use)' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30000),
      });
      if (r.ok) {
        const j = await r.json();
        if (!j.errors) return j.data;
        last = JSON.stringify(j.errors).slice(0, 300);
      } else last = `HTTP ${r.status}`;
    } catch (e) {
      last = e.message;
    }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`JustWatch: ${last}`);
}

/**
 * The exact page of a title in a service, from JustWatch's offer link, in the form the apps open best; null if the
 * link isn't one exact title in that service.
 */
export function exactLink(service, raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname;
  switch (service) {
    case 'netflix': {
      const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(\d{3,12})\/?$/i.exec(u.pathname);
      return /(^|\.)netflix\.com$/.test(host) && m ? `https://www.netflix.com/title/${m[1]}` : null;
    }
    case 'prime': {
      // watch.amazon.de/detail?gti=…, app.primevideo.com/detail?gti=…, www.primevideo.com/detail/<id>, amazon.de/dp/<id>:
      // one form, which the phone (app link) and the TV app (src/lib/bifrost.ts, tv/app) both open.
      if (!/(^|\.)(amazon\.[a-z.]+|primevideo\.com)$/.test(host)) return null;
      const id =
        u.searchParams.get('gti') ??
        /\/detail\/(amzn1\.dv\.gti\.[\w-]+|[A-Z0-9]{10,40})(?:[/?]|$)/.exec(u.pathname)?.[1] ??
        /\/(?:dp|gp\/video\/detail)\/([A-Z0-9]{10})(?:[/?]|$)/.exec(u.pathname)?.[1] ??
        null;
      return id && /^(amzn1\.dv\.gti\.[\w-]{8,}|[A-Z0-9]{10,40})$/.test(id) ? `https://www.primevideo.com/detail/${id}` : null;
    }
    case 'disney': {
      const m = /\/(?:[a-z]{2}-[a-z]{2}\/)?browse\/(entity-[0-9a-f-]{36})\/?$/.exec(u.pathname);
      return /(^|\.)disneyplus\.com$/.test(host) && m ? `https://www.disneyplus.com/browse/${m[1]}` : null;
    }
    case 'hbomax': {
      // Title pages (…/movie/<id>, …/br/pt/shows/<name>/<id>) as play.hbomax.com page links; otherwise its player's
      // link to the title (play.hbomax.com/video/watch/<id>), which is still that exact title.
      if (!/(^|\.)(hbomax|max)\.com$/.test(host)) return null;
      const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
      const page = new RegExp(`^/(?:[a-z]{2}/[a-z]{2}/)?(movie|show|mini-series)/(${UUID})(?:[/?#]|$)`).exec(u.pathname);
      if (page) return `https://play.hbomax.com/${page[1]}/${page[2]}`;
      const named = new RegExp(`^/(?:[a-z]{2}/[a-z]{2}/)?(movies|shows|series|mini-series)/[^/]+/(${UUID})/?$`).exec(u.pathname);
      if (named) return `https://play.hbomax.com/${named[1] === 'movies' ? 'movie' : named[1] === 'mini-series' ? 'mini-series' : 'show'}/${named[2]}`;
      const watch = new RegExp(`^/video/watch/(${UUID})(?:/(${UUID}))?/?$`).exec(u.pathname);
      return watch ? `https://play.hbomax.com/video/watch/${watch[1]}${watch[2] ? `/${watch[2]}` : ''}` : null;
    }
    case 'appletv': {
      // Films: /de/movie/<name>/umc.cmc.…; series: their first episode, /de/episode/<name>/umc.cmc.…?showId=umc.cmc.…
      const m = /^\/[a-z]{2}\/(movie|show|episode)\/[^/]+\/(umc\.cmc\.\w+)\/?$/.exec(u.pathname);
      if (host !== 'tv.apple.com' || !m) return null;
      const show = u.searchParams.get('showId');
      if (m[1] === 'episode' && !/^umc\.cmc\.\w+$/.test(show ?? '')) return null;
      return `https://tv.apple.com${u.pathname.replace(/\/$/, '')}${m[1] === 'episode' ? `?showId=${show}` : ''}`;
    }
    case 'canal':
      return /(^|\.)canalplus\.com$/.test(host) && /\/h\/\d+_\d+\/?$/.test(u.pathname) ? `https://${host}${u.pathname}` : null;
    case 'viaplay':
      return /(^|\.)viaplay\.[a-z]{2}$/.test(host) && u.pathname.split('/').filter(Boolean).length >= 2 ? `https://${host}${u.pathname}` : null;
    default:
      return null;
  }
}

/** The (country, service) pairs to walk: every realm of every Hall, and every service in the household's countries. */
async function pairs() {
  const countries = new Set(BASE_COUNTRIES);
  const out = new Set();
  try {
    const r = await fetch(`${SITE}/api/state`, { signal: AbortSignal.timeout(20000) });
    const docs = (await r.json()).docs ?? {};
    const settings = docs.settings?.v ?? {};
    for (const realm of Object.values(settings.realms ?? {})) {
      if (!/^[A-Z]{2}$/.test(realm?.region ?? '')) continue;
      countries.add(realm.region);
      for (const id of realm.services ?? []) {
        const s = SERVICES.find((x) => x.id === id);
        if (s) out.add(`${serviceCountry(s, realm.region)}-${s.id}`);
      }
    }
  } catch (e) {
    console.log(`Couldn't read the household's realms (${e.message}); walking the usual countries.`);
  }
  for (const c of countries) for (const s of SERVICES) out.add(`${serviceCountry(s, c)}-${s.id}`);
  return [...out].sort();
}

const FILTER = '{ packages: $p, monetizationTypes: [FLATRATE, ADS, FREE], objectTypes: $t, releaseYear: { min: $min, max: $max } }';
const COUNT = `query($c: Country!, $p: [String!], $t: [ObjectType!], $min: Int, $max: Int) {
  popularTitles(country: $c, first: 1, filter: ${FILTER}) { totalCount } }`;
const PAGE = `query($c: Country!, $p: [String!], $t: [ObjectType!], $min: Int, $max: Int, $after: String) {
  popularTitles(country: $c, first: 100, after: $after, sortBy: POPULAR, filter: ${FILTER}) {
    pageInfo { hasNextPage endCursor }
    edges { node { objectType
      content(country: $c, language: "en") { title originalReleaseYear posterUrl externalIds { tmdbId }
        scoring { imdbVotes tmdbScore tmdbPopularity } genres { shortName } }
      offers(country: $c, platform: WEB, filter: { packages: $p }) { monetizationType standardWebURL dateCreated availableToTime } } }
  } }`;
/** JustWatch stops paging after about 2,000 results, so a big catalog is walked in slices by release year. */
const SLICE_MAX = 1800;
const JW_GENRES = { ani: 16, fml: 10751, act: 28, cmy: 35, drm: 18, hrr: 27, scf: 878, trl: 53, doc: 99, rma: 10749, crm: 80, fnt: 14 };

async function walk(country, service) {
  const packages = (await post(`query($c: Country!) { packages(country: $c, platform: WEB) { packageId shortName } }`, { c: country })).packages
    .filter((p) => PACKAGES[service].includes(p.packageId))
    .map((p) => p.shortName);
  if (!packages.length) return { titles: {}, added: {}, expires: {}, meta: {}, expected: 0, seen: 0, offered: false };
  const titles = {};
  const added = {};
  const expires = {};
  const meta = {};
  let expected = 0;
  let seen = 0;
  const now = Date.now() / 1000;
  async function slice(t, min, max) {
    const v = { c: country, p: packages, t: [t], min, max };
    const total = (await post(COUNT, v)).popularTitles.totalCount;
    if (total > SLICE_MAX && min < max) {
      const mid = Math.floor((min + max) / 2);
      await slice(t, min, mid);
      await slice(t, mid + 1, max);
      return;
    }
    expected += total;
    let after = null;
    for (;;) {
      const page = (await post(PAGE, { ...v, after })).popularTitles;
      for (const { node } of page.edges) {
        seen++;
        const tmdb = node.content?.externalIds?.tmdbId;
        if (!tmdb || !/^\d+$/.test(tmdb)) continue;
        const key = `${node.objectType === 'MOVIE' ? 'movie' : 'tv'}:${tmdb}`;
        const offers = (node.offers ?? []).filter((o) => ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType));
        const link = offers.map((o) => exactLink(service, o.standardWebURL ?? '')).find(Boolean);
        if (!link) continue; // not one exact title in the service: not shown (Play could only open a search)
        titles[key] = link;
        const created = Math.min(...offers.map((o) => Date.parse(o.dateCreated ?? '') / 1000).filter(Number.isFinite));
        if (Number.isFinite(created) && created > now - 30 * DAY) added[key] = Math.round(created);
        const ends = offers.map((o) => Date.parse(o.availableToTime ?? '') / 1000).filter(Number.isFinite);
        // An offer with an end date leaves then; if another offer for the same service has none, it stays.
        if (ends.length === offers.length) {
          const end = Math.max(...ends);
          if (end > now && end < now + 45 * DAY) expires[key] = Math.round(end);
        }
        if (added[key] || expires[key]) {
          const c = node.content;
          meta[key] = {
            title: c.title,
            year: c.originalReleaseYear ? String(c.originalReleaseYear) : '',
            poster: c.posterUrl ? `https://images.justwatch.com${c.posterUrl.replace('{profile}', 's332').replace('{format}', 'jpg')}` : null,
            votes: c.scoring?.imdbVotes ?? 0,
            rating: c.scoring?.tmdbScore ?? 0,
            popularity: c.scoring?.tmdbPopularity ?? 0,
            genres: (c.genres ?? []).map((g) => JW_GENRES[g.shortName]).filter(Boolean),
          };
        }
      }
      if (!page.pageInfo.hasNextPage) break;
      after = page.pageInfo.endCursor;
    }
  }
  const year = new Date().getUTCFullYear() + 2;
  for (const t of ['MOVIE', 'SHOW']) await slice(t, 1880, year);
  return { titles, added, expires, meta, expected, seen, offered: true };
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
const read = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** The start every link of a service shares, stored once per file (the app puts it back: src/lib/jw.ts). */
export function linkPrefix(service, country) {
  return {
    netflix: 'https://www.netflix.com/title/',
    prime: 'https://www.primevideo.com/detail/',
    disney: 'https://www.disneyplus.com/browse/entity-',
    hbomax: 'https://play.hbomax.com/',
    appletv: `https://tv.apple.com/${country.toLowerCase()}/`,
    canal: 'https://www.canalplus.com/',
  }[service] ?? 'https://';
}

/**
 * The file the app reads for one realm in one country. `titles` holds each title's exact link without the shared
 * prefix (a value starting with https:// is whole); `news` describes the newest and soonest-leaving titles, which
 * the "New in your realms" and "Leaving soon" rows show.
 */
export function realmFile(country, service, r, syncedAt) {
  const prefix = linkPrefix(service, country);
  const titles = Object.fromEntries(Object.entries(r.titles).map(([k, l]) => [k, l.startsWith(prefix) ? l.slice(prefix.length) : l]));
  const pop = (k) => r.meta[k]?.popularity ?? 0;
  const newest = Object.keys(r.added).sort((a, b) => pop(b) - pop(a)).slice(0, 150);
  const leaving = Object.keys(r.expires).sort((a, b) => r.expires[a] - r.expires[b] || pop(b) - pop(a)).slice(0, 150);
  const keep = new Set([...newest, ...leaving]);
  return {
    syncedAt,
    country,
    service,
    count: Object.keys(titles).length,
    prefix,
    titles: sorted(titles),
    added: sorted(Object.fromEntries(newest.map((k) => [k, r.added[k]]))),
    expires: sorted(Object.fromEntries(leaving.map((k) => [k, r.expires[k]]))),
    news: sorted(Object.fromEntries([...keep].map((k) => [k, r.meta[k]]))),
  };
}

/**
 * Why a night's walk must not replace the realm's catalog, or null if it can: it must have read every title
 * JustWatch counted, and a catalog doesn't lose a quarter of its titles overnight.
 */
export function judgeWalk(r, before) {
  const count = Object.keys(r.titles).length;
  if (r.seen < r.expected * 0.98 || count === 0) return `read ${r.seen} of ${r.expected} titles; kept the previous catalog`;
  if (before?.count && count < before.count * 0.75) return `${count} titles, down from ${before.count}; kept the previous catalog (check JustWatch)`;
  return null;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const wanted = process.argv.slice(2).length ? process.argv.slice(2) : await pairs();
  const index = read(`${OUT}index.json`) ?? { syncedAt: 0, files: {} };
  const problems = [];
  for (const pair of wanted) {
    const [country, service] = pair.split('-');
    if (!PACKAGES[service] || !/^[A-Z]{2}$/.test(country)) continue;
    const file = `${OUT}${pair}.json`;
    const before = read(file);
    let r;
    try {
      r = await walk(country, service);
    } catch (e) {
      problems.push(`${pair}: ${e.message}; kept the previous catalog`);
      continue;
    }
    if (!r.offered) {
      console.log(`${pair}: not offered there on JustWatch`);
      continue;
    }
    const count = Object.keys(r.titles).length;
    const problem = judgeWalk(r, before);
    if (problem) {
      problems.push(`${pair}: ${problem}`);
      continue;
    }
    const syncedAt = Math.round(Date.now() / 1000);
    writeFileSync(file, JSON.stringify(realmFile(country, service, r, syncedAt)));
    index.files[pair] = { syncedAt, count };
    console.log(`${pair}: ${count} titles (${r.seen} read, ${Object.keys(r.added).length} new, ${Object.keys(r.expires).length} leaving)`);
  }
  index.syncedAt = Math.round(Date.now() / 1000);
  index.files = sorted(index.files);
  writeFileSync(`${OUT}index.json`, JSON.stringify(index, null, 1));
  for (const p of problems) console.log(`::error::${p}`);
  if (problems.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
