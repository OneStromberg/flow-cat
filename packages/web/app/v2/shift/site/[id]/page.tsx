import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../../../../lib/v2/gate';
import { getRequestGateway } from '../../../../../lib/sheets';
import { requestLang } from '../../../../../lib/request-lang';
import { loadWorkerSite } from '../../../../../lib/data/worker-site';
import { briefingPhotoUrl } from '../../../../../lib/briefing-media';
import { SiteView } from './site-view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const worker = await requireV2Worker();
  const site = await loadWorkerSite(getRequestGateway(), worker, decodeURIComponent((await params).id));
  if (!site) redirect('/v2/shift'); // not their shift, or it is over

  const { briefing, ...shift } = site;
  const photos = (await Promise.all((briefing?.photos ?? []).map(async (p) => ({ url: await briefingPhotoUrl(p.name), caption: p.caption })))).filter((p) => p.url);
  return (
    <SiteView lang={await requestLang(worker)} manager={isManager(worker)} shift={shift} photos={photos} videoUrl={briefing?.videoUrl ?? ''}
      text={{ howToGetIn: briefing?.howToGetIn ?? '', qrPoints: briefing?.qrPoints ?? '', patrol: briefing?.patrol ?? '', other: briefing?.other ?? '' }} />
  );
}
