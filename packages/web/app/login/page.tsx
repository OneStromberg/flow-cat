import { LargeUi } from '../components/large-ui';
import { redirect } from 'next/navigation';
import { requireWorker } from '../../lib/session';
import { LANGS, resolveLang, t } from '../../lib/i18n/strings';
import { LoginForm } from './login-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const worker = await requireWorker();
  if (worker) redirect('/'); // role-router sends admins to /admin, workers to /app
  const lang = resolveLang((await searchParams).lang); // nobody is known yet: ?lang, else Russian
  return (
    <main className="mx-auto max-w-sm p-6" dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <LargeUi />
      <nav className="mb-4 flex justify-end gap-3 text-sm">
        {LANGS.map(([l, label]) => (
          <a key={l} href={`?lang=${l}`} className={l === lang ? 'font-semibold underline' : 'text-gray-500'}>{label}</a>
        ))}
      </nav>
      <h1 className="text-xl font-semibold">{t('login.title', lang)}</h1>
      <p className="mt-1 text-sm text-gray-600">{t('login.hint', lang)}</p>
      <LoginForm lang={lang} />
    </main>
  );
}
