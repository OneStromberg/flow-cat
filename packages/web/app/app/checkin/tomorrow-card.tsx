'use client';

import { useState } from 'react';
import { t, type Lang } from '../../../lib/i18n/strings';
import type { CheckinData } from '../../../lib/data/worker-checkin';

type Shift = NonNullable<CheckinData['tomorrow']>[number];
const BTN = 'block w-full rounded-xl px-4 py-4 text-center text-lg font-semibold disabled:opacity-50';

/** "Tomorrow you have a shift — are you coming?" Answer goes to the managers' readiness card. */
export function TomorrowCard({ shift, lang, onAnswered }: { shift: Shift; lang: Lang; onAnswered: () => void }) {
  const [answer, setAnswer] = useState(shift.confirmed);
  const [editing, setEditing] = useState(!shift.confirmed);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send(a: 'yes' | 'no') {
    setBusy(true);
    setFailed(false);
    const res = await fetch('/api/shift/confirm', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instanceId: shift.instanceId, answer: a }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setFailed(true);
    setAnswer(a);
    setEditing(false);
    onAnswered();
  }

  return (
    <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
      <p className="text-lg font-semibold text-gray-900">{t('checkin.tomorrowTitle', lang)}</p>
      <p className="text-lg text-gray-800">{shift.location} · {shift.start}–{shift.end}</p>
      {editing ? (
        <>
          <p className="text-lg text-gray-800">{t('checkin.tomorrowAsk', lang)}</p>
          <div className="space-y-3">
            <button type="button" disabled={busy} className={`${BTN} bg-green-600 text-white`} onClick={() => void send('yes')}>{t('checkin.yesComing', lang)}</button>
            <button type="button" disabled={busy} className={`${BTN} border border-gray-300 bg-white text-gray-900`} onClick={() => void send('no')}>{t('checkin.noComing', lang)}</button>
          </div>
          {failed && <p className="text-base text-red-700">{t('join.saveFailed', lang)}</p>}
        </>
      ) : (
        <>
          <p className="text-lg text-gray-900">{t(answer === 'yes' ? 'checkin.confirmedYes' : 'checkin.confirmedNo', lang)}</p>
          <button type="button" className="text-base text-gray-600 underline" onClick={() => setEditing(true)}>{t('checkin.changeAnswer', lang)}</button>
        </>
      )}
    </div>
  );
}
