import type { ServiceId } from './services';
import { EMPTY_VERIFIED, type Verified } from './verify';

// The nightly-synced second source (public/catalog.json, built by scripts/sync-catalog.mjs).
// Fills in titles TMDB/JustWatch adds late, drops ones it still lists after removal,
// and carries exact play links and leaving dates.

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
