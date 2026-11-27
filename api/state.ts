// Shared household state (Halls, Heimdall's Watch, ratings, history, settings) for every device.
// Stored in Upstash Redis (Vercel → Storage → Upstash for Redis, free tier). GET returns every document;
// POST stores one, keeping whichever version is newer.

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const HASH = 'ygg:state';
const DOC_ID = /^(settings|halls|(watch|ratings|recent):[a-z0-9-]{1,40})$/;
const MAX_BYTES = 256 * 1024;

// Local development without Redis: an in-memory stand-in.
const memory: Map<string, string> = ((globalThis as { __yggState?: Map<string, string> }).__yggState ??= new Map());
const useMemory = () => !URL_ && process.env.YGG_STATE_MEMORY === '1';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

async function redis(command: (string | number)[]): Promise<unknown> {
  const res = await fetch(URL_!, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`Redis answered ${res.status}`);
  return ((await res.json()) as { result: unknown }).result;
}

async function getAll(): Promise<Record<string, string>> {
  if (useMemory()) return Object.fromEntries(memory);
  const flat = (await redis(['HGETALL', HASH])) as string[];
  const out: Record<string, string> = {};
  for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1];
  return out;
}

async function getOne(id: string): Promise<string | null> {
  if (useMemory()) return memory.get(id) ?? null;
  return (await redis(['HGET', HASH, id])) as string | null;
}

async function setOne(id: string, value: string) {
  if (useMemory()) memory.set(id, value);
  else await redis(['HSET', HASH, id, value]);
}

export async function handleState(request: Request): Promise<Response> {
  if (!URL_ && !useMemory()) return json(503, { error: 'Sync storage is not set up yet' });
  try {
    if (request.method === 'GET') {
      const raw = await getAll();
      const docs: Record<string, unknown> = {};
      for (const [id, value] of Object.entries(raw)) {
        try {
          docs[id] = JSON.parse(value);
        } catch {
          /* skip a damaged entry */
        }
      }
      return json(200, { docs });
    }
    if (request.method === 'POST') {
      const text = await request.text();
      if (text.length > MAX_BYTES) return json(413, { error: 'Too large' });
      const { key, value, t } = JSON.parse(text) as { key: string; value: unknown; t: number };
      if (!DOC_ID.test(key) || typeof t !== 'number') return json(400, { error: 'Bad document' });
      const existing = await getOne(key);
      const existingT = existing ? (JSON.parse(existing) as { t: number }).t : 0;
      if (existingT > t) return json(200, { ok: true, kept: 'newer' });
      await setOne(key, JSON.stringify({ v: value, t }));
      return json(200, { ok: true });
    }
    return json(405, { error: 'Method not allowed' });
  } catch (e) {
    return json(502, { error: (e as Error).message });
  }
}

export const GET = handleState;
export const POST = handleState;
