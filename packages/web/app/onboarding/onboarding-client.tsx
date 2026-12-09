'use client';

import { useEffect, useState } from 'react';
import { t, tf, type Lang } from '../../lib/i18n/strings';
import type { ProfileData } from '../../lib/data/worker-profile';
import { ProfileForm, type ProfileOptions } from '../app/profile/profile-form';
import { NotificationsOptin } from '../components/notifications-optin';

const BTN = 'block w-full rounded-xl px-4 py-4 text-center text-lg font-semibold';
const BTN_MAIN = `${BTN} bg-blue-600 text-white disabled:opacity-50`;
const BTN_SOFT = `${BTN} border border-gray-300 bg-white text-gray-900`;

const post = (body: object) =>
  fetch('/api/onboarding', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function OnboardingClient({ lang, step: initialStep, profile, options, managerPhone, nameOnly = false }: {
  lang: Lang; step: 'profile' | 'notify'; profile: ProfileData; options: ProfileOptions; managerPhone: string; nameOnly?: boolean;
}) {
  const [step, setStep] = useState(initialStep);
  const [first, setFirst] = useState(profile.name.trim().split(/\s+/)[0] ?? '');
  const [last, setLast] = useState(profile.name.trim().split(/\s+/).slice(1).join(' '));
  const [error, setError] = useState('');

  return (
    <div className="space-y-6">
      {!nameOnly && <p className="text-base text-gray-500">{tf('onboard.step', lang, { n: step === 'profile' ? 1 : 2, total: 2 })}</p>}
      {step === 'profile' ? (
        <>
          <div>
            <h1 className="text-2xl font-bold">{t('onboard.profileTitle', lang)}</h1>
            <p className="mt-2 text-lg text-gray-700">{t('onboard.profileHint', lang)}</p>
          </div>
          <label className="block">
            <span className="block text-lg font-medium text-gray-800">{t('onboard.firstName', lang)} *</span>
            <input className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-lg" value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" required />
          </label>
          <label className="block">
            <span className="block text-lg font-medium text-gray-800">{t('onboard.lastName', lang)} *</span>
            <input className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-lg" value={last} onChange={(e) => setLast(e.target.value)} autoComplete="family-name" required />
          </label>
          <ProfileForm
            initial={profile.answers}
            options={options}
            lang={lang}
            submitLabel={t('join.next', lang)}
            onSaved={async () => {
              if (!first.trim() || !last.trim()) { setError(t('onboard.nameRequired', lang)); return; }
              const res = await post({ step: nameOnly ? 'name' : 'profile_done', first, last }).catch(() => null);
              if (res?.status === 400) setError(t('onboard.nameRequired', lang));
              else if (!res?.ok) setError(t('join.saveFailed', lang));
              else if (nameOnly) window.location.assign('/app/checkin');
              else setStep('notify');
            }}
          />
        </>
      ) : (
        <NotifyStep lang={lang} telegramLinked={profile.telegramLinked} telegramUrl={profile.telegramConnectUrl} onError={setError} />
      )}
      {error && <p className="rounded-xl bg-red-50 p-4 text-lg text-red-800">{error}</p>}
      <Help lang={lang} managerPhone={managerPhone} step={step} />
    </div>
  );
}

function NotifyStep({ lang, telegramLinked, telegramUrl, onError }: {
  lang: Lang; telegramLinked: boolean; telegramUrl: string | null; onError: (e: string) => void;
}) {
  const [telegram, setTelegram] = useState(telegramLinked);
  const [push, setPush] = useState<'unsupported' | 'off' | 'on'>('off');
  const [noTelegram, setNoTelegram] = useState(false);
  const [busy, setBusy] = useState(false);

  // Telegram is linked in another app (the bot), push in a system prompt: poll both until one is on.
  useEffect(() => {
    const check = async () => {
      if (!telegram) {
        const d = await fetch('/api/worker/profile').then((r) => r.json()).catch(() => null);
        if (d?.telegramLinked) setTelegram(true);
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
        setPush('unsupported');
      } else {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        setPush(reg ? (sub ? 'on' : 'off') : 'unsupported');
      }
    };
    void check();
    const id = setInterval(check, 3000);
    return () => clearInterval(id);
  }, [telegram]);

  // No Telegram is fine, and notifications may be blocked (incognito, browser settings): never a dead end.
  const canFinish = telegram || push === 'on' || noTelegram;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t('onboard.notifyTitle', lang)}</h1>
        <p className="mt-2 text-lg text-gray-700">{t('onboard.notifyHint', lang)}</p>
      </div>
      {telegram ? (
        <p className="rounded-xl bg-green-50 p-4 text-lg text-green-800">{t('onboard.telegramDone', lang)}</p>
      ) : telegramUrl && !noTelegram ? (
        <a href={telegramUrl} target="_blank" rel="noopener noreferrer" className={`${BTN} bg-sky-600 text-white`}>✈️ {t('onboard.connectTelegram', lang)}</a>
      ) : null}
      {!telegram && !noTelegram && (
        <button type="button" className={BTN_SOFT} onClick={() => setNoTelegram(true)}>{t('onboard.noTelegram', lang)}</button>
      )}
      <NotificationsOptin lang={lang} />
      {push === 'on' && <p className="rounded-xl bg-green-50 p-4 text-lg text-green-800">{t('onboard.pushDone', lang)}</p>}
      {noTelegram && !telegram && push !== 'on' && <p className="text-lg text-gray-700">{t('onboard.needPush', lang)}</p>}
      <button
        type="button"
        className={BTN_MAIN}
        disabled={!canFinish || busy}
        onClick={async () => {
          setBusy(true);
          const res = await post({ step: 'done' }).catch(() => null);
          if (res?.ok) location.href = '/app/checkin';
          else { onError(t('join.saveFailed', lang)); setBusy(false); }
        }}
      >
        {t('onboard.finish', lang)}
      </button>
    </div>
  );
}

function Help({ lang, managerPhone, step }: { lang: Lang; managerPhone: string; step: string }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-3 border-t border-gray-200 pt-6">
      <a href="/help" target="_blank" rel="noopener" className={`${BTN_SOFT} block text-center`}>{t('join.guide', lang)}</a>
      {sent ? (
        <p className="rounded-xl bg-green-50 p-4 text-lg text-green-800">{t('join.helpSent', lang)}</p>
      ) : (
        <button type="button" className={BTN_SOFT} onClick={() => post({ step: 'help', at: step }).then(() => setSent(true), () => setSent(true))}>
          {t('join.help', lang)}
        </button>
      )}
      {managerPhone && <a href={`tel:${managerPhone}`} className={BTN_SOFT}>📞 {t('join.call', lang)}</a>}
    </div>
  );
}
