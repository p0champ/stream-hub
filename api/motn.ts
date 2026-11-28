// The nightly sync's way to the Streaming Availability API without its own copy of the key: GitHub Actions
// proves who it is with a short-lived OIDC token, and this function adds the key (kept only in this server's
// environment). Only the two read-only endpoints the sync uses are allowed.
// Sync calls: /api/motn?path=/changes&country=de&…  with  Authorization: Bearer <GitHub OIDC token>

// Self-contained on purpose: Vercel functions here don't share code files (see api/state.ts).

const MOTN_API = 'https://api.movieofthenight.com/v4';
const motnKey = () => process.env.MOTN_API_KEY;

function json(status: number, body: unknown, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

/* ---------- GitHub Actions OIDC: lets the nightly sync use the key without a copy of it in GitHub ---------- */

export const OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const OIDC_AUDIENCE = 'yggdrasil-sync';
export const OIDC_REPOSITORY = 'p0champ/stream-hub';

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const b64urlJson = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

interface Jwk {
  kid?: string;
  kty: string;
  n?: string;
  e?: string;
}

let jwksCache: { at: number; keys: Jwk[] } | undefined;
async function githubKeys(fetchJwks: () => Promise<Jwk[]>, kid?: string): Promise<Jwk[]> {
  const age = jwksCache ? Date.now() - jwksCache.at : Infinity;
  // Refresh hourly, or sooner (at most once a minute) when a token names a key we don't have: GitHub rotated.
  const unknownKid = !!kid && !!jwksCache && !jwksCache.keys.some((k) => k.kid === kid);
  if (age > 3600_000 || (unknownKid && age > 60_000)) jwksCache = { at: Date.now(), keys: await fetchJwks() };
  return jwksCache!.keys;
}

const defaultJwks = async (): Promise<Jwk[]> => {
  const res = await fetch(`${OIDC_ISSUER}/.well-known/jwks`);
  if (!res.ok) throw new Error(`GitHub keys answered ${res.status}`);
  return ((await res.json()) as { keys: Jwk[] }).keys;
};

/** True only for a valid, unexpired token GitHub Actions issued to a workflow in this repository, for this audience. */
export async function isOwnWorkflow(
  authorization: string | null,
  opts: { fetchJwks?: () => Promise<Jwk[]>; nowS?: number } = {},
): Promise<boolean> {
  try {
    const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const parts = token?.split('.');
    if (!parts || parts.length !== 3) return false;
    const [h, p, sig] = parts;
    const header = b64urlJson(h) as { alg?: string; kid?: string };
    const claims = b64urlJson(p) as { iss?: string; aud?: string | string[]; repository?: string; exp?: number; nbf?: number };
    const now = opts.nowS ?? Date.now() / 1000;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (header.alg !== 'RS256' || claims.iss !== OIDC_ISSUER || !aud.includes(OIDC_AUDIENCE)) return false;
    if ((claims.repository ?? '').toLowerCase() !== OIDC_REPOSITORY) return false;
    if (!claims.exp || claims.exp < now || (claims.nbf && claims.nbf > now + 60)) return false;
    const jwk = (await githubKeys(opts.fetchJwks ?? defaultJwks, header.kid)).find((k) => k.kid === header.kid && k.kty === 'RSA');
    if (!jwk?.n || !jwk.e) return false;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}

/** Only for tests: forget cached GitHub keys, or make them look older than they are. */
export const resetKeyCache = (ageMs?: number) => {
  if (ageMs !== undefined && jwksCache) jwksCache.at = Date.now() - ageMs;
  else jwksCache = undefined;
};

const ALLOWED = new Set(['/changes', '/shows/search/filters']);

export async function proxyMotn(url: URL, authorization: string | null, verifyOpts?: Parameters<typeof isOwnWorkflow>[1]): Promise<Response> {
  // Who's asking comes first: strangers learn nothing, and the sync can prove its sign-in works before the key exists.
  if (!(await isOwnWorkflow(authorization, verifyOpts))) return json(401, { error: 'Only this repository’s own workflows may use this' });
  const key = motnKey();
  if (!key) return json(503, { error: 'MOTN_API_KEY is not set on the server' });
  const path = url.searchParams.get('path') ?? '';
  // Lets the sync check, at no cost to the quota, that the key is here and it's allowed in.
  if (path === '/ping') return json(200, { ok: true });
  if (!ALLOWED.has(path)) return json(400, { error: 'Path not allowed' });
  const upstream = new URL(`${MOTN_API}${path}`);
  url.searchParams.forEach((value, name) => name !== 'path' && upstream.searchParams.set(name, value));
  try {
    const res = await fetch(upstream, { headers: { 'X-API-Key': key } });
    // Pass the quota headers on, so the sync can pace itself.
    const headers: Record<string, string> = {};
    res.headers.forEach((value, name) => {
      if (/ratelimit/i.test(name)) headers[name] = value;
    });
    return new Response(await res.text(), { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
  } catch {
    return json(502, { error: 'Could not reach Streaming Availability' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return proxyMotn(new URL(request.url), request.headers.get('authorization'));
}
