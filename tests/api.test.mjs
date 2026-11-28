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
