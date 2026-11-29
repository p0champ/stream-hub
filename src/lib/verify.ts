import type { ServiceId } from './services';

// What Yggdrasil is allowed to claim about a title on a service. Fully automatic: nobody has to report anything.
//
// Two sources:
// 1. TMDB/JustWatch: the big live catalog, used to find titles and their details. Its word alone is not trusted
//    while the second check runs: it listed films on services that don't have them (Breathless and The Graduate
//    on HBO Max, Nov 2026).
// 2. The second check (Streaming Availability, nightly, see scripts/sync-catalog.mjs): its changes feed
//    (catalog.json) and its walk through each service's whole German catalog (verified.json). It reads the
//    services' own German catalogs and gives the exact link to each title in each service.
//
// The rules, per title and service:
// - Found by the second check, with an exact German link → shown. Play goes straight to the title.
// - Seen removed by the second check → hidden.
// - While the second check is running (its data is recent), nothing else is shown: a title the check hasn't
//   found on a service is not offered there, whatever JustWatch says.
// - Only if there is no recent second-check data at all (it was never set up, or it stopped) does the app fall
//   back to JustWatch, minus the listings known to be wrong.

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
  /** TMDB/JustWatch lists it as streaming on the service. */
  justwatch: boolean;
  /** Found in the second check's catalog walk. */
  verified?: VerifiedEntry;
  /** In the second check's changes feed as on the service, with its exact link if it gave one. */
  feed?: { link: string | null };
  /** The second check saw it removed (seconds). */
  removedAt?: number | null;
  /** The second check is running (recent data). */
  active: boolean;
  /** One of the listings known to be wrong. */
  knownWrong?: boolean;
}

/** unconfirmed: the nightly check hasn't found it (yet); not-found: the live check didn't find it either. */
export type Why = 'removed' | 'unconfirmed' | 'known-wrong' | 'not-found';

export type Verdict = { show: true; confirmed: boolean } | { show: false; why: Why | null };

export function decide(e: Evidence): Verdict {
  // A listing found wrong in practice is only shown again when the running (recent) second check confirms it;
  // older second-check data doesn't outweigh it.
  const found = !!(e.verified?.l || e.feed?.link);
  if (found && (e.active || !e.knownWrong)) return { show: true, confirmed: true };
  if (e.removedAt) return { show: false, why: 'removed' };
  if (e.knownWrong) return { show: false, why: 'known-wrong' };
  // Without recent second-check data, a changes-feed entry still counts, as JustWatch's listing does.
  if (!e.active && e.feed) return { show: true, confirmed: false };
  if (e.active) return { show: false, why: e.justwatch ? 'unconfirmed' : null };
  return e.justwatch ? { show: true, confirmed: false } : { show: false, why: null };
}
