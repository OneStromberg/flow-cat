import { randomBytes } from 'node:crypto';
import { objectToRow, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';
import { listWorkers, findWorker, normalizeTz, type Worker } from './workers.ts';

export { normalizeTz };

/**
 * Invitation onboarding: an unknown caller becomes a Workers row marked 'invited' with a reusable code.
 * The code (link /join/<code>) is the only way to set the first teudat zeut, so knowing a phone number
 * alone never unlocks an account. Steps: invited → password → profile_done → '' (done).
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newInviteCode(): string {
  return [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Header with every column we write, extended in place if the tab predates them. */
async function workersHeader(gw: SheetsGateway, need: string[]): Promise<{ rows: string[][]; header: string[] }> {
  const rows = await gw.readTab('Workers');
  const header = (rows[0] ?? []).map((h) => h.trim());
  const full = [...header];
  for (const c of need) if (!full.includes(c)) full.push(c);
  if (full.length !== header.length) await gw.writeHeaderRow('Workers', full);
  return { rows, header: full };
}

export async function updateWorkerCells(gw: SheetsGateway, phone: string, cells: Record<string, string>): Promise<boolean> {
  const { rows, header } = await workersHeader(gw, Object.keys(cells));
  const target = normalizePhone(phone);
  const phoneIdx = header.indexOf('phone');
  const i = rows.findIndex((r, idx) => idx > 0 && normalizePhone(r[phoneIdx] ?? '') === target);
  if (i < 0) return false;
  const row = [...rows[i]];
  while (row.length < header.length) row.push('');
  for (const [k, v] of Object.entries(cells)) row[header.indexOf(k)] = v;
  await gw.updateRow('Workers', i + 1, row);
  return true;
}

export async function createInvite(
  gw: SheetsGateway,
  input: { phone: string; name: string },
): Promise<{ ok: true; code: string; created: boolean } | { ok: false; reason: 'invalid_phone' | 'already_worker' }> {
  const phone = normalizePhone(input.phone);
  if (!/^\d{9,15}$/.test(phone)) return { ok: false, reason: 'invalid_phone' };
  // Two managers (or a Telegram retry) pressing at once must not append two rows for one phone.
  if (!(await gw.tryClaim(`invite|${phone}`, 60_000))) {
    for (let i = 0; i < 20; i++) {
      const w = (await listWorkers(gw)).find((x) => x.phone === phone);
      if (w && !w.onboarding) return { ok: false, reason: 'already_worker' };
      if (w?.inviteCode) return { ok: true, code: w.inviteCode, created: false };
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const workers = await listWorkers(gw);
  const existing = workers.find((w) => w.phone === phone);
  if (existing && !existing.onboarding) return { ok: false, reason: 'already_worker' };
  if (existing?.inviteCode) return { ok: true, code: existing.inviteCode, created: false };

  const taken = new Set(workers.map((w) => w.inviteCode).filter(Boolean));
  let code = newInviteCode();
  while (taken.has(code)) code = newInviteCode();

  if (existing) {
    await updateWorkerCells(gw, phone, { invite_code: code });
    return { ok: true, code, created: false };
  }
  const { header } = await workersHeader(gw, ['phone', 'name', 'active', 'teudat_zeut', 'onboarding', 'invite_code']);
  await gw.appendRow('Workers', objectToRow(
    { phone, name: input.name.trim(), active: 'yes', teudat_zeut: '', onboarding: 'invited', invite_code: code },
    header,
  ));
  return { ok: true, code, created: true };
}

export async function findWorkerByInviteCode(gw: SheetsGateway, code: string): Promise<Worker | null> {
  const c = (code ?? '').trim().toLowerCase();
  if (!c) return null;
  return (await listWorkers(gw)).find((w) => w.inviteCode === c) ?? null;
}

export async function setInvitePassword(
  gw: SheetsGateway,
  code: string,
  teudatZeut: string,
): Promise<{ ok: true; phone: string } | { ok: false; reason: 'not_found' | 'already_set' | 'invalid' }> {
  const w = await findWorkerByInviteCode(gw, code);
  if (!w) return { ok: false, reason: 'not_found' };
  if (w.teudatZeut) return { ok: false, reason: 'already_set' };
  // Israeli ID (up to 9 digits) or a foreign passport number; length checked as typed, before zeros are dropped.
  if (!/^[A-Z0-9]{5,12}$/.test(teudatZeut.replace(/[\s\-.]/g, '').toUpperCase())) return { ok: false, reason: 'invalid' };
  const tz = normalizeTz(teudatZeut);
  await updateWorkerCells(gw, w.phone, { teudat_zeut: tz, onboarding: 'password' });
  return { ok: true, phone: w.phone };
}

export async function setOnboardingStep(
  gw: SheetsGateway,
  phone: string,
  step: Worker['onboarding'],
  opts?: { name?: string },
): Promise<boolean> {
  if (!(await findWorker(gw, phone))) return false;
  const name = opts?.name?.trim();
  return updateWorkerCells(gw, phone, { onboarding: step ?? '', ...(name ? { name } : {}) });
}
