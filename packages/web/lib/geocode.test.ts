import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geocode } from './geocode';

const fake = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

test('geocode: first result, not found, denied', async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = 'k';
  assert.deepEqual(await geocode('x', fake({ status: 'OK', results: [{ formatted_address: 'A 1, Tel Aviv', place_id: 'P', geometry: { location: { lat: 32.1, lng: 34.8 } } }] })),
    { lat: '32.1', lng: '34.8', address: 'A 1, Tel Aviv', placeId: 'P' });
  assert.equal(await geocode('x', fake({ status: 'ZERO_RESULTS' })), null);
  assert.match(String(await geocode('x', fake({ status: 'REQUEST_DENIED' }))), /REQUEST_DENIED/);
  const denied = String(await geocode('x', fake({ status: 'REQUEST_DENIED', error_message: 'API keys with referer restrictions cannot be used with this API.' })));
  assert.match(denied, /referer restrictions/);
  assert.match(denied, /ключ/);
});
