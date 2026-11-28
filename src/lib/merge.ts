// Merging lists between devices title by title, so no device's additions are ever lost.
// A document for watch/ratings/recent travels as { items, removed }: items as the app stores them,
// removed = { titleKey: whenRemoved }. A title is kept if it was added/changed after it was last removed.
// (The same logic runs on the server in api/state.ts.)

export interface MergeDoc {
  items: unknown;
  removed: Record<string, number>;
}

type Entry = { key: string; ts: number; item: unknown };

function entries(prefix: string, items: unknown): Entry[] {
  if (!items) return [];
  if (prefix === 'ratings') {
    return Object.values(items as Record<string, { key: string; at: number }>).map((r) => ({ key: r.key, ts: r.at ?? 0, item: r }));
  }
  return (items as { key: string; addedAt: number }[]).map((r) => ({ key: r.key, ts: r.addedAt ?? 0, item: r }));
}

/** Accepts the current shape, or a plain list/record from before merging existed. */
export function asDoc(value: unknown): MergeDoc {
  if (value && typeof value === 'object' && 'items' in (value as object) && 'removed' in (value as object)) return value as MergeDoc;
  return { items: value ?? null, removed: {} };
}

export function mergeDocs(prefix: string, a: unknown, b: unknown): MergeDoc {
  const x = asDoc(a);
  const y = asDoc(b);
  const removed: Record<string, number> = { ...x.removed };
  for (const [k, t] of Object.entries(y.removed)) removed[k] = Math.max(removed[k] ?? 0, t);
  const best = new Map<string, Entry>();
  for (const e of [...entries(prefix, x.items), ...entries(prefix, y.items)]) {
    const cur = best.get(e.key);
    if (!cur || e.ts > cur.ts) best.set(e.key, e);
  }
  const alive = [...best.values()].filter((e) => e.ts > (removed[e.key] ?? 0)).sort((p, q) => q.ts - p.ts);
  // Forget removals older than 180 days, except undone "not there" reports: forgetting those would bring back
  // a built-in report the household had undone.
  const cutoff = Date.now() - 180 * 86400000;
  if (prefix !== 'reports') for (const [k, t] of Object.entries(removed)) if (t < cutoff) delete removed[k];
  const items =
    prefix === 'ratings'
      ? Object.fromEntries(alive.map((e) => [e.key, e.item]))
      : prefix === 'recent'
        ? alive.slice(0, 30).map((e) => e.item)
        : alive.map((e) => e.item);
  return { items, removed };
}

export const sameDoc = (a: MergeDoc, b: MergeDoc) => JSON.stringify(a) === JSON.stringify(b);
