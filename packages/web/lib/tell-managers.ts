import type { SheetsGateway } from '@scourage/sheets-helper';
import type { Worker } from '@scourage/worklog-core';
import { notifyRecipients } from './push';
import { sendTelegram, sendWithMarkup } from './telegram';
import type { Lang } from './i18n/strings';
import { heldTesters } from './v2/held';

/** Hebrew names/places make Telegram flip a line right-to-left; a leading LRM keeps every line left-aligned. */
export const ltr = (text: string): string => text.split('\n').map((l) => (l ? '\u200E' + l : l)).join('\n');

/** Keeps a Hebrew name or place from reordering the Russian text around it. */
export const iso = (s: string): string => `\u2068${s}\u2069`;

/**
 * Messages meant for the managers go to their Telegram group (the one the call secretary posts to),
 * in Russian. Without a group configured, fall back to each admin's own push/Telegram.
 */
export async function tellManagers(
  gw: SheetsGateway,
  admins: Worker[],
  build: (lang: Lang) => string,
  opts?: { url?: string; replyMarkup?: unknown },
): Promise<void> {
  const testers = heldTesters();
  if (testers) return void (await notifyRecipients(gw, testers, build, opts));
  const group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim();
  if (group && opts?.replyMarkup) await sendWithMarkup(group, ltr(build('ru')), opts.replyMarkup);
  else if (group) await sendTelegram(group, ltr(build('ru')));
  else await notifyRecipients(gw, admins, build, opts);
}
