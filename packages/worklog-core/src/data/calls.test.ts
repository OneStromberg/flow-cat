import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { callFromVapiReport, saveCall, listCalls, matchWorkerPhone, formatCallCard, cleanPhone } from './calls.ts';

// Shape of a real Vapi end-of-call-report (Structured Outputs) from a test call.
const report = {
  type: 'end-of-call-report',
  endedReason: 'assistant-ended-call',
  startedAt: '2026-11-28T17:26:00.000Z',
  endedAt: '2026-11-28T17:27:27.000Z',
  call: { id: '01a22330-bb84-7228-b9a8-3e6bf959fa81' },
  customer: { number: '+972503932648' },
  artifact: {
    transcript: 'AI: Кто говорит?\nUser: Владик.',
    recordingUrl: 'https://example.com/rec.wav',
    structuredOutputs: {
      'so-uuid': {
        name: 'call_record',
        result: {
          caller_name: 'Владик',
          callback_number: '972503932648',
          current_location: 'улица Орлозоров, 12, Лод',
          call_reason: 'cant_reach_location',
          language: 'ru',
          urgency: 'low', // ignored: urgency is derived from the reason
          reason_details: { blocking_issue: 'не может найти вход' },
          summary: 'Владик не может найти вход на объект.',
          is_spam: false,
        },
      },
    },
  },
};

test('callFromVapiReport maps structured outputs, derives urgency, cleans phones', () => {
  const c = callFromVapiReport(report, new Date('2026-11-28T17:27:30.000Z'));
  assert.equal(c.id, '01a22330-bb84-7228-b9a8-3e6bf959fa81');
  assert.equal(c.reason, 'cant_reach_location');
  assert.equal(c.urgency, 'high');
  assert.equal(c.callerId, '+972503932648');
  assert.equal(c.callbackNumber, '+972503932648');
  assert.deepEqual(c.reasonDetails, { blocking_issue: 'не может найти вход' });
  assert.equal(c.isSpam, false);
});

test('legacy analysis.structuredData, unknown reason → other; silence with no name → spam', () => {
  const legacy = callFromVapiReport({ call: { id: 'a' }, analysis: { structuredData: { call_reason: 'weird', caller_name: 'X' } } });
  assert.equal(legacy.reason, 'other');
  const silent = callFromVapiReport({ call: { id: 'b' }, endedReason: 'silence-timed-out' });
  assert.equal(silent.reason, 'spam');
  assert.equal(silent.isSpam, true);
  assert.equal(silent.urgency, 'low');
});

test('cleanPhone', () => {
  assert.equal(cleanPhone('972585958666'), '+972585958666');
  assert.equal(cleanPhone('+972 58-595-8666'), '+972585958666');
  assert.equal(cleanPhone('058-595-8666'), '0585958666');
  assert.equal(cleanPhone(null), '');
});

test('saveCall stores once (dedupes Vapi retries); listCalls round-trips', async () => {
  const g = createMemoryGateway({});
  const c = callFromVapiReport(report);
  assert.equal(await saveCall(g, c), true);
  assert.equal(await saveCall(g, c), false);
  const all = await listCalls(g);
  assert.equal(all.length, 1);
  assert.equal(all[0].callerName, 'Владик');
  assert.equal(all[0].reason, 'cant_reach_location');
  assert.deepEqual(all[0].reasonDetails, { blocking_issue: 'не может найти вход' });
});

test('matchWorkerPhone matches local or international formats', () => {
  const c = callFromVapiReport(report);
  assert.equal(matchWorkerPhone(c, ['0503932648']), '972503932648');
  assert.equal(matchWorkerPhone(c, ['0500000000']), '');
});

test('formatCallCard: caller number first, callback only when different', () => {
  const c = callFromVapiReport(report);
  const text = formatCallCard(c);
  assert.match(text, /^\[Не может добраться\] Владик — улица Орлозоров, 12, Лод/);
  assert.match(text, /📞 Звонил с: \+972503932648/);
  assert.doesNotMatch(text, /Перезвонить/);
  const other = formatCallCard({ ...c, callbackNumber: '0521112233' }, 'Владислав');
  assert.match(other, /^\[Не может добраться\] Владислав/);
  assert.match(other, /↩️ Перезвонить: 0521112233/);
  assert.match(formatCallCard({ ...c, callerId: '' }), /номер скрыт/);
});
