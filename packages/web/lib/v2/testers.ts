import { normalizePhone } from '@scourage/worklog-core';

type Env = Record<string, string | undefined>;

/**
 * Who may open the new design at /v2 while it is being tried: the phones in V2_TESTERS (comma separated).
 * No list = closed for everyone, so deploying the code opens nothing. Local demo data is open.
 */
export function isTester(phone: string, env: Env = process.env): boolean {
  const list = (env.V2_TESTERS ?? '').split(',').map(normalizePhone).filter(Boolean);
  if (list.length) return list.includes(normalizePhone(phone));
  return env.STORAGE_BACKEND?.toLowerCase() === 'memory' && env.NODE_ENV !== 'production';
}

/** V2_MESSAGES=all lets /v2 message everyone, like the current app. Otherwise only testers get anything. */
export const messagesToAll = (env: Env = process.env): boolean => env.V2_MESSAGES?.trim().toLowerCase() === 'all';
