import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { getRequestGateway } from '../../../../lib/sheets';
import { findWorker, listCalls, todayISO, loadActivePlaces, CITIES, GENDER, TRANSPORTATION, HEBREW_LEVEL, PAY_TYPE, SCHEDULE, PAY_STRUCTURE } from '@scourage/worklog-core';
import { WorkerCard } from './worker-card';
import { ApproveHours } from './approve-hours';
import { CallItem } from '../../calls/call-item';
import { InviteBox } from './invite-box';
import { WaToggle } from './wa-toggle';
import { COMPANY_TZ } from '../../../../lib/sheets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function WorkerPage({ params }: { params: Promise<{ phone: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const isAdmin = admin.role === 'admin';

  const { phone } = await params;
  const gw = getRequestGateway();
  const worker = await findWorker(gw, phone);
  if (!worker) notFound();

  const [places, allCalls] = await Promise.all([loadActivePlaces(gw), listCalls(gw)]);
  const calls = allCalls.filter((c) => c.workerPhone === worker.phone);
  const cities = CITIES.map((c) => ({ value: c.value, label: c.label, search: c.en }));

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <Link href="/admin" className="text-sm text-gray-500 hover:text-gray-900 underline">
        ‹ Back to workers
      </Link>

      <div className="mt-6">
        <h1 className="text-2xl font-bold text-gray-900">{worker.name}</h1>
        <a href={`tel:${worker.phone}`} className="mt-1 block text-base text-blue-600 hover:underline">
          {worker.phone}
        </a>
        {worker.teudatZeut && <p className="mt-1 text-sm text-gray-600">ID: {worker.teudatZeut}</p>}
        {worker.city && <p className="mt-1 text-sm text-gray-600">{worker.city}</p>}
      </div>

      {isAdmin && <WaToggle phone={worker.phone} initial={!!worker.waListen} initialNote={worker.waNote ?? ''} />}

      {worker.onboarding && worker.inviteCode && <InviteBox phone={worker.phone} code={worker.inviteCode} step={worker.onboarding} />}

      <ApproveHours phone={worker.phone} approvedUntil={worker.hoursApprovedUntil ?? ''} today={todayISO(COMPANY_TZ)} />

      <WorkerCard
        worker={worker}
        places={places}
        cities={cities}
        enums={{
          gender: GENDER,
          transportation: TRANSPORTATION,
          hebrewLevel: HEBREW_LEVEL,
          payType: PAY_TYPE,
          schedule: SCHEDULE,
          payStructure: PAY_STRUCTURE,
        }}
        isAdmin={isAdmin}
      />

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">📞 Calls ({calls.length})</h2>
        {calls.length === 0 ? (
          <p className="text-sm text-gray-500">No calls from this worker yet.</p>
        ) : (
          <ul className="space-y-3">
            {calls.slice(0, 10).map((c) => <CallItem key={c.id} c={c} />)}
          </ul>
        )}
        {calls.length > 10 && <Link href="/admin/calls" className="mt-2 block text-sm underline">All calls ›</Link>}
      </section>
    </main>
  );
}
