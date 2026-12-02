'use client';

import { useState } from 'react';

/** Worker card: Roma's WhatsApp listener for this person's 1:1 chat, with what we expect from them. */
export function WaToggle({ phone, initial, initialNote }: { phone: string; initial: boolean; initialNote: string }) {
  const [on, setOn] = useState(initial);
  const [note, setNote] = useState(initialNote);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const post = (body: Record<string, unknown>) =>
    fetch('/api/admin/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, ...body }) }).catch(() => null);

  async function save() {
    setBusy(true);
    const r = await post({ action: on ? 'note' : 'add', note });
    if (r?.ok) { setOn(true); setOpen(false); }
    setBusy(false);
  }
  async function turnOff() {
    setBusy(true);
    const r = await post({ action: 'toggle', on: false });
    if (r?.ok) { setOn(false); setOpen(false); }
    setBusy(false);
  }

  return (
    <div className="mt-4 rounded-lg border border-gray-200 bg-white px-3 py-2">
      <label className="flex items-center gap-3">
        <input type="checkbox" checked={on || open} disabled={busy} onChange={() => (on ? turnOff() : setOpen(!open))} className="h-5 w-5" />
        <span className="text-gray-900">Слушать WhatsApp</span>
        <span className="text-sm text-gray-500">(чат с Ромой → Гермес)</span>
      </label>
      {on && !open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 block text-left text-sm text-gray-800">
          {note ? `📝 ${note}` : '📝 Нет описания — нажмите, чтобы добавить'}
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-2">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Что именно и как мы ждём от этого человека?"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button type="button" disabled={busy || !note.trim()} onClick={save} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">
            {on ? 'Сохранить' : 'Включить'}
          </button>
        </div>
      )}
    </div>
  );
}
