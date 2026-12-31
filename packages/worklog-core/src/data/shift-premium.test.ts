import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { parseShiftPremium, serializeShiftPremium, validateShiftPremium, isShiftPremiumValue } from './shift-premium.ts';
import { generateInstances, listInstances, updateInstance, applyTemplatePremium } from './shift-instances.ts';
import { addTemplate, updateTemplate, listTemplates, copyTemplate } from './shift-templates.ts';

const follow = { all: null, shabbat: '', holidays: '' };

test('a shift value: empty follows the place, each of the two can be on or off, or every hour counts at a coefficient', () => {
  assert.deepEqual(parseShiftPremium(''), follow);
  assert.deepEqual(parseShiftPremium(undefined), follow);
  assert.deepEqual(parseShiftPremium('shabbat:on'), { ...follow, shabbat: 'on' });
  assert.deepEqual(parseShiftPremium('holidays:off'), { ...follow, holidays: 'off' });
  assert.deepEqual(parseShiftPremium('shabbat:off,holidays:on'), { all: null, shabbat: 'off', holidays: 'on' });
  // Saved before the two were split: they keep their effect.
  assert.deepEqual(parseShiftPremium('off'), { all: null, shabbat: 'off', holidays: 'off' });
  assert.deepEqual(parseShiftPremium(' OFF '), { all: null, shabbat: 'off', holidays: 'off' });
  assert.deepEqual(parseShiftPremium('on:1.75'), { ...follow, all: 1.75 });
  // Anything unreadable or out of range follows the place rather than guessing.
  for (const bad of ['on', 'on:3', 'on:1.2', 'on:x', 'maybe', 'OFF!', 'shabbat', 'shabbat:yes', 'shabbat:on;holidays:on', 'shabbat:on,maybe']) assert.deepEqual(parseShiftPremium(bad), follow, bad);

  for (const stored of ['', 'off', 'on:2', 'shabbat:on', 'shabbat:off', 'holidays:on', 'holidays:off', 'shabbat:on,holidays:on', 'shabbat:on,holidays:off', 'shabbat:off,holidays:on']) {
    assert.equal(serializeShiftPremium(parseShiftPremium(stored)), stored);
    assert.equal(isShiftPremiumValue(stored), true, stored);
  }
  for (const bad of ['on:2.5', 'whatever', 'shabbat:maybe']) assert.equal(isShiftPremiumValue(bad), false, bad);
});

test("validateShiftPremium: the admin's choice becomes the stored value; every hour without a coefficient is 150%", () => {
  const each = (shabbat: unknown, holidays: unknown) => validateShiftPremium({ mode: 'each', shabbat, holidays });
  assert.deepEqual(each('', ''), { ok: true, value: '' });
  assert.deepEqual(each('on', ''), { ok: true, value: 'shabbat:on' });
  assert.deepEqual(each('off', 'on'), { ok: true, value: 'shabbat:off,holidays:on' });
  assert.deepEqual(each('off', 'off'), { ok: true, value: 'off' });
  for (const [a, b] of [['yes', ''], ['', 'maybe'], [undefined, ''], ['', true]]) assert.equal(each(a, b).ok, false, `${a} ${b}`);
  // What a page opened before the update sends.
  assert.deepEqual(validateShiftPremium({ mode: 'follow' }), { ok: true, value: '' });
  assert.deepEqual(validateShiftPremium({ mode: 'off' }), { ok: true, value: 'off' });
  assert.deepEqual(validateShiftPremium({ mode: 'on' }), { ok: true, value: 'on:1.5' });
  assert.deepEqual(validateShiftPremium({ mode: 'on', multiplier: '' }), { ok: true, value: 'on:1.5' });
  assert.deepEqual(validateShiftPremium({ mode: 'on', multiplier: 2 }), { ok: true, value: 'on:2' });
  for (const multiplier of [1.4, 2.1, 'x']) {
    const r = validateShiftPremium({ mode: 'on', multiplier });
    assert.equal(r.ok, false, String(multiplier));
    if (!r.ok) assert.match(r.error, /150% to 200%/);
  }
  assert.equal(validateShiftPremium({ mode: 'nope' }).ok, false);
  assert.equal(validateShiftPremium(undefined).ok, false);
});

const OLD_INSTANCES = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'];

test('updateInstance: the value is saved, the column is added to an old sheet, other fields stay, a bad value is refused', async () => {
  const g = createMemoryGateway({
    ShiftInstances: [OLD_INSTANCES, ['i1', 't1', 'Site A', '2026-12-19', '22:00', '06:00', '2', 'scheduled', '']],
  });
  assert.equal((await listInstances(g, { from: '2026-12-01', to: '2026-12-31' }))[0].premium, '');
  const bad = await updateInstance(g, 'i1', { premium: 'sometimes' });
  assert.equal(bad.ok, false);
  assert.deepEqual(g.dump().ShiftInstances[0], OLD_INSTANCES, 'a refused value changes nothing, not even the header');

  assert.deepEqual(await updateInstance(g, 'i1', { premium: 'on:2' }), { ok: true });
  const [i] = await listInstances(g, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual([i.premium, i.start, i.end, i.headcount], ['on:2', '22:00', '06:00', 2]);
  assert.ok(g.dump().ShiftInstances[0].includes('premium'), 'the column is added on the first write');

  await updateInstance(g, 'i1', { headcount: '3' });
  assert.equal((await listInstances(g, { from: '2026-12-01', to: '2026-12-31' }))[0].premium, 'on:2', 'editing another field keeps it');
  await updateInstance(g, 'i1', { premium: '' });
  assert.equal((await listInstances(g, { from: '2026-12-01', to: '2026-12-31' }))[0].premium, '', 'back to following the place');
});

test("a template's value is copied to the shifts it generates, and an old template without one gives none", async () => {
  const g = createMemoryGateway({
    ShiftTemplates: [
      ['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'premium'],
      ['tpl_1', 'Site A', 'Night', 'Wed', '22:00', '06:00', '1', '', '', 'yes', 'on:2'],
      ['tpl_2', 'Site B', 'Day', 'Wed', '08:00', '16:00', '1', '', '', 'yes', ''],
    ],
    ShiftInstances: [OLD_INSTANCES],
  });
  await generateInstances(g, '2026-12-16', 7); // Wed 2026-12-16
  const byTemplate = Object.fromEntries((await listInstances(g, { from: '2026-12-16', to: '2026-12-16' })).map((i) => [i.templateId, i.premium]));
  assert.deepEqual(byTemplate, { tpl_1: 'on:2', tpl_2: '' });
});

test('applyTemplatePremium: writes the template value to scheduled shifts from today on, never to past or cancelled ones', async () => {
  const g = createMemoryGateway({
    ShiftTemplates: [
      ['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'premium'],
      ['tpl_1', 'Site A', 'Night', 'Wed', '22:00', '06:00', '1', '', '', 'yes', 'off'],
    ],
    ShiftInstances: [
      OLD_INSTANCES,
      ['past', 'tpl_1', 'Site A', '2026-12-09', '22:00', '06:00', '1', 'scheduled', ''],
      ['today', 'tpl_1', 'Site A', '2026-12-16', '22:00', '06:00', '1', 'scheduled', ''],
      ['later', 'tpl_1', 'Site A', '2026-12-23', '22:00', '06:00', '1', 'scheduled', ''],
      ['gone', 'tpl_1', 'Site A', '2026-12-30', '22:00', '06:00', '1', 'cancelled', ''],
      ['other', 'tpl_9', 'Site B', '2026-12-23', '08:00', '16:00', '1', 'scheduled', ''],
    ],
  });
  const r = await applyTemplatePremium(g, 'tpl_1', '2026-12-16');
  assert.deepEqual(r, { ok: true, updated: 2 });
  const by = Object.fromEntries((await listInstances(g, { from: '2026-12-01', to: '2026-12-31' })).map((i) => [i.id, i.premium]));
  assert.deepEqual(by, { past: '', today: 'off', later: 'off', gone: '', other: '' });
  assert.deepEqual(await applyTemplatePremium(g, 'tpl_1', '2026-12-16'), { ok: true, updated: 0 }, 'nothing left to change');
  assert.equal((await applyTemplatePremium(g, 'nope', '2026-12-16')).ok, false);
});

test("a template edit that does not carry the Shabbat/holiday value (a manager's) keeps the stored one; a copy keeps it too", async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active']] });
  const input = { location: 'Site A', label: 'Night', days: ['Wed'], start: '22:00', end: '06:00', headcount: '1', validFrom: '', validTo: '', rate: '', instructions: '' };
  const added = await addTemplate(g, { ...input, premium: 'off' });
  assert.equal(added.ok, true);
  const id = added.ok ? added.id : '';
  assert.equal((await listTemplates(g))[0].premium, 'off');

  assert.equal((await updateTemplate(g, id, { ...input, label: 'Night 2' })).ok, true);
  assert.deepEqual([(await listTemplates(g))[0].label, (await listTemplates(g))[0].premium], ['Night 2', 'off']);

  assert.equal((await updateTemplate(g, id, { ...input, premium: 'on:1.75' })).ok, true);
  assert.equal((await listTemplates(g))[0].premium, 'on:1.75');
  const refused = await updateTemplate(g, id, { ...input, premium: 'always' });
  assert.equal(refused.ok, false);
  assert.equal((await listTemplates(g))[0].premium, 'on:1.75');

  const copy = await copyTemplate(g, id, { location: 'Site B', carryAssignments: false });
  assert.equal(copy.ok, true);
  assert.deepEqual((await listTemplates(g)).map((t) => t.premium), ['on:1.75', 'on:1.75']);
});
