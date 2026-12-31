import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRest, parseRest, serializeRest, DEFAULT_REST, type PlaceRest } from '@scourage/worklog-core';
import { EMPTY_REST, restToForm, formToRest } from './rest-form';

test('a new place starts with both boxes off and the usual hours ready to edit', () => {
  assert.equal(EMPTY_REST.shabbat || EMPTY_REST.holidays, false);
  assert.deepEqual(restToForm(DEFAULT_REST), EMPTY_REST);
});

test('the form round-trips a stored setting: coefficient shown as a percent, hours split into day and time', () => {
  const stored: PlaceRest = {
    shabbat: true, holidays: false, weeklyStart: 'Fri 17:30', weeklyEnd: 'Sat 20:00', multiplier: 1.75, billingMultiplier: 1.25,
    days: [{ label: 'Election day', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 2 }],
  };
  const form = restToForm(stored);
  assert.deepEqual(form, {
    shabbat: true, holidays: false, startDay: 'Fri', startTime: '17:30', endDay: 'Sat', endTime: '20:00', percent: '175', billingPercent: '125',
    days: [{ label: 'Election day', startDate: '2027-03-02', startTime: '07:00', endDate: '2027-03-02', endTime: '22:00', percent: '200' }],
  });
  const sent = validateRest(JSON.parse(JSON.stringify(formToRest(form))));
  assert.equal(sent.ok, true);
  if (sent.ok) assert.deepEqual(parseRest(serializeRest(sent.value)), stored);
});

test('a blank or out-of-range coefficient, or a day without a date, is refused by the server rule, not saved quietly', () => {
  const form = { ...restToForm({ ...DEFAULT_REST, shabbat: true, holidays: true }) };
  const refused = (f: typeof form) => {
    const r = validateRest(JSON.parse(JSON.stringify(formToRest(f))));
    return r.ok ? null : r.errors;
  };
  assert.equal(refused(form), null);
  assert.ok(refused({ ...form, percent: '' })?.restMultiplier, 'blank');
  assert.ok(refused({ ...form, percent: '120' })?.restMultiplier, 'below 150%');
  assert.ok(refused({ ...form, percent: '250' })?.restMultiplier, 'above 200%');
  assert.ok(refused({ ...form, billingPercent: '' })?.restBillingMultiplier, 'the client coefficient cannot be blank');
  assert.ok(refused({ ...form, billingPercent: '90' })?.restBillingMultiplier, 'the client coefficient is at least 100%');
  assert.equal(refused({ ...form, billingPercent: '100' }), null);
  const noDate = { ...form, days: [{ label: '', startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', percent: '150' }] };
  assert.match(refused(noDate)?.restDays ?? '', /Special day 1: enter the start and the end/);
  const ok = { ...form, days: [{ label: '', startDate: '2027-03-02', startTime: '00:00', endDate: '2027-03-02', endTime: '23:59', percent: '150' }] };
  assert.equal(refused(ok), null, 'a nameless special day is fine');
});
