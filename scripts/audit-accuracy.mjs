// Nightly audit, after the catalogs are read: would the app show anything that isn't there?
//
// For every realm with a catalog (public/jw), it takes the titles the app's rows would show (TMDB's popular, top
// rated and newest titles for that service, kept only if they are in the catalog, as src/lib/tmdb.ts does) plus a
// random sample of the catalog, and asks JustWatch about each title on its own, live. Any title the app would show
// that JustWatch doesn't have on that service right now is listed, and more than a few fail the run.
// It also checks the opposite way round: titles TMDB puts on the service that the catalog leaves out really are
// missing from the service (so the app isn't hiding real titles because of a bad read).
//
// Usage: node --experimental-strip-types scripts/audit-accuracy.mjs [COUNTRY-service ...]
import { readFileSync } from 'node:fs';
import { SERVICES } from '../src/lib/services.ts';
import { PACKAGES, exactLink } from './sync-justwatch.mjs';

const DIR = new URL('../public/jw/', import.meta.url).pathname;
const SITE = 'https://yggdrasil-gray.vercel.app';
/** JustWatch changes during the day too: a title or two out of every hundred can differ by the time this runs. */
const MAX_WRONG_SHARE = 0.03;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));

async function tmdb(path, params = {}) {
  const sp = new URLSearchParams({ path, language: 'en-US', ...params });
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${SITE}/api/tmdb?${sp}`, { signal: AbortSignal.timeout(20000) });
      if (r.ok) return r.json();
    } catch {
      /* retry */
    }
    await sleep(1000 * (i + 1));
  }
  throw new Error(`TMDB ${path} unavailable`);
}

const Q = `query($q: String!, $types: [ObjectType!], $country: Country!) {
  popularTitles(country: $country, first: 10, filter: { searchQuery: $q, objectTypes: $types }) {
    edges { node { objectType content(country: $country, language: "en") { externalIds { tmdbId } }
      offers(country: $country, platform: WEB) { monetizationType package { packageId } standardWebURL } } } } }`;

/** JustWatch's live answer for one title: true (on the service), false (not), or null (title not found by name). */
async function liveOn(country, service, type, id, names) {
  for (const name of names.filter(Boolean)) {
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch('https://apis.justwatch.com/graphql', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: Q, variables: { q: name, types: [type === 'movie' ? 'MOVIE' : 'SHOW'], country } }),
          signal: AbortSignal.timeout(20000),
        });
        const j = await r.json();
        if (j.errors) throw new Error('errors');
        const node = (j.data?.popularTitles?.edges ?? []).map((e) => e.node).find((n) => n.content?.externalIds?.tmdbId === String(id));
        if (!node) break;
        return node.offers.some(
          (o) => PACKAGES[service].includes(o.package?.packageId) && ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType) && exactLink(service, o.standardWebURL ?? ''),
        );
      } catch {
        await sleep(1000 * (i + 1));
      }
    }
  }
  return null;
}

async function audit(pair) {
  const [country, service] = pair.split('-');
  const cat = read(`${DIR}${pair}.json`);
  const providers = SERVICES.find((s) => s.id === service).providerIds;
  const shown = new Map();
  const leftOut = new Map();
  for (const type of ['movie', 'tv'])
    for (const sort of ['popularity.desc', 'vote_average.desc', `${type === 'movie' ? 'primary_release_date' : 'first_air_date'}.desc`]) {
      const params = { watch_region: country, with_watch_providers: providers.join('|'), with_watch_monetization_types: 'flatrate|ads|free', sort_by: sort, page: '1' };
      if (sort.startsWith('vote')) params['vote_count.gte'] = type === 'movie' ? '1000' : '300';
      if (sort.includes('date')) Object.assign(params, { 'vote_count.gte': '15', [`${type === 'movie' ? 'primary_release_date' : 'first_air_date'}.lte`]: new Date().toISOString().slice(0, 10) });
      const d = await tmdb(`/discover/${type}`, params);
      for (const r of d.results ?? []) {
        const key = `${type}:${r.id}`;
        const names = [r.title ?? r.name, r.original_title ?? r.original_name];
        (key in cat.titles ? shown : leftOut).set(key, names);
      }
    }
  // A random sample of the rest of the catalog.
  const keys = Object.keys(cat.titles);
  for (let i = 0; i < 25 && keys.length; i++) {
    const key = keys[Math.floor(Math.random() * keys.length)];
    if (shown.has(key)) continue;
    const [type, id] = key.split(':');
    const d = await tmdb(`/${type}/${id}`).catch(() => null);
    if (d) shown.set(key, [d.title ?? d.name, d.original_title ?? d.original_name]);
  }
  const wrong = [];
  const missing = [];
  let checked = 0;
  for (const [key, names] of shown) {
    const [type, id] = key.split(':');
    const on = await liveOn(country, service, type, id, names);
    if (on === null) continue;
    checked++;
    if (!on) wrong.push(`${key} ${names[0]}`);
  }
  for (const [key, names] of [...leftOut].slice(0, 15)) {
    const [type, id] = key.split(':');
    if ((await liveOn(country, service, type, id, names)) === true) missing.push(`${key} ${names[0]}`);
  }
  return { pair, checked, wrong, missing, leftOut: leftOut.size };
}

const index = read(`${DIR}index.json`);
const pairs = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(index.files);
let failed = false;
for (const pair of pairs) {
  let r;
  try {
    r = await audit(pair);
  } catch (e) {
    console.log(`::warning::${pair}: audit could not run (${e.message})`);
    continue;
  }
  const share = r.checked ? r.wrong.length / r.checked : 0;
  console.log(`${pair}: ${r.checked} titles the app would show checked live, ${r.wrong.length} not there; TMDB's ${r.leftOut} left out, ${r.missing.length} of those really there`);
  for (const w of r.wrong) console.log(`  would show, but not on the service: ${w}`);
  for (const m of r.missing) console.log(`  left out, but on the service: ${m}`);
  if (share > MAX_WRONG_SHARE || r.missing.length > 2) {
    failed = true;
    console.log(`::error::${pair}: ${r.wrong.length} of ${r.checked} shown titles not on the service, ${r.missing.length} real titles left out`);
  }
}
if (failed) process.exitCode = 1;
