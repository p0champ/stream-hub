// After the catalogs are read: would the app show anything that isn't there?
//
// For each Hall (Bastian, Brenda, Peter, with their real realms from the site), this runs the app's own code
// (src/lib/tmdb.ts) on the catalogs just read, in a separate process, and collects what the app would claim: the
// titles in each realm's rows (popular, top rated, newest; films and series), "New in your realms", "Leaving soon",
// and a random sample of title pages, including what they name as streaming elsewhere. Each claim is then checked
// live with JustWatch, title by title. The run fails if anything shown isn't in its realm's catalog, if more than 2%
// of the claims checked are wrong, if too few could be checked, or if anything errors.
// It also checks the other way: titles TMDB puts on a service that aren't in its catalog at all really are missing.
// With --keep-previous (the nightly workflow), a realm whose catalog looks wrong (3 or more wrong titles, or more
// than 1 in 10, or real titles missing) gets its previous catalog back; the other realms keep tonight's. Other
// failures (the app itself at fault, too little checkable, a title or two changing since the read) still fail the
// run but keep tonight's catalogs: they were read in full, and yesterday's would only be older.
//
// Usage: node --experimental-strip-types scripts/audit-accuracy.mjs [--keep-previous] [hall ...]
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PACKAGES, Pace, exactLink } from '../api/realm.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SITE = 'https://yggdrasil-gray.vercel.app';
const HALLS = ['bastian', 'brenda', 'peter'];
/** JustWatch changes during the day too: a title or two in a hundred can differ by the time this runs. */
const MAX_WRONG_SHARE = 0.02;
/** At least this share of the claims must be found by name in JustWatch, or the audit proves nothing. */
const MIN_CHECKED_SHARE = 0.6;
/** Claims checked per Hall and service. */
const PER_SERVICE = 40;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- The app, run for one Hall (child process) ---------------- */

async function runHall(hall) {
  const mem = new Map([['ygg.current', JSON.stringify(hall)]]);
  try {
    const state = await (await fetch(`${SITE}/api/state`, { signal: AbortSignal.timeout(20000) })).json();
    const settings = state.docs?.settings?.v;
    if (settings?.services) mem.set('ygg.settings', JSON.stringify({ onboarded: true, ...settings }));
  } catch {
    /* the Halls' starting realms */
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const realFetch = globalThis.fetch;
  const asked = { realm: [] };
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), 'http://app');
    if (url.origin !== 'http://app') return realFetch(input, init);
    const file = (p) => {
      try {
        return new Response(readFileSync(`${ROOT}public${p}`), { status: 200, headers: { 'content-type': 'application/json' } });
      } catch {
        return new Response('<!doctype html>', { status: 200 });
      }
    };
    if (url.pathname.startsWith('/jw/') || url.pathname === '/catalog.json' || url.pathname === '/verified.json') return file(url.pathname);
    if (url.pathname === '/api/realm') {
      // Every realm the Hall needs should have a file just read; asking live means one is missing.
      asked.realm.push(`${url.searchParams.get('country')}-${url.searchParams.get('service')}`);
      return new Response('{}', { status: 502 });
    }
    if (url.pathname === '/api/tmdb') {
      for (let i = 0; i < 5; i++) {
        try {
          const r = await realFetch(`${SITE}/api/tmdb${url.search}`, { signal: AbortSignal.timeout(20000) });
          if (r.ok || r.status === 404) return r;
        } catch {
          /* retry */
        }
        await sleep(1000 * (i + 1));
      }
      throw new Error('TMDB unavailable');
    }
    return new Response('{}', { status: 503 }); // the live second check isn't part of the audit
  };
  const { SERVICES, serviceById, serviceCountry } = await import('../src/lib/services.ts');
  const { currentRealms } = await import('../src/lib/store.ts');
  const tmdb = await import('../src/lib/tmdb.ts');
  const { region, services: mine } = currentRealms();
  const claims = [];
  const leftOut = [];
  const errors = [];
  const claim = (t, svc, source) =>
    claims.push({ key: `${t.type}:${t.id}`, svc, country: serviceCountry(serviceById(svc), region), names: [t.title, t.originalTitle].filter(Boolean), source });

  const catalogOf = (svc) => {
    const pair = `${serviceCountry(serviceById(svc), region)}-${svc}`;
    try {
      return JSON.parse(readFileSync(`${ROOT}public/jw/${pair}.json`, 'utf8'));
    } catch {
      errors.push(`${pair}: no catalog file`);
      return null;
    }
  };
  for (const svc of mine) {
    const s = serviceById(svc);
    const catalog = catalogOf(svc);
    if (!catalog) continue;
    for (const type of ['movie', 'tv'])
      for (const sort of ['popular', 'top', 'new']) {
        try {
          for (const t of await tmdb.discoverAtLeast({ type, providers: s.providerIds, sort }, 12, 2)) claim(t, svc, `${sort} ${type}`);
          // What TMDB lists on the service that isn't in its catalog at all (titles left out on purpose excluded).
          const sp = new URLSearchParams({ path: `/discover/${type}`, language: 'en-US', watch_region: serviceCountry(s, region), with_watch_providers: s.providerIds.join('|'), with_watch_monetization_types: 'flatrate|ads|free', sort_by: 'popularity.desc' });
          if (sort === 'popular') {
            const d = await (await globalThis.fetch(`/api/tmdb?${sp}`)).json();
            for (const r of d.results ?? []) if (!(`${type}:${r.id}` in catalog.titles)) leftOut.push({ key: `${type}:${r.id}`, svc, country: serviceCountry(s, region), names: [r.title ?? r.name, r.original_title ?? r.original_name] });
          }
        } catch (e) {
          errors.push(`${svc} ${sort} ${type}: ${e.message}`);
        }
      }
  }
  for (const [row, items] of [
    ['new', await tmdb.newOnMyServices(mine).catch((e) => (errors.push(`new: ${e.message}`), []))],
    ['leaving', await tmdb.leavingMyServices(mine).catch((e) => (errors.push(`leaving: ${e.message}`), []))],
  ])
    for (const r of items) for (const s of r.services) claim(r, s.id, row);

  // Title pages, and every service they name, ours or "elsewhere": a random sample from each realm's catalog, and
  // the titles where the sources disagree (TMDB or the second check's feed puts them on a service whose catalog
  // doesn't have them), which is where wrong titles came from before.
  const sample = [];
  const some = (keys, n) => Array.from({ length: Math.min(n, keys.length) }, () => keys[Math.floor(Math.random() * keys.length)]);
  for (const svc of mine) sample.push(...some(Object.keys(catalogOf(svc)?.titles ?? {}), 25));
  sample.push(...leftOut.map((l) => l.key));
  try {
    const feed = JSON.parse(readFileSync(`${ROOT}public/catalog.json`, 'utf8'));
    sample.push(...some(Object.keys(feed.titles ?? {}).filter((k) => mine.some((svc) => feed.titles[k].services?.[svc])), 40));
  } catch {
    /* no feed */
  }
  for (const key of new Set(sample)) {
    const [type, id] = key.split(':');
    try {
      const d = await tmdb.details(type, Number(id));
      for (const s of SERVICES) if (d.availability.streaming.some((p) => s.providerIds.includes(p.id))) claim(d, s.id, mine.includes(s.id) ? 'title page' : 'title page, elsewhere');
    } catch (e) {
      if (!/404/.test(e.message)) errors.push(`${key}: ${e.message}`);
    }
  }
  for (const pair of new Set(asked.realm)) errors.push(`${pair}: no catalog file just read, so the app would read it live`);
  return { hall, region, mine, claims, leftOut, errors };
}

/* ---------------- Checking claims live (parent) ---------------- */

const Q = `query($q: String!, $types: [ObjectType!], $country: Country!) {
  popularTitles(country: $country, first: 10, filter: { searchQuery: $q, objectTypes: $types }) {
    edges { node { objectType content(country: $country, language: "en") { externalIds { tmdbId } }
      offers(country: $country, platform: WEB) { monetizationType package { packageId } standardWebURL } } } } }`;

/** Shared by every check, at the nightly read's pace (JustWatch stops answering GitHub's servers when asked faster). */
const pace = new Pace({ base: 500 });
/** Checks through the site are slower: each one makes the site ask JustWatch a few times. */
const sitePace = new Pace({ base: 1500 });
/** The checks stop asking JustWatch from here after 15 minutes and stop altogether after 20, so the night's
 * catalogs are always saved within the job's time (whatever wasn't checked counts as not checked). */
const STARTED = Date.now();
const DIRECT_UNTIL = STARTED + 15 * 60_000;
const STOP_AT = STARTED + 20 * 60_000;

/**
 * JustWatch's live answer for one title, asked directly: true (on the service), false (not), null (not found by
 * name), or undefined (JustWatch didn't answer).
 */
export async function liveDirect({ country, svc, key, names }) {
  const [type, id] = key.split(':');
  const deadline = Math.min(Date.now() + 2 * 60_000, DIRECT_UNTIL);
  for (const name of names.filter(Boolean)) {
    let answered = false;
    let refused = 0;
    for (let failed = 0; failed < 4 && refused < 10 && !answered; ) {
      try {
        const sentAt = await pace.turn(deadline);
        const r = await fetch('https://apis.justwatch.com/graphql', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: Q, variables: { q: name, types: [type === 'movie' ? 'MOVIE' : 'SHOW'], country } }),
          signal: AbortSignal.timeout(20000),
        });
        if (r.status === 429) {
          const after = Number(r.headers.get('retry-after'));
          pace.refused(sentAt, after > 0 ? after * 1000 : null);
          refused++;
          continue;
        }
        const j = await r.json();
        if (j.errors || !j.data) throw new Error('errors');
        pace.answered();
        answered = true;
        const node = (j.data.popularTitles?.edges ?? []).map((e) => e.node).find((n) => n.content?.externalIds?.tmdbId === id);
        if (node)
          return node.offers.some(
            (o) => PACKAGES[svc].includes(o.package?.packageId) && ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType) && exactLink(svc, o.standardWebURL ?? ''),
          );
      } catch (e) {
        if (/out of time/.test(e.message)) return undefined;
        failed++;
        await sleep(1000 * failed);
      }
    }
    if (!answered) return undefined;
  }
  return null;
}

/**
 * The same answer asked through the site, for when JustWatch doesn't answer this machine (in Dec 2026 it stopped
 * answering GitHub's servers): /api/links with home= lists the services streaming the title there right now. It
 * doesn't say whether the offer opens the exact title, so it decides only what's shown, never what's missing.
 */
export async function liveViaSite({ country, svc, key, names }) {
  const [type, id] = key.split(':');
  const [title, original] = names;
  const q = new URLSearchParams({ type, id, title: title ?? '', home: country });
  if (original && original !== title) q.set('original', original);
  for (let i = 0; i < 3; i++) {
    try {
      await sitePace.turn(STOP_AT);
      // A fresh answer, not the copy the site keeps at its edge.
      q.set('fresh', String(Date.now()));
      const r = await fetch(`${SITE}/api/links?${q}`, { signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (Array.isArray(j.streaming)) return j.streaming.some((p) => PACKAGES[svc].includes(p));
      if (r.ok) return null; // answered, but the title wasn't found by name
    } catch (e) {
      if (/out of time/.test(e.message)) return null;
    }
    await sleep(2000 * (i + 1));
  }
  return null;
}

/** Checks JustWatch didn't answer here in a row; after a few, the rest are asked through the site. */
let unanswered = 0;

/**
 * JustWatch's live answer for one title: true (on the service), false (not), or null (not found by name, or not
 * checked in time). With `strict`, only JustWatch's own answer counts (it alone says whether the offer opens the
 * exact title), for deciding that a title left out is really there.
 */
export async function liveOn(claim, { strict = false } = {}) {
  if (Date.now() > STOP_AT) return null;
  if (unanswered < 5 && Date.now() < DIRECT_UNTIL) {
    const answer = await liveDirect(claim);
    if (answer !== undefined) {
      unanswered = 0;
      return answer;
    }
    if (++unanswered === 5) console.log("JustWatch isn't answering here; the rest are checked through the site.");
  }
  return strict ? null : liveViaSite(claim);
}

async function pool(items, n, job) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i]);
    }
  }));
  return out;
}

const catalogs = new Map();
function catalog(country, svc) {
  const pair = `${country}-${svc}`;
  if (!catalogs.has(pair)) {
    try {
      catalogs.set(pair, JSON.parse(readFileSync(`${ROOT}public/jw/${pair}.json`, 'utf8')));
    } catch {
      catalogs.set(pair, null);
    }
  }
  return catalogs.get(pair);
}

function pick(list, n) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** Puts back a realm's previous catalog (as last committed), or removes it if it had none (then it's read live). */
function keepPrevious(pair) {
  const indexFile = `${ROOT}public/jw/index.json`;
  const index = JSON.parse(readFileSync(indexFile, 'utf8'));
  try {
    const before = execFileSync('git', ['show', `HEAD:public/jw/${pair}.json`], { cwd: ROOT, maxBuffer: 64 << 20 }).toString();
    const c = JSON.parse(before);
    writeFileSync(`${ROOT}public/jw/${pair}.json`, before);
    index.files[pair] = { syncedAt: c.syncedAt, count: c.count };
  } catch {
    rmSync(`${ROOT}public/jw/${pair}.json`, { force: true });
    delete index.files[pair];
  }
  writeFileSync(indexFile, JSON.stringify(index, null, 1));
}

async function main() {
  const args = process.argv.slice(2);
  const restore = args.includes('--keep-previous');
  const named = args.filter((a) => !a.startsWith('--'));
  const halls = named.length ? named : HALLS;
  let failed = false;
  const badPairs = new Set();
  for (const hall of halls) {
    let r;
    try {
      const out = execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--import', './tests/ts-resolve.mjs', 'scripts/audit-accuracy.mjs', '--hall', hall], {
        cwd: ROOT,
        maxBuffer: 64 << 20,
        timeout: 15 * 60_000,
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      r = JSON.parse(out.toString().trim().split('\n').pop());
    } catch (e) {
      console.log(`::error::${hall}: the app couldn't be run (${e.message.split('\n')[0]})`);
      failed = true;
      continue;
    }
    // Each distinct claim once. Every one must be in its realm's catalog just read: the app showing anything else
    // is a fault in the app itself, so there's no allowance for it.
    const unique = new Map(r.claims.map((c) => [`${c.key}|${c.svc}`, c]));
    const outside = [...unique.values()].filter((c) => !(c.key in (catalog(c.country, c.svc)?.titles ?? {})));
    // Title pages (a random sample of each catalog, and the disputed titles) are all checked: they catch a bad
    // catalog. Of the rest, at most PER_SERVICE per service.
    const pages = [...unique.values()].filter((c) => c.source.startsWith('title page'));
    const bySvc = Map.groupBy([...unique.values()].filter((c) => !pages.includes(c)), (c) => c.svc);
    const toCheck = [...pages, ...[...bySvc.values()].flatMap((list) => pick(list, PER_SERVICE))];
    const answers = await pool(toCheck, 6, liveOn);
    const checked = answers.filter((a) => a !== null).length;
    const wrong = toCheck.filter((_, i) => answers[i] === false);
    const leftOut = pick(r.leftOut, 15);
    const leftAnswers = await pool(leftOut, 6, (c) => liveOn(c, { strict: true }));
    const missing = leftOut.filter((_, i) => leftAnswers[i] === true);

    console.log(`${hall} (${r.region}; ${r.mine.join(', ')}): ${unique.size} claims, ${outside.length} not in their realm's catalog; ${toCheck.length} checked live, ${checked} found by name, ${wrong.length} wrong; ${missing.length} of ${leftOut.length} titles left out are really there`);
    for (const o of outside) console.log(`  shown on ${o.svc}, not in its catalog: ${o.key} ${o.names[0]} (${o.source})`);
    for (const w of wrong) console.log(`  shown on ${w.svc}, but not there: ${w.key} ${w.names[0]} (${w.source})`);
    for (const m of missing) console.log(`  left out of ${m.svc}, but there: ${m.key} ${m.names[0]}`);
    for (const e of r.errors) console.log(`  error: ${e}`);
    const problems = [];
    if (outside.length) problems.push(`${outside.length} titles shown that aren't in their realm's catalog`);
    if (checked && wrong.length / checked > MAX_WRONG_SHARE) problems.push(`${wrong.length} of ${checked} claims wrong`);
    if (checked < toCheck.length * MIN_CHECKED_SHARE) problems.push(`only ${checked} of ${toCheck.length} claims could be checked`);
    if (missing.length > 2) problems.push(`${missing.length} real titles missing from the catalogs`);
    if (r.errors.length) problems.push(`${r.errors.length} errors while running the app`);
    if (problems.length) {
      failed = true;
      console.log(`::error::${hall}: ${problems.join('; ')}`);
    }
    // Realms whose catalog itself looks wrong.
    const pairOf = (c) => `${c.country}-${c.svc}`;
    for (const pair of new Set(toCheck.map(pairOf))) {
      const checkedHere = toCheck.filter((c, i) => pairOf(c) === pair && answers[i] !== null).length;
      const wrongHere = wrong.filter((c) => pairOf(c) === pair).length;
      const missingHere = missing.filter((c) => pairOf(c) === pair).length;
      if (wrongHere >= 3 || (checkedHere && wrongHere / checkedHere > 0.1) || missingHere > 2) badPairs.add(pair);
    }
  }
  for (const pair of badPairs) {
    console.log(`::error::${pair}: tonight's catalog looks wrong${restore ? '; the previous one is kept' : ''}`);
    if (restore) keepPrevious(pair);
  }
  if (failed || badPairs.size) process.exitCode = 1;
}

if (process.argv[2] === '--hall') console.log(JSON.stringify(await runHall(process.argv[3])));
else if (import.meta.url === `file://${process.argv[1]}`) await main();
