import { LargeUi } from '../components/large-ui';
import { redirect } from 'next/navigation';
import { requireWorker } from '../../lib/session';
import { resolveLang } from '../../lib/i18n/strings';
import { LoginScreen } from './login-screen';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ lang?: string; next?: string }> }) {
  const worker = await requireWorker();
  const { lang: picked, next } = await searchParams;
  if (worker) redirect(next === '/v2' ? '/v2' : '/'); // role-router sends admins to /admin, workers to /app
  const lang = resolveLang(picked); // nobody is known yet: ?lang, else Russian
  return (
    <main className="mx-auto max-w-sm p-6">
      <LargeUi />
      <LoginScreen initialLang={lang} />
    </main>
  );
}
