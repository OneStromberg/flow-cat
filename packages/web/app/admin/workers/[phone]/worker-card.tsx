'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Worker } from '@scourage/worklog-core';

type EnumOpt = readonly { value: string; label: string }[];
type Props = {
  worker: Worker;
  places: string[];
  cities: string[];
  enums: {
    gender: EnumOpt;
    transportation: EnumOpt;
    hebrewLevel: EnumOpt;
    payType: EnumOpt;
    schedule: EnumOpt;
    payStructure: EnumOpt;
  };
  isAdmin: boolean;
};

export function WorkerCard({ worker, places, cities, enums, isAdmin }: Props) {
  const router = useRouter();

  const [v, setV] = useState({
    name: worker.name ?? '',
    teudatZeut: worker.teudatZeut ?? '',
    city: worker.city ?? '',
    birthdate: worker.birthdate ?? '',
    transportation: worker.transportation ?? '',
    hebrewLevel: worker.hebrewLevel ?? '',
    payType: worker.payType ?? '',
    payAmount: worker.payAmount ?? '',
    schedule: worker.schedule ?? '',
    gender: worker.gender ?? '',
    payStructure: worker.payStructure ?? '',
    payRate: worker.payRate ?? '',
    contactPhone: worker.contactPhone ?? '',
    roundMode: worker.roundMode ?? '',
    roundMaxMins: worker.roundMaxMins ?? '',
  });
  const [selPlaces, setSelPlaces] = useState<string[]>(worker.places ?? []);
  const [workCities, setWorkCities] = useState<string[]>(worker.workCities ?? []);
  const [active, setActive] = useState(worker.active ?? false);
  const [role, setRole] = useState(worker.role ?? 'worker');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fatal, setFatal] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof v, val: string) => { setV((p) => ({ ...p, [k]: val })); setSaved(false); };
  const togglePlace = (p: string) => { setSelPlaces((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p])); setSaved(false); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFatal(null);
    setSaved(false);
    try {
      const res = await fetch(`/api/admin/workers/${worker.phone}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...v, places: selPlaces, workCities, active, ...(isAdmin ? { role } : {}) }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSaved(true);
        router.refresh();
      } else if (res.status === 400 && data.errors) {
        setErrors(data.errors);
      } else {
        setFatal('Could not save. Please try again.');
      }
    } catch {
      setFatal('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const input = (k: keyof typeof v, label: string, type = 'text') => (
    <div>
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      <input
        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base"
        type={type}
        value={v[k]}
        onChange={(e) => set(k, e.target.value)}
      />
      {errors[k] && <p className="mt-1 text-sm text-red-600">{errors[k]}</p>}
    </div>
  );

  const select = (k: keyof typeof v, label: string, opts: EnumOpt) => (
    <div>
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      <select
        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base"
        value={v[k]}
        onChange={(e) => set(k, e.target.value)}
      >
        <option value="">Choose…</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {errors[k] && <p className="mt-1 text-sm text-red-600">{errors[k]}</p>}
    </div>
  );

  const selectWithFallback = (k: keyof typeof v, label: string, opts: string[]) => {
    const allOpts = v[k] && !opts.includes(v[k]) ? [v[k], ...opts] : opts;
    const enumOpts = allOpts.map(c => ({ value: c, label: c })) as EnumOpt;
    return select(k, label, enumOpts);
  };

  return (
    <form className="mt-6 space-y-4" onSubmit={submit}>
      {input('name', 'Full name')}
      {input('teudatZeut', 'Teudat zeut')}
      <div>
        <label className="block text-sm font-medium text-gray-700">Allowed places</label>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {places.map((p) => (
            <button key={p} type="button" onClick={() => togglePlace(p)}
              className={`rounded-full border px-2.5 py-1 text-sm ${selPlaces.includes(p) ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 text-gray-700'}`}>
              {p}
            </button>
          ))}
        </div>
      </div>
      {selectWithFallback('city', 'City', cities)}
      {input('contactPhone', 'Contact phone', 'tel')}
      <div>
        <label className="block text-sm font-medium text-gray-700">Cities happy to work in</label>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {[...workCities.filter((c) => !cities.includes(c)), ...cities].map((c) => (
            <button key={c} type="button" onClick={() => { setWorkCities((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c])); setSaved(false); }}
              className={`rounded-full border px-2.5 py-1 text-sm ${workCities.includes(c) ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 text-gray-700'}`}>
              {c}
            </button>
          ))}
        </div>
      </div>
      {input('birthdate', 'Date of birth', 'date')}
      {select('transportation', 'Transportation', enums.transportation)}
      {select('gender', 'Gender', enums.gender)}
      {select('hebrewLevel', 'Hebrew level', enums.hebrewLevel)}
      {select('payType', 'Pay eligibility', enums.payType)}
      {v.payType === 'amount' && input('payAmount', 'Amount', 'number')}
      {input('payRate', 'Pay rate', 'number')}
      {select('schedule', 'Shift preference', enums.schedule)}

      <div className="rounded-lg border border-gray-200 p-3">
        <label className="block text-sm font-medium text-gray-700">Round shift start and end in reports</label>
        <select
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base"
          value={v.roundMode}
          onChange={(e) => set('roundMode', e.target.value)}
        >
          <option value="">Follow the place setting</option>
          <option value="on">Always round for this worker</option>
          <option value="off">Never round for this worker</option>
        </select>
        {errors.roundMode && <p className="mt-1 text-sm text-red-600">{errors.roundMode}</p>}
        {v.roundMode === 'on' && (
          <div className="mt-2">
            <label className="block text-sm font-medium text-gray-700">Maximum rounding (minutes)</label>
            <input
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base"
              type="number" inputMode="numeric" min="1" max="120" step="1"
              placeholder="Empty = use the place's value"
              value={v.roundMaxMins}
              onChange={(e) => set('roundMaxMins', e.target.value)}
            />
            {errors.roundMaxMins && <p className="mt-1 text-sm text-red-600">{errors.roundMaxMins}</p>}
          </div>
        )}
      </div>

      <div className="flex items-center gap-6 pt-2">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input type="checkbox" className="h-4 w-4 rounded border-gray-300" checked={active} onChange={(e) => { setActive(e.target.checked); setSaved(false); }} />
          Active
        </label>
      </div>

      {isAdmin && (
        <div>
          <label className="block text-sm font-medium text-gray-700">Role</label>
          <select
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base"
            value={role}
            onChange={(e) => { setRole(e.target.value); setSaved(false); }}
          >
            <option value="worker">Worker</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
          {errors.role && <p className="mt-1 text-sm text-red-600">{errors.role}</p>}
        </div>
      )}

      {fatal && <p className="text-sm text-red-600">{fatal}</p>}
      {saved && <p className="text-sm text-green-600">Saved ✓</p>}
      <button type="submit" disabled={busy}
        className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
        {busy ? 'Saving…' : 'Save changes'}
      </button>
    </form>
  );
}
