// Server-side proxy to TMDB so the API token never reaches the browser.
// Runs as a Vercel function in production and as Vite middleware in dev.
// Client calls: /api/tmdb?path=/discover/movie&watch_region=DE&...

const ALLOWED: RegExp[] = [
  /^\/discover\/(movie|tv)$/,
  /^\/search\/multi$/,
  /^\/(movie|tv)\/\d+$/,
  /^\/(movie|tv)\/\d+\/watch\/providers$/,
  /^\/tv\/\d+\/season\/\d+$/,
  /^\/(movie|tv)\/\d+\/recommendations$/,
  /^\/(movie|tv)\/\d+\/images$/,
  /^\/genre\/(movie|tv)\/list$/,
  /^\/watch\/providers\/(movie|tv)$/,
  /^\/trending\/(all|movie|tv)\/(day|week)$/,
];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export async function proxyTmdb(url: URL, token: string | undefined): Promise<Response> {
  if (!token) return json(500, { error: 'TMDB_TOKEN is not set on the server' });
  const path = url.searchParams.get('path') ?? '';
  if (!ALLOWED.some((re) => re.test(path))) return json(400, { error: 'Path not allowed' });

  const upstream = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.forEach((value, key) => {
    if (key !== 'path') upstream.searchParams.set(key, value);
  });

  try {
    const res = await fetch(upstream, {
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': res.ok ? 'public, max-age=600, s-maxage=3600' : 'no-store',
      },
    });
  } catch {
    return json(502, { error: 'Could not reach TMDB' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return proxyTmdb(new URL(request.url), process.env.TMDB_TOKEN);
}
