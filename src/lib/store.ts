import { useSyncExternalStore } from 'react';
import { SERVICES, type ServiceId } from './services';
import type { MediaType } from './tmdb';
import { activeReports, KNOWN_WRONG, reportKey, type Report } from './verify';

// Stores for everything the household keeps. Each is saved on the device (so the app works offline) and
// synced across all devices through /api/state (see sync.ts). Sync works per "document":
//   settings · halls · watch:<hall> · ratings:<hall> · recent:<hall> · reports:household
// The Hall chosen on this device is the only thing that stays local.

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep in memory */
  }
}

/** When titles were removed, per document: { "watch:bastian": { "movie:123": time } }. */
const tombs: Record<string, Record<string, number>> = read('ygg.tombs') ?? {};
function tomb(docId: string, key: string) {
  (tombs[docId] ??= {})[key] = Date.now();
  write('ygg.tombs', tombs);
}

/** Sync is told about every local change. */
let onDirty: (docId: string) => void = () => {};
export function setOnDirty(fn: (docId: string) => void) {
  onDirty = fn;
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
    /** A change made on this device. */
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next;
      write(key, value);
      emit();
    },
    /** A change that arrived from another device (not sent back out). */
    apply(next: T) {
      value = next;
      write(key, value);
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
  { services: SERVICES.map((s) => s.id), language: 'en-US', onboarded: true },
  'streamhub.settings',
);

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
  return [
    settings,
    (patch) => {
      settingsStore.set((prev) => ({ ...prev, ...patch }));
      onDirty('settings');
    },
  ];
}

/* ---------- Halls (profiles) ---------- */

export const HALL_COLORS = ['#2DD4BF', '#A78BFA', '#60A5FA', '#4ADE80'] as const;

export interface Hall {
  id: string;
  name: string;
  color: string;
  /** A TMDB image path ("/abc.jpg") or a small uploaded photo (data URL). */
  avatar?: string | null;
}

/** The household's Halls: the same two on every device. */
export const DEFAULT_HALLS: Hall[] = [
  // Trailer Park Boys: Julian, Bubbles and Ricky.
  { id: 'bastian', name: 'Bastian', color: '#2DD4BF', avatar: '/iOeRFeqllYNDLJejNHcIzCwnBtH.jpg' },
  // Buffy the Vampire Slayer.
  { id: 'brenda', name: 'Brenda', color: '#A78BFA', avatar: '/wlLlGzZUuEMLEe8FbomhvZBXcZF.jpg' },
];

/** The picture to show for a Hall: its own, else the household default. */
export const hallAvatar = (h: Hall): string | null =>
  h.avatar === null ? null : (h.avatar ?? DEFAULT_HALLS.find((d) => d.id === h.id)?.avatar ?? null);

const DATA_PREFIXES = ['watch', 'ratings', 'recent'] as const;

/** Earlier versions gave Halls random IDs on each device; map them to the shared ones by name. */
function migrateHalls() {
  if (read<boolean>('ygg.migrated.halls')) return;
  const old = read<{ halls?: Hall[]; current?: string | null }>('ygg.halls');
  const rename: Record<string, string> = {};
  for (const h of old?.halls ?? []) {
    const n = h.name.trim().toLowerCase();
    if (['bastian', 'bastion', 'basti'].includes(n)) rename[h.id] = 'bastian';
    else if (n === 'brenda') rename[h.id] = 'brenda';
  }
  for (const prefix of DATA_PREFIXES) {
    const all = read<Record<string, unknown>>(`ygg.${prefix}`);
    if (!all) continue;
    const moved: Record<string, unknown> = {};
    for (const [id, data] of Object.entries(all)) {
      const to = rename[id] ?? id;
      const existing = moved[to];
      // Two old Halls for the same person: keep both lists.
      moved[to] = Array.isArray(existing) && Array.isArray(data) ? [...existing, ...data] : existing && typeof existing === 'object' ? { ...(data as object), ...(existing as object) } : data;
    }
    write(`ygg.${prefix}`, moved);
  }
  const extra = (old?.halls ?? []).filter((h) => !rename[h.id]);
  write('ygg.halls.list', [...DEFAULT_HALLS, ...extra]);
  if (old?.current) write('ygg.current', rename[old.current] ?? old.current);
  write('ygg.migrated.halls', true);
}
migrateHalls();

export const hallsListStore = createStore<Hall[]>('ygg.halls.list', DEFAULT_HALLS);
const currentStore = createStore<string | null>('ygg.current', null);

/** Kept for compatibility: { halls, current }. */
export const hallsStore = {
  get: () => ({ halls: hallsListStore.get(), current: currentStore.get() }),
  subscribe: (l: () => void) => {
    const a = hallsListStore.subscribe(l);
    const b = currentStore.subscribe(l);
    return () => {
      a();
      b();
    };
  },
};

export function useHalls() {
  const halls = useSyncExternalStore(hallsListStore.subscribe, hallsListStore.get);
  const current = useSyncExternalStore(currentStore.subscribe, currentStore.get);
  return {
    halls,
    current: halls.find((h) => h.id === current) ?? null,
    choose: (id: string) => currentStore.set(id),
    add: (name: string, color: string): Hall => {
      const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'hall';
      const id = halls.some((h) => h.id === slug) ? `${slug}-${Math.random().toString(36).slice(2, 6)}` : slug;
      const hall = { id, name: name.trim(), color };
      hallsListStore.set((list) => [...list, hall]);
      onDirty('halls');
      return hall;
    },
    setAvatar: (id: string, avatar: string | null) => {
      hallsListStore.set((list) => list.map((h) => (h.id === id ? { ...h, avatar } : h)));
      onDirty('halls');
    },
    remove: (id: string) => {
      if (DEFAULT_HALLS.some((h) => h.id === id)) return;
      hallsListStore.set((list) => list.filter((h) => h.id !== id));
      if (currentStore.get() === id) currentStore.set(null);
      onDirty('halls');
    },
  };
}

const currentHallId = () => currentStore.get() ?? '';

/** Data that belongs to one Hall, stored as { hallId: value } and synced as "<prefix>:<hallId>". */
function hallScoped<T>(prefix: (typeof DATA_PREFIXES)[number], initial: T) {
  const store = createStore<Record<string, T>>(`ygg.${prefix}`, {});
  const get = (): T => store.get()[currentHallId()] ?? initial;
  const set = (fn: (prev: T) => T) => {
    const id = currentHallId();
    if (!id) return;
    store.set((all) => ({ ...all, [id]: fn(all[id] ?? initial) }));
    onDirty(`${prefix}:${id}`);
  };
  function use(): T {
    const all = useSyncExternalStore(store.subscribe, store.get);
    const current = useSyncExternalStore(currentStore.subscribe, currentStore.get);
    return all[current ?? ''] ?? initial;
  }
  return { store, get, set, use, prefix };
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

const watch = hallScoped<WatchItem[]>('watch', []);
export const getWatchlist = watch.get;

export const itemKey = (type: MediaType, id: number) => `${type}:${id}`;

export function useWatchlist() {
  const items = watch.use();
  return {
    items,
    has: (key: string) => items.some((i) => i.key === key),
    toggle: (item: TitleRef) =>
      watch.set((prev) => {
        if (prev.some((i) => i.key === item.key)) {
          tomb(`watch:${currentHallId()}`, item.key);
          return prev.filter((i) => i.key !== item.key);
        }
        return [{ ...item, addedAt: Date.now() }, ...prev];
      }),
    clear: () =>
      watch.set((prev) => {
        prev.forEach((i) => tomb(`watch:${currentHallId()}`, i.key));
        return [];
      }),
  };
}

/* ---------- Thumbs ratings ---------- */

export interface Rating extends TitleRef {
  value: 1 | -1;
  at: number;
}

const ratings = hallScoped<Record<string, Rating>>('ratings', {});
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
        if (prev[item.key]?.value === value) {
          delete next[item.key];
          tomb(`ratings:${currentHallId()}`, item.key);
        } else next[item.key] = { ...item, value, at: Date.now() };
        return next;
      }),
  };
}

/* ---------- Recently opened through Bifrost: "Continue watching" ---------- */

export interface RecentItem extends WatchItem {
  service: ServiceId;
}

const recent = hallScoped<RecentItem[]>('recent', []);
export const getRecent = recent.get;
export const useRecent = recent.use;

export function markOpened(item: TitleRef, service: ServiceId) {
  recent.set((prev) => [{ ...item, service, addedAt: Date.now() }, ...prev.filter((i) => i.key !== item.key)].slice(0, 30));
}

export function markFinished(key: string) {
  tomb(`recent:${currentHallId()}`, key);
  recent.set((prev) => prev.filter((i) => i.key !== key));
}

/* ---------- "Not on this service": the household's own corrections ---------- */

const REPORTS_DOC = 'reports:household';
const reportsStore = createStore<Report[]>('ygg.reports', []);

/** Reported titles, as { "movie:269|hbomax": when }, including the known ones and minus any undone. */
let reportsCache: { items: Report[]; undone: Record<string, number> | undefined; map: Map<string, number> } | undefined;
export function getReports(): Map<string, number> {
  const items = reportsStore.get();
  const undone = tombs[REPORTS_DOC];
  if (!reportsCache || reportsCache.items !== items || reportsCache.undone !== undone)
    reportsCache = { items, undone, map: activeReports(items, undone ?? {}) };
  return reportsCache.map;
}

export function useReports(): Map<string, number> {
  useSyncExternalStore(reportsStore.subscribe, reportsStore.get);
  return getReports();
}

/** Every active report with its title's name, newest first. */
export function reportList(): { titleKey: string; service: ServiceId; title: string; at: number }[] {
  const names = new Map([...KNOWN_WRONG, ...reportsStore.get()].map((r) => [r.key, r.title ?? r.key]));
  return [...getReports()]
    .map(([key, at]) => {
      const [titleKey, service] = key.split('|') as [string, ServiceId];
      return { titleKey, service, title: names.get(key) ?? titleKey, at };
    })
    .sort((a, b) => b.at - a.at);
}

/** "It isn't on this service": hides the title there on every device. */
export function reportMissing(item: TitleRef, service: ServiceId) {
  const key = reportKey(item.key, service);
  reportsStore.set((prev) => [{ key, addedAt: Date.now(), title: item.title }, ...prev.filter((r) => r.key !== key)]);
  onDirty(REPORTS_DOC);
}

export function undoReport(titleKey: string, service: ServiceId) {
  const key = reportKey(titleKey, service);
  tombs[REPORTS_DOC] = { ...tombs[REPORTS_DOC], [key]: Date.now() };
  write('ygg.tombs', tombs);
  reportsStore.set((prev) => prev.filter((r) => r.key !== key));
  onDirty(REPORTS_DOC);
}

/* ---------- Sync documents ---------- */

const scoped = [watch, ratings, recent];

/** Every document this device knows about, and how to read and write each one. */
export const syncDocs = {
  list(): string[] {
    const ids = ['settings', 'halls', REPORTS_DOC];
    for (const h of hallsListStore.get()) for (const s of scoped) ids.push(`${s.prefix}:${h.id}`);
    return ids;
  },
  read(id: string): unknown {
    if (id === 'settings') {
      const { services, language } = settingsStore.get();
      return { services, language };
    }
    if (id === 'halls') return hallsListStore.get();
    if (id === REPORTS_DOC) return { items: reportsStore.get(), removed: tombs[id] ?? {} };
    const [prefix, hall] = id.split(':');
    const items = scoped.find((s) => s.prefix === prefix)?.store.get()[hall];
    return { items: items ?? (prefix === 'ratings' ? {} : []), removed: tombs[id] ?? {} };
  },
  /** Lists merge title by title; settings and the Hall list take the newest version. */
  isMerged: (id: string) => id.includes(':'),
  hasData(id: string): boolean {
    const v = syncDocs.read(id);
    if (id === 'settings' || id === 'halls') return v !== undefined;
    const items = (v as { items: unknown }).items;
    return Array.isArray(items) ? items.length > 0 : !!items && Object.keys(items as object).length > 0;
  },
  write(id: string, value: unknown) {
    if (id === 'settings') {
      settingsStore.apply({ ...settingsStore.get(), ...(value as Partial<Settings>), onboarded: true });
      return;
    }
    if (id === 'halls') {
      const list = Array.isArray(value) ? (value as Hall[]) : [];
      // The household Halls always exist, whatever arrives; their saved details (like a picture) are kept.
      const merged = [
        ...DEFAULT_HALLS.map((d) => ({ ...d, ...(list.find((h) => h.id === d.id) ?? {}) })),
        ...list.filter((h) => !DEFAULT_HALLS.some((d) => d.id === h.id)),
      ];
      hallsListStore.apply(merged);
      return;
    }
    if (id === REPORTS_DOC) {
      const doc = value as { items: Report[] | null; removed: Record<string, number> };
      tombs[id] = doc.removed ?? {};
      write('ygg.tombs', tombs);
      reportsStore.apply(Array.isArray(doc.items) ? doc.items : []);
      return;
    }
    const [prefix, hall] = id.split(':');
    const s = scoped.find((x) => x.prefix === prefix) as { store: { get: () => Record<string, unknown>; apply: (v: Record<string, unknown>) => void } } | undefined;
    const doc = value as { items: unknown; removed: Record<string, number> };
    if (s) s.store.apply({ ...s.store.get(), [hall]: doc.items });
    tombs[id] = doc.removed ?? {};
    write('ygg.tombs', tombs);
  },
};
