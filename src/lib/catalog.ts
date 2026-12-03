import type { ServiceId } from './services';
import { CHECK_MAX_AGE_DAYS, EMPTY_VERIFIED, type Verified } from './verify';

// The second source's changes feed (public/catalog.json, built nightly by scripts/sync-catalog.mjs), where it is
// set up. Only its removals are used: a title it saw leave after the realm's catalog was read is hidden.
// Ignored once it is older than a week (the sync has stopped).

export interface CatalogService {
  link: string | null;
  play: string | null;
  added: number | null;
  expires: number | null;
}

export interface CatalogTitle {
  title: string;
  year: string;
  poster: string | null;
  /** From TMDB, filled in by the nightly sync. */
  rating?: number;
  votes?: number;
  popularity?: number;
  genres?: number[];
  services: Partial<Record<ServiceId, CatalogService>>;
}

export interface Catalog {
  syncedAt: number;
  titles: Record<string, CatalogTitle>;
  removed: Record<string, Partial<Record<ServiceId, number>>>;
}

const EMPTY: Catalog = { syncedAt: 0, titles: {}, removed: {} };
let promise: Promise<Catalog> | undefined;

export function loadCatalog(): Promise<Catalog> {
  promise ??= fetch('/catalog.json')
    .then((r) => (r.ok ? (r.json() as Promise<Catalog>) : EMPTY))
    .then((c) => (c.syncedAt * 1000 > Date.now() - CHECK_MAX_AGE_DAYS * 86400000 ? c : EMPTY))
    .catch(() => EMPTY);
  return promise;
}

let verifiedPromise: Promise<Verified> | undefined;

/** The second source's full check of each service's German catalog (public/verified.json, built nightly). */
export function loadVerified(): Promise<Verified> {
  verifiedPromise ??= fetch('/verified.json')
    .then((r) => (r.ok ? (r.json() as Promise<Verified>) : EMPTY_VERIFIED))
    .catch(() => EMPTY_VERIFIED);
  return verifiedPromise;
}
