import type { Readiness } from '@scourage/worklog-core';

/** Buttons under the readiness card; handled in api/telegram/webhook (ready_inv / ready_rem). */
export function readinessButtons(r: Readiness): { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } | undefined {
  const row = [
    ...(r.counts.noapp ? [{ text: `📨 Пригласить без приложения (${r.counts.noapp})`, callback_data: `ready_inv:${r.date}` }] : []),
    ...(r.counts.app ? [{ text: `🔔 Напомнить подтвердить (${r.counts.app})`, callback_data: `ready_rem:${r.date}` }] : []),
  ];
  return row.length ? { inline_keyboard: row.map((b) => [b]) } : undefined;
}
