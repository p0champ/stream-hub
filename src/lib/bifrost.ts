import { SERVICES, type Service, type ServiceId } from './services';
import { markOpened, type TitleRef } from './store';
import type { Availability } from './tmdb';

// Bifrost: the bridge from Yggdrasil into a streaming service's own app.

export interface BifrostTarget {
  service: Service;
  url: string;
  /** True when the link goes straight to the title, false when it opens the service's search. */
  exact: boolean;
}

/** Where Bifrost can take the user, best first: last service used, then exact links. */
export function bifrostTargets(
  title: string,
  a: Availability,
  mine: ServiceId[],
  wikidata: Partial<Record<ServiceId, string>>,
  lastService?: ServiceId,
): BifrostTarget[] {
  return SERVICES.filter((s) => mine.includes(s.id) && a.streaming.some((p) => s.providerIds.includes(p.id)))
    .map((service) => {
      const c = a.services[service.id];
      const exact = c?.play ?? c?.link ?? wikidata[service.id];
      return { service, url: exact ?? service.searchUrl(title), exact: !!exact };
    })
    .sort(
      (x, y) =>
        Number(y.service.id === lastService) - Number(x.service.id === lastService) || Number(y.exact) - Number(x.exact),
    );
}

export function crossBifrost(target: BifrostTarget, title: TitleRef) {
  markOpened(title, target.service.id);
  window.open(target.url, '_blank', 'noopener,noreferrer');
}
