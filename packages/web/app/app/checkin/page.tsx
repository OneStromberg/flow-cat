import { redirect } from 'next/navigation';
import { requireWorker } from '../../../lib/session';
import { requestLang } from '../../../lib/request-lang';
import { CheckinClient } from './checkin-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function CheckinPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  const lang = await requestLang(worker);

  const { from } = await searchParams;
  return <CheckinClient workerName={worker.name ?? worker.phone} lang={lang} fromReminder={from === 'tomorrow'} />;
}
