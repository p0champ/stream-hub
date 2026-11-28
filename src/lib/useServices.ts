import { useEffect, useState } from 'react';
import type { Service, ServiceId } from './services';
import { availability, limited, myServicesFor, type MediaType } from './tmdb';

interface Ref {
  type: MediaType;
  id: number;
}

const key = (t: Ref) => `${t.type}:${t.id}`;

/** Which of your services each title streams on (same checks as everywhere), for the line under its poster. */
export async function servicesOf(t: Ref, mine: ServiceId[]): Promise<Service[]> {
  return myServicesFor(await limited(() => availability(t.type, t.id)), mine);
}

/** The same, for a list of titles shown together; fills in as the answers arrive. */
export function useServicesOf(titles: Ref[], mine: ServiceId[]): Map<string, Service[]> {
  const [found, setFound] = useState(() => new Map<string, Service[]>());
  const wanted = titles.map(key).join(',');
  const mineKey = mine.join(',');
  useEffect(() => {
    let live = true;
    for (const t of titles) {
      if (found.has(key(t))) continue;
      servicesOf(t, mine).then(
        (s) => live && setFound((m) => new Map(m).set(key(t), s)),
        () => live && setFound((m) => new Map(m).set(key(t), [])),
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, mineKey]);
  return found;
}
