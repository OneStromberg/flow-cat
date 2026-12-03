import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietSessionLogs } from './quiet.ts';

test('libsignal session dumps (keys) are cut to their label; other logs untouched', () => {
  const lines: unknown[][] = [];
  const c = { log: (...a: unknown[]) => lines.push(a), info: (...a: unknown[]) => lines.push(a), warn: (...a: unknown[]) => lines.push(a), error: (...a: unknown[]) => lines.push(a) };
  quietSessionLogs(c);
  const secret = { _sessions: { key: 'PRIVATE' } };
  c.info('Closing session:', secret);
  c.warn('Session already closed', secret);
  c.log('Removing old closed session:', secret);
  c.error('report failed:', 'boom');
  assert.deepEqual(lines, [['Closing session:'], ['Session already closed'], ['Removing old closed session:'], ['report failed:', 'boom']]);
});
