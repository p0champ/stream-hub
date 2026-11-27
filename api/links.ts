// Exact per-service links for a title, looked up for free in Wikidata (CC0 open data) by TMDB ID.
// Client calls: /api/links?type=movie&id=438631  →  { "netflix": "https://www.netflix.com/watch/…", … }
// Coverage is partial (best for Netflix, Disney+ and Apple TV); the app falls back to each service's search.

type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv';

/** Wikidata property → how to turn its value into a link. First match per service wins. */
const PROPS: { prop: string; service: ServiceId; types: ('movie' | 'tv')[]; url: (v: string) => string }[] = [
  { prop: 'P1874', service: 'netflix', types: ['movie', 'tv'], url: (v) => `https://www.netflix.com/watch/${v}` },
  { prop: 'P13902', service: 'disney', types: ['movie', 'tv'], url: (v) => `https://www.disneyplus.com/browse/${v}` },
  { prop: 'P7595', service: 'disney', types: ['movie'], url: (v) => `https://www.disneyplus.com/movies/-/${v}` },
  { prop: 'P7596', service: 'disney', types: ['tv'], url: (v) => `https://www.disneyplus.com/series/-/${v}` },
  { prop: 'P9586', service: 'appletv', types: ['movie'], url: (v) => `https://tv.apple.com/de/movie/${v}` },
  { prop: 'P9751', service: 'appletv', types: ['tv'], url: (v) => `https://tv.apple.com/de/show/${v}` },
  { prop: 'P8298', service: 'hbomax', types: ['movie', 'tv'], url: (v) => `https://play.hbomax.com/${v}` },
  { prop: 'P14440', service: 'prime', types: ['movie', 'tv'], url: (v) => `https://www.primevideo.com/detail/${v}?autoplay=1` },
  { prop: 'P8055', service: 'prime', types: ['movie', 'tv'], url: (v) => `https://www.primevideo.com/detail/${v}?autoplay=1` },
];

const SAFE_VALUE = /^[\w:./-]+$/;

function json(status: number, body: unknown, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': cache },
  });
}

export async function exactLinks(url: URL): Promise<Response> {
  const type = url.searchParams.get('type');
  const id = url.searchParams.get('id') ?? '';
  if ((type !== 'movie' && type !== 'tv') || !/^\d{1,9}$/.test(id)) return json(400, { error: 'Bad type or id' });

  const tmdbProp = type === 'movie' ? 'P4947' : 'P4983';
  const props = PROPS.filter((p) => p.types.includes(type));
  const query = `SELECT ?prop ?value WHERE {
    ?item wdt:${tmdbProp} "${id}".
    VALUES ?prop { ${[...new Set(props.map((p) => `wdt:${p.prop}`))].join(' ')} }
    ?item ?prop ?value.
  }`;

  try {
    const res = await fetch(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, {
      headers: {
        accept: 'application/sparql-results+json',
        'user-agent': 'Yggdrasil/0.1 (personal streaming catalog)',
      },
    });
    if (!res.ok) return json(502, { error: `Wikidata answered ${res.status}` });
    const data = (await res.json()) as { results: { bindings: { prop: { value: string }; value: { value: string } }[] } };
    const found = new Map(data.results.bindings.map((b) => [b.prop.value.split('/').pop()!, b.value.value]));

    const links: Partial<Record<ServiceId, string>> = {};
    for (const p of props) {
      const value = found.get(p.prop);
      if (value && SAFE_VALUE.test(value) && !links[p.service]) links[p.service] = p.url(value);
    }
    return json(200, links, 'public, max-age=3600, s-maxage=86400');
  } catch {
    return json(502, { error: 'Could not reach Wikidata' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return exactLinks(new URL(request.url));
}
