'use client';

import { useState } from 'react';

/** Worker card: turn Roma's WhatsApp listener on/off for this person's 1:1 chat. */
export function WaToggle({ phone, initial }: { phone: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function flip() {
    setBusy(true);
    const r = await fetch('/api/admin/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'toggle', phone, on: !on }) }).catch(() => null);
    if (r?.ok) setOn(!on);
    setBusy(false);
  }
  return (
    <label className="mt-4 flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2">
      <input type="checkbox" checked={on} disabled={busy} onChange={flip} className="h-5 w-5" />
      <span className="text-gray-900">Слушать WhatsApp</span>
      <span className="text-sm text-gray-500">(чат с Ромой → Гермес)</span>
    </label>
  );
}
