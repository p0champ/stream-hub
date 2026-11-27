import { settingsStore } from './store';
import { SERVICES, type Service, type ServiceId } from './services';

export const REGION = 'DE';
export const img = (path: string | null, size: 'w92' | 'w185' | 'w342' | 'w780' | 'w1280') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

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
  };
}

export type Sort = 'popular' | 'top' | 'new';

export interface DiscoverOptions {
  type: MediaType;
  providers: number[];
  sort?: Sort;
  genre?: number;
  page?: number;
}

export async function discover(o: DiscoverOptions): Promise<{ items: Title[]; totalPages: number }> {
  if (o.providers.length === 0) return { items: [], totalPages: 0 };
  const sort = o.sort ?? 'popular';
  const dateField = o.type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const data = await get<Page<RawTitle>>(`/discover/${o.type}`, {
    watch_region: REGION,
    with_watch_providers: o.providers.join('|'),
    with_watch_monetization_types: 'flatrate|ads|free',
    sort_by: { popular: 'popularity.desc', top: 'vote_average.desc', new: `${dateField}.desc` }[sort],
    'vote_count.gte': sort === 'top' ? (o.type === 'movie' ? 1000 : 300) : sort === 'new' ? 15 : undefined,
    [`${dateField}.lte`]: sort === 'new' ? new Date().toISOString().slice(0, 10) : undefined,
    with_genres: o.genre,
    // Leave out news and talk shows, which crowd the series lists.
    without_genres: o.type === 'tv' ? '10763,10767' : undefined,
    page: o.page ?? 1,
  });
  return { items: data.results.map((r) => toTitle(r, o.type)), totalPages: Math.min(data.total_pages, 500) };
}

export async function search(query: string): Promise<Title[]> {
  const data = await get<Page<RawTitle>>('/search/multi', { query, include_adult: 'false' });
  return data.results
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map((r) => toTitle(r, r.media_type as MediaType));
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

function parseAvailability(raw: RawRegionProviders | undefined): Availability {
  return {
    streaming: uniqueProviders([raw?.flatrate, raw?.ads, raw?.free]),
    rentOrBuy: uniqueProviders([raw?.rent, raw?.buy]),
    link: raw?.link ?? null,
  };
}

export async function availability(type: MediaType, id: number): Promise<Availability> {
  const data = await get<RawProviders>(`/${type}/${id}/watch/providers`);
  return parseAvailability(data.results?.[REGION]);
}

/** Which of the user's services stream this title. */
export function myServicesFor(a: Availability, mine: ServiceId[]): Service[] {
  return SERVICES.filter((s) => mine.includes(s.id) && a.streaming.some((p) => s.providerIds.includes(p.id)));
}

/** Streaming providers that are not one of the user's services. */
export function otherStreaming(a: Availability, mine: ServiceId[]): Provider[] {
  const mineIds = SERVICES.filter((s) => mine.includes(s.id)).flatMap((s) => s.providerIds);
  return a.streaming.filter((p) => !mineIds.includes(p.id));
}

export interface Detail extends Title {
  tagline: string;
  genres: string[];
  runtime: number | null;
  seasons: number | null;
  trailer: string | null;
  cast: { name: string; character: string; photo: string | null }[];
  availability: Availability;
}

interface RawDetail extends RawTitle {
  tagline?: string;
  genres?: { id: number; name: string }[];
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number;
  videos?: { results: { key: string; site: string; type: string; official?: boolean }[] };
  credits?: { cast: { name: string; character?: string; profile_path: string | null }[] };
  'watch/providers'?: RawProviders;
}

export async function details(type: MediaType, id: number): Promise<Detail> {
  const lang = settingsStore.get().language.slice(0, 2);
  const d = await get<RawDetail>(`/${type}/${id}`, {
    append_to_response: 'watch/providers,videos,credits',
    include_video_language: `${lang},en,null`,
  });
  const videos = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube');
  const trailer =
    videos.find((v) => v.type === 'Trailer' && v.official) ?? videos.find((v) => v.type === 'Trailer') ?? videos[0];
  return {
    ...toTitle(d, type),
    tagline: d.tagline ?? '',
    genres: (d.genres ?? []).map((g) => g.name),
    runtime: d.runtime ?? d.episode_run_time?.[0] ?? null,
    seasons: d.number_of_seasons ?? null,
    trailer: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
    cast: (d.credits?.cast ?? []).slice(0, 12).map((c) => ({
      name: c.name,
      character: c.character ?? '',
      photo: c.profile_path,
    })),
    availability: parseAvailability(d['watch/providers']?.results?.[REGION]),
  };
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
