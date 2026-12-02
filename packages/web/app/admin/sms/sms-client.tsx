'use client';

import { useCallback, useEffect, useState } from 'react';
import { checkSmsTemplate, smsSegments, renderSms } from '@scourage/worklog-core/sms-text';

type Lang = 'ru' | 'he' | 'en';
interface Tpl { text: string; by: string; at: string; isDefault: boolean }
interface Data { templates: Record<Lang, Tpl>; today: { count: number; segments: number }; cap: number; price: number }

const LABEL: Record<Lang, string> = { ru: 'Русский', he: 'עברית', en: 'English' };
/** Price preview uses a typical name in the template's own language (a Cyrillic name would make English look 2× pricier). */
const SAMPLE_NAME: Record<Lang, string> = { ru: 'Александр', he: 'אלכסנדר', en: 'Alexander' };
const SAMPLE_LINK = 'https://flow-cat.vercel.app/join/XXXXXXXX';

export function SmsClient() {
  const [d, setD] = useState<Data | null>(null);
  const [text, setText] = useState<Partial<Record<Lang, string>>>({});
  const [msg, setMsg] = useState<{ lang: Lang; text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/sms', { cache: 'no-store' });
    if (r.ok) setD(await r.json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save(lang: Lang) {
    const t = text[lang] ?? d!.templates[lang].text;
    const problem = checkSmsTemplate(t);
    if (problem) { setMsg({ lang, text: problem }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/admin/sms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, text: t }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { await load(); setText((x) => ({ ...x, [lang]: undefined })); setMsg({ lang, text: 'Сохранено ✅', ok: true }); }
      else setMsg({ lang, text: r.status === 401 ? 'Вы вышли из системы — войдите заново' : j.error || 'Не получилось, попробуйте ещё раз' });
    } catch { setMsg({ lang, text: 'Нет связи, попробуйте ещё раз' }); } finally { setBusy(false); }
  }

  async function test(lang: Lang) {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/admin/sms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', lang }) });
      const j = await r.json().catch(() => ({}));
      setMsg({ lang, ok: !!j.ok, text: j.ok ? 'Тест отправлен на ваш номер ✅' : `Не отправлено: ${String(j.result ?? '').split('(')[1]?.split(')')[0] || 'ошибка'}` });
      await load();
    } catch { setMsg({ lang, text: 'Нет связи, попробуйте ещё раз' }); } finally { setBusy(false); }
  }

  if (!d) return <main className="mx-auto max-w-lg px-4 py-8 text-gray-500">Загружаем…</main>;
  return (
    <main className="mx-auto max-w-lg px-4 py-8 pb-24">
      <h1 className="text-2xl font-bold text-gray-900">SMS-приглашения</h1>
      <p className="mt-1 text-sm text-gray-600">SMS уходит только с приглашением в приложение. {'{name}'} — имя, {'{link}'} — ссылка (обязательно).</p>
      <p className="mt-2 font-medium text-gray-900">Сегодня отправлено: {d.today.count} из {d.cap} · ≈ ${(d.today.segments * d.price).toFixed(2)}</p>
      {(['ru', 'he', 'en'] as Lang[]).map((lang) => {
        const t = text[lang] ?? d.templates[lang].text;
        const seg = smsSegments(renderSms(t, { name: SAMPLE_NAME[lang], link: SAMPLE_LINK }));
        const tpl = d.templates[lang];
        return (
          <section key={lang} className="mt-6 space-y-2 rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-lg font-semibold text-gray-900">{LABEL[lang]}</h2>
            <textarea value={t} onChange={(e) => setText((x) => ({ ...x, [lang]: e.target.value }))} rows={4} dir={lang === 'he' ? 'rtl' : 'ltr'}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base" />
            <p className="text-sm text-gray-600">≈ {seg} сегм. · ${(seg * d.price).toFixed(2)} за SMS · {tpl.isDefault ? 'текст по умолчанию' : `изменил(а) ${tpl.by}, ${new Date(tpl.at).toLocaleDateString('ru-RU')}`}</p>
            {msg?.lang === lang && <p role="status" className={`text-sm font-medium ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}
            <button type="button" disabled={busy} onClick={() => save(lang)}
              className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            <button type="button" disabled={busy} onClick={() => test(lang)}
              className="w-full rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-800 disabled:opacity-50">Отправить тест себе (сохранённый текст)</button>
          </section>
        );
      })}
    </main>
  );
}
