import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { parseBriefing, serializeBriefing, validateBriefing, isBriefingEmpty, EMPTY_BRIEFING, MAX_BRIEFING_PHOTOS } from './site-briefing.ts';
import { addPlace, updatePlace, listPlaces, setPlaceBriefing } from './places.ts';

const photo = (id: string) => ({ name: `briefing/${id}.jpg`, caption: '' });

test('an empty briefing is stored as nothing and read back as empty', () => {
  assert.equal(serializeBriefing(EMPTY_BRIEFING), '');
  assert.deepEqual(parseBriefing(''), EMPTY_BRIEFING);
  assert.deepEqual(parseBriefing(undefined), EMPTY_BRIEFING);
  assert.deepEqual(parseBriefing('not json'), EMPTY_BRIEFING);
  assert.equal(isBriefingEmpty(parseBriefing('{}')), true);
});

test('a briefing survives the round trip; unknown photo names are dropped', () => {
  const b = { ...EMPTY_BRIEFING, howToGetIn: 'Gate 2, ask for Dana', qrPoints: 'Lobby, roof', videoUrl: 'https://example.com/v', photos: [photo('abcdef12'), { name: 'checkins/x.jpg', caption: 'bad' }] };
  const back = parseBriefing(JSON.stringify(b));
  assert.equal(back.howToGetIn, 'Gate 2, ask for Dana');
  assert.deepEqual(back.photos, [photo('abcdef12')]);
  assert.equal(parseBriefing(serializeBriefing({ ...b, photos: [photo('abcdef12')] })).videoUrl, 'https://example.com/v');
});

test('validateBriefing: trims text, checks the video link and the photo names and count', () => {
  const ok = validateBriefing({ howToGetIn: '  Gate 2 ', videoUrl: ' https://youtu.be/x ', photos: [{ name: 'briefing/abcdef12.jpg', caption: ' lobby ' }] });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual([ok.value.howToGetIn, ok.value.videoUrl, ok.value.photos[0].caption], ['Gate 2', 'https://youtu.be/x', 'lobby']);
  const badUrl = validateBriefing({ videoUrl: 'ftp://x' });
  assert.equal(badUrl.ok, false);
  const badPhoto = validateBriefing({ photos: [{ name: '../../etc/passwd', caption: '' }] });
  assert.equal(badPhoto.ok, false);
  const many = validateBriefing({ photos: Array.from({ length: MAX_BRIEFING_PHOTOS + 1 }, (_, i) => photo(`abcdef${String(i).padStart(2, '0')}`)) });
  assert.equal(many.ok, false);
  assert.equal(validateBriefing({ other: 'x'.repeat(4001) }).ok, false);
});

const emptyInput = { name: 'Site', lat: '32', lng: '34', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' };

test('places keep a briefing: saved with the place, kept when an update leaves it out, replaced when given', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const briefing = { ...EMPTY_BRIEFING, patrol: 'Round the building every hour', photos: [photo('abcdef12')] };
  assert.equal((await addPlace(g, { ...emptyInput, briefing })).ok, true);
  assert.deepEqual((await listPlaces(g))[0].briefing, briefing);
  await updatePlace(g, 'Site', { ...emptyInput, notes: 'changed' });
  assert.deepEqual((await listPlaces(g))[0].briefing, briefing, 'an update without a briefing keeps it');
  await updatePlace(g, 'Site', { ...emptyInput, briefing: { ...EMPTY_BRIEFING, other: 'New' } });
  assert.deepEqual((await listPlaces(g))[0].briefing, { ...EMPTY_BRIEFING, other: 'New' });
});

test('setPlaceBriefing changes only the briefing of the named place', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active', 'lat', 'lng', 'notes'], ['A', 'yes', '1', '2', 'keep me'], ['B', 'yes', '3', '4', '']] });
  const briefing = { ...EMPTY_BRIEFING, howToGetIn: 'Side door', photos: [photo('abcdef12')] };
  assert.deepEqual(await setPlaceBriefing(g, 'B', briefing), { ok: true });
  const places = await listPlaces(g);
  assert.deepEqual(places.map((p) => p.briefing.howToGetIn), ['', 'Side door']);
  assert.equal(places[0].notes, 'keep me');
  assert.equal((await setPlaceBriefing(g, 'Nope', briefing)).ok, false);
  await setPlaceBriefing(g, 'B', EMPTY_BRIEFING);
  assert.equal((await listPlaces(g))[1].briefing.howToGetIn, '');
});
