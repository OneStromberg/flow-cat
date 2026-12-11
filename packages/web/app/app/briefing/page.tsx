import { redirect } from 'next/navigation';
import { requireWorker } from '../../../lib/session';
import { getRequestGateway } from '../../../lib/sheets';
import { requestLang } from '../../../lib/request-lang';
import { loadWorkerBriefing } from '../../../lib/data/worker-briefing';
import { briefingPhotoUrl } from '../../../lib/briefing-media';
import { BriefingClient, type BriefingCard } from './briefing-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function BriefingPage() {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  const lang = await requestLang(worker);

  const sites = await loadWorkerBriefing(getRequestGateway(), worker);
  const cards: BriefingCard[] = await Promise.all(
    sites.map(async (s) => ({
      place: s.place,
      address: s.address,
      wazeUrl: s.wazeUrl,
      mapsUrl: s.mapsUrl,
      nextShift: s.nextShift,
      text: {
        howToGetIn: s.briefing.howToGetIn, qrPoints: s.briefing.qrPoints, patrol: s.briefing.patrol, other: s.briefing.other,
      },
      videoUrl: s.briefing.videoUrl,
      photos: (await Promise.all(s.briefing.photos.map(async (p) => ({ url: await briefingPhotoUrl(p.name), caption: p.caption })))).filter((p) => p.url),
    })),
  );

  return <BriefingClient lang={lang} cards={cards} />;
}
