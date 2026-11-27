import { useSyncExternalStore } from 'react';
import { SERVICES, type ServiceId } from './services';
import type { MediaType } from './tmdb';

// Small localStorage-backed stores. Everything stays on this device.
// Shared settings (services, language) apply to the whole household; watchlist, ratings and
// recently opened titles belong to one Hall (profile).

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function createStore<T>(key: string, initial: T, legacyKey?: string) {
  const stored = read<T>(key) ?? (legacyKey ? read<T>(legacyKey) : undefined);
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

/* ---------- Household settings ---------- */

export type Language = 'en-US' | 'de-DE';

export interface Settings {
  services: ServiceId[];
  language: Language;
  onboarded: boolean;
}

export const settingsStore = createStore<Settings>(
  'ygg.settings',
  { services: SERVICES.map((s) => s.id), language: 'en-US', onboarded: false },
  'streamhub.settings',
);

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
  return [settings, (patch) => settingsStore.set((prev) => ({ ...prev, ...patch }))];
}

/* ---------- Halls (profiles) ---------- */

export const HALL_COLORS = ['#2DD4BF', '#A78BFA', '#60A5FA', '#4ADE80'] as const;

export interface Hall {
  id: string;
  name: string;
  color: string;
}

interface HallsState {
  halls: Hall[];
  current: string | null;
}

export const hallsStore = createStore<HallsState>('ygg.halls', { halls: [], current: null });

export function useHalls() {
  const state = useSyncExternalStore(hallsStore.subscribe, hallsStore.get);
  return {
    halls: state.halls,
    current: state.halls.find((h) => h.id === state.current) ?? null,
    choose: (id: string) => hallsStore.set((s) => ({ ...s, current: id })),
    add: (name: string, color: string): Hall => {
      const hall = { id: Math.random().toString(36).slice(2, 10), name: name.trim(), color };
      const first = hallsStore.get().halls.length === 0;
      hallsStore.set((s) => ({ ...s, halls: [...s.halls, hall] }));
      if (first) adoptLegacyData(hall.id);
      return hall;
    },
    remove: (id: string) => {
      hallsStore.set((s) => ({ halls: s.halls.filter((h) => h.id !== id), current: s.current === id ? null : s.current }));
      dropHall(watchStore, id);
      dropHall(ratingsStore, id);
      dropHall(recentStore, id);
    },
  };
}

function dropHall<T>(store: { set: (fn: (all: Record<string, T>) => Record<string, T>) => void }, id: string) {
  store.set((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
}

const currentHallId = () => hallsStore.get().current ?? '';

/** Data that belongs to one Hall, stored as { hallId: value }. */
function hallScoped<T>(key: string, initial: T) {
  const store = createStore<Record<string, T>>(key, {});
  const get = (): T => store.get()[currentHallId()] ?? initial;
  const set = (fn: (prev: T) => T) => {
    const id = currentHallId();
    if (id) store.set((all) => ({ ...all, [id]: fn(all[id] ?? initial) }));
  };
  function use(): T {
    const all = useSyncExternalStore(store.subscribe, store.get);
    const { current } = useSyncExternalStore(hallsStore.subscribe, hallsStore.get);
    return all[current ?? ''] ?? initial;
  }
  return { store, get, set, use };
}

/* ---------- Heimdall's Watch (watchlist) ---------- */

export interface TitleRef {
  key: string;
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: string;
}

export interface WatchItem extends TitleRef {
  addedAt: number;
}

const watch = hallScoped<WatchItem[]>('ygg.watch', []);
const watchStore = watch.store;
export const getWatchlist = watch.get;

export const itemKey = (type: MediaType, id: number) => `${type}:${id}`;

export function useWatchlist() {
  const items = watch.use();
  return {
    items,
    has: (key: string) => items.some((i) => i.key === key),
    toggle: (item: TitleRef) =>
      watch.set((prev) =>
        prev.some((i) => i.key === item.key)
          ? prev.filter((i) => i.key !== item.key)
          : [{ ...item, addedAt: Date.now() }, ...prev],
      ),
    clear: () => watch.set(() => []),
  };
}

/* ---------- Thumbs ratings ---------- */

export interface Rating extends TitleRef {
  value: 1 | -1;
  at: number;
}

const ratings = hallScoped<Record<string, Rating>>('ygg.ratings', {});
const ratingsStore = ratings.store;
export const getRatings = ratings.get;

export function useRatings() {
  const all = ratings.use();
  return {
    all,
    of: (key: string): 1 | -1 | 0 => all[key]?.value ?? 0,
    /** Sets a thumb; pressing the same thumb again clears it. */
    rate: (item: TitleRef, value: 1 | -1) =>
      ratings.set((prev) => {
        const next = { ...prev };
        if (prev[item.key]?.value === value) delete next[item.key];
        else next[item.key] = { ...item, value, at: Date.now() };
        return next;
      }),
  };
}

/* ---------- Recently opened through Bifrost: "Continue watching" ---------- */

export interface RecentItem extends WatchItem {
  service: ServiceId;
}

const recent = hallScoped<RecentItem[]>('ygg.recent', []);
const recentStore = recent.store;
export const getRecent = recent.get;
export const useRecent = recent.use;

export function markOpened(item: TitleRef, service: ServiceId) {
  recent.set((prev) => [{ ...item, service, addedAt: Date.now() }, ...prev.filter((i) => i.key !== item.key)].slice(0, 30));
}

export function markFinished(key: string) {
  recent.set((prev) => prev.filter((i) => i.key !== key));
}

/** Moves a watchlist and history saved before Halls existed into the first Hall. */
function adoptLegacyData(hallId: string) {
  const oldWatch = read<WatchItem[]>('streamhub.watchlist');
  const oldRecent = read<RecentItem[]>('streamhub.recent');
  if (oldWatch?.length) watchStore.set((all) => ({ ...all, [hallId]: oldWatch }));
  if (oldRecent?.length) recentStore.set((all) => ({ ...all, [hallId]: oldRecent }));
}
