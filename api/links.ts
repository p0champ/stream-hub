// Exact per-service links for a title.
// Client calls: /api/links?type=movie&id=438631&title=Dune  →  { "netflix": "https://www.netflix.com/title/…", … }
// - Wikidata (CC0 open data), by TMDB ID: partial coverage, best for Netflix, Disney+ and Apple TV.
// - JustWatch's German catalog, by title and TMDB ID: the exact HBO Max page of each title in Germany, so HBO Max's
//   TV app opens the film rather than its search screen. Preferred for HBO Max.
// - With home=<country>: which services stream it there right now (`streaming`: JustWatch package IDs, the same as
//   TMDB's provider IDs), so the title page names only services that really have it as "elsewhere".
// Without a link the app falls back to each service's search.

type ServiceId = 'netflix' | 'prime' | 'disney' | 'hbomax' | 'appletv' | 'canal' | 'viaplay';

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

/** JustWatch package IDs (the same as TMDB's provider IDs) that count as each service's subscription. */
const PACKAGES: Record<ServiceId, number[]> = {
  netflix: [8, 1796, 175],
  prime: [9, 119, 2100],
  disney: [337],
  hbomax: [1899],
  appletv: [350],
  canal: [381],
  viaplay: [76],
};
const COUNTRY = /^[A-Z]{2}$/;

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

/** JustWatch's answer for a title search in one country (its offers there), or [] if it can't be had. */
async function justWatch(country: string, type: 'movie' | 'tv', title: string): Promise<JustWatchNode[]> {
  const query = `query($q: String!, $types: [ObjectType!], $country: Country!) {
    popularTitles(country: $country, first: 8, filter: { searchQuery: $q, objectTypes: $types }) {
      edges { node { objectType content(country: $country, language: "en") { externalIds { tmdbId } }
        offers(country: $country, platform: WEB) { monetizationType package { packageId } standardWebURL } } }
    }
  }`;
  try {
    const res = await fetch('https://apis.justwatch.com/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: { q: title, types: [type === 'movie' ? 'MOVIE' : 'SHOW'], country } }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: { popularTitles?: { edges?: { node: JustWatchNode }[] } } };
    return (data.data?.popularTitles?.edges ?? []).map((e) => e.node);
  } catch {
    return [];
  }
}

async function hboMaxLink(type: 'movie' | 'tv', id: string, title: string): Promise<string | null> {
  return hboMaxFromJustWatch(await justWatch('DE', type, title), type, id);
}

/**
 * Exact links for realms read from another country's catalog (Canal+ in France, Viaplay in Denmark, Netflix in
 * Brazil): each service's streaming offer there, from JustWatch, as its web address (HBO Max: its page link).
 */
export function linksFromJustWatch(nodes: JustWatchNode[], type: 'movie' | 'tv', id: string, services: ServiceId[]): Partial<Record<ServiceId, string>> {
  const node = nodes.find((n) => n.objectType === (type === 'movie' ? 'MOVIE' : 'SHOW') && n.content?.externalIds?.tmdbId === id);
  const out: Partial<Record<ServiceId, string>> = {};
  for (const svc of services) {
    if (svc === 'hbomax') {
      const h = hboMaxFromJustWatch(nodes, type, id);
      if (h) out.hbomax = h;
      continue;
    }
    const offer = (node?.offers ?? []).find(
      (o) => PACKAGES[svc].includes(o.package?.packageId ?? -1) && ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType) && /^https:\/\//.test(o.standardWebURL ?? ''),
    );
    // The address without JustWatch's tracking parameters.
    if (offer?.standardWebURL) out[svc] = offer.standardWebURL.split('?')[0];
  }
  return out;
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
  // Realms read from other countries: where=canal:FR,viaplay:DK (at most three countries).
  const where = new Map<string, ServiceId[]>();
  for (const pair of (url.searchParams.get('where') ?? '').split(',')) {
    const [svc, country] = pair.split(':');
    if (svc in PACKAGES && COUNTRY.test(country ?? '') && (where.has(country) || where.size < 3)) where.set(country, [...(where.get(country) ?? []), svc as ServiceId]);
  }
  const abroad = Promise.all(
    [...where].map(async ([country, services]) => {
      let found = title ? linksFromJustWatch(await justWatch(country, type, title), type, id, services) : {};
      if (!Object.keys(found).length && original && original !== title) found = linksFromJustWatch(await justWatch(country, type, original), type, id, services);
      return found;
    }),
  ).then((all) => Object.assign({}, ...all) as Partial<Record<ServiceId, string>>);

  // What streams it in the Hall's country right now, from JustWatch (null if the title can't be found there).
  const home = url.searchParams.get('home') ?? '';
  const streaming: Promise<number[] | null> = (async () => {
    if (!COUNTRY.test(home)) return null;
    for (const q of [title, original].filter((x, i, all) => x && all.indexOf(x) === i)) {
      const node = (await justWatch(home, type, q)).find((n) => n.objectType === (type === 'movie' ? 'MOVIE' : 'SHOW') && n.content?.externalIds?.tmdbId === id);
      if (node)
        return [...new Set((node.offers ?? []).filter((o) => ['FLATRATE', 'ADS', 'FREE'].includes(o.monetizationType)).map((o) => o.package?.packageId ?? 0))].filter(Boolean);
    }
    return null;
  })();
  const withStreaming = async (links: Record<string, unknown>) => {
    const s = await streaming;
    return s ? { ...links, streaming: s } : links;
  };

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
      const more = await withStreaming({ ...(h ? { hbomax: h } : {}), ...(await abroad) });
      return Object.keys(more).length ? json(200, more, 'public, max-age=3600, s-maxage=21600') : json(502, { error: `Wikidata answered ${res.status}` });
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
    // A realm read from another country takes that country's link (the German one may not exist there).
    Object.assign(links, await abroad);
    return json(200, await withStreaming(links), 'public, max-age=3600, s-maxage=21600');
  } catch {
    const h = await hbo;
    const more = await withStreaming({ ...(h ? { hbomax: h } : {}), ...(await abroad) });
    return Object.keys(more).length ? json(200, more, 'public, max-age=3600, s-maxage=21600') : json(502, { error: 'Could not reach Wikidata' });
  }
}

export async function GET(request: Request): Promise<Response> {
  return exactLinks(new URL(request.url));
}
