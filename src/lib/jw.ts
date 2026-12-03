import type { ServiceId } from './services';

// Each realm's whole current catalog, read twice a day from JustWatch's live data (public/jw, written by
// scripts/sync-justwatch.mjs). A title is shown on a service only if it is in that service's catalog here, and
// Bifrost opens the exact page given here. If a realm's file is missing or old, the site reads the catalog live
// (/api/realm); if that fails too, nothing is shown on that service and the title page says it couldn't check.
// There is no fallback to TMDB: its copy of the same data runs behind (in Dec 2026 it still had Fight Club and the
// Hunger Games films on Disney+ in Germany, and Dune and The Godfather on Viaplay in Denmark).
export interface NewsMeta {
  title: string;
  year: string;
  poster: string | null;
  votes: number;
  rating: number;
  popularity: number;
  genres: number[];
}

export interface RealmCatalog {
  /** When this catalog was read (seconds). */
  syncedAt: number;
  country: string;
  service: ServiceId;
  count: number;
  /** The start every link shares; `titles` values hold the rest (a value starting with https:// is whole). */
  prefix: string;
  titles: Record<string, string>;
  /** Each title's release year in JustWatch, to tell a title from a different one under the same TMDB ID. */
  years?: Record<string, number>;
  /** The newest titles (when they arrived, seconds) and the soonest leaving (when they go). */
  added: Record<string, number>;
  expires: Record<string, number>;
  news: Record<string, NewsMeta>;
}

export interface RealmIndex {
  syncedAt: number;
  files: Record<string, { syncedAt: number; count: number }>;
}

/** A catalog older than this is no longer trusted (the nightly walk has stopped); the live backup is asked instead. */
export const REALM_MAX_AGE_DAYS = 2;

export const isFresh = (c: { syncedAt: number } | null | undefined, nowMs = Date.now()): boolean =>
  !!c && c.syncedAt * 1000 > nowMs - REALM_MAX_AGE_DAYS * 86400000;

/** Whether the title is in the realm's catalog right now (not past a leaving date seen since the walk). */
export function inRealm(c: RealmCatalog, key: string, nowMs = Date.now()): boolean {
  if (!(key in c.titles)) return false;
  const ends = c.expires[key];
  return !ends || ends * 1000 > nowMs;
}

/** The title's exact page in the realm, or null when it isn't there. */
export function realmLink(c: RealmCatalog, key: string, nowMs = Date.now()): string | null {
  if (!inRealm(c, key, nowMs)) return null;
  const v = c.titles[key];
  return v.startsWith('https://') ? v : c.prefix + v;
}

/**
 * Whether JustWatch's release year for the title fits the year TMDB gives it. JustWatch links a few titles to the
 * wrong TMDB ID (about 1 in 150: a remake or a different film of the same name); those are not shown.
 */
export function sameTitle(c: RealmCatalog, key: string, tmdbYear: string | undefined): boolean {
  const jw = c.years?.[key];
  const y = Number(tmdbYear);
  return !jw || !y || Math.abs(jw - y) <= 1;
}

/** How long a loaded catalog is used before the index is asked again (the app can stay open for days). */
const RECHECK_MS = 20 * 60_000;
/** After a failure, how long before trying again. */
const RETRY_MS = 30_000;

/** A fetch that gives up after `ms` (without AbortSignal.timeout, which older TVs and phones lack). */
async function fetchWithin(url: string, ms: number, init: RequestInit = {}): Promise<Response> {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl?.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* ---- Telling the screens when what they show may have changed (the TV can stay on one screen for days) ---- */

let version = 0;
const listeners = new Set<() => void>();
/** Goes up whenever the catalogs change: a new read, a realm that couldn't be read now can, or a leaving date passes. */
export const catalogVersion = () => version;
export function onCatalogChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function changed() {
  version++;
  for (const cb of [...listeners]) cb();
}

let index: { at: number; p: Promise<RealmIndex | null> } | undefined;
let seenRead: number | undefined;
function loadIndex(): Promise<RealmIndex | null> {
  if (!index || Date.now() - index.at > RECHECK_MS) {
    const at = Date.now();
    const p = fetchWithin('/jw/index.json', 20_000, { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<RealmIndex>) : null))
      .then((ix) => (ix && typeof ix.files === 'object' ? ix : null))
      .catch(() => null);
    p.then((ix) => {
      if (!ix) return;
      if (seenRead !== undefined && ix.syncedAt !== seenRead) setTimeout(changed); // after the realms have re-read
      seenRead = ix.syncedAt;
    });
    index = { at, p };
    // A failure is tried again soon, not kept for the whole period.
    p.then((ix) => {
      if (!ix && index?.p === p) index = { at: at - RECHECK_MS + RETRY_MS, p };
    });
  }
  return index.p;
}

/** The catalogs as last read, to notice leaving dates passing while a screen stays open. */
const current = new Map<string, RealmCatalog | null>();
let lastLook = Date.now();
function look() {
  const now = Date.now();
  const left = [...current.values()].some((c) => c && Object.values(c.expires).some((t) => t * 1000 > lastLook && t * 1000 <= now));
  lastLook = now;
  if (left) changed();
  void loadIndex(); // a new read is announced when it arrives
}

if (typeof document !== 'undefined') {
  // Coming back to the app (or the TV waking up): ask for the latest catalogs; screens update if they changed.
  const back = () => {
    if (index && Date.now() - index.at > 5 * 60_000) index = undefined;
    look();
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && back());
  window.addEventListener('ygg:tv-resume', back);
  // And every ten minutes while it's open.
  setInterval(() => document.visibilityState !== 'hidden' && look(), 10 * 60_000);
}

async function getJson<T>(url: string, timeoutMs: number): Promise<T | null> {
  try {
    const r = await fetchWithin(url, timeoutMs);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

const valid = (c: RealmCatalog | null, country: string, service: ServiceId): c is RealmCatalog =>
  !!c && c.country === country && c.service === service && typeof c.titles === 'object' && isFresh(c);

/** A realm's catalog as last loaded, and which read of the index it was checked against. */
const loaded = new Map<string, { index: Promise<RealmIndex | null>; p: Promise<RealmCatalog | null> }>();
/** Failed reads in a row, per realm. */
const failures = new Map<string, number>();

async function readRealm(country: string, service: ServiceId, before: RealmCatalog | null): Promise<RealmCatalog | null> {
  const pair = `${country}-${service}`;
  const entry = (await loadIndex())?.files[pair];
  if (entry && isFresh(entry)) {
    if (before && before.syncedAt === entry.syncedAt && isFresh(before)) return before;
    const c = await getJson<RealmCatalog>(`/jw/${pair}.json?v=${entry.syncedAt}`, 30_000);
    if (valid(c, country, service)) return c;
  }
  if (before && isFresh(before)) return before;
  // No recent file: read the catalog live (the site caches it for 12 hours).
  const live = await getJson<RealmCatalog>(`/api/realm?country=${country}&service=${service}`, 65_000);
  return valid(live, country, service) ? live : null;
}

/**
 * The current catalog of a realm in a country, or null if it can't be had just now (then nothing is shown on that
 * service). Asked again every 20 minutes and whenever the app comes back to the screen; a failure is retried after
 * 30 seconds.
 */
export function loadRealm(country: string, service: ServiceId): Promise<RealmCatalog | null> {
  const pair = `${country}-${service}`;
  const ix = loadIndex();
  const e = loaded.get(pair);
  if (e && e.index === ix) return e.p;
  // A catalog already loaded is kept if the index still has the same read of it (no download).
  const p = (async () => readRealm(country, service, e ? await e.p : null))();
  const next = { index: ix, p };
  loaded.set(pair, next);
  p.then((c) => {
    // A realm that couldn't be read before and now can: the screens showing "couldn't check" update.
    if (c && current.has(pair) && !current.get(pair)) setTimeout(changed);
    current.set(pair, c);
    failures.set(pair, c ? 0 : (failures.get(pair) ?? 0) + 1);
    if (!c && loaded.get(pair) === next) {
      // Tried again by itself (so the screens update without a click): after 30 s, then a minute, … up to 10 min.
      const wait = Math.min(RETRY_MS * 2 ** ((failures.get(pair) ?? 1) - 1), 10 * 60_000);
      const timer = setTimeout(() => {
        if (loaded.get(pair) !== next) return;
        loaded.delete(pair);
        void loadRealm(country, service);
      }, wait) as unknown as { unref?: () => void };
      timer.unref?.(); // (in Node, for the tests: doesn't keep the process running)
    }
  });
  return p;
}

/** The catalogs' index (Settings shows when each realm was last read). */
export const loadRealmIndex = loadIndex;
