import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway } from '../../../lib/sheets';
import { listPlaces, wazeUrl, googleMapsUrl } from '@scourage/worklog-core';
import { DeletePlaceButton } from './DeletePlaceButton';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function PlacesPage() {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const allPlaces = await listPlaces(getRequestGateway());
  const places = allPlaces
    .filter((p) => p.active)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <main className="p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Places</h1>
        <div className="flex items-center gap-2">
          <a href="/admin/map" className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700">🗺 Map</a>
          <a href="/admin/places/add" className="rounded-lg bg-gray-900 px-3 py-2 text-sm text-white">+ Add place</a>
        </div>
      </div>
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="border-b text-left text-gray-500">
            <th className="py-2 pr-2 sm:pr-4">Name</th>
            <th className="pr-2 sm:pr-4">Client</th>
            <th className="pr-2 sm:pr-4">Address</th>
            <th>Navigate</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {places.map((p) => {
            const hasCoords = p.lat !== '' && p.lng !== '';
            return (
              <tr key={p.name} className="border-b">
                <td className="py-2 pr-2 sm:pr-4 font-medium" dir="auto">
                  <a href={`/admin/places/${encodeURIComponent(p.name)}`} className="hover:underline text-blue-700">{p.name}</a>
                </td>
                <td className="pr-2 sm:pr-4 text-gray-600" dir="auto">{p.client || '—'}</td>
                <td className="pr-2 sm:pr-4 text-gray-600" dir="auto">{p.address || '—'}</td>
                <td>
                  {hasCoords ? (
                    <span className="flex gap-3">
                      <a href={wazeUrl(p.lat, p.lng)} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Waze</a>
                      <a href={googleMapsUrl(p.lat, p.lng, p.placeId)} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Google Maps</a>
                    </span>
                  ) : '—'}
                </td>
                <td className="text-right">
                  <DeletePlaceButton name={p.name} />
                </td>
              </tr>
            );
          })}
          {places.length === 0 && (
            <tr><td colSpan={5} className="py-4 text-gray-500">No places yet.</td></tr>
          )}
        </tbody>
      </table>
    </main>
  );
}
