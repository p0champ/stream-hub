import { useEffect, useRef, useState } from 'react';
import type { Service, ServiceId } from './services';
import { availability, limited, myServicesFor, type MediaType } from './tmdb';
import { useCatalogVersion } from './useAsync';

interface Ref {
  type: MediaType;
  id: number;
  /** TMDB's release year, where known (checked against the catalog's, see availability). */
  year?: string;
}

const key = (t: Ref) => `${t.type}:${t.id}`;

/** Which of your services each title streams on (same checks as everywhere), for the line under its poster. */
export async function servicesOf(t: Ref, mine: ServiceId[]): Promise<Service[]> {
  return myServicesFor(await limited(() => availability(t.type, t.id, { year: t.year })), mine);
}

/** The same, for a list of titles shown together; fills in as the answers arrive. */
export function useServicesOf(titles: Ref[], mine: ServiceId[]): Map<string, Service[]> {
  const [found, setFound] = useState(() => new Map<string, Service[]>());
  const wanted = titles.map(key).join(',');
  const mineKey = mine.join(',');
  const version = useCatalogVersion();
  // Which catalog read each answer came from: asked again when the catalogs change.
  const askedAt = useRef(new Map<string, number>());
  useEffect(() => {
    let live = true;
    for (const t of titles) {
      if (found.has(key(t)) && askedAt.current.get(key(t)) === version) continue;
      askedAt.current.set(key(t), version);
      servicesOf(t, mine).then(
        (s) => live && setFound((m) => new Map(m).set(key(t), s)),
        () => live && setFound((m) => new Map(m).set(key(t), [])),
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, mineKey, version]);
  return found;
}
