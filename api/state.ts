// Your progress, notes, saved courses and grades, shared by every device (phone, TV, computer).
// Stored in Upstash Redis (Vercel → Storage → Upstash for Redis, free tier; the same database as Yggdrasil can be
// connected). GET returns everything; POST merges one part in, record by record, keeping the newer of each.

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN

const HASH = 'dt:state'
const PARTS = new Set(['progress', 'saved', 'notes', 'quiz'])
const MAX_BYTES = 900 * 1024

type Rec = { at: number }
type Doc = Record<string, Rec>

const memory: Map<string, string> = ((globalThis as { __dtState?: Map<string, string> }).__dtState ??= new Map())
const useMemory = () => !URL_

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
}

async function redis(command: (string | number)[]): Promise<unknown> {
  const res = await fetch(URL_!, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(command),
  })
  if (!res.ok) throw new Error(`Redis answered ${res.status}`)
  return ((await res.json()) as { result: unknown }).result
}

async function getAll(): Promise<Record<string, string>> {
  if (useMemory()) return Object.fromEntries(memory)
  const flat = ((await redis(['HGETALL', HASH])) as string[]) || []
  const out: Record<string, string> = {}
  for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1]
  return out
}

async function getOne(part: string): Promise<Doc> {
  const raw = useMemory() ? memory.get(part) : ((await redis(['HGET', HASH, part])) as string | null)
  try {
    return raw ? (JSON.parse(raw) as Doc) : {}
  } catch {
    return {}
  }
}

async function setOne(part: string, doc: Doc) {
  const s = JSON.stringify(doc)
  if (useMemory()) memory.set(part, s)
  else await redis(['HSET', HASH, part, s])
}

/** Record by record, the newer `at` wins (deleted notes are kept as tombstones so a deletion syncs too). */
export function mergeDoc(a: Doc, b: Doc): Doc {
  const out: Doc = { ...a }
  for (const [k, v] of Object.entries(b)) {
    if (!v || typeof v.at !== 'number') continue
    if (!out[k] || out[k].at < v.at) out[k] = v
  }
  return out
}

export async function handleState(request: Request): Promise<Response> {
  try {
    if (request.method === 'GET') {
      const raw = await getAll()
      const parts: Record<string, Doc> = {}
      for (const [k, v] of Object.entries(raw)) {
        try {
          parts[k] = JSON.parse(v)
        } catch {
          /* skip a damaged part */
        }
      }
      return json(200, { parts, storage: useMemory() ? 'memory' : 'redis' })
    }
    if (request.method === 'POST') {
      const text = await request.text()
      if (text.length > MAX_BYTES) return json(413, { error: 'Too large' })
      const { part, doc } = JSON.parse(text) as { part: string; doc: Doc }
      if (!PARTS.has(part) || !doc || typeof doc !== 'object') return json(400, { error: 'Bad part' })
      const merged = mergeDoc(await getOne(part), doc)
      await setOne(part, merged)
      return json(200, { ok: true, doc: merged })
    }
    return json(405, { error: 'Method not allowed' })
  } catch (e) {
    return json(502, { error: (e as Error).message })
  }
}

export const GET = handleState
export const POST = handleState
