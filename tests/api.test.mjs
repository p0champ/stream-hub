// Checks for the server functions around the second check: the live title lookup and the sync's proxy.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { servicesIn, verifyTitle } from '../api/verify.ts';
import { isOwnWorkflow, OIDC_AUDIENCE, OIDC_ISSUER, proxyMotn, resetKeyCache } from '../api/motn.ts';

const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const nowS = Math.floor(Date.now() / 1000);

/** A key pair standing in for GitHub's, and tokens signed with it. */
const pair = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'test-kid' };
const fetchJwks = async () => [jwk];

async function token(claims = {}, header = {}) {
  const h = enc({ alg: 'RS256', kid: 'test-kid', ...header });
  const p = enc({ iss: OIDC_ISSUER, aud: OIDC_AUDIENCE, repository: 'p0champ/stream-hub', exp: nowS + 300, iat: nowS, ...claims });
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`))).toString('base64url');
  return `Bearer ${h}.${p}.${sig}`;
}

test('only this repository’s own GitHub workflows get through', async () => {
  resetKeyCache();
  const ok = (auth) => isOwnWorkflow(auth, { fetchJwks });
  assert.equal(await ok(await token()), true);
  assert.equal(await ok(await token({ repository: 'someone/else' })), false, 'another repository');
  assert.equal(await ok(await token({ aud: 'other' })), false, 'another audience');
  assert.equal(await ok(await token({ iss: 'https://evil.example' })), false, 'another issuer');
  assert.equal(await ok(await token({ exp: nowS - 10 })), false, 'expired');
  assert.equal(await ok(await token({}, { kid: 'unknown' })), false, 'unknown key');
  assert.equal(await ok(await token({}, { alg: 'none' })), false, 'unsigned');
  const good = await token();
  const [h, , sig] = good.slice(7).split('.');
  const forged = `Bearer ${h}.${enc({ iss: OIDC_ISSUER, aud: OIDC_AUDIENCE, repository: 'p0champ/stream-hub', exp: nowS + 9999 })}.${sig}`;
  assert.equal(await ok(forged), false, 'changed claims, old signature');
  assert.equal(await ok(null), false);
  assert.equal(await ok('Bearer nonsense'), false);
});

test('when GitHub starts signing with a new key, the site picks it up instead of refusing', async () => {
  resetKeyCache();
  const oldKeys = async () => [{ ...jwk, kid: 'old-kid' }];
  // A warm server knows only the old key.
  assert.equal(await isOwnWorkflow(await token({}, { kid: 'old-kid' }), { fetchJwks: oldKeys }), true);
  // A token naming a key it doesn't know, moments later: no refetch storm, refused for now.
  assert.equal(await isOwnWorkflow(await token(), { fetchJwks }), false);
  // Once the cached keys are a few minutes old, that token makes it fetch GitHub's keys again.
  resetKeyCache(6 * 60_000);
  assert.equal(await isOwnWorkflow(await token(), { fetchJwks }), true);
});

test('the proxy refuses without the key, without a valid token, and for other endpoints', async () => {
  resetKeyCache();
  const ask = async (path, auth) => (await proxyMotn(new URL(`https://x/api/motn?path=${path}`), auth, { fetchJwks })).status;
  delete process.env.MOTN_API_KEY;
  assert.equal(await ask('/ping', 'Bearer nonsense'), 401, 'strangers are refused before anything else');
  assert.equal(await ask('/ping', await token()), 503, 'signed in, but no key on the site yet');
  process.env.MOTN_API_KEY = 'test-key';
  try {
    assert.equal(await ask('/ping', await token()), 200);
    assert.equal(await ask('/shows/movie%2F1', await token()), 400, 'only the two endpoints the sync uses');
    assert.equal(await ask('/ping', 'Bearer nonsense'), 401);
  } finally {
    delete process.env.MOTN_API_KEY;
  }
});

test('the live check keeps only what the German subscriptions include', () => {
  const options = [
    { service: { id: 'hbo' }, type: 'subscription', link: 'https://play.hbomax.com/movie/a', videoLink: 'https://play.hbomax.com/video/watch/b' },
    { service: { id: 'prime' }, type: 'addon', addon: { id: 'arthaus' }, link: 'https://x' },
    { service: { id: 'apple' }, type: 'rent', link: 'https://y' },
    { service: { id: 'disney' }, type: 'subscription', link: 'https://www.disneyplus.com/browse/entity-1', videoLink: 'https://www.disneyplus.com/video/2' },
    { service: { id: 'mubi' }, type: 'subscription', link: 'https://mubi.com' },
  ];
  assert.deepEqual(servicesIn(options), {
    hbomax: { l: 'https://play.hbomax.com/movie/a', p: 'https://play.hbomax.com/video/watch/b' },
    disney: { l: 'https://www.disneyplus.com/browse/entity-1', p: null },
  });
});

test('the live check asks for German availability of exactly one title and caches the answer', async () => {
  process.env.MOTN_API_KEY = 'test-key';
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), key: init?.headers?.['X-API-Key'] });
    return new Response(JSON.stringify({ streamingOptions: { de: [{ service: { id: 'netflix' }, type: 'subscription', link: 'https://www.netflix.com/title/1' }] } }), { status: 200 });
  };
  try {
    const res = await verifyTitle(new URL('https://x/api/verify?type=movie&id=269'));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).services, { netflix: { l: 'https://www.netflix.com/title/1', p: null } });
    assert.match(res.headers.get('cache-control'), /s-maxage=43200/);
    assert.equal(asked[0].url, 'https://api.movieofthenight.com/v4/shows/movie%2F269?country=de&series_granularity=show');
    assert.equal(asked[0].key, 'test-key');
    assert.equal((await verifyTitle(new URL('https://x/api/verify?type=movie&id=abc'))).status, 400);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MOTN_API_KEY;
  }
  assert.equal((await verifyTitle(new URL('https://x/api/verify?type=movie&id=269'))).status, 503, 'no key: says so');
});

test('HBO Max links come from JustWatch’s German offer, as play.hbomax.com page links', async () => {
  const { hboMaxFromJustWatch } = await import('../api/links.ts');
  const node = (objectType, tmdbId, offers) => ({ objectType, content: { externalIds: { tmdbId } }, offers });
  const hbo = (url, monetizationType = 'FLATRATE') => ({ monetizationType, package: { packageId: 1899 }, standardWebURL: url });
  const id = 'a0c647f6-2a32-4a5d-8659-d4db83a35e3b';
  // A film: the German web address becomes the TV app's page link.
  assert.equal(hboMaxFromJustWatch([node('MOVIE', '62', [hbo(`https://www.hbomax.com/de/en/movie/${id}`)])], 'movie', '62'), `https://play.hbomax.com/movie/${id}`);
  // A series: JustWatch points at the first episode; the link goes to the series.
  assert.equal(
    hboMaxFromJustWatch([node('SHOW', '100088', [hbo(`https://www.hbomax.com/de/en/show/${id}/s1/e1-episode-1/22137955-7f8d-440d-ab15-5dac13e494d8`)])], 'tv', '100088'),
    `https://play.hbomax.com/show/${id}`,
  );
  // Only the title with this TMDB ID and type, only a streaming offer from HBO Max itself.
  assert.equal(hboMaxFromJustWatch([node('MOVIE', '7290', [hbo(`https://www.hbomax.com/de/en/movie/${id}`)])], 'movie', '62'), null);
  assert.equal(hboMaxFromJustWatch([node('SHOW', '62', [hbo(`https://www.hbomax.com/de/en/show/${id}`)])], 'movie', '62'), null);
  assert.equal(hboMaxFromJustWatch([node('MOVIE', '62', [hbo(`https://www.hbomax.com/de/en/movie/${id}`, 'RENT')])], 'movie', '62'), null);
  assert.equal(hboMaxFromJustWatch([node('MOVIE', '62', [{ monetizationType: 'FLATRATE', package: { packageId: 1825 }, standardWebURL: 'https://watch.amazon.de/detail?gti=x' }])], 'movie', '62'), null);
  assert.equal(hboMaxFromJustWatch([node('MOVIE', '62', [hbo('https://evil.example/movie/' + id)])], 'movie', '62'), null);
});

test('realms read from another country get that country’s link (Canal+ in France, Viaplay in Denmark)', async () => {
  const { linksFromJustWatch } = await import('../api/links.ts');
  const node = (objectType, tmdbId, offers) => ({ objectType, content: { externalIds: { tmdbId } }, offers });
  const offer = (packageId, url, monetizationType = 'FLATRATE') => ({ monetizationType, package: { packageId }, standardWebURL: url });
  const nodes = [
    node('SHOW', '2190', [
      offer(76, 'https://viaplay.dk/serier/south-park/saeson-1/afsnit-1?utm_source=partner&partner_name=just_watch'),
      offer(381, 'https://www.canalplus.com/series/south-park/h/1_50001'),
      offer(8, 'https://www.netflix.com/title/123', 'RENT'),
    ]),
  ];
  assert.deepEqual(linksFromJustWatch(nodes, 'tv', '2190', ['viaplay', 'canal', 'netflix']), {
    viaplay: 'https://viaplay.dk/serier/south-park/saeson-1/afsnit-1',
    canal: 'https://www.canalplus.com/series/south-park/h/1_50001',
  });
  assert.deepEqual(linksFromJustWatch(nodes, 'movie', '2190', ['viaplay']), {}, 'only the title with this type and TMDB ID');
});

test('the title page names as "elsewhere" only services JustWatch says stream it there right now', async () => {
  const { exactLinks } = await import('../api/links.ts');
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://apis.justwatch.com/')) {
      const { variables } = JSON.parse(init.body);
      asked.push(variables.country);
      const node = (tmdbId, offers) => ({ objectType: 'MOVIE', content: { externalIds: { tmdbId } }, offers });
      return new Response(JSON.stringify({ data: { popularTitles: { edges: [
        { node: node('999', [{ monetizationType: 'FLATRATE', package: { packageId: 30 }, standardWebURL: 'https://x' }]) },
        { node: node('545611', [
          { monetizationType: 'FLATRATE', package: { packageId: 1898 }, standardWebURL: 'https://x' },
          { monetizationType: 'ADS', package: { packageId: 613 }, standardWebURL: 'https://x' },
          { monetizationType: 'RENT', package: { packageId: 2 }, standardWebURL: 'https://x' },
        ]) },
      ] } } }), { status: 200 });
    }
    return new Response('no', { status: 500 }); // Wikidata down
  };
  try {
    const r = await exactLinks(new URL('http://x/api/links?type=movie&id=545611&title=Everything&home=DE'));
    assert.deepEqual((await r.json()).streaming, [1898, 613], 'this title only, streaming offers only');
    assert.ok(asked.includes('DE'));
  } finally {
    globalThis.fetch = realFetch;
  }
});
