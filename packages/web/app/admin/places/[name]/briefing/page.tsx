import { redirect } from 'next/navigation';
import Link from 'next/link';
import { requireManagerOrAdmin } from '../../../../../lib/session';
import { getRequestGateway } from '../../../../../lib/sheets';
import { briefingPhotoUrl } from '../../../../../lib/briefing-media';
import { listPlaces, MAX_BRIEFING_PHOTOS } from '@scourage/worklog-core';
import { BriefingForm } from './briefing-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function PlaceBriefingPage({ params }: { params: Promise<{ name: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');

  const { name: encoded } = await params;
  const name = decodeURIComponent(encoded);
  const place = (await listPlaces(getRequestGateway())).find((p) => p.name === name);
  if (!place) {
    return (
      <main className="mx-auto max-w-lg px-4 py-8">
        <p className="text-gray-600">Place not found.</p>
        <Link href="/admin/places" className="mt-4 inline-block text-sm text-blue-600 underline">‹ Back to places</Link>
      </main>
    );
  }

  const photos = await Promise.all(
    place.briefing.photos.map(async (p) => ({ name: p.name, caption: p.caption, url: await briefingPhotoUrl(p.name) })),
  );

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <Link href={`/admin/places/${encoded}`} className="text-sm text-gray-500 underline hover:text-gray-900">‹ Back to {place.name}</Link>
      <h1 className="mt-4 text-xl font-semibold">Site briefing · {place.name}</h1>
      <p className="mt-1 text-sm text-gray-600">
        What a worker needs to know on arrival. Workers see it in the Briefing tab for every site they have a current or upcoming shift at.
      </p>
      <BriefingForm
        place={place.name}
        maxPhotos={MAX_BRIEFING_PHOTOS}
        initial={{
          howToGetIn: place.briefing.howToGetIn,
          qrPoints: place.briefing.qrPoints,
          patrol: place.briefing.patrol,
          other: place.briefing.other,
          videoUrl: place.briefing.videoUrl,
          photos,
        }}
      />
    </main>
  );
}
