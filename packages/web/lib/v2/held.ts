import { AsyncLocalStorage } from 'node:async_hooks';
import type { SheetsGateway } from '@scourage/sheets-helper';
import { listWorkers, type Worker } from '@scourage/worklog-core';
import { isTester, messagesToAll } from './testers';

/**
 * While the new design is tried on real data, nothing done in /v2 may message a real guard or the managers' group.
 * The /api/v2 routes run inside withHeldMessages(); the senders (telegram.ts, push.ts, tell-managers.ts) ask here
 * first. Outside of it nothing is held, so the current app sends as always.
 */
const holding = new AsyncLocalStorage<Worker[]>();

export function withHeldMessages<T>(testers: Worker[], fn: () => Promise<T>): Promise<T> {
  return holding.run(testers, fn);
}

/** Runs `fn` the way /v2 does: messages reach testers only, until V2_MESSAGES=all. */
export async function asV2<T>(gw: SheetsGateway, fn: () => Promise<T>): Promise<T> {
  if (messagesToAll()) return fn();
  return withHeldMessages((await listWorkers(gw)).filter((w) => w.active && isTester(w.phone)), fn);
}

/** The only people who may get messages now, or null when messages are not held. */
export const heldTesters = (): Worker[] | null => holding.getStore() ?? null;

export function chatHeld(chatId: string): boolean {
  const testers = holding.getStore();
  return !!testers && !testers.some((w) => (w.telegramChatId ?? '').trim() === chatId.trim());
}

export function phoneHeld(phone: string): boolean {
  const testers = holding.getStore();
  return !!testers && !testers.some((w) => w.phone === phone);
}
