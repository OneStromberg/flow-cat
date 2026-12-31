'use client';

import { useState } from 'react';

/**
 * "Copy these settings to other places": the saved Shabbat/holiday setting of this place goes to the places picked
 * here, after a confirmation that names the places whose setting will be overwritten.
 */
export function CopyRestSettings({ from, others }: { from: string; others: string[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [includeDays, setIncludeDays] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const toggle = (name: string) => {
    setConfirming(false);
    setMessage(null);
    setPicked((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  };

  async function copy() {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/places/rest-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: picked, includeDays }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setMessage({ ok: true, text: `Copied to ${data.updated} place${data.updated === 1 ? '' : 's'}.` });
        setPicked([]);
      } else {
        setMessage({ ok: false, text: (data.error as string | undefined) ?? 'Could not copy. Please try again.' });
      }
    } catch {
      setMessage({ ok: false, text: 'Network error. Please try again.' });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (others.length === 0) return null;
  return (
    <section className="mt-8 rounded-lg border border-gray-200 p-3">
      <h2 className="text-sm font-semibold text-gray-800">Copy these settings to other places</h2>
      <p className="mt-1 text-xs text-gray-500">
        Copies the Shabbat &amp; holiday setting saved for {from} (both boxes, the weekly window and both coefficients). Save this form first if you changed it.
      </p>
      <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded border border-gray-100 p-2">
        {others.map((name) => (
          <label key={name} className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={picked.includes(name)} onChange={() => toggle(name)} />
            {name}
          </label>
        ))}
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={includeDays} onChange={(e) => { setIncludeDays(e.target.checked); setConfirming(false); }} />
        Also copy the special days (otherwise each place keeps its own)
      </label>

      {confirming ? (
        <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <p>The Shabbat &amp; holiday setting of {picked.length} place{picked.length === 1 ? '' : 's'} will be overwritten: {picked.join(', ')}.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={copy} disabled={busy} className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              {busy ? 'Copying…' : 'Overwrite and copy'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => { setMessage(null); setConfirming(true); }}
          disabled={picked.length === 0}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800 disabled:opacity-50"
        >
          Copy to {picked.length || 'selected'} place{picked.length === 1 ? '' : 's'}…
        </button>
      )}
      {message && <p className={`mt-2 text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</p>}
    </section>
  );
}
