import { currentRealms, settingsStore } from './store';
import { loadCatalog, loadVerified, type Catalog, type CatalogService } from './catalog';
import { SERVICES, serviceById, serviceCountry, serviceForProvider, type Service, type ServiceId } from './services';
import { decide, isActive, isChecked, KNOWN_WRONG, listingKey, type Verdict, type Verified, type Why } from './verify';
import { inRealm, isFresh, loadRealm, realmLink, sameTitle, type NewsMeta, type RealmCatalog } from './jw';

/** The country the second check (nightly walk, live check, known-wrong listings) covers. */
export const CHECKED_COUNTRY = 'DE';
/** The current Hall's country. */
export const homeCountry = () => currentRealms().region;
/** The country whose catalog a realm is read from for the current Hall (Canal+ from Germany: France). */
export const countryOf = (svc: ServiceId) => serviceCountry(serviceById(svc), homeCountry());
/**
 * The services whose catalogs decide a title's page: the Hall's realms, and the other services sold in the Hall's
 * country (for "Elsewhere in Germany"). A service sold only abroad that isn't one of the Hall's realms isn't shown.
 */
const decidedServices = (): ServiceId[] =>
  SERVICES.filter((s) => currentRealms().services.includes(s.id) || countryOf(s.id) === homeCountry()).map((s) => s.id);
export const img = (path: string | null, size: 'w92' | 'w185' | 'w342' | 'w780' | 'w1280') =>
  path ? (path.startsWith('http') ? path : `https://image.tmdb.org/t/p/${size}${path}`) : null;

export type MediaType = 'movie' | 'tv';

export interface Title {
  id: number;
  type: MediaType;
  title: string;
  year: string;
  poster: string | null;
  backdrop: string | null;
  overview: string;
  rating: number;
  genreIds: number[];
}

interface RawTitle {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  vote_average?: number;
  genre_ids?: number[];
}

interface Page<T> {
  page: number;
  results: T[];
  total_pages: number;
}

const cache = new Map<string, Promise<unknown>>();

function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const sp = new URLSearchParams({ path, language: settingsStore.get().language });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') sp.set(k, String(v));
  const url = `/api/tmdb?${sp}`;
  let p = cache.get(url) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`Movie data request failed (${r.status})`);
      return (await r.json()) as T;
    });
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}

function toTitle(r: RawTitle, type: MediaType): Title {
  return {
    id: r.id,
    type,
    title: r.title ?? r.name ?? 'Untitled',
    year: (r.release_date ?? r.first_air_date ?? '').slice(0, 4),
    poster: r.poster_path ?? null,
    backdrop: r.backdrop_path ?? null,
    overview: r.overview ?? '',
    rating: r.vote_average ?? 0,
    genreIds: r.genre_ids ?? [],
  };
}

export type Sort = 'popular' | 'top' | 'new';

export interface DiscoverOptions {
  type: MediaType;
  providers: number[];
  sort?: Sort;
  genre?: number;
  page?: number;
  /** Only titles released on or before this date (YYYY-MM-DD). */
  releasedBefore?: string;
  /** Minimum number of TMDB votes (keeps to well-known titles). */
  minVotes?: number;
}

/**
 * Titles on the given providers. Realms read from different countries' catalogs (a Hall in Germany with Canal+ from
 * France) are asked country by country and merged.
 */
export async function discover(o: DiscoverOptions): Promise<{ items: Title[]; totalPages: number }> {
  if (o.providers.length === 0) return { items: [], totalPages: 0 };
  const home = homeCountry();
  const byCountry = new Map<string, number[]>();
  for (const p of o.providers) {
    const s = serviceForProvider(p);
    const c = s ? serviceCountry(s, home) : home;
    byCountry.set(c, [...(byCountry.get(c) ?? []), p]);
  }
  const parts = await Promise.all([...byCountry].map(([country, providers]) => discoverIn(country, { ...o, providers })));
  if (parts.length === 1) return parts[0];
  const seen = new Set<string>();
  const items: Title[] = [];
  for (let i = 0; i < Math.max(...parts.map((p) => p.items.length)); i++)
    for (const p of parts) {
      const t = p.items[i];
      if (t && !seen.has(`${t.type}:${t.id}`) && seen.add(`${t.type}:${t.id}`)) items.push(t);
    }
  return { items, totalPages: Math.max(...parts.map((p) => p.totalPages)) };
}

async function discoverIn(country: string, o: DiscoverOptions): Promise<{ items: Title[]; totalPages: number }> {
  const sort = o.sort ?? 'popular';
  const dateField = o.type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const data = await get<Page<RawTitle>>(`/discover/${o.type}`, {
    watch_region: country,
    with_watch_providers: o.providers.join('|'),
    with_watch_monetization_types: 'flatrate|ads|free',
    sort_by: { popular: 'popularity.desc', top: 'vote_average.desc', new: `${dateField}.desc` }[sort],
    'vote_count.gte': o.minVotes ?? (sort === 'top' ? (o.type === 'movie' ? 1000 : 300) : sort === 'new' ? 15 : undefined),
    [`${dateField}.lte`]: o.releasedBefore ?? (sort === 'new' ? new Date().toISOString().slice(0, 10) : undefined),
    with_genres: o.genre,
    // Leave out news and talk shows, which crowd the series lists.
    without_genres: o.type === 'tv' ? '10763,10767' : undefined,
    page: o.page ?? 1,
  });
  const asked = SERVICES.filter((s) => s.providerIds.some((p) => o.providers.includes(p))).map((s) => s.id);
  const titles = data.results.map((r) => toTitle(r, o.type));
  const keep = await Promise.all(titles.map((t) => onAskedServices(t, asked)));
  return { items: titles.filter((_, i) => keep[i]), totalPages: Math.min(data.total_pages, 500) };
}

/** Reads on through a few pages until there are at least `min` titles, since the checks can thin a page out. */
export async function discoverAtLeast(o: DiscoverOptions, min = 12, maxPages = 3): Promise<Title[]> {
  const out: Title[] = [];
  const seen = new Set<number>();
  for (let page = o.page ?? 1, read = 0; read < maxPages; page++, read++) {
    let r: { items: Title[]; totalPages: number };
    try {
      r = await discover({ ...o, page });
    } catch (e) {
      if (!out.length) throw e; // nothing at all: let the row show its error
      break; // keep the pages that did load
    }
    for (const t of r.items) if (!seen.has(t.id) && seen.add(t.id)) out.push(t);
    if (out.length >= min || page >= r.totalPages) break;
  }
  return out;
}

/**
 * TMDB picked this title for some of the asked-for services, without saying which, from its own copy of where
 * titles stream, which runs behind. Kept only if it is in one of those realms' current catalogs.
 */
async function onAskedServices(t: Title, asked: ServiceId[]): Promise<boolean> {
  const checks = await loadChecks(asked);
  return asked.some((svc) => verdict(checks, `${t.type}:${t.id}`, svc, t.year).show);
}

/** Runs at most 6 of these lookups at once, so a screen full of rows doesn't flood the network. */
let running = 0;
const waiting: (() => void)[] = [];
export async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 6) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/**
 * Searches movies and series. Asks for two pages in both English and German so titles known by
 * their German name (or ranked lower) are not missed, then merges the results.
 */
export async function search(query: string): Promise<Title[]> {
  const lang = settingsStore.get().language;
  const other = lang === 'de-DE' ? 'en-US' : 'de-DE';
  const pages = await Promise.all(
    [
      [lang, 1],
      [lang, 2],
      [other, 1],
    ].map(([language, page]) =>
      get<Page<RawTitle>>('/search/multi', { query, include_adult: 'false', page, language }).catch(() => null),
    ),
  );
  const seen = new Set<string>();
  const out: Title[] = [];
  for (const r of pages.flatMap((p) => p?.results ?? [])) {
    if (r.media_type !== 'movie' && r.media_type !== 'tv') continue;
    const key = `${r.media_type}:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(toTitle(r, r.media_type));
  }
  return out;
}

export interface Provider {
  id: number;
  name: string;
  logo: string | null;
}

export interface Availability {
  streaming: Provider[];
  rentOrBuy: Provider[];
  /** TMDB's watch page for the title, which links straight to it on each service. */
  link: string | null;
  /** Exact links and leaving dates from the nightly-synced second source. */
  services: Partial<Record<ServiceId, CatalogService>>;
  /** Services the second source has confirmed (the rest of `streaming` among ours is JustWatch's word only). */
  confirmed: ServiceId[];
  /** Services of ours that Yggdrasil doesn't show, though JustWatch may list them, and why. */
  hidden: { service: ServiceId; why: Why }[];
  /** Services JustWatch lists that couldn't be checked live just now (so "not available" would be untrue). */
  unchecked: ServiceId[];
}

interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
}

interface RawRegionProviders {
  link?: string;
  flatrate?: RawProvider[];
  ads?: RawProvider[];
  free?: RawProvider[];
  rent?: RawProvider[];
  buy?: RawProvider[];
}

interface RawProviders {
  results?: Record<string, RawRegionProviders>;
}

function uniqueProviders(lists: (RawProvider[] | undefined)[]): Provider[] {
  const seen = new Map<number, Provider>();
  for (const p of lists.flat()) {
    if (p && !seen.has(p.provider_id))
      seen.set(p.provider_id, { id: p.provider_id, name: p.provider_name.trim(), logo: p.logo_path });
  }
  return [...seen.values()];
}

/**
 * TMDB's listing of a title for the current Hall: its own country's, plus, for the Hall's realms read from another
 * country's catalog (Canal+ from Germany), that country's listing of them. Only for the other services' names and
 * logos and for renting: whether it is on one of our services is decided by the catalogs (withChecks).
 */
function availabilityIn(results: Record<string, RawRegionProviders> | undefined): Availability {
  const home = homeCountry();
  const a = parseAvailability(results?.[home]);
  for (const s of currentRealms().services.map(serviceById)) {
    const c = serviceCountry(s, home);
    if (c === home) continue;
    for (const p of parseAvailability(results?.[c]).streaming)
      if (s.providerIds.includes(p.id) && !a.streaming.some((x) => x.id === p.id)) a.streaming.push(p);
  }
  return a;
}

function parseAvailability(raw: RawRegionProviders | undefined): Availability {
  return {
    streaming: uniqueProviders([raw?.flatrate, raw?.ads, raw?.free]),
    rentOrBuy: uniqueProviders([raw?.rent, raw?.buy]),
    link: raw?.link ?? null,
    services: {},
    confirmed: [],
    hidden: [],
    unchecked: [],
  };
}

interface Checks {
  catalog: Catalog;
  verified: Verified;
  active: boolean;
  /** The asked-for services' current catalogs (src/lib/jw.ts), each read from its own country; null if unavailable. */
  realms: Partial<Record<ServiceId, RealmCatalog | null>>;
}

async function loadChecks(services: ServiceId[]): Promise<Checks> {
  const want = [...new Set(services)];
  const [catalog, verified, realms] = await Promise.all([
    loadCatalog(),
    loadVerified(),
    Promise.all(want.map((s) => loadRealm(countryOf(s), s))),
  ]);
  return {
    catalog,
    verified,
    active: isActive(verified),
    realms: Object.fromEntries(want.map((s, i) => [s, isFresh(realms[i]) ? realms[i] : null])),
  };
}

/**
 * Whether Yggdrasil may say this title is on this service (the rules: src/lib/verify.ts). The realm's current
 * catalog decides; the second check can only take a title away. `year` is TMDB's, to catch the few titles
 * JustWatch files under another title's TMDB ID.
 */
function verdict(c: Checks, key: string, svc: ServiceId, year?: string): Verdict {
  const realm = c.realms[svc] ?? null;
  const inCatalog = realm ? inRealm(realm, key) && sameTitle(realm, key, year) : null;
  // Outside Germany there's no second check: the realm's catalog alone.
  if (countryOf(svc) !== CHECKED_COUNTRY) return decide({ inCatalog });
  const removedAt = c.catalog.removed[key]?.[svc];
  return decide({
    inCatalog,
    verified: c.active ? c.verified.titles[key]?.[svc] : undefined,
    checked: isChecked(c.verified, svc),
    // Only a removal seen after the catalog was read counts (the catalog is newer otherwise).
    removed: !!realm && !!removedAt && removedAt > realm.syncedAt,
    knownWrong: KNOWN_WRONG.has(listingKey(key, svc)),
  });
}

/**
 * Which of our services have the title, from their current catalogs, with the exact page in each. TMDB's listing
 * (`a`) only supplies the other services and renting.
 */
async function withChecks(a: Availability, type: MediaType, id: number, year?: string): Promise<Availability> {
  const c = await loadChecks(decidedServices());
  const key = `${type}:${id}`;
  const mine = currentRealms().services;
  // Services that aren't ours pass through as TMDB lists them.
  const streaming = a.streaming.filter((p) => !serviceForProvider(p.id));
  const services: Availability['services'] = {};
  const confirmed: ServiceId[] = [];
  const hidden: Availability['hidden'] = [];
  const unchecked: ServiceId[] = [];
  for (const s of SERVICES) {
    if (!(s.id in c.realms)) continue;
    const v = verdict(c, key, s.id, year);
    if (!v.show) {
      if (v.why) hidden.push({ service: s.id, why: v.why });
      if (v.why === 'unchecked' && mine.includes(s.id)) unchecked.push(s.id);
      continue;
    }
    const listed = a.streaming.filter((p) => s.providerIds.includes(p.id));
    streaming.push(...(listed.length ? listed : [{ id: s.providerIds[0], name: s.name, logo: null }]));
    confirmed.push(s.id);
    const realm = c.realms[s.id]!;
    services[s.id] = { link: realmLink(realm, key), play: null, added: realm.added[key] ?? null, expires: realm.expires[key] ?? null };
  }
  return { ...a, streaming, services, confirmed, hidden, unchecked };
}

type LiveServices = Partial<Record<ServiceId, { l: string; p: string | null }>>;

/** Live answers per title, kept for 12 hours (also across reloads) so every screen agrees with the title page. */
const LIVE_KEY = 'ygg.live';
const LIVE_TTL = 12 * 3600_000;
const liveAnswers: Record<string, { at: number; services: LiveServices }> = (() => {
  try {
    const all = JSON.parse(localStorage.getItem(LIVE_KEY) ?? '{}') as Record<string, { at: number; services: LiveServices }>;
    return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - v.at < LIVE_TTL));
  } catch {
    return {};
  }
})();
function rememberLive(key: string, services: LiveServices) {
  liveAnswers[key] = { at: Date.now(), services };
  const newest = Object.entries(liveAnswers).sort(([, a], [, b]) => b.at - a.at).slice(0, 300);
  try {
    localStorage.setItem(LIVE_KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    /* storage full or unavailable: keep in memory */
  }
}
const knownLive = (key: string): LiveServices | null => {
  const v = liveAnswers[key];
  return v && Date.now() - v.at < LIVE_TTL ? v.services : null;
};

/** Asks the second source about one title right now (api/verify.ts); null if it can't be asked just now. */
async function liveCheck(type: MediaType, id: number): Promise<LiveServices | null> {
  const key = `${type}:${id}`;
  const known = knownLive(key);
  if (known) return known;
  try {
    const r = await fetch(`/api/verify?type=${type}&id=${id}`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const services = ((await r.json()) as { services?: LiveServices }).services;
    if (!services) return null;
    rememberLive(key, services);
    return services;
  } catch {
    return null;
  }
}

/** Services of ours that a live check could settle: hidden for lack of confirmation, or shown on JustWatch's word. */
function livePending(a: Availability) {
  const mine = SERVICES.filter((s) => currentRealms().services.includes(s.id) && countryOf(s.id) === CHECKED_COUNTRY);
  return {
    hidden: a.hidden.filter((h) => (h.why === 'unconfirmed' || h.why === 'known-wrong') && mine.some((s) => s.id === h.service)),
    shown: mine.filter((s) => !a.confirmed.includes(s.id) && a.streaming.some((p) => s.providerIds.includes(p.id))),
  };
}

/** Whether opening this title would ask the second source live (the title page shows "Checking…" meanwhile). */
export const needsLiveCheck = (a: Availability) => {
  const p = livePending(a);
  return p.hidden.length + p.shown.length > 0;
};

/** Folds a live answer into what the nightly checks said. */
function applyLive(a: Availability, live: LiveServices | null): Availability {
  const pending = livePending(a);
  if (!pending.hidden.length && !pending.shown.length) return a;
  if (!live) return { ...a, unchecked: [...new Set([...a.unchecked, ...pending.hidden.filter((h) => h.why === 'unconfirmed').map((h) => h.service)])] };
  const services = { ...a.services };
  const confirmed = [...a.confirmed];
  const hidden: Availability['hidden'] = a.hidden.filter((h) => !pending.hidden.includes(h));
  let streaming = [...a.streaming];
  for (const s of [...pending.hidden.map((h) => serviceById(h.service)), ...pending.shown]) {
    const found = live[s.id];
    if (found) {
      if (!streaming.some((p) => s.providerIds.includes(p.id))) streaming.push({ id: s.providerIds[0], name: s.name, logo: null });
      confirmed.push(s.id);
      services[s.id] = { ...services[s.id], link: found.l, play: found.p, added: services[s.id]?.added ?? null, expires: services[s.id]?.expires ?? null };
    } else {
      streaming = streaming.filter((p) => !s.providerIds.includes(p.id));
      hidden.push({ service: s.id, why: 'not-found' });
    }
  }
  return { ...a, streaming, services, confirmed, hidden };
}

/**
 * Services JustWatch lists that the nightly check hasn't confirmed get checked live, so a title the nightly walk
 * hasn't reached yet still opens straight into the right service. Used by the title page, the Watchlist and the
 * top search results; other screens reuse answers already known.
 */
export async function withLiveCheck(a: Availability, type: MediaType, id: number): Promise<Availability> {
  if (!needsLiveCheck(a)) return a;
  return applyLive(a, await liveCheck(type, id));
}

/** TMDB's release year for a title ('' if it has none or can't be had), to check against the catalog's. */
async function tmdbYear(type: MediaType, id: number): Promise<string> {
  try {
    return toTitle(await get<RawTitle>(`/${type}/${id}`), type).year;
  } catch {
    return '';
  }
}

/**
 * Where a title streams for the current Hall. Pass `year` (TMDB's) where it's at hand; otherwise it is looked up,
 * since the catalogs' titles are checked against it (JustWatch files a few titles under another title's ID).
 */
export async function availability(type: MediaType, id: number, opts: { live?: boolean; year?: string } = {}): Promise<Availability> {
  const [data, year] = await Promise.all([get<RawProviders>(`/${type}/${id}/watch/providers`), opts.year || tmdbYear(type, id)]);
  const a = await withChecks(availabilityIn(data.results), type, id, year);
  if (opts.live) return withLiveCheck(a, type, id);
  const known = knownLive(`${type}:${id}`);
  return known ? applyLive(a, known) : a;
}

/** Which of the user's services stream this title. */
export function myServicesFor(a: Availability, mine: ServiceId[]): Service[] {
  return SERVICES.filter((s) => mine.includes(s.id) && a.streaming.some((p) => s.providerIds.includes(p.id)));
}

/**
 * Streaming providers that are not one of the user's services. Our other services come from their catalogs; the
 * rest are TMDB's word, so where JustWatch's live answer for the title is at hand (`live`), only those it confirms.
 */
export function otherStreaming(a: Availability, mine: ServiceId[], live?: number[]): Provider[] {
  const mineIds = SERVICES.filter((s) => mine.includes(s.id)).flatMap((s) => s.providerIds);
  return a.streaming.filter((p) => !mineIds.includes(p.id) && (!live || serviceForProvider(p.id) || live.includes(p.id)));
}

export interface Season {
  number: number;
  name: string;
  episodes: number;
  year: string;
}

export interface Detail extends Title {
  tagline: string;
  genres: string[];
  runtime: number | null;
  seasons: Season[];
  ageRating: string | null;
  originalTitle: string | null;
  directors: string[];
  directorLabel: string;
  writers: string[];
  trailerKey: string | null;
  cast: { name: string; character: string; photo: string | null }[];
  recommendations: Title[];
  availability: Availability;
}

interface RawCrew {
  name: string;
  job: string;
}

interface RawDetail extends RawTitle {
  tagline?: string;
  original_title?: string;
  original_name?: string;
  genres?: { id: number; name: string }[];
  runtime?: number | null;
  episode_run_time?: number[];
  seasons?: { season_number: number; name: string; episode_count: number; air_date: string | null }[];
  created_by?: { name: string }[];
  videos?: { results: { key: string; site: string; type: string; official?: boolean }[] };
  credits?: { cast: { name: string; character?: string; profile_path: string | null }[]; crew: RawCrew[] };
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
  content_ratings?: { results: { iso_3166_1: string; rating: string }[] };
  recommendations?: Page<RawTitle>;
  similar?: Page<RawTitle>;
  'watch/providers'?: RawProviders;
}

const unique = (xs: string[]) => [...new Set(xs)];

function ageRating(d: RawDetail): string | null {
  const country = homeCountry();
  const movie = d.release_dates?.results.find((r) => r.iso_3166_1 === country);
  const fromMovie = movie?.release_dates.map((r) => r.certification).find(Boolean);
  const fromTv = d.content_ratings?.results.find((r) => r.iso_3166_1 === country)?.rating;
  const rating = fromMovie || fromTv;
  if (!rating) return null;
  return country === 'DE' ? `FSK ${rating}` : `Rated ${rating}`;
}

export async function details(type: MediaType, id: number): Promise<Detail> {
  const lang = settingsStore.get().language.slice(0, 2);
  const extras = type === 'movie' ? 'release_dates' : 'content_ratings';
  const d = await get<RawDetail>(`/${type}/${id}`, {
    append_to_response: `watch/providers,videos,credits,recommendations,similar,${extras}`,
    include_video_language: `${lang},en,null`,
  });
  const videos = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube');
  const trailer =
    videos.find((v) => v.type === 'Trailer' && v.official) ?? videos.find((v) => v.type === 'Trailer') ?? videos[0];
  const crew = d.credits?.crew ?? [];
  const base = toTitle(d, type);
  const original = d.original_title ?? d.original_name ?? null;
  const recs = d.recommendations?.results.length ? d.recommendations.results : (d.similar?.results ?? []);
  return {
    ...base,
    tagline: d.tagline ?? '',
    genres: (d.genres ?? []).map((g) => g.name),
    runtime: d.runtime ?? d.episode_run_time?.[0] ?? null,
    seasons: (d.seasons ?? [])
      .filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({ number: s.season_number, name: s.name, episodes: s.episode_count, year: (s.air_date ?? '').slice(0, 4) })),
    ageRating: ageRating(d),
    originalTitle: original && original !== base.title ? original : null,
    directors:
      type === 'tv'
        ? (d.created_by ?? []).map((c) => c.name)
        : unique(crew.filter((c) => c.job === 'Director').map((c) => c.name)),
    directorLabel: type === 'tv' ? 'Created by' : 'Directed by',
    writers: unique(
      crew.filter((c) => ['Screenplay', 'Writer', 'Novel', 'Story', 'Characters'].includes(c.job)).map((c) => c.name),
    ).slice(0, 4),
    trailerKey: trailer?.key ?? null,
    cast: (d.credits?.cast ?? []).slice(0, 15).map((c) => ({
      name: c.name,
      character: c.character ?? '',
      photo: c.profile_path,
    })),
    recommendations: recs.map((r) => toTitle(r, type)),
    // The live check (if any) is applied by the title page afterwards, so the page doesn't wait for it.
    availability: await (async () => {
      const a = await withChecks(availabilityIn(d['watch/providers']?.results), type, id, base.year);
      const known = knownLive(`${type}:${id}`);
      return known ? applyLive(a, known) : a;
    })(),
  };
}

export interface Episode {
  number: number;
  name: string;
  overview: string;
  still: string | null;
  runtime: number | null;
  airDate: string;
}

export async function season(id: number, number: number): Promise<Episode[]> {
  const data = await get<{
    episodes: { episode_number: number; name: string; overview: string; still_path: string | null; runtime: number | null; air_date: string | null }[];
  }>(`/tv/${id}/season/${number}`);
  return data.episodes.map((e) => ({
    number: e.episode_number,
    name: e.name,
    overview: e.overview,
    still: e.still_path,
    runtime: e.runtime,
    airDate: e.air_date ?? '',
  }));
}

/** Keeps only titles streaming on the user's services, tagged with which ones. */
export async function onMyServices(titles: Title[], mine: ServiceId[]): Promise<(Title & { services: Service[] })[]> {
  const checked = await Promise.all(
    titles.map(async (t) => {
      const a = await availability(t.type, t.id, { year: t.year }).catch(() => null);
      return { ...t, services: a ? myServicesFor(a, mine) : [] };
    }),
  );
  return checked.filter((t) => t.services.length > 0);
}

export async function genres(type: MediaType): Promise<{ id: number; name: string }[]> {
  const data = await get<{ genres: { id: number; name: string }[] }>(`/genre/${type}/list`);
  return data.genres;
}

/** Alternate items from two lists: a, b, a, b… */
export function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out;
}

/**
 * Exact links into each service for a title (Wikidata, JustWatch), and `streaming`: which services stream it in the
 * Hall's country right now, per JustWatch (absent if it couldn't be found). Shown services use the catalogs' links.
 */
export type TitleLinks = Partial<Record<ServiceId, string>> & { streaming?: number[] };
export async function exactLinks(type: MediaType, id: number, title?: string, originalTitle?: string | null): Promise<TitleLinks> {
  try {
    // Realms read from a country other than Germany get their links from that country's catalog.
    const abroad = currentRealms()
      .services.filter((s) => countryOf(s) !== CHECKED_COUNTRY)
      .map((s) => `${s}:${countryOf(s)}`);
    const q =
      (title ? `&title=${encodeURIComponent(title)}` : '') +
      (originalTitle && originalTitle !== title ? `&original=${encodeURIComponent(originalTitle)}` : '') +
      (abroad.length ? `&where=${abroad.join(',')}` : '') +
      `&home=${homeCountry()}`;
    const r = await fetch(`/api/links?type=${type}&id=${id}${q}`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? ((await r.json()) as TitleLinks) : {};
  } catch {
    return {};
  }
}

export interface CatalogRowItem extends Title {
  services: Service[];
  note: string;
  ts: number;
  /** How well known and liked it is, for ordering. */
  meta: Pick<NewsMeta, 'votes' | 'rating' | 'popularity' | 'genres'>;
}

const shortDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Titles newly added to the user's services, newest first. */
export async function newOnMyServices(mine: ServiceId[], type?: MediaType): Promise<CatalogRowItem[]> {
  const rows = await catalogRow(mine, type, 'added', (a, b) => b - a, (ts) => `Added ${shortDate(ts)}`, 200);
  // Recognisable, well-liked titles first: skip obscure low-rated ones, then order by popularity.
  const fortnight = Date.now() / 1000 - 14 * 86400;
  const recent = rows.filter((r) => r.ts >= fortnight);
  const wellKnown = recent.filter((r) => r.meta.votes >= 200 && r.meta.rating >= 6.5);
  const decent = recent.filter((r) => !wellKnown.includes(r) && r.meta.votes >= 40 && r.meta.rating >= 6.5);
  // Children's animation sinks unless there's little else.
  const KIDS = [16, 10751, 10762];
  const score = (r: CatalogRowItem) => r.meta.popularity * (r.meta.genres.some((g) => KIDS.includes(g)) ? 0.25 : 1);
  const ordered = [...wellKnown.sort((a, b) => score(b) - score(a)), ...decent.sort((a, b) => score(b) - score(a))];
  return sameAsTmdb((ordered.length >= 8 ? ordered : rows).slice(0, 40));
}

/** Titles leaving the user's services soon, soonest first. */
export async function leavingMyServices(mine: ServiceId[], type?: MediaType): Promise<CatalogRowItem[]> {
  return sameAsTmdb(await catalogRow(mine, type, 'expires', (a, b) => a - b, (ts) => `Leaves ${shortDate(ts)}`));
}

/**
 * These rows are described by the catalogs (JustWatch), but each card opens TMDB's page for its ID. Each title is
 * looked up on TMDB, shown as TMDB has it (the same name and picture as its page), and left out where TMDB has no
 * such title or a different one (release years more than a year apart: JustWatch filed it under the wrong ID).
 */
async function sameAsTmdb(rows: CatalogRowItem[]): Promise<CatalogRowItem[]> {
  const checks = await loadChecks([...new Set(rows.flatMap((r) => r.services.map((s) => s.id)))]);
  const out = await Promise.all(
    rows.map((r) =>
      limited(async () => {
        const t = await get<RawTitle>(`/${r.type}/${r.id}`).then((raw) => toTitle(raw, r.type), () => null);
        if (!t) return null;
        const services = r.services.filter((s) => {
          const realm = checks.realms[s.id];
          return !!realm && sameTitle(realm, `${r.type}:${r.id}`, t.year);
        });
        return services.length ? { ...r, ...t, poster: t.poster ?? r.poster, services } : null;
      }),
    ),
  );
  return out.filter((r): r is CatalogRowItem => r !== null);
}

/**
 * New or leaving titles in the user's realms, from each realm's current catalog (src/lib/jw.ts). Every title still
 * has to pass the realm's rules. A realm whose catalog can't be read just now adds nothing.
 */
async function catalogRow(
  mine: ServiceId[],
  type: MediaType | undefined,
  field: 'added' | 'expires',
  order: (a: number, b: number) => number,
  note: (ts: number) => string,
  limit = 40,
): Promise<CatalogRowItem[]> {
  const checks = await loadChecks(mine);
  const now = Date.now() / 1000;
  type Found = { hits: { svc: ServiceId; ts: number }[]; title: string; year: string; poster: string | null; meta: CatalogRowItem['meta'] };
  const found = new Map<string, Found>();
  const add = (key: string, svc: ServiceId, ts: number | null | undefined, info: Omit<Found, 'hits'>) => {
    if (!ts || (field === 'expires' && ts <= now)) return;
    if (type && !key.startsWith(`${type}:`)) return;
    if (!verdict(checks, key, svc).show) return;
    const f = found.get(key) ?? { ...info, hits: [] };
    f.hits.push({ svc, ts });
    found.set(key, f);
  };
  for (const svc of mine) {
    const realm = checks.realms[svc];
    if (!realm) continue;
    for (const [key, ts] of Object.entries(realm[field])) {
      const m = realm.news[key];
      if (m) add(key, svc, ts, { title: m.title, year: m.year, poster: m.poster, meta: { votes: m.votes, rating: m.rating, popularity: m.popularity, genres: m.genres } });
    }
  }
  const rows: CatalogRowItem[] = [];
  for (const [key, f] of found) {
    const [kind, id] = key.split(':') as [MediaType, string];
    const ts = f.hits.map((h) => h.ts).sort(order)[0];
    rows.push({
      id: Number(id),
      type: kind,
      title: f.title,
      year: f.year,
      poster: f.poster,
      backdrop: null,
      overview: '',
      rating: 0,
      genreIds: [],
      services: [...new Set(f.hits.map((h) => h.svc))].map(serviceById),
      note: note(ts),
      ts,
      meta: f.meta,
    });
  }
  return rows.sort((a, b) => order(a.ts, b.ts)).slice(0, limit);
}

export async function recommendationsFor(type: MediaType, id: number): Promise<Title[]> {
  const data = await get<Page<RawTitle>>(`/${type}/${id}/recommendations`);
  return data.results.map((r) => toTitle(r, (r.media_type as MediaType) ?? type));
}

/** Provider id → TMDB logo path, for showing each service's own logo. */
export async function providerLogos(): Promise<Record<number, string>> {
  const countries = [...new Set([homeCountry(), ...currentRealms().services.map(countryOf)])];
  const lists = await Promise.all(countries.map((c) => get<{ results: RawProvider[] }>('/watch/providers/movie', { watch_region: c }).catch(() => ({ results: [] }))));
  return Object.fromEntries(lists.flatMap((l) => l.results).filter((p) => p.logo_path).map((p) => [p.provider_id, p.logo_path!]));
}

/** Old Classics: acclaimed, well-known films from before 1980 in the user's realms, reshuffled each day. */
export const CLASSICS = { releasedBefore: '1979-12-31', minVotes: 400 };
export async function oldClassics(providers: number[]): Promise<Title[]> {
  const pool = await discoverAtLeast({ type: 'movie', providers, sort: 'top', ...CLASSICS }, 30, 4).catch(() => [] as Title[]);
  let seed = Math.floor(Date.now() / 86400000);
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  return pool
    .map((t) => ({ t, k: rand() }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.t);
}
