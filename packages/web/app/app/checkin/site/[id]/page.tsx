import { redirect } from 'next/navigation';
import { requireWorker } from '../../../../../lib/session';
import { getRequestGateway } from '../../../../../lib/sheets';
import { requestLang } from '../../../../../lib/request-lang';
import { loadWorkerSite } from '../../../../../lib/data/worker-site';
import { briefingPhotoUrl } from '../../../../../lib/briefing-media';
import { SiteClient } from './site-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');

  const { id } = await params;
  const site = await loadWorkerSite(getRequestGateway(), worker, decodeURIComponent(id));
  if (!site) redirect('/app/checkin'); // not their shift, or it is over: the shift screen shows what is current

  const { briefing, ...shift } = site;
  const photos = (await Promise.all(
    (briefing?.photos ?? []).map(async (p) => ({ url: await briefingPhotoUrl(p.name), caption: p.caption })),
  )).filter((p) => p.url);

  return (
    <SiteClient
      lang={await requestLang(worker)}
      shift={shift}
      text={{
        howToGetIn: briefing?.howToGetIn ?? '', qrPoints: briefing?.qrPoints ?? '', patrol: briefing?.patrol ?? '', other: briefing?.other ?? '',
      }}
      videoUrl={briefing?.videoUrl ?? ''}
      photos={photos}
    />
  );
}
