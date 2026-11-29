// Exact per-service links for a title.
// Client calls: /api/links?type=movie&id=438631&title=Dune  →  { "netflix": "https://www.netflix.com/title/…", … }
// - Wikidata (CC0 open data), by TMDB ID: partial coverage, best for Netflix, Disney+ and Apple TV.
// - JustWatch's German catalog, by title and TMDB ID: the exact HBO Max page of each title in Germany, so HBO Max's
//   TV app opens the film rather than its search screen. Preferred for HBO Max.
// Without a link the app falls back to each service's search.

type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv';

/**
 * Wikidata property → how to turn its value into a link. First match per service wins.
 * Only formats that point at one exact title in Germany are used; anything legacy or regional is left out,
 * so the app falls back to the service's own search rather than risk opening the wrong title:
 * - Disney+: only current entity IDs (legacy pre-2024 movie/series IDs can resolve to other titles).
 * - HBO Max: only current movie/show IDs (old urn:hbo and other formats are from the previous app).
 * - Prime Video: none (Wikidata's ASINs are often US store items; the nightly German data covers Prime).
 */
const PROPS: { prop: string; service: ServiceId; types: ('movie' | 'tv')[]; url: (v: string) => string | null }[] = [
  { prop: 'P1874', service: 'netflix', types: ['movie', 'tv'], url: (v) => (/^\d{5,10}$/.test(v) ? `https://www.netflix.com/title/${v}` : null) },
  { prop: 'P13902', service: 'disney', types: ['movie', 'tv'], url: (v) => (/^entity-[0-9a-f-]{36}$/.test(v) ? `https://www.disneyplus.com/browse/${v}` : null) },
  { prop: 'P9586', service: 'appletv', types: ['movie'], url: (v) => (/^umc\.cmc\.\w+$/.test(v) ? `https://tv.apple.com/de/movie/${v}` : null) },
  { prop: 'P9751', service: 'appletv', types: ['tv'], url: (v) => (/^umc\.cmc\.\w+$/.test(v) ? `https://tv.apple.com/de/show/${v}` : null) },
  { prop: 'P8298', service: 'hbomax', types: ['movie', 'tv'], url: (v) => (/^(movie|show)\/[0-9a-f-]{36}$/.test(v) ? `https://play.hbomax.com/${v}` : null) },
];

const SAFE_VALUE = /^[\w:./-]+$/;

/** JustWatch's provider ID for HBO Max (the same as TMDB's). */
const JUSTWATCH_HBOMAX = 1899;

interface JustWatchNode {
  objectType: string;
  content: { externalIds: { tmdbId: string | null } | null } | null;
  offers: { monetizationType: string; package: { packageId: number } | null; standardWebURL: string | null }[] | null;
}

/**
 * The HBO Max page of this title (in Germany), from JustWatch's answer: its streaming offer's web address, e.g.
 * https://www.hbomax.com/de/en/movie/<id> or …/show/<id>/s1/e1-…/<episode>, as https://play.hbomax.com/movie/<id>.
 */
export function hboMaxFromJustWatch(nodes: JustWatchNode[], type: 'movie' | 'tv', id: string): string | null {
  const node = nodes.find((n) => n.objectType === (type === 'movie' ? 'MOVIE' : 'SHOW') && n.content?.externalIds?.tmdbId === id);
  for (const o of node?.offers ?? []) {
    if (o.package?.packageId !== JUSTWATCH_HBOMAX || !['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType)) continue;
    const m = /^https:\/\/(?:[\w-]+\.)*(?:hbomax|max)\.com\/(?:[a-z]{2}\/[a-z]{2}\/)?(movie|show|mini-series)\/([0-9a-f-]{36})(?:[/?#]|$)/.exec(o.standardWebURL ?? '');
    if (m) return `https://play.hbomax.com/${m[1]}/${m[2]}`;
  }
  return null;
}

async function hboMaxLink(type: 'movie' | 'tv', id: string, title: string): Promise<string | null> {
  const query = `query($q: String!, $types: [ObjectType!]) {
    popularTitles(country: DE, first: 8, filter: { searchQuery: $q, objectTypes: $types }) {
      edges { node { objectType content(country: DE, language: "de") { externalIds { tmdbId } }
        offers(country: DE, platform: WEB) { monetizationType package { packageId } standardWebURL } } }
    }
  }`;
  try {
    const res = await fetch('https://apis.justwatch.com/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: { q: title, types: [type === 'movie' ? 'MOVIE' : 'SHOW'] } }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { popularTitles?: { edges?: { node: JustWatchNode }[] } } };
    return hboMaxFromJustWatch((data.data?.popularTitles?.edges ?? []).map((e) => e.node), type, id);
  } catch {
    return null;
  }
}

function json(status: number, body: unknown, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': cache },
  });
}

export async function exactLinks(url: URL): Promise<Response> {
  const type = url.searchParams.get('type');
  const id = url.searchParams.get('id') ?? '';
  const title = (url.searchParams.get('title') ?? '').trim().slice(0, 200);
  const original = (url.searchParams.get('original') ?? '').trim().slice(0, 200);
  if ((type !== 'movie' && type !== 'tv') || !/^\d{1,9}$/.test(id)) return json(400, { error: 'Bad type or id' });
  // HBO Max from JustWatch, alongside Wikidata.
  const hbo = (async () => {
    const found = title ? await hboMaxLink(type, id, title) : null;
    return found ?? (original && original !== title ? hboMaxLink(type, id, original) : null);
  })();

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
    if (!res.ok) {
      const h = await hbo;
      return h ? json(200, { hbomax: h }, 'public, max-age=3600, s-maxage=86400') : json(502, { error: `Wikidata answered ${res.status}` });
    }
    const data = (await res.json()) as { results: { bindings: { prop: { value: string }; value: { value: string } }[] } };
    const found = new Map(data.results.bindings.map((b) => [b.prop.value.split('/').pop()!, b.value.value]));

    const links: Partial<Record<ServiceId, string>> = {};
    for (const p of props) {
      const value = found.get(p.prop);
      const url = value && SAFE_VALUE.test(value) ? p.url(value) : null;
      if (url && !links[p.service]) links[p.service] = url;
    }
    const h = await hbo;
    if (h) links.hbomax = h;
    return json(200, links, 'public, max-age=3600, s-maxage=86400');
  } catch {
    const h = await hbo;
    return h ? json(200, { hbomax: h }, 'public, max-age=3600, s-maxage=86400') : json(502, { error: 'Could not reach Wikidata' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return exactLinks(new URL(request.url));
}
