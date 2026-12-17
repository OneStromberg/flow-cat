'use client';

import { useEffect, useState } from 'react';
import { useSWRConfig } from 'swr';
import { MultiSelectDropdown } from '../../components/multi-select-dropdown';
import { SearchableSelect } from '../../components/searchable-select';
import { t, tValidation, type Lang, type StringKey } from '../../../lib/i18n/strings';
import type { ProfileData } from '../../../lib/data/worker-profile';

type Opt = { value: string; label: string; search?: string };
export type ProfileOptions = { cities: Opt[]; transportation: string[]; hebrewLevel: string[]; schedule: string[] };
type Answers = ProfileData['answers'];

/** `submitLabel` (onboarding): a plain always-visible submit button instead of the floating save bar; `onSaved` runs after a save. */
export function ProfileForm({ initial, options, lang, submitLabel, onSaved }: {
  initial: Answers; options: ProfileOptions; lang: Lang; submitLabel?: string; onSaved?: () => void;
}) {
  const { mutate } = useSWRConfig();
  const [v, setV] = useState<Answers>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');
  const [baseline, setBaseline] = useState<Answers>(initial);
  const dirty = JSON.stringify(v) !== JSON.stringify(baseline);
  // "Saved" shows in the bar for a moment, then the bar slides away.
  useEffect(() => {
    if (status !== 'saved') return;
    const id = setTimeout(() => setStatus('idle'), 2000);
    return () => clearTimeout(id);
  }, [status]);
  const set = <K extends keyof Answers>(k: K, val: Answers[K]) => { setV((p) => ({ ...p, [k]: val })); setStatus('idle'); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('busy');
    setErrors({});
    try {
      const res = await fetch('/api/worker/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setStatus('saved');
        setBaseline(v);
        // Keep the cached copy in step without remounting the form (which would hide "Saved").
        mutate('/api/worker/profile', (d?: ProfileData) => d && { ...d, answers: v }, { revalidate: false });
        onSaved?.();
      } else {
        if (data.errors) setErrors(data.errors);
        setStatus('failed');
      }
    } catch {
      setStatus('failed');
    }
  }

  const field = (k: keyof Answers, labelKey: StringKey, control: React.ReactNode) => (
    <div>
      <label htmlFor={`pf-${k}`} className="block text-sm font-medium text-gray-700">{t(labelKey, lang)}</label>
      <div className="mt-1">{control}</div>
      {errors[k] && <p className="mt-1 text-sm text-red-600">{tValidation(errors[k], lang)}</p>}
    </div>
  );
  const cls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base';
  const select = (k: 'city' | 'transportation' | 'hebrewLevel' | 'schedule', opts: Opt[]) => (
    <select id={`pf-${k}`} className={cls} value={v[k]} onChange={(e) => set(k, e.target.value)}>
      <option value="">{t('common.choose', lang)}</option>
      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  const enumOpts = (group: string, values: string[]): Opt[] =>
    values.map((value) => ({ value, label: t(`opt.${group}.${value}` as StringKey, lang) }));
  const cityLabel = new Map(options.cities.map((c) => [c.value, c.label]));

  return (
    <form onSubmit={submit} className={`space-y-4 ${!submitLabel && (dirty || status === 'saved') ? 'pb-20' : ''}`}>
      <h2 className="text-base font-semibold">{t('profile.about', lang)}</h2>
      {field('city', 'profile.city',
        <SearchableSelect id="pf-city" value={v.city} options={options.cities} onChange={(val) => set('city', val)}
          placeholder={t('common.choose', lang)} searchPlaceholder={t('common.search', lang)} noMatchesLabel={t('common.noMatches', lang)} className="text-base" />)}
      {field('contactPhone', 'profile.contactPhone',
        <input id="pf-contactPhone" type="tel" inputMode="tel" autoComplete="tel" className={cls} value={v.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} />)}
      {field('transportation', 'profile.transportation', select('transportation', enumOpts('transportation', options.transportation)))}
      {field('workCities', 'profile.workCities', <>
        <MultiSelectDropdown label={t('common.choose', lang)} options={options.cities} selected={v.workCities} onChange={(next) => set('workCities', next)} searchPlaceholder={t('common.search', lang)} noMatchesLabel={t('common.noMatches', lang)} />
        {v.workCities.length > 0 && (
          <p className="mt-1.5 text-sm text-gray-600">{v.workCities.map((c) => cityLabel.get(c) ?? c).join(' · ')}</p>
        )}
      </>)}
      {field('hebrewLevel', 'profile.hebrewLevel', select('hebrewLevel', enumOpts('hebrewLevel', options.hebrewLevel)))}
      {field('schedule', 'profile.schedule', select('schedule', enumOpts('schedule', options.schedule)))}
      {submitLabel && (
        <>
          <button type="submit" disabled={status === 'busy'} className="block w-full rounded-xl bg-blue-600 px-4 py-4 text-lg font-semibold text-white disabled:opacity-50">
            {submitLabel}
          </button>
          {status === 'failed' && <p className="text-base text-red-600">{t('profile.saveFailed', lang)}</p>}
        </>
      )}
      {!submitLabel && (dirty || status === 'saved') && (
        // Sits just above the bottom menu (WorkerNav, fixed bottom-0).
        <div className="fixed inset-x-0 bottom-[4.5rem] z-20 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto flex max-w-md items-center gap-3">
            {status === 'saved' && !dirty ? (
              <span className="flex-1 py-2.5 text-center text-base font-medium text-green-700">{t('profile.saved', lang)}</span>
            ) : (
              <>
                <button type="submit" disabled={status === 'busy'} className="flex-1 rounded-lg bg-gray-900 px-4 py-2.5 text-base font-medium text-white disabled:opacity-50">
                  {t('common.save', lang)}
                </button>
                {status === 'failed' && <span className="text-sm text-red-600">{t('profile.saveFailed', lang)}</span>}
              </>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
