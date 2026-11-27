// The streaming services Yggdrasil knows about, with their TMDB provider IDs for Germany.
// "Free" version: links open the service's own search for the title.

export type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv';

export interface Service {
  id: ServiceId;
  name: string;
  /** Short label for small badges. */
  short: string;
  /** TMDB watch-provider IDs that count as "included in this subscription". */
  providerIds: number[];
  color: string;
  searchUrl: (title: string) => string;
  /** Android app package, used to open the native app from the browser. */
  androidPackage?: string;
  /** iOS app link for a web URL (custom scheme), where one is known to work. */
  iosAppUrl?: (webUrl: URL) => string | null;
}

const q = encodeURIComponent;

export const SERVICES: Service[] = [
  {
    id: 'netflix',
    short: 'N',
    name: 'Netflix',
    providerIds: [8, 1796, 175],
    color: '#e50914',
    searchUrl: (t) => `https://www.netflix.com/search?q=${q(t)}`,
    androidPackage: 'com.netflix.mediaclient',
    iosAppUrl: (u) => `nflx://www.netflix.com${u.pathname}${u.search}`,
  },
  {
    id: 'prime',
    short: 'prime',
    name: 'Prime Video',
    providerIds: [9, 2100],
    color: '#1f8fff',
    searchUrl: (t) => `https://www.primevideo.com/search/ref=atv_nb_sug?ie=UTF8&phrase=${q(t)}`,
    androidPackage: 'com.amazon.avod.thirdpartyclient',
    iosAppUrl: (u) => {
      const gti = u.searchParams.get('gti');
      const id = gti ?? u.pathname.match(/\/detail\/([^/?]+)/)?.[1];
      if (!id) return null;
      return id.startsWith('amzn1.dv.gti') ? `aiv://aiv/detail?gti=${id}` : `aiv://aiv/detail?asin=${id}`;
    },
  },
  {
    id: 'disney',
    short: 'D+',
    name: 'Disney+',
    providerIds: [337],
    color: '#1d4fd8',
    searchUrl: (t) => `https://www.disneyplus.com/search?q=${q(t)}`,
    androidPackage: 'com.disney.disneyplus',
  },
  {
    id: 'hbomax',
    short: 'HBO',
    name: 'HBO Max',
    providerIds: [1899],
    color: '#6a2ce0',
    searchUrl: (t) => `https://play.hbomax.com/search?q=${q(t)}`,
    androidPackage: 'com.wbd.stream',
  },
  {
    id: 'appletv',
    short: 'tv',
    name: 'Apple TV',
    providerIds: [350],
    color: '#48484a',
    searchUrl: (t) => `https://tv.apple.com/de/search?term=${q(t)}`,
  },
];

export const serviceById = (id: ServiceId): Service => SERVICES.find((s) => s.id === id)!;

export const serviceForProvider = (providerId: number): Service | undefined =>
  SERVICES.find((s) => s.providerIds.includes(providerId));

export const providerIdsFor = (ids: ServiceId[]): number[] =>
  ids.flatMap((id) => serviceById(id).providerIds);
