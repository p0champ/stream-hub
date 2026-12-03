import type { ServiceId } from './services';

// What Yggdrasil is allowed to claim about a title on a service. Fully automatic: nobody has to report anything.
//
// The sources:
// 1. Each realm's whole current catalog, read twice a day from JustWatch's live data (public/jw, src/lib/jw.ts;
//    /api/realm when that file is missing or old). It alone can put a title on a service, with its exact link.
//    TMDB is used to find and describe titles, never to say where they stream: its copy of JustWatch's data runs
//    days behind (Dec 2026: Fight Club on Disney+ and Dune on Viaplay, long after they had left).
// 2. The second check (Streaming Availability, nightly, scripts/sync-catalog.mjs), where it is set up: its changes
//    feed (catalog.json) and its walk through each service's German catalog (verified.json). It can only take a
//    title away, never add one.
//
// The rules, per title and service:
// - The realm's catalog couldn't be read → not shown, and the title page says it couldn't check.
// - Not in the realm's catalog (or past its leaving date) → not shown.
// - Seen removed by the second check since the catalog was read → not shown.
// - The second check has walked the service's whole catalog and didn't find it → not shown (unless a live check
//   then finds it).
// - A listing found wrong in practice → not shown unless the second check finds it there.
// - Otherwise → shown, and Play opens the exact page from the catalog.

export interface VerifiedEntry {
  /** Exact link to the title's page in the service. */
  l: string;
  /** Exact link that starts playback, where there is one. */
  p: string | null;
  /** Day (since 1970) the second check last saw it there. */
  d: number;
}

export interface VerifiedService {
  /** When the last complete walk through this service's German catalog began (seconds), or null if none yet. */
  complete: number | null;
  finished?: number | null;
  count?: number;
  pass?: { started: number; pages: number; seen: number } | null;
}

export interface Verified {
  syncedAt: number;
  services: Partial<Record<ServiceId, VerifiedService>>;
  titles: Record<string, Partial<Record<ServiceId, VerifiedEntry>>>;
}

export const EMPTY_VERIFIED: Verified = { syncedAt: 0, services: {}, titles: {} };

/** Second-check data older than this no longer counts (the nightly sync has stopped). */
export const CHECK_MAX_AGE_DAYS = 7;

/** Whether the second check is running: its data is recent enough to decide what the app shows. */
export function isActive(v: Verified, nowMs = Date.now()): boolean {
  return v.syncedAt > 0 && v.syncedAt * 1000 > nowMs - CHECK_MAX_AGE_DAYS * 86400000;
}

/** Whether the second check has walked this service's whole German catalog (and is still running). */
export function isChecked(v: Verified, svc: ServiceId, nowMs = Date.now()): boolean {
  return isActive(v, nowMs) && !!v.services[svc]?.complete;
}

/**
 * Listings found to be wrong in practice: never shown unless the second check finds them with an exact link.
 * Breathless and The Graduate on HBO Max (Nov 2026); Hitchcock/Truffaut on Prime Video (JustWatch lists it as
 * included with Prime; it isn't, Nov 2026).
 */
export const KNOWN_WRONG = new Set(['movie:269|hbomax', 'movie:37247|hbomax', 'movie:339751|prime']);
export const listingKey = (titleKey: string, svc: ServiceId) => `${titleKey}|${svc}`;

export interface Evidence {
  /** In the realm's current catalog (and not past its leaving date); null if the catalog couldn't be read. */
  inCatalog: boolean | null;
  /** Found by the second check's catalog walk (only while the second check is running). */
  verified?: VerifiedEntry;
  /** The second check is running and has walked this service's whole catalog. */
  checked?: boolean;
  /** The second check saw it removed since the realm's catalog was read. */
  removed?: boolean;
  /** One of the listings known to be wrong. */
  knownWrong?: boolean;
}

/**
 * unchecked: the realm's catalog couldn't be read just now; unconfirmed: the second check hasn't found it;
 * not-found: the live check didn't find it either.
 */
export type Why = 'removed' | 'unconfirmed' | 'known-wrong' | 'not-found' | 'unchecked';

export type Verdict = { show: true; confirmed: true } | { show: false; why: Why | null };

export function decide(e: Evidence): Verdict {
  if (e.inCatalog === null) return { show: false, why: 'unchecked' };
  if (!e.inCatalog) return { show: false, why: null };
  if (e.removed) return { show: false, why: 'removed' };
  const found = !!e.verified?.l;
  if (e.knownWrong && !found) return { show: false, why: 'known-wrong' };
  if (e.checked && !found) return { show: false, why: 'unconfirmed' };
  return { show: true, confirmed: true };
}
