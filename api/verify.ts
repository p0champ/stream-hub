// Live check of one title in the second source (Streaming Availability), for when the nightly check hasn't
// reached it yet. Client calls: /api/verify?type=movie&id=269 → { services: { netflix: { l, p } … } }
// Answers are cached for 12 hours, and at most LIMIT fresh lookups are made a day, to protect the API quota.

// Self-contained on purpose: Vercel functions here don't share code files (see api/state.ts).

const MOTN_API = 'https://api.movieofthenight.com/v4';
const motnKey = () => process.env.MOTN_API_KEY;

function json(status: number, body: unknown, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

export type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv';
/** Streaming Availability service id → Yggdrasil service id. */
export const SERVICE: Record<string, ServiceId> = { netflix: 'netflix', prime: 'prime', disney: 'disney', hbo: 'hbomax', apple: 'appletv' };

export interface StreamingOption {
  service: { id: string };
  type: string;
  addon?: unknown;
  link?: string;
  videoLink?: string;
}

/** What one service has for the title in Germany, as part of the subscription (no add-on channels, no rent/buy). */
export function servicesIn(options: StreamingOption[] | undefined): Partial<Record<ServiceId, { l: string; p: string | null }>> {
  const out: Partial<Record<ServiceId, { l: string; p: string | null }>> = {};
  for (const o of options ?? []) {
    const svc = SERVICE[o.service?.id];
    if (!svc || o.type !== 'subscription' || o.addon || !o.link || out[svc]) continue;
    // Disney+ play links reuse the page ID and can start a different film; keep only the title page there.
    out[svc] = { l: o.link, p: svc === 'disney' ? null : (o.videoLink ?? null) };
  }
  return out;
}

/* ---------- A small daily counter in the household's Redis (if configured), to cap live lookups ---------- */

export async function countToday(name: string): Promise<number | null> {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const key = `ygg:${name}:${new Date().toISOString().slice(0, 10)}`;
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, 172800],
      ]),
    });
    if (!res.ok) return null;
    const [incr] = (await res.json()) as { result: number }[];
    return incr?.result ?? null;
  } catch {
    return null;
  }
}


const LIMIT = 40;
const CACHE = 'public, max-age=3600, s-maxage=43200';

export async function verifyTitle(url: URL): Promise<Response> {
  const type = url.searchParams.get('type');
  const id = url.searchParams.get('id') ?? '';
  if ((type !== 'movie' && type !== 'tv') || !/^\d{1,9}$/.test(id)) return json(400, { error: 'Bad type or id' });
  const key = motnKey();
  if (!key) return json(503, { error: 'The second check is not set up' });
  const used = await countToday('verify');
  // On the live site the cap must be countable; if it can't be, don't risk the quota the nightly check needs.
  if (used === null && process.env.VERCEL) return json(503, { error: 'Live checks are paused (the daily count is unavailable)' });
  if (used !== null && used > LIMIT) return json(429, { error: 'Daily limit for live checks reached' });

  try {
    const res = await fetch(`${MOTN_API}/shows/${encodeURIComponent(`${type}/${id}`)}?country=de&series_granularity=show`, {
      headers: { 'X-API-Key': key },
    });
    // Not in the second source at all: it isn't on any of the services there.
    if (res.status === 404) return json(200, { services: {}, checkedAt: Math.floor(Date.now() / 1000) }, CACHE);
    if (!res.ok) return json(502, { error: `Streaming Availability answered ${res.status}` });
    const show = (await res.json()) as { streamingOptions?: Record<string, StreamingOption[]> };
    return json(200, { services: servicesIn(show.streamingOptions?.de), checkedAt: Math.floor(Date.now() / 1000) }, CACHE);
  } catch {
    return json(502, { error: 'Could not reach Streaming Availability' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return verifyTitle(new URL(request.url));
}
