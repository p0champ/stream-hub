import type { ServiceId } from './services';

// Each realm's whole current catalog, read every night from JustWatch's live data (public/jw, written by
// scripts/sync-justwatch.mjs). A title is shown on a service only if it is in that service's catalog here, and
// Bifrost opens the exact page given here. TMDB's copy of the same data runs behind: in Dec 2026 it still had
// Fight Club and the Hunger Games films on Disney+ in Germany, and Dune and The Godfather on Viaplay in Denmark.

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
  /** The newest titles (when they arrived, seconds) and the soonest leaving (when they go). */
  added: Record<string, number>;
  expires: Record<string, number>;
  news: Record<string, NewsMeta>;
}

export interface RealmIndex {
  syncedAt: number;
  files: Record<string, { syncedAt: number; count: number }>;
}

/** A catalog older than this is no longer trusted (the nightly walk has stopped); the app falls back to TMDB. */
export const REALM_MAX_AGE_DAYS = 4;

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

let indexPromise: Promise<RealmIndex | null> | undefined;
function loadIndex(): Promise<RealmIndex | null> {
  indexPromise ??= fetch('/jw/index.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<RealmIndex>) : null))
    .catch(() => {
      indexPromise = undefined; // try again next time
      return null;
    });
  return indexPromise;
}

const files = new Map<string, Promise<RealmCatalog | null>>();

/** The current catalog of a realm in a country, or null if there's none recent (then TMDB's word is used). */
export function loadRealm(country: string, service: ServiceId): Promise<RealmCatalog | null> {
  const pair = `${country}-${service}`;
  let p = files.get(pair);
  if (!p) {
    p = loadIndex().then(async (ix) => {
      const entry = ix?.files[pair];
      if (!entry || !isFresh(entry)) return null;
      try {
        const r = await fetch(`/jw/${pair}.json?v=${entry.syncedAt}`);
        const c = r.ok ? ((await r.json()) as RealmCatalog) : null;
        return c && c.country === country && c.service === service && isFresh(c) ? c : null;
      } catch {
        files.delete(pair); // a network hiccup: try again next time
        return null;
      }
    });
    files.set(pair, p);
  }
  return p;
}

/** The catalogs' index (Settings shows when each realm was last read). */
export const loadRealmIndex = loadIndex;
