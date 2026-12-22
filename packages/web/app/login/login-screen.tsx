'use client';

import { useState } from 'react';
import { t, type Lang } from '../../lib/i18n/strings';
import { LangLinks } from '../components/lang-links';
import { LoginForm } from './login-form';

export function LoginScreen({ initialLang }: { initialLang: Lang }) {
  const [lang, setLang] = useState(initialLang);
  return (
    <div dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <LangLinks lang={lang} onChange={setLang} className="mb-4 flex justify-end gap-3 text-sm" />
      <h1 className="text-xl font-semibold">{t('login.title', lang)}</h1>
      <p className="mt-1 text-sm text-gray-600">{t('login.hint', lang)}</p>
      <LoginForm lang={lang} />
    </div>
  );
}
