import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import {
  listWorkers,
  loadActivePlaces,
  loadCities,
  CITIES,
  listInstances,
  listTemplates,
  todayISO,
  GENDER,
  TRANSPORTATION,
  HEBREW_LEVEL,
  PAY_TYPE,
  SCHEDULE,
} from '@scourage/worklog-core';
import { BroadcastClient } from './broadcast-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function BroadcastPage() {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');

  const gw = getRequestGateway();
  const [workers, activePlaces, cities, rawInstances, allTemplates] = await Promise.all([
    listWorkers(gw),
    loadActivePlaces(gw),
    loadCities(gw),
    listInstances(gw, { from: todayISO(COMPANY_TZ), to: '2099-12-31' }),
    listTemplates(gw),
  ]);

  const places = [...new Set([...activePlaces, ...workers.flatMap((w) => w.places)])].sort();

  // The full city list, plus cities that exist only in the data (typed by hand before the list had them).
  const known = new Set<string>(CITIES.map((c) => c.value));
  const cityOptions = [
    ...CITIES.map((c) => ({ value: c.value, label: c.label, search: c.en })),
    ...cities.filter((c) => !known.has(c)).map((c) => ({ value: c, label: c })),
  ];

  const shifts = rawInstances
    .filter((i) => i.status !== 'cancelled')
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
    .slice(0, 100)
    .map(({ id, location, date, start, end, headcount }) => ({ id, location, date, start, end, headcount }));

  const templates = allTemplates
    .filter((t) => t.active)
    .map(({ id, location, label, validFrom, dayTimes }) => ({ id, location, label, validFrom, dayTimes }));

  return (
    <main className="mx-auto max-w-2xl p-5">
      <h1 className="text-xl font-semibold">📣 Broadcast</h1>
      <BroadcastClient
        workers={workers}
        cities={cityOptions}
        places={places}
        shifts={shifts}
        templates={templates}
        enums={{ gender: GENDER, transportation: TRANSPORTATION, hebrewLevel: HEBREW_LEVEL, payType: PAY_TYPE, schedule: SCHEDULE }}
      />
    </main>
  );
}
