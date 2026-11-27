import { useSyncExternalStore } from 'react';
import { setOnDirty, syncDocs } from './store';

// Keeps every device in step: local changes are sent to /api/state, other devices' changes are pulled in.
// Each document carries the time it was last changed; the newest version wins.

type Status = 'starting' | 'synced' | 'syncing' | 'offline' | 'not-set-up';

const TIMES_KEY = 'ygg.sync.times';
let times: Record<string, number> = {};
try {
  times = JSON.parse(localStorage.getItem(TIMES_KEY) ?? '{}');
} catch {
  times = {};
}
const saveTimes = () => {
  try {
    localStorage.setItem(TIMES_KEY, JSON.stringify(times));
  } catch {
    /* ignore */
  }
};

let status: Status = 'starting';
const listeners = new Set<() => void>();
const setStatus = (s: Status) => {
  status = s;
  listeners.forEach((l) => l());
};

const queue = new Set<string>();
let pushTimer: number | undefined;
let pushing = false;

function markDirty(id: string) {
  times[id] = Date.now();
  saveTimes();
  queue.add(id);
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(push, 500);
}

async function push() {
  if (pushing || status === 'not-set-up' || !queue.size) return;
  pushing = true;
  setStatus('syncing');
  const ids = [...queue];
  queue.clear();
  try {
    for (const id of ids) {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: id, value: syncDocs.read(id) ?? null, t: times[id] ?? Date.now() }),
      });
      if (res.status === 503) {
        setStatus('not-set-up');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
    }
    setStatus('synced');
  } catch {
    ids.forEach((id) => queue.add(id));
    setStatus('offline');
    pushTimer = window.setTimeout(push, 15000);
  } finally {
    pushing = false;
  }
}

async function pull() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.status === 503) {
      setStatus('not-set-up');
      return;
    }
    if (!res.ok) throw new Error(String(res.status));
    const { docs } = (await res.json()) as { docs: Record<string, { v: unknown; t: number }> };
    // Newer on the server: take it. (Halls first, so their documents exist.)
    const ids = Object.keys(docs).sort((a, b) => (a === 'halls' ? -1 : b === 'halls' ? 1 : 0));
    for (const id of ids) {
      if (docs[id].t > (times[id] ?? 0) && !queue.has(id)) {
        syncDocs.write(id, docs[id].v);
        times[id] = docs[id].t;
      }
    }
    // Newer here, or the server doesn't have it yet: send it.
    for (const id of syncDocs.list()) {
      if ((times[id] ?? 0) > (docs[id]?.t ?? 0)) queue.add(id);
    }
    saveTimes();
    if (queue.size) await push();
    else setStatus('synced');
  } catch {
    setStatus('offline');
  }
}

export function startSync() {
  // Anything saved before sync existed counts as a (very old) change, so it's uploaded only if the
  // server has nothing for it yet.
  for (const id of syncDocs.list()) if (times[id] === undefined && syncDocs.hasData(id)) times[id] = 1;
  saveTimes();
  setOnDirty(markDirty);
  pull();
  window.setInterval(() => document.visibilityState === 'visible' && pull(), 30000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pull());
  window.addEventListener('focus', () => pull());
  window.addEventListener('online', () => pull());
}

export function useSyncStatus(): Status {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}
