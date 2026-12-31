import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { listPlaces, addPlace, updatePlace, deletePlace, wazeUrl, googleMapsUrl, placeGraceMins, cascadeDeletePlace, parseLegacyContact, formatContact } from './places.ts';
import { listTemplates } from './shift-templates.ts';

test('wazeUrl builds a navigate link', () => {
  assert.equal(wazeUrl('32.08', '34.78'), 'https://waze.com/ul?ll=32.08,34.78&navigate=yes');
});

test('googleMapsUrl includes place_id when present', () => {
  assert.equal(
    googleMapsUrl('32.08', '34.78', 'ChIJxyz'),
    'https://www.google.com/maps/search/?api=1&query=32.08,34.78&query_place_id=ChIJxyz',
  );
});

test('googleMapsUrl omits place_id when blank', () => {
  assert.equal(
    googleMapsUrl('32.08', '34.78', ''),
    'https://www.google.com/maps/search/?api=1&query=32.08,34.78',
  );
});

test('listPlaces parses rows including coordless legacy places', async () => {
  const g = createMemoryGateway({
    Places: [
      ['place_name', 'active', 'lat', 'lng', 'place_id', 'address'],
      ['Warehouse', 'yes', '32.1', '34.8', 'ChIJ1', '1 St'],
      ['Old Site', 'no', '', '', '', ''],
    ],
  });
  const ps = await listPlaces(g);
  assert.equal(ps.length, 2);
  assert.deepEqual(ps[0], { name: 'Warehouse', active: true, lat: '32.1', lng: '34.8', placeId: 'ChIJ1', address: '1 St', client: '', geofenceRadiusM: '100', contact: '', contactName: '', contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { shabbat: false, holidays: false, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, billingMultiplier: 1, days: [] }, countNight: false, briefing: { howToGetIn: '', qrPoints: '', patrol: '', other: '', videoUrl: '', photos: [] }, baseRate: '', requiredAttributes: [], notes: '', graceMins: '' });
  assert.equal(ps[1].active, false);
  assert.equal(ps[1].lat, '');
});

test('addPlace appends an aligned row with active=yes', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const r = await addPlace(g, { name: '  New Site ', lat: '32.5', lng: '34.9', placeId: 'ChIJnew', address: '5 Rd', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' });
  assert.deepEqual(r, { ok: true });
  const rows = g.dump().Places;
  const header = rows[0];
  const row = rows[rows.length - 1];
  const get = (c: string) => row[header.indexOf(c)];
  assert.equal(get('place_name'), 'New Site');
  assert.equal(get('active'), 'yes');
  assert.equal(get('lat'), '32.5');
  assert.equal(get('lng'), '34.9');
  assert.equal(get('place_id'), 'ChIJnew');
  assert.equal(get('address'), '5 Rd');
});

test('addPlace rejects missing name and missing/non-numeric coords', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const noName = await addPlace(g, { name: '', lat: '1', lng: '2', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' });
  assert.equal(noName.ok, false);
  if (!noName.ok) assert.equal(noName.errors.name, 'Required');

  const badLat = await addPlace(g, { name: 'X', lat: 'abc', lng: '2', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' });
  assert.equal(badLat.ok, false);
  if (!badLat.ok) assert.equal(badLat.errors.lat, 'Select a place from the list');

  const noLng = await addPlace(g, { name: 'X', lat: '1', lng: '', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' });
  assert.equal(noLng.ok, false);
  if (!noLng.ok) assert.equal(noLng.errors.lng, 'Select a place from the list');
});

test('addPlace rejects duplicate place name (case-insensitive)', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active'], ['Warehouse', 'yes']] });
  const r = await addPlace(g, { name: '  warehouse ', lat: '1', lng: '2', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors.name, 'A place with this name already exists');
});

test('listPlaces parses new location fields and defaults geofence to 100', async () => {
  const g = createMemoryGateway({
    Places: [
      ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes'],
      ['Site A','yes','32','34','x','addr','Acme','','Dan','45','car, male','near gate'],
    ],
  });
  const p = (await listPlaces(g))[0];
  assert.equal(p.client, 'Acme');
  assert.equal(p.geofenceRadiusM, '100');           // blank → default 100
  assert.equal(p.contact, 'Dan');
  assert.equal(p.baseRate, '45');
  assert.deepEqual(p.requiredAttributes, ['car','male']);
  assert.equal(p.notes, 'near gate');
});

test('addPlace stores new fields and rejects non-numeric radius/rate', async () => {
  const g = createMemoryGateway({ Places: [['place_name','active']] });
  const ok = await addPlace(g, { name:'Site B', lat:'1', lng:'2', placeId:'', address:'', client:'Beta', geofenceRadiusM:'150', contact:'Eli', baseRate:'50', requiredAttributes:'car', notes:'gate 2', graceMins: '' });
  assert.deepEqual(ok, { ok: true });
  const rows = g.dump().Places; const h = rows[0]; const r = rows[rows.length-1];
  assert.equal(r[h.indexOf('client')], 'Beta');
  assert.equal(r[h.indexOf('geofence_radius_m')], '150');
  assert.equal(r[h.indexOf('required_attributes')], 'car');
  const bad = await addPlace(g, { name:'Site C', lat:'1', lng:'2', placeId:'', address:'', client:'', geofenceRadiusM:'wide', contact:'', baseRate:'', requiredAttributes:'', notes:'', graceMins: '' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.errors.geofenceRadiusM, 'Must be a number');
});

test('updatePlace changes a field on an existing place', async () => {
  const g = createMemoryGateway({ Places: [
    ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes','grace_mins'],
    ['Site A','yes','1','2','','addr','cli','100','c','','','note','10'],
  ]});
  const inp = { name:'Site A', lat:'1', lng:'2', placeId:'', address:'addr', client:'cli', geofenceRadiusM:'250', contact:'c', baseRate:'', requiredAttributes:'', notes:'note', graceMins:'10' };
  const r = await updatePlace(g, 'Site A', inp as any);
  assert.equal(r.ok, true);
  const p = (await listPlaces(g)).find((x) => x.name === 'Site A');
  assert.equal(p?.geofenceRadiusM, '250');
  assert.equal(p?.active, true); // preserved
  assert.equal((await updatePlace(g, 'Nope', inp as any)).ok, false);
});

test('updatePlace rejects empty lat/lng and non-numeric radius', async () => {
  const g = createMemoryGateway({ Places: [
    ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes','grace_mins'],
    ['Site A','yes','32','34','','addr','cli','100','c','','','note','10'],
  ]});
  const base = { name:'Site A', lat:'32', lng:'34', placeId:'', address:'addr', client:'cli', geofenceRadiusM:'100', contact:'c', baseRate:'', requiredAttributes:'', notes:'note', graceMins:'10' };

  // empty lat
  const noLat = await updatePlace(g, 'Site A', { ...base, lat: '' } as any);
  assert.equal(noLat.ok, false);

  // empty lng
  const noLng = await updatePlace(g, 'Site A', { ...base, lng: '' } as any);
  assert.equal(noLng.ok, false);

  // non-numeric lat
  const badLat = await updatePlace(g, 'Site A', { ...base, lat: 'abc' } as any);
  assert.equal(badLat.ok, false);

  // non-numeric radius (when provided)
  const badRadius = await updatePlace(g, 'Site A', { ...base, geofenceRadiusM: 'wide' } as any);
  assert.equal(badRadius.ok, false);

  // valid update still succeeds
  const ok = await updatePlace(g, 'Site A', base as any);
  assert.equal(ok.ok, true);
});

test('deletePlace soft-deletes (active=no)', async () => {
  const g = createMemoryGateway({ Places: [
    ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes','grace_mins'],
    ['Site A','yes','1','2','','','','100','','','','',''],
  ]});
  assert.equal((await deletePlace(g,'Site A')).ok, true);
  assert.equal((await listPlaces(g)).find((p)=>p.name==='Site A')?.active, false);
  assert.equal((await deletePlace(g,'Nope')).ok, false);
});

test('placeGraceMins falls back to default when blank/invalid', () => {
  assert.equal(placeGraceMins({ graceMins: '15' }), 15);
  assert.equal(placeGraceMins({ graceMins: '' }), 10);
  assert.equal(placeGraceMins({ graceMins: 'x' }, 10), 10);
  assert.equal(placeGraceMins(undefined), 10);
});

test('cascadeDeletePlace soft-deletes place + its templates + cancels their future scheduled instances', async () => {
  const g = createMemoryGateway({
    Places: [['place_name','active'],['Gedera','yes']],
    ShiftTemplates: [
      ['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times'],
      ['t1','Gedera','Guard','mon','08:00','16:00','1','','','yes','','',''],
    ],
    ShiftInstances: [
      ['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['i1','t1','Gedera','2026-07-20','08:00','16:00','1','scheduled',''],
    ],
  });
  const r = await cascadeDeletePlace(g, 'Gedera', '2026-07-17');
  assert.equal(r.ok, true);
  assert.equal((await listPlaces(g)).find((p) => p.name === 'Gedera')?.active, false);
  assert.equal((await listTemplates(g)).find((t) => t.id === 't1')?.active, false);
  assert.equal((await g.readTab('ShiftInstances')).find((x) => x[0] === 'i1')?.[7], 'cancelled');
});

test('cascadeDeletePlace: place-not-found returns {ok:false}', async () => {
  const g = createMemoryGateway({ Places: [['place_name','active'],['Gedera','yes']] });
  const r = await cascadeDeletePlace(g, 'Nope', '2026-07-17');
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, 'Not found');
});

test('cascadeDeletePlace: a place with no templates still succeeds with counts of 0', async () => {
  const g = createMemoryGateway({
    Places: [['place_name','active'],['Lonely Site','yes']],
    ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times']],
  });
  const r = await cascadeDeletePlace(g, 'Lonely Site', '2026-07-17');
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.templatesDeleted, 0);
    assert.equal(r.instancesCancelled, 0);
  }
  assert.equal((await listPlaces(g)).find((p) => p.name === 'Lonely Site')?.active, false);
});

test('renamePlace: every record that names the place moves to the new name; others untouched', async () => {
  const { renamePlace } = await import('./places.ts');
  const g = createMemoryGateway({
    Places: [['place_name', 'active', 'lat', 'lng'], ['Azrieli', 'yes', '32', '34'], ['Ayalon', 'yes', '32', '34']],
    ShiftTemplates: [['id', 'location', 'label'], ['t1', 'Azrieli', 'утро'], ['t2', 'Ayalon', 'утро']],
    ShiftInstances: [['id', 'template_id', 'location', 'date'], ['i1', 't1', 'Azrieli', '2026-12-01'], ['i2', 't2', 'Ayalon', '2026-12-01'], ['i3', '', 'Azrieli', '2026-12-02']],
    WorkLogs: [['id', 'phone', 'place', 'hours'], ['w1', '9725', 'Azrieli', '8'], ['w2', '9725', 'Ayalon', '8']],
    Workers: [['phone', 'name', 'places'], ['9721', 'Анна', 'Azrieli, Ayalon'], ['9722', 'Борис', 'Ayalon'], ['9723', 'Вера', 'Azrieli Mall']],
  });
  const r = await renamePlace(g, 'Azrieli', 'Azrieli Tower');
  assert.deepEqual(r, { ok: true, counts: { templates: 1, shifts: 2, worklogs: 1, workers: 1 } });
  const col = async (tab: string, c: string) => { const [h, ...rows] = await g.readTab(tab); return rows.map((x) => x[h.indexOf(c)]); };
  assert.deepEqual(await col('Places', 'place_name'), ['Azrieli Tower', 'Ayalon']);
  assert.deepEqual(await col('ShiftTemplates', 'location'), ['Azrieli Tower', 'Ayalon']);
  assert.deepEqual(await col('ShiftInstances', 'location'), ['Azrieli Tower', 'Ayalon', 'Azrieli Tower']);
  assert.deepEqual(await col('WorkLogs', 'place'), ['Azrieli Tower', 'Ayalon']);
  assert.deepEqual(await col('Workers', 'places'), ['Azrieli Tower, Ayalon', 'Ayalon', 'Azrieli Mall']);
});

test('renamePlace refuses: unknown place, empty or taken name (any case)', async () => {
  const { renamePlace } = await import('./places.ts');
  const g = createMemoryGateway({ Places: [['place_name', 'active'], ['Azrieli', 'yes'], ['Ayalon', 'yes']] });
  assert.equal((await renamePlace(g, 'Nope', 'X')).ok, false);
  assert.equal((await renamePlace(g, 'Azrieli', ' ')).ok, false);
  assert.equal((await renamePlace(g, 'Azrieli', 'ayalon')).ok, false);
});

const emptyInput = { name: 'Site', lat: '32', lng: '34', placeId: '', address: '', client: '', geofenceRadiusM: '', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' };

test('parseLegacyContact: pulls a phone number out of the old free-text contact', () => {
  assert.deepEqual(parseLegacyContact('משה, 050-0000101'), { name: 'משה', phone: '050-0000101' });
  assert.deepEqual(parseLegacyContact('Dana 050 000 0102'), { name: 'Dana', phone: '050 000 0102' });
  assert.deepEqual(parseLegacyContact('+972 50-123-4567'), { name: '', phone: '+972 50-123-4567' });
  assert.deepEqual(parseLegacyContact('Front desk'), { name: 'Front desk', phone: '' });
  assert.deepEqual(parseLegacyContact(''), { name: '', phone: '' });
});

test('formatContact joins name and phone, skipping blanks', () => {
  assert.equal(formatContact('Dana', '050-1'), 'Dana, 050-1');
  assert.equal(formatContact('Dana', ''), 'Dana');
  assert.equal(formatContact('', '050-1'), '050-1');
  assert.equal(formatContact('', ''), '');
});

test('listPlaces: old single-field contact is split on read; the new columns win when filled', async () => {
  const g = createMemoryGateway({
    Places: [
      ['place_name', 'active', 'contact', 'contact_name', 'contact_phone'],
      ['Legacy', 'yes', 'משה, 050-0000101', '', ''],
      ['Fresh', 'yes', 'old text', 'Dana', '052-1112233'],
      ['None', 'yes', '', '', ''],
    ],
  });
  const [legacy, fresh, none] = await listPlaces(g);
  assert.deepEqual([legacy.contactName, legacy.contactPhone, legacy.contact], ['משה', '050-0000101', 'משה, 050-0000101']);
  assert.deepEqual([fresh.contactName, fresh.contactPhone, fresh.contact], ['Dana', '052-1112233', 'Dana, 052-1112233']);
  assert.deepEqual([none.contactName, none.contactPhone, none.contact], ['', '', '']);
});

test('addPlace stores contact name, phone and arrive-early; keeps `contact` as a readable mirror', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const r = await addPlace(g, { ...emptyInput, contactName: ' Dana ', contactPhone: '050-123-4567', arriveEarlyMins: '15' });
  assert.deepEqual(r, { ok: true });
  const [h, row] = g.dump().Places;
  const get = (c: string) => row[h.indexOf(c)];
  assert.equal(get('contact_name'), 'Dana');
  assert.equal(get('contact_phone'), '050-123-4567');
  assert.equal(get('contact'), 'Dana, 050-123-4567');
  assert.equal(get('arrive_early_mins'), '15');
  const [p] = await listPlaces(g);
  assert.equal(p.arriveEarlyMins, '15');
});

test('addPlace rejects a bad contact phone and a bad arrive-early value', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const r = await addPlace(g, { ...emptyInput, contactPhone: 'call me', arriveEarlyMins: '-5' });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.errors.contactPhone, 'Enter a valid phone number');
    assert.equal(r.errors.arriveEarlyMins, 'Must be a whole number of minutes (0–240)');
  }
  assert.equal((await addPlace(g, { ...emptyInput, arriveEarlyMins: '241' })).ok, false);
  assert.equal((await addPlace(g, { ...emptyInput, arriveEarlyMins: '1.5' })).ok, false);
  assert.equal((await addPlace(g, { ...emptyInput, arriveEarlyMins: '0', contactPhone: '+972 50 123 4567' })).ok, true);
});

test('addPlace: a caller that still sends only the old `contact` text gets it split into name and phone', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  await addPlace(g, { ...emptyInput, contact: 'Dana, 050-123-4567' });
  const [p] = await listPlaces(g);
  assert.deepEqual([p.contactName, p.contactPhone], ['Dana', '050-123-4567']);
});

test('updatePlace on a sheet without the new columns adds them and saves the values', async () => {
  const g = createMemoryGateway({
    Places: [['place_name', 'active', 'lat', 'lng', 'contact'], ['Site', 'yes', '32', '34', 'Old, 050-111-2222']],
  });
  const r = await updatePlace(g, 'Site', { ...emptyInput, contactName: 'Dana', contactPhone: '052-333-4444', arriveEarlyMins: '20' });
  assert.deepEqual(r, { ok: true });
  const [p] = await listPlaces(g);
  assert.deepEqual([p.contactName, p.contactPhone, p.arriveEarlyMins, p.contact], ['Dana', '052-333-4444', '20', 'Dana, 052-333-4444']);
});

test('updatePlace clears the contact when both fields are emptied (the old text does not come back)', async () => {
  const g = createMemoryGateway({
    Places: [['place_name', 'active', 'lat', 'lng', 'contact'], ['Site', 'yes', '32', '34', 'Old, 050-111-2222']],
  });
  await updatePlace(g, 'Site', { ...emptyInput, contactName: '', contactPhone: '' });
  const [p] = await listPlaces(g);
  assert.deepEqual([p.contactName, p.contactPhone, p.contact], ['', '', '']);
});

test('places: rounding setting is stored, read back, and needs a threshold when switched on', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  const noMins = await addPlace(g, { ...emptyInput, roundShiftTimes: true, roundMaxMins: '' });
  assert.equal(noMins.ok, false);
  if (!noMins.ok) assert.equal(noMins.errors.roundMaxMins, 'Enter the maximum rounding in minutes (1–120)');
  assert.equal((await addPlace(g, { ...emptyInput, roundShiftTimes: true, roundMaxMins: '121' })).ok, false);
  assert.equal((await addPlace(g, { ...emptyInput, roundShiftTimes: true, roundMaxMins: '10' })).ok, true);
  const [p] = await listPlaces(g);
  assert.deepEqual([p.roundShiftTimes, p.roundMaxMins], [true, '10']);
  // Update: leaving the setting out keeps it; switching it off clears the flag.
  await updatePlace(g, 'Site', { ...emptyInput, notes: 'x' });
  assert.deepEqual((await listPlaces(g)).map((q) => [q.roundShiftTimes, q.roundMaxMins]), [[true, '10']]);
  await updatePlace(g, 'Site', { ...emptyInput, roundShiftTimes: false, roundMaxMins: '10' });
  assert.deepEqual((await listPlaces(g)).map((q) => [q.roundShiftTimes, q.roundMaxMins]), [[false, '10']]);
});

test('Shabbat & holiday hours are stored per place: off until set, kept when a form leaves them out', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active']] });
  await addPlace(g, emptyInput);
  assert.equal((await listPlaces(g))[0].rest.shabbat || (await listPlaces(g))[0].rest.holidays, false, 'a new place counts nothing');

  const rest = { shabbat: true, holidays: true, weeklyStart: 'Fri 17:00', weeklyEnd: 'Sat 20:00', multiplier: 2, billingMultiplier: 1.5, days: [{ label: 'Election day', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 1.75 }] };
  assert.equal((await updatePlace(g, 'Site', { ...emptyInput, rest })).ok, true);
  assert.deepEqual((await listPlaces(g))[0].rest, rest);

  await updatePlace(g, 'Site', { ...emptyInput, notes: 'edited elsewhere' });
  assert.deepEqual((await listPlaces(g))[0].rest, rest, 'an update that does not mention it keeps it');

  await updatePlace(g, 'Site', { ...emptyInput, rest: { ...rest, shabbat: false, holidays: false } });
  const off = (await listPlaces(g))[0].rest;
  assert.deepEqual([off.shabbat, off.holidays, off.weeklyStart, off.days.length], [false, false, 'Fri 17:00', 1], 'switching it off keeps the hours for later');

  const g2 = createMemoryGateway({ Places: [['place_name', 'active']] });
  await addPlace(g2, { ...emptyInput, name: 'Other', rest });
  assert.deepEqual((await listPlaces(g2))[0].rest, rest, 'a place can be added with its setting');
});
