'use client';

import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { waFormProblem } from '../../../lib/wa-admin';

interface Person { phone: string; name: string; role: string; matched: '' | 'yes' | 'no'; by: string; at: string; note: string }
interface Group { jid: string; name: string; note: string }
interface Status { state: '' | 'qr' | 'connected' | 'disconnected'; qr: string; updatedAt: string; people: Person[]; groups: Group[]; available: Array<{ jid: string; name: string }>; send?: { on: boolean; by: string; at: string; cap: number } }

const ROLE: Record<string, string> = { worker: 'работник', manager: 'менеджер', admin: 'админ' };
type ContactsApi = { select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };

export function WhatsappClient() {
  const [s, setS] = useState<Status | null>(null);
  const [svg, setSvg] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<{ phone: string; note: string } | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<'worker' | 'manager'>('worker');
  const [needName, setNeedName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ where: string; text: string; ok?: boolean } | null>(null);
  const [canPick, setCanPick] = useState(false);
  const [gjid, setGjid] = useState('');
  const [gnote, setGnote] = useState('');
  const [gedit, setGedit] = useState<{ jid: string; note: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/whatsapp/status', { cache: 'no-store' });
    if (r.ok) setS(await r.json());
  }, []);

  useEffect(() => {
    setCanPick(typeof navigator !== 'undefined' && 'contacts' in navigator);
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (s?.state === 'qr' && s.qr) QRCode.toString(s.qr, { type: 'svg', margin: 1 }).then(setSvg).catch(() => setSvg(''));
    else setSvg('');
  }, [s?.state, s?.qr]);

  /** where: which form the answer is shown under ('person', 'group', 'edit:<id>'). problem: what's missing, if anything. */
  async function send(where: string, body: Record<string, unknown>, problem = '') {
    if (problem) { setMsg({ where, text: problem }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/admin/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok !== false) {
        setPhone(''); setName(''); setNote(''); setNeedName(false); setEditing(null); setGjid(''); setGnote(''); setGedit(null);
        await load();
        setMsg({ where: where.startsWith('edit:') ? 'list' : where, text: body.action === 'remove' || body.action === 'group_remove' ? 'Убрано ✅' : 'Сохранено ✅', ok: true });
        return;
      }
      if (j.error === 'need_name') { setNeedName(true); setMsg({ where, text: 'Этого номера нет в FlowCat — впишите имя и нажмите ещё раз' }); }
      else if (r.status === 401) setMsg({ where, text: 'Вы вышли из системы — войдите заново' });
      else setMsg({ where, text: j.error === 'invalid_phone' ? 'Неверный номер' : 'Не получилось, попробуйте ещё раз' });
    } catch { setMsg({ where, text: 'Нет связи, попробуйте ещё раз' }); } finally { setBusy(false); }
  }
  const Msg = ({ where }: { where: string }) => msg?.where === where
    ? <p role="status" className={`text-sm font-medium ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p> : null;

  async function pick() {
    try {
      const [c] = await (navigator as unknown as { contacts: ContactsApi }).contacts.select(['name', 'tel']);
      if (c?.tel?.[0]) { setPhone(c.tel[0]); setName(c.name?.[0] ?? ''); }
    } catch { /* closed the picker */ }
  }

  const state = s?.state ?? '';
  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">WhatsApp Ромы</h1>
      <p className="mt-1 text-sm text-gray-600">Слушаем только номера и группы из списков ниже. Остальные чаты не читаются и не сохраняются.</p>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
        {state === 'connected' && <p className="font-medium text-green-700">Подключено ✅</p>}
        {state === 'qr' && (
          <div>
            <p className="font-medium text-gray-900">Отсканируйте QR в WhatsApp → Связанные устройства</p>
            {svg ? <div className="mx-auto mt-3 w-64" dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="mt-2 text-gray-500">Загружаем QR…</p>}
          </div>
        )}
        {(state === 'disconnected' || state === '') && <p className="font-medium text-amber-700">Отключено — ждём слушателя</p>}
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="text-lg font-semibold text-gray-900">Отправка сообщений от Ромы</h2>
        <p className="mt-1 text-sm text-gray-600">
          Hermes сможет писать работникам с этого WhatsApp — только после ✅ менеджера в группе, не больше {s?.send?.cap ?? 20} в день. Ответы не читаются, если человека нет в списке ниже.
        </p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className={`font-medium ${s?.send?.on ? 'text-green-700' : 'text-gray-700'}`}>
            {s?.send?.on ? `Включено${s.send.by ? ` (${s.send.by})` : ''}` : 'Выключено'}
          </span>
          <button type="button" disabled={busy || !s} onClick={() => send('send', { action: 'send', on: !s?.send?.on })}
            className={`rounded-lg px-4 py-2 text-base font-medium text-white disabled:opacity-50 ${s?.send?.on ? 'bg-gray-700' : 'bg-green-700'}`}>
            {s?.send?.on ? 'Выключить' : 'Включить'}
          </button>
        </div>
        <Msg where="send" />
      </section>

      <section className="mt-6">
        <h2 className="text-lg font-semibold text-gray-900">Кого слушаем ({s?.people.length ?? 0})</h2>
        <Msg where="list" />
        <ul className="mt-3 space-y-2">
          {(s?.people ?? []).map((p) => (
            <li key={p.phone} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2">
              <div>
                <a href={`/admin/workers/${encodeURIComponent(p.phone)}`} className="font-medium text-gray-900 hover:underline">{p.name || p.phone}</a>
                <div className="text-sm text-gray-600">
                  {ROLE[p.role] ?? p.role} · {p.matched === 'yes' ? '✅ в WhatsApp' : p.matched === 'no' ? '❌ не найден в WhatsApp' : '… проверяется'}
                </div>
                {editing?.phone === p.phone ? (
                  <div className="mt-2 space-y-2">
                    <textarea value={editing.note} onChange={(e) => setEditing({ phone: p.phone, note: e.target.value })} rows={3}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                    <Msg where={`edit:${p.phone}`} />
                    <button type="button" disabled={busy} onClick={() => send(`edit:${p.phone}`, { action: 'note', phone: p.phone, note: editing.note }, editing.note.trim() ? '' : 'Напишите, что мы ждём от этого человека')}
                      className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">Сохранить</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setEditing({ phone: p.phone, note: p.note })} className="mt-1 block text-left text-sm text-gray-800">
                    {p.note ? `📝 ${p.note}` : '📝 Нет описания — нажмите, чтобы добавить'}
                  </button>
                )}
              </div>
              <button type="button" disabled={busy} onClick={() => send('list', { action: 'remove', phone: p.phone })}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-800 disabled:opacity-50">Убрать</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="text-lg font-semibold text-gray-900">Добавить номер</h2>
        <div className="flex gap-2">
          <input value={phone} onChange={(e) => { setPhone(e.target.value); setNeedName(false); }} inputMode="tel" placeholder="050-123-4567"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base" />
          {canPick && <button type="button" onClick={pick} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Из контактов</button>}
        </div>
        {needName && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">Этого номера нет в FlowCat — добавим человека:</p>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base" />
            <select value={role} onChange={(e) => setRole(e.target.value as 'worker' | 'manager')} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base">
              <option value="worker">Работник</option>
              <option value="manager">Менеджер (например, на объекте)</option>
            </select>
          </div>
        )}
        <label className="block text-sm text-gray-700">Что именно и как мы ждём от этого человека?
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3}
            placeholder="Например: старший на объекте Азриэли — сообщает о проблемах и изменениях смен, присылает фото журнала"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" />
        </label>
        <Msg where="person" />
        <button type="button" disabled={busy}
          onClick={() => send('person', { action: 'add', phone, name, role, note }, waFormProblem({ phone, note, needName, name }))}
          className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
          {busy ? 'Сохраняем…' : 'Добавить номер'}
        </button>
      </section>

      <section className="mt-6">
        <h2 className="text-lg font-semibold text-gray-900">Группы ({s?.groups?.length ?? 0})</h2>
        <Msg where="groups" />
        <ul className="mt-3 space-y-2">
          {(s?.groups ?? []).map((g) => (
            <li key={g.jid} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-gray-900">👥 {g.name || 'Группа без названия'}</div>
                {gedit?.jid === g.jid ? (
                  <div className="mt-2 space-y-2">
                    <textarea value={gedit.note} onChange={(e) => setGedit({ jid: g.jid, note: e.target.value })} rows={3}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                    <Msg where={`edit:${g.jid}`} />
                    <button type="button" disabled={busy} onClick={() => send(`edit:${g.jid}`, { action: 'group_note', jid: g.jid, note: gedit.note }, gedit.note.trim() ? '' : 'Напишите, что мы ждём от этой группы')}
                      className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">Сохранить</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setGedit({ jid: g.jid, note: g.note })} className="mt-1 block text-left text-sm text-gray-800">
                    {g.note ? `📝 ${g.note}` : '📝 Нет описания — нажмите, чтобы добавить'}
                  </button>
                )}
              </div>
              <button type="button" disabled={busy} onClick={() => send('groups', { action: 'group_remove', jid: g.jid })}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-800 disabled:opacity-50">Убрать</button>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="font-semibold text-gray-900">Добавить группу</h3>
          {(s?.available?.length ?? 0) === 0 ? (
            <p className="text-sm text-gray-600">{state === 'connected' ? 'Список групп загружается — обновится в течение минуты.' : 'Список групп появится после подключения WhatsApp.'}</p>
          ) : (
            <>
              <select value={gjid} onChange={(e) => setGjid(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base">
                <option value="">Выберите группу…</option>
                {s!.available.map((g) => <option key={g.jid} value={g.jid}>{g.name || g.jid}</option>)}
              </select>
              <label className="block text-sm text-gray-700">Что именно и как мы ждём от этой группы?
                <textarea value={gnote} onChange={(e) => setGnote(e.target.value)} rows={3}
                  placeholder="Например: группа охранников объекта Азриэли — замены, опоздания, фото журнала"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" />
              </label>
              <Msg where="group" />
              <button type="button" disabled={busy}
                onClick={() => send('group', { action: 'group_add', jid: gjid, name: s!.available.find((g) => g.jid === gjid)?.name ?? '', note: gnote }, waFormProblem({ group: gjid, note: gnote }))}
                className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
                {busy ? 'Сохраняем…' : 'Слушать группу'}
              </button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
