import { redirect } from 'next/navigation';
import { requireWorker } from '../../../lib/session';
import { requestLang } from '../../../lib/request-lang';
import { HoursClient } from './hours-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function HoursPage() {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  const lang = await requestLang(worker);

  return <HoursClient lang={lang} />;
}
