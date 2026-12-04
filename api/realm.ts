// One realm's whole current catalog in one country, read from JustWatch's live data (no key needed).
// GET /api/realm?country=DE&service=netflix  →  the same file the nightly walk writes to public/jw/DE-netflix.json.
//
// The nightly walk (scripts/sync-justwatch.mjs) uses this code too. The app asks here only when it has no recent
// nightly file for a realm (a Hall just moved country, or the nightly walk stopped), so it never has to fall back
// to TMDB, whose copy of this data runs behind (in Dec 2026 it still had Fight Club and the Hunger Games films on
// Disney+ in Germany, and Dune and The Godfather on Viaplay in Denmark). Answers are cached for 6 hours.
// Self-contained: Vercel functions here can't import from src/.

export type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv' | 'canal' | 'viaplay';

/** JustWatch package IDs that count as each service's subscription (the same as TMDB's provider IDs). */
export const PACKAGES: Record<ServiceId, number[]> = {
  netflix: [8, 1796, 175],
  prime: [9, 119, 2100],
  disney: [337],
  hbomax: [1899],
  appletv: [350],
  canal: [381],
  viaplay: [76],
};

const GRAPHQL = 'https://apis.justwatch.com/graphql';
const DAY = 86400;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The exact page of a title in a service, from JustWatch's offer link, in the form the apps open best; null if the
 * link isn't one exact title in that service (then the title isn't shown: Play could only open a search).
 */
export function exactLink(service: string, raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname;
  switch (service) {
    case 'netflix': {
      const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(\d{3,12})\/?$/i.exec(u.pathname);
      return /(^|\.)netflix\.com$/.test(host) && m ? `https://www.netflix.com/title/${m[1]}` : null;
    }
    case 'prime': {
      // watch.amazon.de/detail?gti=…, app.primevideo.com/detail?gti=…, www.primevideo.com/detail/<id>, amazon.de/dp/<id>:
      // one form, which the phone (app link) and the TV app (src/lib/bifrost.ts, tv/app) both open.
      if (!/(^|\.)(amazon\.[a-z.]+|primevideo\.com)$/.test(host)) return null;
      const id =
        u.searchParams.get('gti') ??
        /\/detail\/(amzn1\.dv\.gti\.[\w-]+|[A-Z0-9]{10,40})(?:[/?]|$)/.exec(u.pathname)?.[1] ??
        /\/(?:dp|gp\/video\/detail)\/([A-Z0-9]{10})(?:[/?]|$)/.exec(u.pathname)?.[1] ??
        null;
      return id && /^(amzn1\.dv\.gti\.[\w-]{8,}|[A-Z0-9]{10,40})$/.test(id) ? `https://www.primevideo.com/detail/${id}` : null;
    }
    case 'disney': {
      const m = /\/(?:[a-z]{2}-[a-z]{2}\/)?browse\/(entity-[0-9a-f-]{36})\/?$/.exec(u.pathname);
      return /(^|\.)disneyplus\.com$/.test(host) && m ? `https://www.disneyplus.com/browse/${m[1]}` : null;
    }
    case 'hbomax': {
      // Title pages (…/movie/<id>, …/br/pt/shows/<name>/<id>) as play.hbomax.com page links; otherwise its player's
      // link to the title (play.hbomax.com/video/watch/<id>), which is still that exact title.
      if (!/(^|\.)(hbomax|max)\.com$/.test(host)) return null;
      const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
      const page = new RegExp(`^/(?:[a-z]{2}/[a-z]{2}/)?(movie|show|mini-series)/(${UUID})(?:[/?#]|$)`).exec(u.pathname);
      if (page) return `https://play.hbomax.com/${page[1]}/${page[2]}`;
      const named = new RegExp(`^/(?:[a-z]{2}/[a-z]{2}/)?(movies|shows|series|mini-series)/[^/]+/(${UUID})/?$`).exec(u.pathname);
      if (named) return `https://play.hbomax.com/${named[1] === 'movies' ? 'movie' : named[1] === 'mini-series' ? 'mini-series' : 'show'}/${named[2]}`;
      const watch = new RegExp(`^/video/watch/(${UUID})(?:/(${UUID}))?/?$`).exec(u.pathname);
      return watch ? `https://play.hbomax.com/video/watch/${watch[1]}${watch[2] ? `/${watch[2]}` : ''}` : null;
    }
    case 'appletv': {
      // Films: /de/movie/<name>/umc.cmc.…; series: their first episode, /de/episode/<name>/umc.cmc.…?showId=umc.cmc.…
      const m = /^\/[a-z]{2}\/(movie|show|episode)\/[^/]+\/(umc\.cmc\.\w+)\/?$/.exec(u.pathname);
      if (host !== 'tv.apple.com' || !m) return null;
      const show = u.searchParams.get('showId');
      if (m[1] === 'episode' && !/^umc\.cmc\.\w+$/.test(show ?? '')) return null;
      return `https://tv.apple.com${u.pathname.replace(/\/$/, '')}${m[1] === 'episode' ? `?showId=${show}` : ''}`;
    }
    case 'canal':
      return /(^|\.)canalplus\.com$/.test(host) && /\/h\/\d+_\d+\/?$/.test(u.pathname) ? `https://${host}${u.pathname}` : null;
    case 'viaplay':
      return /(^|\.)viaplay\.[a-z]{2}$/.test(host) && u.pathname.split('/').filter(Boolean).length >= 2 ? `https://${host}${u.pathname}` : null;
    default:
      return null;
  }
}

/** The start every link of a service shares, stored once per file (the app puts it back: src/lib/jw.ts). */
export function linkPrefix(service: string, country: string): string {
  return (
    ({
      netflix: 'https://www.netflix.com/title/',
      prime: 'https://www.primevideo.com/detail/',
      disney: 'https://www.disneyplus.com/browse/entity-',
      hbomax: 'https://play.hbomax.com/',
      appletv: `https://tv.apple.com/${country.toLowerCase()}/`,
      canal: 'https://www.canalplus.com/',
    } as Record<string, string>)[service] ?? 'https://'
  );
}

export interface NewsMeta {
  title: string;
  year: string;
  poster: string | null;
  votes: number;
  rating: number;
  popularity: number;
  genres: number[];
}

export interface Walk {
  /** Whether JustWatch offers the service in that country at all. */
  offered: boolean;
  titles: Record<string, string>;
  /** Release year per title, so the app can tell a mismatched TMDB ID (a different title) from the real one. */
  years: Record<string, number>;
  added: Record<string, number>;
  expires: Record<string, number>;
  meta: Record<string, NewsMeta>;
  /** Titles JustWatch counted, and titles read. */
  expected: number;
  seen: number;
}

const FILTER = '{ packages: $p, monetizationTypes: [FLATRATE, ADS, FREE], objectTypes: $t, releaseYear: { min: $min, max: $max } }';
const COUNT = `query($c: Country!, $p: [String!], $t: [ObjectType!], $min: Int, $max: Int) {
  popularTitles(country: $c, first: 1, filter: ${FILTER}) { totalCount } }`;
const PAGE = `query($c: Country!, $p: [String!], $t: [ObjectType!], $min: Int, $max: Int, $after: String) {
  popularTitles(country: $c, first: 100, after: $after, sortBy: POPULAR, filter: ${FILTER}) {
    pageInfo { hasNextPage endCursor }
    edges { node { objectType
      content(country: $c, language: "en") { title originalReleaseYear posterUrl externalIds { tmdbId }
        scoring { imdbVotes tmdbScore tmdbPopularity } genres { shortName } }
      offers(country: $c, platform: WEB, filter: { packages: $p }) { monetizationType standardWebURL dateCreated availableToTime } } }
  } }`;
/** JustWatch stops paging after about 2,000 results, so a big catalog is walked in slices by release year. */
const SLICE_MAX = 1800;
const JW_GENRES: Record<string, number> = { ani: 16, fml: 10751, act: 28, cmy: 35, drm: 18, hrr: 27, scf: 878, trl: 53, doc: 99, rma: 10749, crm: 80, fnt: 14 };

interface JwNode {
  objectType: string;
  content: {
    title: string;
    originalReleaseYear: number | null;
    posterUrl: string | null;
    externalIds: { tmdbId: string | null } | null;
    scoring: { imdbVotes: number | null; tmdbScore: number | null; tmdbPopularity: number | null } | null;
    genres: { shortName: string }[] | null;
  } | null;
  offers: { monetizationType: string; standardWebURL: string | null; dateCreated: string | null; availableToTime: string | null }[] | null;
}

type PageData = { popularTitles: { pageInfo: { hasNextPage: boolean; endCursor: string }; edges: { node: JwNode }[] } };

/**
 * Spaces requests out. JustWatch refuses busy shared servers with "too many requests" (in Dec 2026 GitHub's, after a
 * few seconds of reading, and at times the site's), and keeps refusing while they keep asking. So the nightly read
 * keeps a steady gap between requests (`base`); after a refusal every request waits, longer after each one in a row,
 * and the gap widens, narrowing again as answers come back.
 */
export class Pace {
  /** The steady gap between requests (ms). */
  readonly base: number;
  /** The first wait after a refusal; each refusal in a row doubles it, up to `maxWait`. */
  readonly firstWait: number;
  readonly maxWait: number;
  /** The gap right after a refusal, doubling with each one in a row up to `maxGap`, and halving after 20 answers. */
  readonly minGap: number;
  readonly maxGap: number;
  gap: number;
  private next = 0;
  private ok = 0;
  private refusedInRow = 0;
  /** When the current back-off began: refusals of requests sent before it are the same refusal, not another. */
  private pausedAt = -Infinity;
  constructor({ base = 0, firstWait = 5000, maxWait = 120_000, minGap = 500, maxGap = 8000 } = {}) {
    this.base = base;
    this.firstWait = firstWait;
    this.maxWait = maxWait;
    this.minGap = Math.max(minGap, base);
    this.maxGap = Math.max(maxGap, this.minGap);
    this.gap = base;
  }
  /** Waits for this request's turn; returns when it was sent. Throws, booking nothing, if the turn is past the deadline. */
  async turn(deadline: number): Promise<number> {
    for (;;) {
      const at = Math.max(Date.now(), this.next);
      if (at > deadline) throw new Error('out of time (JustWatch is limiting requests)');
      this.next = at + this.gap;
      const booked = Date.now();
      if (at > booked) await sleep(at - booked);
      // A back-off that began while this one waited moves it behind the back-off.
      if (this.pausedAt <= booked) return Date.now();
    }
  }
  refused(sentAt: number, retryAfterMs: number | null) {
    this.ok = 0;
    if (sentAt <= this.pausedAt) return;
    this.refusedInRow++;
    this.gap = Math.min(this.maxGap, Math.max(this.minGap, this.gap * 2));
    const wait = retryAfterMs ?? this.firstWait * 2 ** (this.refusedInRow - 1);
    this.pausedAt = Date.now();
    this.next = Math.max(this.next, this.pausedAt + Math.min(this.maxWait, wait));
  }
  answered() {
    this.refusedInRow = 0;
    if (this.gap <= this.base || ++this.ok < 20) return;
    this.gap = Math.max(this.base, this.gap / 2);
    this.ok = 0;
  }
}

/** Walks a service's whole current catalog in one country. Throws if JustWatch can't be read (or time runs out). */
export async function walk(country: string, service: ServiceId, opts: { deadline?: number; parallel?: number; pace?: Pace } = {}): Promise<Walk> {
  const deadline = opts.deadline ?? Infinity;
  const pace = opts.pace ?? new Pace();
  // Once one request gives up, the walk has failed: the others stop rather than keep asking.
  let stop: Error | null = null;
  async function post<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    try {
      return await ask<T>(query, variables);
    } catch (e) {
      stop ??= e as Error;
      throw e;
    }
  }
  async function ask<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    let last = '';
    // Failures end the walk after 6 tries; refusals for too many requests after 20, or once time runs out.
    for (let failed = 0, refused = 0; failed < 6 && refused < 20; ) {
      if (stop) throw stop;
      const sentAt = await pace.turn(deadline);
      if (stop) throw stop;
      try {
        const r = await fetch(GRAPHQL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': 'Yggdrasil catalog (personal use)' },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(Math.max(1000, Math.min(30000, deadline - Date.now()))),
        });
        if (r.status === 429) {
          const after = Number(r.headers.get('retry-after'));
          pace.refused(sentAt, Number.isFinite(after) && after > 0 ? after * 1000 : null);
          last = 'HTTP 429 (too many requests)';
          refused++;
          continue;
        }
        if (r.ok) {
          const j = (await r.json()) as { data?: T; errors?: unknown };
          if (!j.errors && j.data) {
            pace.answered();
            return j.data;
          }
          last = JSON.stringify(j.errors).slice(0, 300);
        } else last = `HTTP ${r.status}`;
      } catch (e) {
        last = (e as Error).message;
        if (Date.now() > deadline) break;
      }
      failed++;
      await sleep(1500 * failed);
    }
    throw new Error(`JustWatch: ${last}`);
  }

  const { packages } = await post<{ packages: { packageId: number; shortName: string }[] }>(
    `query($c: Country!) { packages(country: $c, platform: WEB) { packageId shortName } }`,
    { c: country },
  );
  const p = packages.filter((x) => PACKAGES[service].includes(x.packageId)).map((x) => x.shortName);
  const out: Walk = { offered: p.length > 0, titles: {}, years: {}, added: {}, expires: {}, meta: {}, expected: 0, seen: 0 };
  if (!p.length) return out;

  // Slices small enough to page through, found by halving the year range.
  const slices: { t: string; min: number; max: number }[] = [];
  async function split(t: string, min: number, max: number): Promise<void> {
    const total = (await post<{ popularTitles: { totalCount: number } }>(COUNT, { c: country, p, t: [t], min, max })).popularTitles.totalCount;
    if (total > SLICE_MAX && min < max) {
      const mid = Math.floor((min + max) / 2);
      await Promise.all([split(t, min, mid), split(t, mid + 1, max)]);
      return;
    }
    out.expected += total;
    if (total) slices.push({ t, min, max });
  }
  const lastYear = new Date().getUTCFullYear() + 2;
  await Promise.all(['MOVIE', 'SHOW'].map((t) => split(t, 1880, lastYear)));

  const now = Date.now() / 1000;
  function take(node: JwNode) {
    out.seen++;
    const tmdb = node.content?.externalIds?.tmdbId;
    if (!tmdb || !/^\d+$/.test(tmdb)) return;
    const key = `${node.objectType === 'MOVIE' ? 'movie' : 'tv'}:${tmdb}`;
    const offers = (node.offers ?? []).filter((o) => ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType));
    const link = offers.map((o) => exactLink(service, o.standardWebURL ?? '')).find(Boolean);
    if (!link) return;
    out.titles[key] = link;
    const c = node.content!;
    if (c.originalReleaseYear) out.years[key] = c.originalReleaseYear;
    const created = Math.min(...offers.map((o) => Date.parse(o.dateCreated ?? '') / 1000).filter(Number.isFinite));
    if (Number.isFinite(created) && created > now - 30 * DAY) out.added[key] = Math.round(created);
    // An offer with an end date leaves then; if another offer for the same service has none, it stays.
    const ends = offers.map((o) => Date.parse(o.availableToTime ?? '') / 1000).filter(Number.isFinite);
    if (ends.length === offers.length) {
      const end = Math.max(...ends);
      if (end > now && end < now + 45 * DAY) out.expires[key] = Math.round(end);
    }
    if (out.added[key] || out.expires[key])
      out.meta[key] = {
        title: c.title,
        year: c.originalReleaseYear ? String(c.originalReleaseYear) : '',
        poster: c.posterUrl ? `https://images.justwatch.com${c.posterUrl.replace('{profile}', 's332').replace('{format}', 'jpg')}` : null,
        votes: c.scoring?.imdbVotes ?? 0,
        rating: c.scoring?.tmdbScore ?? 0,
        popularity: c.scoring?.tmdbPopularity ?? 0,
        genres: (c.genres ?? []).map((g) => JW_GENRES[g.shortName]).filter(Boolean),
      };
  }
  async function readSlice(s: { t: string; min: number; max: number }) {
    let after: string | null = null;
    for (;;) {
      const data: PageData = await post<PageData>(PAGE, { c: country, p, t: [s.t], min: s.min, max: s.max, after });
      const page = data.popularTitles;
      for (const { node } of page.edges) take(node);
      if (!page.pageInfo.hasNextPage) return;
      after = page.pageInfo.endCursor;
    }
  }
  const queue = [...slices];
  await Promise.all(
    Array.from({ length: Math.max(1, opts.parallel ?? 4) }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) await readSlice(s);
    }),
  );
  return out;
}

/**
 * Why a walk must not become the realm's catalog, or null if it can: it must have read every title JustWatch
 * counted, and a catalog doesn't lose a quarter of its titles overnight.
 */
export function judgeWalk(r: Pick<Walk, 'titles' | 'seen' | 'expected'>, before?: { count?: number } | null): string | null {
  const count = Object.keys(r.titles).length;
  if (r.seen < r.expected * 0.98 || count === 0) return `read ${r.seen} of ${r.expected} titles; kept the previous catalog`;
  if (before?.count && count < before.count * 0.75) return `${count} titles, down from ${before.count}; kept the previous catalog (check JustWatch)`;
  return null;
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));

/**
 * The file the app reads for one realm in one country. `titles` holds each title's exact link without the shared
 * prefix (a value starting with https:// is whole); `news` describes the newest and soonest-leaving titles, which
 * the "New in your realms" and "Leaving soon" rows show.
 */
export function realmFile(country: string, service: string, r: Pick<Walk, 'titles' | 'added' | 'expires' | 'meta'> & { years?: Walk['years'] }, syncedAt: number) {
  const prefix = linkPrefix(service, country);
  const titles = Object.fromEntries(Object.entries(r.titles).map(([k, l]) => [k, l.startsWith(prefix) ? l.slice(prefix.length) : l]));
  const pop = (k: string) => r.meta[k]?.popularity ?? 0;
  const newest = Object.keys(r.added).sort((a, b) => pop(b) - pop(a)).slice(0, 150);
  // Every title with a leaving date is kept (the app hides it the moment that date passes); news only for the soonest.
  const leaving = Object.keys(r.expires).sort((a, b) => r.expires[a] - r.expires[b] || pop(b) - pop(a));
  const keep = new Set([...newest, ...leaving.slice(0, 150)]);
  return {
    syncedAt,
    country,
    service,
    count: Object.keys(titles).length,
    prefix,
    titles: sorted(titles),
    years: sorted(r.years ?? {}),
    added: sorted(Object.fromEntries(newest.map((k) => [k, r.added[k]]))),
    expires: sorted(Object.fromEntries(leaving.map((k) => [k, r.expires[k]]))),
    news: sorted(Object.fromEntries([...keep].filter((k) => r.meta[k]).map((k) => [k, r.meta[k]]))),
  };
}

function json(status: number, body: unknown, cache: string): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const country = url.searchParams.get('country') ?? '';
  const service = url.searchParams.get('service') ?? '';
  if (!/^[A-Z]{2}$/.test(country) || !(service in PACKAGES)) return json(400, { error: 'Bad country or service' }, 'no-store');
  try {
    // The app is waiting: after a refusal, short waits and a short gap, so a brief limit still ends in time.
    const pace = new Pace({ firstWait: 1000, maxWait: 4000, minGap: 150, maxGap: 600 });
    const r = await walk(country, service as ServiceId, { deadline: Date.now() + 50_000, parallel: 6, pace });
    if (!r.offered) return json(404, { error: 'Not offered there' }, 'public, s-maxage=3600');
    const problem = judgeWalk(r);
    // Failures are kept for a minute at the edge, so a JustWatch outage doesn't start a new walk on every request.
    if (problem) return json(502, { error: problem }, 'public, s-maxage=60');
    // Cached at the edge for 6 hours; an older copy may be served for up to 6 hours more while a new one is read.
    return json(200, realmFile(country, service, r, Math.round(Date.now() / 1000)), 'public, max-age=600, s-maxage=21600, stale-while-revalidate=21600');
  } catch (e) {
    return json(502, { error: (e as Error).message }, 'public, s-maxage=60');
  }
}
