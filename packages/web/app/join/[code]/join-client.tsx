'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { t, tf, type Lang } from '../../../lib/i18n/strings';
import { LangLinks } from '../../components/lang-links';
import { detectPlatform, type InstallPlatform } from '../../../lib/pwa-install';
import { subscribe, hasPrompt, getInstalled, getServerSnapshot, triggerInstall } from '../../../lib/pwa-install-store';

type State = 'notFound' | 'done' | 'password' | 'install';

const BTN = 'block w-full rounded-xl px-4 py-4 text-center text-lg font-semibold';
const BTN_MAIN = `${BTN} bg-blue-600 text-white disabled:opacity-50`;
const BTN_SOFT = `${BTN} border border-gray-300 bg-white text-gray-900`;

/** Telegram / Facebook / Instagram / Android WebView in-app browsers can't install a web app. */
const inAppBrowser = (ua: string) => /Telegram|FBAN|FBAV|Instagram|; wv\)/i.test(ua);

export function JoinClient({ code, initialLang, initialState, name, managerPhone, dev }: {
  code: string; initialLang: Lang; initialState: State; name: string; managerPhone: string; dev: boolean;
}) {
  const [state, setState] = useState<State>(initialState);
  const [lang, setLang] = useState(initialLang);
  return (
    <div className="space-y-6" dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <LangLinks lang={lang} onChange={setLang} className="flex justify-end gap-3 text-sm" />
      {state === 'notFound' && <p className="text-lg">{t('join.notFound', lang)}</p>}
      {state === 'done' && (
        <>
          <p className="text-lg">{t('join.done', lang)}</p>
          <a href={`/login?lang=${lang}`} className={BTN_MAIN}>{t('join.toLogin', lang)}</a>
        </>
      )}
      {state === 'password' && <PasswordStep code={code} lang={lang} name={name} onDone={() => setState('install')} />}
      {state === 'install' && <InstallStep lang={lang} dev={dev} />}
      <Help code={code} lang={lang} managerPhone={managerPhone} canTell={state !== 'notFound'} step={state} />
    </div>
  );
}

function PasswordStep({ code, lang, name, onDone }: { code: string; lang: Lang; name: string; onDone: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clean = (s: string) => s.replace(/[\s\-.]/g, '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (clean(a) !== clean(b)) return setError(t('join.tzMismatch', lang));
    if (!/^[A-Za-z0-9]{5,12}$/.test(clean(a))) return setError(t('join.tzInvalid', lang));
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/join/${encodeURIComponent(code)}/password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teudatZeut: a }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok || j.reason === 'already_set') return onDone();
      setError(j.reason === 'invalid' ? t('join.tzInvalid', lang) : t('join.saveFailed', lang));
    } catch {
      setError(t('join.saveFailed', lang));
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-2 w-full rounded-xl border border-gray-300 px-4 py-4 text-2xl tracking-widest';
  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{name ? tf('join.welcome', lang, { name }) : t('join.welcomeNoName', lang)}</h1>
        <p className="mt-2 text-lg text-gray-700">{t('join.fromRoma', lang)}</p>
      </div>
      <label className="block">
        <span className="text-lg font-semibold">{t('join.tzTitle', lang)}</span>
        <p className="text-base text-gray-600">{t('join.tzHint', lang)}</p>
        <input className={input} inputMode="numeric" autoComplete="off" value={a} onChange={(e) => setA(e.target.value)} />
      </label>
      <label className="block">
        <span className="text-lg font-semibold">{t('join.tzAgain', lang)}</span>
        <input className={input} inputMode="numeric" autoComplete="off" value={b} onChange={(e) => setB(e.target.value)} />
      </label>
      {error && <p className="rounded-xl bg-red-50 p-4 text-lg text-red-800">{error}</p>}
      <button className={BTN_MAIN} disabled={busy || !a || !b}>{t('join.next', lang)}</button>
    </form>
  );
}

function InstallStep({ lang, dev }: { lang: Lang; dev: boolean }) {
  const [platform, setPlatform] = useState<InstallPlatform | null>(null);
  const [inApp, setInApp] = useState(false);
  const installed = useSyncExternalStore(subscribe, getInstalled, getServerSnapshot);
  const promptAvailable = useSyncExternalStore(subscribe, hasPrompt, getServerSnapshot);

  useEffect(() => {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    setPlatform(detectPlatform({ userAgent: navigator.userAgent, standalone: (navigator as Navigator & { standalone?: boolean }).standalone }, standalone));
    setInApp(inAppBrowser(navigator.userAgent));
  }, []);

  if (platform === null) return null;
  if (platform === 'installed' || installed) {
    return (
      <div className="space-y-5">
        <p className="text-lg">{t('join.installed', lang)}</p>
        <a href={`/login?lang=${lang}`} className={BTN_MAIN}>{t('join.toLogin', lang)}</a>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t('join.installTitle', lang)}</h1>
      <p className="text-lg text-gray-700">{t('join.installWhy', lang)}</p>
      {inApp ? (
        <>
          <p className="rounded-xl bg-amber-50 p-4 text-lg">{t('join.installInApp', lang)}</p>
          <CopyLink lang={lang} />
        </>
      ) : platform === 'ios' ? (
        <>
        <ol className="space-y-4 text-lg">
          <li>1️⃣ {t('install.iosStep1', lang)} <span aria-hidden>⬆️</span></li>
          <li>2️⃣ {t('install.iosStep2', lang)} <span aria-hidden>➕</span></li>
          <li>3️⃣ {t('install.iosStep3', lang)}</li>
        </ol>
        {/* Telegram / WhatsApp on iPhone open links in a view with a plain Safari user agent and no "Add to Home Screen". */}
        <p className="text-lg text-gray-700">{t('join.iosNoA2hs', lang)}</p>
        <CopyLink lang={lang} />
        </>
      ) : (
        <>
          {promptAvailable && (
            <>
              <p className="text-lg">{t('join.installAndroid', lang)}</p>
              <button type="button" className={BTN_MAIN} onClick={() => void triggerInstall()}>{t('install.button', lang)}</button>
            </>
          )}
          <p className="text-lg text-gray-700">{t('join.installAndroidMenu', lang)}</p>
        </>
      )}
      <p className="rounded-xl bg-blue-50 p-4 text-lg">{t('join.afterInstall', lang)}</p>
      {dev && <a href="/login" className="block text-center text-sm text-gray-400 underline">{t('join.devContinue', lang)}</a>}
    </div>
  );
}

/** Copy button plus the link as selectable text: clipboard often fails inside in-app browsers. */
function CopyLink({ lang }: { lang: Lang }) {
  const [copied, setCopied] = useState(false);
  const link = typeof location === 'undefined' ? '' : location.href.split('?')[0];
  return (
    <div className="space-y-2">
      <button type="button" className={BTN_MAIN} onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}>
        {copied ? t('join.copied', lang) : t('join.copyLink', lang)}
      </button>
      <p className="select-all break-all rounded-xl border border-gray-200 bg-white p-3 font-mono text-base">{link}</p>
    </div>
  );
}

function Help({ code, lang, managerPhone, canTell, step }: { code: string; lang: Lang; managerPhone: string; canTell: boolean; step: State }) {
  const [sent, setSent] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  // Unknown link: we don't know who this is, so ask for a phone number to call back.
  const needPhone = !canTell;
  async function send() {
    if (needPhone && phone.replace(/\D/g, '').length < 9) return setError(t('join.phoneNeeded', lang));
    setError('');
    await fetch(`/api/join/${encodeURIComponent(code)}/help`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step, phone }),
    }).catch(() => null);
    setSent(true);
  }
  return (
    <div className="space-y-3 border-t border-gray-200 pt-6">
      <a href="/help" target="_blank" rel="noopener" className={`${BTN_SOFT} block text-center`}>{t('join.guide', lang)}</a>
      {sent ? (
        <p className="rounded-xl bg-green-50 p-4 text-lg text-green-800">{t('join.helpSent', lang)}</p>
      ) : (
        <>
          {needPhone && (
            <label className="block">
              <span className="text-lg font-semibold">{t('join.yourPhone', lang)}</span>
              <input className="mt-2 w-full rounded-xl border border-gray-300 px-4 py-4 text-2xl" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
          )}
          {error && <p className="rounded-xl bg-red-50 p-4 text-lg text-red-800">{error}</p>}
          <button type="button" className={BTN_SOFT} onClick={() => void send()}>
            {t(needPhone ? 'join.sendToManager' : 'join.help', lang)}
          </button>
        </>
      )}
      {managerPhone && <a href={`tel:${managerPhone}`} className={BTN_SOFT}>📞 {t('join.call', lang)}</a>}
    </div>
  );
}
