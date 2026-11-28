import type { ServiceId } from './services';

// What Yggdrasil is allowed to claim about a title on a service.
//
// Three sources of evidence:
// 1. TMDB/JustWatch: the big live catalog. On its own it is not trusted once a second check exists:
//    it has listed films on services that don't have them (Breathless and The Graduate on HBO Max, Nov 2026).
// 2. The second source (Streaming Availability, nightly, see scripts/sync-catalog.mjs): its changes feed
//    (catalog.json) and its walk through each service's whole German catalog (verified.json), with exact links.
// 3. The household's own word: "Not on HBO Max" on a title page. That always wins.
//
// The rules, per title and service:
// - Reported missing by the household → hidden, until the second source sees it newly added after the report.
// - Found by the second source → shown, confirmed, with its exact German link.
// - Seen removed by the second source → hidden.
// - Second source has checked the service's whole catalog and didn't find it → hidden, even if JustWatch lists it.
// - Service not fully checked yet → shown if JustWatch lists it, marked "not yet confirmed".

export interface VerifiedEntry {
  /** Exact link to the title's page in the service. */
  l: string;
  /** Exact link that starts playback, where there is one. */
  p: string | null;
  /** Day (since 1970) the second source last saw it there. */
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

/** A full check older than this no longer counts: if the nightly sync stops, new titles shouldn't vanish. */
export const CHECK_MAX_AGE_DAYS = 7;

/** Whether the second source's full check of this service can be relied on right now. */
export function isChecked(v: Verified, svc: ServiceId, nowMs = Date.now()): boolean {
  const fresh = v.syncedAt * 1000 > nowMs - CHECK_MAX_AGE_DAYS * 86400000;
  return fresh && !!v.services[svc]?.complete;
}

export interface Report {
  /** `${titleKey}|${service}`, e.g. "movie:269|hbomax". */
  key: string;
  addedAt: number;
  title?: string;
}

export const reportKey = (titleKey: string, svc: ServiceId) => `${titleKey}|${svc}`;

/** Wrong listings the household has already found, so they're fixed everywhere from the start. */
export const KNOWN_WRONG: Report[] = [
  { key: 'movie:269|hbomax', addedAt: Date.UTC(2026, 10, 28), title: 'Breathless' },
  { key: 'movie:37247|hbomax', addedAt: Date.UTC(2026, 10, 28), title: 'The Graduate' },
];

/** The household's reports plus the known ones, minus any the household undid later. */
export function activeReports(reports: Report[], undone: Record<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of [...KNOWN_WRONG, ...reports]) {
    if ((undone[r.key] ?? 0) >= r.addedAt) continue;
    out.set(r.key, Math.max(out.get(r.key) ?? 0, r.addedAt));
  }
  return out;
}

export interface Evidence {
  /** TMDB/JustWatch lists it as streaming on the service. */
  justwatch: boolean;
  /** Found in the second source's full catalog walk. */
  verified?: VerifiedEntry;
  /** In the second source's changes feed as on the service; with the time it was added (seconds) if known. */
  feed?: { added: number | null };
  /** The second source saw it removed (seconds). */
  removedAt?: number | null;
  /** The second source has checked the service's whole catalog (and that check is recent). */
  checked: boolean;
  /** The household said it isn't there (milliseconds). */
  reportedAt?: number | null;
}

export type Why = 'reported' | 'removed' | 'not-in-catalog';

export type Verdict = { show: true; confirmed: boolean } | { show: false; why: Why | null };

export function decide(e: Evidence): Verdict {
  const addedMs = (e.feed?.added ?? 0) * 1000;
  if (e.reportedAt && addedMs <= e.reportedAt) return { show: false, why: 'reported' };
  if (e.verified || e.feed) return { show: true, confirmed: true };
  if (e.removedAt) return { show: false, why: 'removed' };
  if (e.checked) return { show: false, why: e.justwatch ? 'not-in-catalog' : null };
  return e.justwatch ? { show: true, confirmed: false } : { show: false, why: null };
}
