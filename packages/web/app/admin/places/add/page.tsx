import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { getRequestGateway } from '../../../../lib/sheets';
import { restToForm } from '../../../../lib/rest-form';
import { listPlaces } from '@scourage/worklog-core';
import { AddPlaceForm } from './add-place-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function AddPlacePage() {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const isAdmin = admin.role === 'admin';
  // An admin can start the new place from the Shabbat setting of an existing one (only they can set it at all).
  const restSources = isAdmin ? (await listPlaces(getRequestGateway())).filter((p) => p.active).map((p) => ({ name: p.name, form: restToForm(p.rest) })) : [];
  return (
    <main className="mx-auto max-w-md p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Add place</h1>
        <a href="/admin/places" className="text-sm text-gray-500 underline">Back</a>
      </div>
      <AddPlaceForm isAdmin={isAdmin} restSources={restSources} />
    </main>
  );
}
