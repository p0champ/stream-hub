// Checks for the links Bifrost hands to the Google TV app.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

// The app's modules expect a browser; a minimal stand-in is enough for these pure functions.
const mem = new Map();
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.sessionStorage ??= globalThis.localStorage;
globalThis.location ??= { search: '', pathname: '/' };
globalThis.navigator ??= { userAgent: 'node' };

const { bifrostTargets, tvUrl } = await import('../src/lib/bifrost.ts');

const ID = '0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b';
const hbo = { id: 1899, name: 'HBO Max', logo: null };
const avail = (services) => ({ streaming: [hbo], rentOrBuy: [], link: null, services, confirmed: ['hbomax'], hidden: [], unchecked: [] });

test('HBO Max on the TV gets the title’s page link, not the web player’s play link', () => {
  const [t] = bifrostTargets('Dune', avail({ hbomax: { link: `https://play.hbomax.com/movie/${ID}`, play: `https://play.hbomax.com/video/watch/${ID}/${ID}`, added: null, expires: null } }), ['hbomax'], {});
  assert.equal(t.url, `https://play.hbomax.com/video/watch/${ID}/${ID}`, 'phone and computer still start playback');
  assert.equal(tvUrl(t), `https://play.hbomax.com/movie/${ID}`);
});

test('other HBO Max hosts are moved to play.hbomax.com for the TV app; search links pass through', () => {
  const [a] = bifrostTargets('Succession', avail({ hbomax: { link: `https://www.hbomax.com/show/${ID}`, play: null, added: null, expires: null } }), ['hbomax'], {});
  assert.equal(tvUrl(a), `https://play.hbomax.com/show/${ID}`);
  const [b] = bifrostTargets('Dune', avail({}), ['hbomax'], { hbomax: `https://play.max.com/movie/${ID}` });
  assert.equal(tvUrl(b), `https://play.hbomax.com/movie/${ID}`);
  const [c] = bifrostTargets('Dune', avail({}), ['hbomax'], {});
  assert.equal(c.exact, false);
  assert.equal(tvUrl(c), c.url);
});
