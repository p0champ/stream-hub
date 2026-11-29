// Checks for each Hall's realms and country.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const { serviceById, serviceCountry } = await import('../src/lib/services.ts');
const { realmsOf, DEFAULT_HALLS } = await import('../src/lib/store.ts');

test('a realm not offered in the Hall’s country is read from its home country; the others from the Hall’s', () => {
  assert.equal(serviceCountry(serviceById('canal'), 'DE'), 'FR', 'Canal+ from Germany: the French catalog');
  assert.equal(serviceCountry(serviceById('canal'), 'AT'), 'AT');
  assert.equal(serviceCountry(serviceById('viaplay'), 'DK'), 'DK');
  assert.equal(serviceCountry(serviceById('viaplay'), 'DE'), 'DK');
  assert.equal(serviceCountry(serviceById('netflix'), 'BR'), 'BR');
});

test('each household Hall starts in its own country with its own realms, until changed in Settings', () => {
  const household = { services: ['netflix', 'prime', 'disney', 'hbomax', 'appletv'], language: 'en-US', onboarded: true };
  assert.deepEqual(realmsOf('bastian', household), { region: 'DE', services: ['netflix', 'prime', 'disney', 'hbomax', 'appletv', 'canal'] });
  assert.deepEqual(realmsOf('brenda', household), { region: 'BR', services: ['netflix', 'prime', 'disney', 'hbomax', 'appletv'] });
  assert.deepEqual(realmsOf('peter', household), { region: 'DK', services: ['viaplay'] });
  const chosen = { ...household, realms: { peter: { region: 'DK', services: ['viaplay', 'netflix'] } } };
  assert.deepEqual(realmsOf('peter', chosen), { region: 'DK', services: ['viaplay', 'netflix'] });
  assert.ok(DEFAULT_HALLS.some((h) => h.id === 'peter' && h.name === 'Peter' && !h.avatar), 'Peter is a household Hall, no picture yet');
});
