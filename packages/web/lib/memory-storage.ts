import { createMemoryGateway, type SheetsGateway } from '@scourage/sheets-helper';
import { buildMockData, WORKER_MOCK_COLUMNS } from './memory-mock-data';

/**
 * LOCAL DEVELOPMENT ONLY. Enabled with `STORAGE_BACKEND=memory` in `.env.local`.
 *
 * Keeps all data in process memory, seeded with a demo admin, a demo worker,
 * the default questions and fake mock data for every on-screen table
 * (memory-mock-data.ts). Data is lost when the dev server restarts.
 * Refuses to run in production so a misconfigured deploy fails loudly instead of
 * silently serving an empty, throwaway database.
 */

/** Demo logins (fake data). Log in with phone + teudat zeut. */
export const DEMO_ADMIN = { phone: '0500000001', teudatZeut: '000000018', name: 'Demo Admin' };
export const DEMO_WORKER = { phone: '0500000002', teudatZeut: '000000026', name: 'Demo Guard' };
/** Invited, not yet registered: open /join/DEMOJOIN to walk the registration flow (used for help-page screenshots). */
export const DEMO_INVITED = { phone: '0500000003', name: 'Анна Коэн', inviteCode: 'DEMOJOIN' };

const WORKER_HEADERS = [
  'phone', 'name', 'greeting', 'places', 'active', 'teudat_zeut', 'admin', 'role',
  'city', 'age', 'birthdate', 'transportation', 'hebrew_level', 'pay_type', 'pay_amount',
  'schedule', 'gender', 'lang', 'onboarding', 'invite_code', ...WORKER_MOCK_COLUMNS,
];

function workerRow(w: { phone: string; teudatZeut: string; name: string }, role: 'admin' | 'worker'): string[] {
  const values: Record<string, string> = {
    phone: '972' + w.phone.slice(1),
    name: w.name,
    places: 'Demo Site A,Demo Site B',
    active: 'yes',
    teudat_zeut: w.teudatZeut,
    admin: role === 'admin' ? 'yes' : '',
    role,
    lang: 'en',
  };
  return WORKER_HEADERS.map((h) => values[h] ?? '');
}

export function buildMemorySeed(now: Date = new Date()): Record<string, string[][]> {
  const mock = buildMockData(now);
  return {
    ...mock.tables,
    Workers: [
      WORKER_HEADERS,
      workerRow(DEMO_ADMIN, 'admin'),
      workerRow(DEMO_WORKER, 'worker'),
      WORKER_HEADERS.map((h) => ({ phone: '972' + DEMO_INVITED.phone.slice(1), name: DEMO_INVITED.name, active: 'yes', role: 'worker',
        lang: 'ru', onboarding: 'invited', invite_code: DEMO_INVITED.inviteCode } as Record<string, string>)[h] ?? ''),
      ...mock.workers.map((w) => WORKER_HEADERS.map((h) => w[h] ?? '')),
    ],
    Questions: [
      ['order', 'key', 'type', 'text', 'options', 'required'],
      ['1', 'place', 'worker_places', 'Where did you work?', '', 'yes'],
      ['2', 'date', 'date', 'Which day did you work?', '', 'yes'],
      ['3', 'start', 'time', 'What time did you start?', '', 'yes'],
      ['4', 'end', 'time', 'What time did you finish?', '', 'yes'],
    ],
  };
}

// Stored on globalThis so every route bundle and hot reload in `next dev` shares one store.
const g = globalThis as typeof globalThis & { __flowcatMemoryGateway?: SheetsGateway };

export function getMemoryGateway(): SheetsGateway {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('STORAGE_BACKEND=memory is for local development only');
  }
  g.__flowcatMemoryGateway ??= createMemoryGateway(buildMemorySeed());
  return g.__flowcatMemoryGateway;
}
