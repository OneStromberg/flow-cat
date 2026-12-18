import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPhotoUpload, saveBriefingPhoto, briefingPhotoUrl, devBriefingPhoto } from './briefing-media';

const png = (bytes: number) => `data:image/png;base64,${Buffer.alloc(bytes, 1).toString('base64')}`;

test('checkPhotoUpload accepts small images and refuses everything else', () => {
  const ok = checkPhotoUpload(png(100));
  assert.equal(ok.ok, true);
  assert.equal(checkPhotoUpload(undefined).ok, false);
  assert.equal(checkPhotoUpload('hello').ok, false);
  assert.equal(checkPhotoUpload('data:image/gif;base64,AAAA').ok, false);
  const big = checkPhotoUpload(png(3 * 1024 * 1024));
  assert.deepEqual(big.ok, false);
  if (!big.ok) assert.match(big.error, /too large/);
});

test('without a bucket and outside development, saving a photo says storage is not configured', async () => {
  const before = { b: process.env.CHECKIN_PHOTOS_BUCKET, s: process.env.STORAGE_BACKEND };
  delete process.env.CHECKIN_PHOTOS_BUCKET;
  process.env.STORAGE_BACKEND = 'sheets';
  const r = await saveBriefingPhoto(png(50));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /not configured/);
  if (before.b !== undefined) process.env.CHECKIN_PHOTOS_BUCKET = before.b;
  if (before.s === undefined) delete process.env.STORAGE_BACKEND; else process.env.STORAGE_BACKEND = before.s;
});

test('in development (memory backend) a photo is kept in memory and served by the dev route', async () => {
  const before = { b: process.env.CHECKIN_PHOTOS_BUCKET, s: process.env.STORAGE_BACKEND };
  delete process.env.CHECKIN_PHOTOS_BUCKET;
  process.env.STORAGE_BACKEND = 'memory';
  const r = await saveBriefingPhoto(png(50));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.match(r.name, /^briefing\/[a-f0-9]{20}\.jpg$/);
    assert.equal(devBriefingPhoto(r.name)?.buffer.length, 50);
    assert.equal(await briefingPhotoUrl(r.name), `/api/briefing-media?name=${encodeURIComponent(r.name)}`);
  }
  assert.equal(devBriefingPhoto('briefing/unknown.jpg'), null);
  if (before.b !== undefined) process.env.CHECKIN_PHOTOS_BUCKET = before.b;
  if (before.s === undefined) delete process.env.STORAGE_BACKEND; else process.env.STORAGE_BACKEND = before.s;
});
