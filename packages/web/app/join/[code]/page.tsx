import { LargeUi } from '../../components/large-ui';
import { getGateway } from '../../../lib/sheets';
import { findWorkerByInviteCode } from '@scourage/worklog-core';
import { resolveLang } from '../../../lib/i18n/strings';
import { JoinClient } from './join-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Invitation link from the SMS: no login; the code proves the person got the invitation. */
export default async function JoinPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const { code } = await params;
  const { lang: langParam } = await searchParams;
  const worker = await findWorkerByInviteCode(getGateway(), code);
  const lang = resolveLang(langParam || worker?.lang);
  const state = !worker ? 'notFound' : !worker.onboarding ? 'done' : worker.onboarding === 'invited' ? 'password' : 'install';
  return (
    <main className="mx-auto max-w-md p-5" dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <LargeUi />
      <JoinClient
        code={code}
        lang={lang}
        initialState={state}
        name={worker?.name.split(' ')[0] ?? ''}
        managerPhone={process.env.MANAGER_PHONE?.trim() ?? ''}
        dev={process.env.NODE_ENV !== 'production'}
      />
    </main>
  );
}
