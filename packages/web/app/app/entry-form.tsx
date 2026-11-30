'use client';

import { t, fmtHours, questionLabel, tValidation, DEFAULT_LANG, type Lang } from '../../lib/i18n/strings';
import { useState } from 'react';
import type { Widget } from '../../lib/form-widgets';

export function EntryForm({ widgets, today, lang = DEFAULT_LANG }: { widgets: Widget[]; today: string; lang?: Lang }) {
  const initial: Record<string, string> = {};
  for (const w of widgets) initial[w.key] = w.kind === 'date' ? today : '';

  const [answers, setAnswers] = useState<Record<string, string>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'saving' | 'done'>('idle');
  const [hours, setHours] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);

  const set = (key: string, value: string) => setAnswers((a) => ({ ...a, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('saving');
    setErrors({});
    setFatal(null);
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setHours(data.hours ?? null);
        setStatus('done');
      } else if (res.status === 400 && data.errors) {
        setErrors(data.errors);
        setStatus('idle');
      } else {
        setFatal(t('entry.saveFailed', lang));
        setStatus('idle');
      }
    } catch {
      setFatal(t('checkin.network', lang));
      setStatus('idle');
    }
  }

  if (status === 'done') {
    return (
      <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-center">
        <div className="text-2xl">✅</div>
        <p className="mt-1 font-medium">{t('entry.logged', lang)}{hours ? ` ${fmtHours(hours, lang)}` : ''}</p>
        <button className="mt-3 rounded-lg bg-gray-900 px-4 py-2 text-sm text-white"
          onClick={() => { setAnswers(initial); setStatus('idle'); }}>{t('entry.logAnother', lang)}</button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {widgets.map((w) => (
        <div key={w.key}>
          <label className="block text-sm font-medium text-gray-700">
            {questionLabel(w.key, w.label, lang)}{!w.required && <span className="text-gray-400"> ({t('common.optional', lang)})</span>}
          </label>
          {w.kind === 'select' ? (
            <select className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-3 text-base"
              value={answers[w.key]} onChange={(e) => set(w.key, e.target.value)}>
              <option value="">{t('common.choose', lang)}</option>
              {w.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-3 text-base"
              type={w.kind === 'date' ? 'date' : w.kind === 'time' ? 'time' : w.kind === 'number' ? 'number' : 'text'}
              value={answers[w.key]} max={w.kind === 'date' ? today : undefined}
              onChange={(e) => set(w.key, e.target.value)} />
          )}
          {errors[w.key] && <p className="mt-1 text-sm text-red-600">{tValidation(errors[w.key], lang)}</p>}
        </div>
      ))}
      {fatal && <p className="text-sm text-red-600">{fatal}</p>}
      <button type="submit" disabled={status === 'saving'}
        className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
        {status === 'saving' ? t('checkin.saving', lang) : t('common.submit', lang)}
      </button>
    </form>
  );
}
