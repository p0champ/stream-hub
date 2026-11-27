import { useSyncExternalStore } from 'react';
import { SERVICES, type ServiceId } from './services';
import type { MediaType } from './tmdb';

// Tiny localStorage-backed stores. Everything stays on this device.

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function createStore<T>(key: string, initial: T) {
  const stored = read<T>(key);
  let value: T =
    stored && typeof stored === 'object' && !Array.isArray(stored) && typeof initial === 'object'
      ? { ...initial, ...stored }
      : (stored ?? initial);
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  window.addEventListener('storage', (e) => {
    if (e.key !== key) return;
    value = read<T>(key) ?? initial;
    emit();
  });

  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next;
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* storage unavailable: keep in memory */
      }
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Language = 'en-US' | 'de-DE';

export interface Settings {
  services: ServiceId[];
  language: Language;
  onboarded: boolean;
}

export const settingsStore = createStore<Settings>('streamhub.settings', {
  services: SERVICES.map((s) => s.id),
  language: 'en-US',
  onboarded: false,
});

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
  return [settings, (patch) => settingsStore.set((prev) => ({ ...prev, ...patch }))];
}

export interface WatchItem {
  key: string;
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: string;
  addedAt: number;
}

export const watchlistStore = createStore<WatchItem[]>('streamhub.watchlist', []);

export const itemKey = (type: MediaType, id: number) => `${type}:${id}`;

export function useWatchlist() {
  const items = useSyncExternalStore(watchlistStore.subscribe, watchlistStore.get);
  return {
    items,
    has: (key: string) => items.some((i) => i.key === key),
    toggle: (item: Omit<WatchItem, 'addedAt'>) =>
      watchlistStore.set((prev) =>
        prev.some((i) => i.key === item.key)
          ? prev.filter((i) => i.key !== item.key)
          : [{ ...item, addedAt: Date.now() }, ...prev],
      ),
  };
}

/** Titles the user opened in a service: powers "Continue watching". The service itself remembers the position. */
export interface RecentItem extends WatchItem {
  service: ServiceId;
}

export const recentStore = createStore<RecentItem[]>('streamhub.recent', []);

export function markOpened(item: Omit<WatchItem, 'addedAt'>, service: ServiceId) {
  recentStore.set((prev) => [{ ...item, service, addedAt: Date.now() }, ...prev.filter((i) => i.key !== item.key)].slice(0, 30));
}

export function markFinished(key: string) {
  recentStore.set((prev) => prev.filter((i) => i.key !== key));
}

export function useRecent(): RecentItem[] {
  return useSyncExternalStore(recentStore.subscribe, recentStore.get);
}
