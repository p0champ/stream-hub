import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { catalogVersion, onCatalogChange } from './jw';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
}

/** Which read of the streaming catalogs the screen shows; changes while the app stays open (src/lib/jw.ts). */
export const useCatalogVersion = () => useSyncExternalStore(onCatalogChange, catalogVersion, catalogVersion);

const sameDeps = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((d, i) => Object.is(d, b[i]));

/**
 * Runs an async loader whenever `deps` change and ignores stale results. It runs again when the streaming catalogs
 * change: after a finished load, that refresh updates in place (no loading state, and a failure keeps what's shown).
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, error: undefined, loading: true });
  const version = useCatalogVersion();
  const last = useRef<{ deps: unknown[]; done: boolean } | null>(null);
  useEffect(() => {
    // A refresh: same inputs, and the previous load had finished (else this is still the first load).
    const refresh = !!last.current && last.current.done && sameDeps(last.current.deps, deps);
    const run = { deps, done: false };
    last.current = run;
    let live = true;
    if (!refresh) setState((s) => ({ data: s.data, error: undefined, loading: true }));
    loader().then(
      (data) => {
        run.done = true;
        if (live) setState({ data, error: undefined, loading: false });
      },
      (error: Error) => {
        run.done = true;
        if (live && !refresh) setState({ data: undefined, error, loading: false });
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return state;
}
