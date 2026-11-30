import type { SheetsGateway } from '@scourage/sheets-helper';
import type { Question } from '../questions/types.ts';
import { hoursApproved, type Worker } from '../data/workers.ts';
import { appendWorkLog } from '../data/worklogs.ts';
import { validateAnswers } from './validate-answers.ts';
import { buildWorklogRecord } from './build-record.ts';
import { generateToken } from '../data/tokens.ts';

export async function submitWorklog(
  gateway: SheetsGateway,
  worker: Worker,
  questions: Question[],
  answers: Record<string, string>,
  tz: string,
  now: Date,
): Promise<{ ok: true; hours: string | null } | { ok: false; errors: Record<string, string> }> {
  const v = validateAnswers(questions, answers, worker, tz, now);
  if (!v.ok) return v;
  // No new hours inside a period the manager already approved and paid.
  if (hoursApproved(answers.date, worker)) return { ok: false, errors: { date: 'Already approved' } };
  const { record, keys } = buildWorklogRecord(worker, questions, answers, now);
  record.id = generateToken();
  record.locked = '';
  await appendWorkLog(gateway, record, keys);
  return { ok: true, hours: record['hours'] ?? null };
}
