import type { SheetsGateway } from '@scourage/sheets-helper';
import type { Worker } from '@scourage/worklog-core';
import { notifyRecipients } from './push';
import { sendTelegram } from './telegram';
import type { Lang } from './i18n/strings';

/**
 * Messages meant for the managers go to their Telegram group (the one the call secretary posts to),
 * in Russian. Without a group configured, fall back to each admin's own push/Telegram.
 */
export async function tellManagers(
  gw: SheetsGateway,
  admins: Worker[],
  build: (lang: Lang) => string,
  opts?: { url?: string },
): Promise<void> {
  const group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim();
  if (group) await sendTelegram(group, build('ru'));
  else await notifyRecipients(gw, admins, build, opts);
}
