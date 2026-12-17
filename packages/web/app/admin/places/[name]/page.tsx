import { redirect } from 'next/navigation';
import Link from 'next/link';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { ExportPhotosButton } from './ExportPhotosButton';
import { TemplateTable } from '../../shifts/templates/template-table';
import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import {
  listPlaces,
  listTemplates,
  sortTemplatesForDisplay,
  parseTemplateSort,
  sortInstancesByTime,
  listInstances,
  listAssignments,
  wazeUrl,
  googleMapsUrl,
  placeGraceMins,
  todayISO,
} from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function PlaceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const isAdmin = admin.role === 'admin';

  const { name: encodedName } = await params;
  const decoded = decodeURIComponent(encodedName);
  const gw = getRequestGateway();

  const places = await listPlaces(gw);
  const place = places.find((p) => p.name === decoded);

  if (!place) {
    return (
      <main className="mx-auto max-w-lg px-4 py-8">
        <p className="text-gray-600">Place not found.</p>
        <Link href="/admin/places" className="mt-4 inline-block text-sm text-blue-600 underline">
          ‹ Back to places
        </Link>
      </main>
    );
  }

  const today = todayISO(COMPANY_TZ);
  const [templates, allInstances, allAssignments] = await Promise.all([
    listTemplates(gw),
    listInstances(gw, { from: today, to: '2099-12-31', location: place.name }),
    listAssignments(gw, {}),
  ]);

  const instances = sortInstancesByTime(allInstances.filter((i) => i.status !== 'cancelled'));
  const sp = await searchParams;
  const templateSort = parseTemplateSort(sp.sort, sp.dir, 'shift');
  const placeTemplates = sortTemplatesForDisplay(templates.filter((t) => t.active && t.location === place.name), templateSort);

  const instanceIds = new Set(instances.map((i) => i.id));
  const assignedCountMap = new Map<string, number>();
  for (const a of allAssignments) {
    if (a.status === 'assigned' && instanceIds.has(a.instanceId)) {
      assignedCountMap.set(a.instanceId, (assignedCountMap.get(a.instanceId) ?? 0) + 1);
    }
  }

  // "?renamed=templates,shifts,worklogs,workers" is set by the edit form right after a rename.
  const renamedParts = typeof sp.renamed === 'string' ? sp.renamed.split(',').map(Number) : [];
  const renamedCounts = renamedParts.length === 4 && renamedParts.every((n) => Number.isInteger(n) && n >= 0) ? renamedParts : null;

  const b = place.briefing;
  const briefingParts = [
    [b.howToGetIn, b.qrPoints, b.patrol, b.other].some(Boolean) ? 'text' : '',
    b.photos.length ? `${b.photos.length} photo${b.photos.length === 1 ? '' : 's'}` : '',
    b.videoUrl ? 'video link' : '',
  ].filter(Boolean);
  const briefingSummary = briefingParts.length ? briefingParts.join(' · ') : 'Not set';

  const hasCoords = place.lat !== '' && place.lng !== '';
  const graceMinsDisplay = place.graceMins ? `${place.graceMins} min` : 'default (10)';

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <Link href="/admin/places" className="text-sm text-gray-500 hover:text-gray-900 underline">
        ‹ Back to places
      </Link>

      {renamedCounts && (
        <p className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800" role="status">
          Renamed. Updated {renamedCounts[0]} shift template(s), {renamedCounts[1]} shift(s), {renamedCounts[2]} work log(s) and {renamedCounts[3]} worker place list(s).
        </p>
      )}

      <div className="mt-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-900">{place.name}</h1>
          <Link
            href={`/admin/places/${encodedName}/edit`}
            className="text-sm text-blue-600 underline hover:text-blue-800"
          >
            Edit place
          </Link>
        </div>
        {place.notes && <p className="mt-2 text-sm text-gray-600">{place.notes}</p>}
        {isAdmin && (
          <div className="mt-4">
            <ExportPhotosButton place={place.name} />
          </div>
        )}
      </div>

      {/* Details */}
      <div className="mt-6 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
        {place.address && (
          <Row label="Address" value={place.address} />
        )}
        {place.client && (
          <Row label="Client" value={place.client} />
        )}
        {place.contactName && <Row label="Contact" value={place.contactName} />}
        {place.contactPhone && <Row label="Contact phone" value={place.contactPhone} />}
        {Number(place.arriveEarlyMins) > 0 && <Row label="Arrive early" value={`${place.arriveEarlyMins} min before shift start`} />}
        <Row label="Round shift times" value={place.roundShiftTimes && place.roundMaxMins ? `Yes, up to ${place.roundMaxMins} min` : 'No'} />
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-gray-500">Site briefing</span>
          <span className="flex items-center gap-3">
            <span className="text-gray-800">{briefingSummary}</span>
            <Link href={`/admin/places/${encodedName}/briefing`} className="text-blue-600 underline">Edit</Link>
          </span>
        </div>
        {isAdmin && place.baseRate && <Row label="Billing rate" value={place.baseRate} />}
        <Row label="Geofence radius" value={place.geofenceRadiusM ? `${place.geofenceRadiusM} m` : '100 m'} />
        <Row label="Grace period" value={graceMinsDisplay} />
        {hasCoords && (
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-gray-500">Navigate</span>
            <span className="flex gap-3">
              <a href={wazeUrl(place.lat, place.lng)} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Waze</a>
              <a href={googleMapsUrl(place.lat, place.lng, place.placeId)} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Google Maps</a>
            </span>
          </div>
        )}
      </div>

      {/* Templates */}
      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold text-gray-800">Shift templates</h2>
        {placeTemplates.length === 0 ? (
          <p className="text-sm text-gray-500">No templates for this place.</p>
        ) : (
          <TemplateTable templates={placeTemplates} sort={templateSort} showSite={false} />
        )}
      </section>

      {/* Upcoming instances */}
      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold text-gray-800">Upcoming shifts</h2>
        {instances.length === 0 ? (
          <p className="text-sm text-gray-500">No upcoming shifts.</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {instances.map((inst) => {
              const assigned = assignedCountMap.get(inst.id) ?? 0;
              return (
                <li key={inst.id} className="px-4 py-3 text-gray-700">
                  <span className="font-medium">{inst.date}</span>
                  <span className="ml-2 text-gray-500">{inst.start}–{inst.end}</span>
                  <span className="ml-2 text-gray-500">{assigned}/{inst.headcount} assigned</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <span className="text-gray-500">{label}</span>
      <span className="text-gray-800">{value}</span>
    </div>
  );
}
