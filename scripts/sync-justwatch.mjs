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
// The walk itself is shared with the site's live backup (/api/realm), which the app asks when a file here is missing or old.
import { PACKAGES, exactLink, judgeWalk, linkPrefix, realmFile, walk } from '../api/realm.ts';

export { PACKAGES, exactLink, judgeWalk, linkPrefix, realmFile };

const OUT = new URL('../public/jw/', import.meta.url).pathname;
const SITE = 'https://yggdrasil-gray.vercel.app';
/** Countries always kept, whatever the household's settings say right now. */
const BASE_COUNTRIES = ['DE', 'BR', 'DK'];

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

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
const read = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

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
    const started = Date.now();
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
    console.log(`${pair}: ${count} titles (${r.seen} read, ${Object.keys(r.added).length} new, ${Object.keys(r.expires).length} leaving) in ${Math.round((Date.now() - started) / 1000)} s`);
  }
  index.syncedAt = Math.round(Date.now() / 1000);
  index.files = sorted(index.files);
  writeFileSync(`${OUT}index.json`, JSON.stringify(index, null, 1));
  for (const p of problems) console.log(`::error::${p}`);
  if (problems.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
