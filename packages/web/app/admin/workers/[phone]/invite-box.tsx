'use client';

import { useEffect, useState } from 'react';

const STEP = { invited: 'ещё не открыл ссылку', password: 'поставил пароль, не вошёл в приложение', profile_done: 'заполнил анкету, не включил уведомления' } as const;

/** Admin: an invited worker's link (copy) and "send again" (re-posts it to the managers' group; later: SMS). */
export function InviteBox({ phone, code, step }: { phone: string; code: string; step: keyof typeof STEP }) {
  const [status, setStatus] = useState('');
  // Origin only after mount: rendering it on the server too would mismatch on hydration.
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const link = `${origin}/join/${code}`;
  return (
    <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <h2 className="font-semibold">📨 Регистрация не завершена</h2>
      <p className="mt-1 text-gray-700">Шаг: {STEP[step]}</p>
      <p className="mt-2 break-all font-mono text-xs">{link}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="rounded-lg border border-gray-300 bg-white px-3 py-1.5"
          onClick={() => navigator.clipboard?.writeText(link).then(() => setStatus('Скопировано ✓'))}>Скопировать ссылку</button>
        <button type="button" className="rounded-lg bg-gray-900 px-3 py-1.5 text-white"
          onClick={async () => {
            const r = await fetch(`/api/admin/workers/${encodeURIComponent(phone)}/invite`, { method: 'POST' }).catch(() => null);
            setStatus(r?.ok ? 'Ссылка отправлена в группу ✓' : 'Не получилось');
          }}>Отправить ещё раз</button>
      </div>
      {status && <p className="mt-2 text-green-700">{status}</p>}
    </section>
  );
}
