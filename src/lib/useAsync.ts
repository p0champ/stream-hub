import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { catalogVersion, onCatalogChange } from './jw';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
}

/** Which read of the streaming catalogs the screen shows; changes while the app stays open (src/lib/jw.ts). */
export const useCatalogVersion = () => useSyncExternalStore(onCatalogChange, catalogVersion, catalogVersion);

/**
 * Runs an async loader whenever `deps` change and ignores stale results. It runs again when the streaming catalogs
 * change, updating in place: no loading state, and a failure then keeps what is shown.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, error: undefined, loading: true });
  const version = useCatalogVersion();
  const last = useRef<unknown[] | null>(null);
  useEffect(() => {
    const refresh = !!last.current && last.current.length === deps.length && last.current.every((d, i) => Object.is(d, deps[i]));
    last.current = deps;
    let live = true;
    if (!refresh) setState((s) => ({ data: s.data, error: undefined, loading: true }));
    loader().then(
      (data) => live && setState({ data, error: undefined, loading: false }),
      (error: Error) => live && !refresh && setState({ data: undefined, error, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return state;
}
