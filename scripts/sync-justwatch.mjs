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
// and makes the run fail, so a bad night never empties a realm. Files older than 2 days are read live by the app.
//
// JustWatch may not answer this machine (in Dec 2026 it stopped answering GitHub's servers while still answering the
// site's). Then each realm is read through the site's live backup (/api/realm), which walks it the same way.
//
// Usage: node --experimental-strip-types scripts/sync-justwatch.mjs [COUNTRY-service ...]   (default: the household's)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SERVICES, serviceCountry } from '../src/lib/services.ts';
// The walk itself is shared with the site's live backup (/api/realm), which the app asks when a file here is missing or old.
import { PACKAGES, Pace, exactLink, judgeWalk, linkPrefix, realmFile, walk } from '../api/realm.ts';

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

/** How long one realm's walk from here may take: the biggest takes about a minute at the nightly pace. */
const DIRECT_MS = 4 * 60_000;
/** The whole read stops starting new realms after this, so the checks after it still run (the step has 30 minutes). */
const BUDGET_MS = 25 * 60_000;

/** One realm read through the site (the same walk, run there): the realm's file, or { offered: false }. */
export async function viaSite(country, service, fetcher = fetch, tries = 3) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      // A fresh read, not the copy the site keeps at its edge for the app.
      const r = await fetcher(`${SITE}/api/realm?country=${country}&service=${service}&fresh=${Date.now()}`, { signal: AbortSignal.timeout(90_000) });
      const body = await r.json().catch(() => ({}));
      if (r.status === 404 && body.error === 'Not offered there') return { offered: false };
      if (r.ok && body.country === country && body.service === service && body.titles && typeof body.count === 'number') return { offered: true, file: body };
      last = body.error ?? `HTTP ${r.status}`;
    } catch (e) {
      last = e.message;
    }
    if (i < tries - 1) await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
  }
  throw new Error(`the site couldn't read it (${last})`);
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
  const saveIndex = () => {
    index.syncedAt = Math.round(Date.now() / 1000);
    index.files = sorted(index.files);
    writeFileSync(`${OUT}index.json`, JSON.stringify(index, null, 1));
  };
  const stopAt = Date.now() + BUDGET_MS;
  // About two requests a second: JustWatch stops answering GitHub's servers when read faster for long.
  const pace = new Pace({ base: 500 });
  const problems = [];
  // From here first; once JustWatch refuses this machine, through the site first.
  let hereFirst = true;
  for (const pair of wanted) {
    const [country, service] = pair.split('-');
    if (!PACKAGES[service] || !/^[A-Z]{2}$/.test(country)) continue;
    if (Date.now() > stopAt) {
      problems.push(`${pair}: not read, out of time; kept the previous catalog`);
      continue;
    }
    const file = `${OUT}${pair}.json`;
    const before = read(file);
    const started = Date.now();
    const why = [];
    let made = null;
    let how = '';
    let offered = true;
    const here = async () => {
      try {
        const r = await walk(country, service, { deadline: Math.min(started + DIRECT_MS, stopAt), pace, parallel: 2 });
        if (!r.offered) return (offered = false);
        const problem = judgeWalk(r, before);
        if (problem) why.push(`from here: ${problem}`);
        else made = realmFile(country, service, r, Math.round(Date.now() / 1000));
      } catch (e) {
        why.push(`from here: ${e.message}`);
        // Refused for asking too much tends to last; anything else is tried from here again next realm.
        if (/429|limiting requests/.test(e.message)) hereFirst = false;
      }
    };
    const site = async () => {
      try {
        const r = await viaSite(country, service, fetch, hereFirst ? 3 : 2);
        if (!r.offered) return (offered = false);
        // The site checked that every title was read; this checks it against last time.
        if (before?.count && r.file.count < before.count * 0.75) why.push(`through the site: ${r.file.count} titles, down from ${before.count}`);
        else {
          made = r.file;
          how = ' through the site';
        }
      } catch (e) {
        why.push(`through the site: ${e.message}`);
      }
    };
    for (const read of hereFirst ? [here, site] : [site, here]) {
      await read();
      if (made || !offered) break;
    }
    if (!offered) {
      console.log(`${pair}: not offered there on JustWatch`);
      continue;
    }
    if (!made) {
      problems.push(`${pair}: ${why.join('; ')}; kept the previous catalog`);
      console.log(`${pair}: couldn't be read (${why.join('; ')}); kept the previous catalog`);
      continue;
    }
    writeFileSync(file, JSON.stringify(made));
    index.files[pair] = { syncedAt: made.syncedAt, count: made.count };
    // After every realm, so a run cut short still leaves an index that matches the files.
    saveIndex();
    console.log(`${pair}: ${made.count} titles (${Object.keys(made.added).length} new, ${Object.keys(made.expires).length} leaving) in ${Math.round((Date.now() - started) / 1000)} s${how}${pace.gap > pace.base ? ` (JustWatch limiting: ${pace.gap / 1000} s between requests)` : ''}`);
  }
  saveIndex();
  for (const p of problems) console.log(`::error::${p}`);
  if (problems.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
