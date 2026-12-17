'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { splitFullName } from '../../../lib/full-name';
import { SearchableSelect } from '../../components/searchable-select';

type EnumOpt = readonly { value: string; label: string; search?: string }[];
type Props = { places: string[]; cities: EnumOpt; enums: { transportation: EnumOpt; hebrewLevel: EnumOpt; payType: EnumOpt; schedule: EnumOpt; gender: EnumOpt; payStructure: EnumOpt }; isAdmin: boolean; initial?: { phone?: string; name?: string } };

const FIELDS0 = {
  phone: '', teudatZeut: '', firstName: '', lastName: '', city: '', birthdate: '',
  transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: '',
  payStructure: '', payRate: '', role: 'worker',
};

export function AddWorkerForm({ places, cities, enums, isAdmin, initial }: Props) {
  const router = useRouter();
  const prefill = splitFullName(initial?.name);
  const [v, setV] = useState({ ...FIELDS0, phone: initial?.phone ?? '', firstName: prefill.first, lastName: prefill.last });
  const [selPlaces, setSelPlaces] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fatal, setFatal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof FIELDS0, val: string) => setV((p) => ({ ...p, [k]: val }));
  const togglePlace = (p: string) => setSelPlaces((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFatal(null);
    try {
      const res = await fetch('/api/admin/workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...v, places: selPlaces }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        router.replace('/admin');
        router.refresh();
      } else if (res.status === 400 && data.errors) {
        setErrors(data.errors);
        setBusy(false);
      } else {
        setFatal('Could not save. Please try again.');
        setBusy(false);
      }
    } catch {
      setFatal('Network error. Please try again.');
      setBusy(false);
    }
  }

  const input = (k: keyof typeof FIELDS0, label: string, type = 'text') => (
    <div>
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" type={type}
        value={v[k]} onChange={(e) => set(k, e.target.value)} />
      {errors[k] && <p className="mt-1 text-sm text-red-600">{errors[k]}</p>}
    </div>
  );
  const select = (k: keyof typeof FIELDS0, label: string, opts: EnumOpt) => (
    <div>
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      <select className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={v[k]} onChange={(e) => set(k, e.target.value)}>
        <option value="">Choose…</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {errors[k] && <p className="mt-1 text-sm text-red-600">{errors[k]}</p>}
    </div>
  );

  return (
    <form className="mt-6 space-y-4" onSubmit={submit}>
      {input('phone', 'Phone', 'tel')}
      {input('teudatZeut', 'Teudat zeut')}
      {input('firstName', 'First name')}
      {input('lastName', 'Last name')}
      <div>
        <label className="block text-sm font-medium text-gray-700">Allowed places</label>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {places.map((p) => (
            <button key={p} type="button" onClick={() => togglePlace(p)}
              className={`rounded-full border px-2.5 py-1 text-sm ${selPlaces.includes(p) ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 text-gray-700'}`}>{p}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">City</label>
        <div className="mt-1">
          <SearchableSelect value={v.city} options={cities} onChange={(val) => set('city', val)} placeholder="Choose…" className="text-base" />
        </div>
        {errors.city && <p className="mt-1 text-sm text-red-600">{errors.city}</p>}
      </div>
      {input('birthdate', 'Date of birth', 'date')}
      {select('transportation', 'Transportation', enums.transportation)}
      {select('gender', 'Gender', enums.gender)}
      {select('hebrewLevel', 'Hebrew level', enums.hebrewLevel)}
      {select('payType', 'Pay eligibility', enums.payType)}
      {v.payType === 'amount' && input('payAmount', 'Amount', 'number')}
      {input('payRate', 'Pay rate', 'number')}
      {select('schedule', 'Shift preference', enums.schedule)}
      {isAdmin && (
        <div>
          <label className="block text-sm font-medium text-gray-700">Role</label>
          <select className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={v.role} onChange={(e) => set('role', e.target.value)}>
            <option value="worker">Worker</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
          {errors.role && <p className="mt-1 text-sm text-red-600">{errors.role}</p>}
        </div>
      )}
      {fatal && <p className="text-sm text-red-600">{fatal}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
        {busy ? 'Saving…' : 'Add worker'}
      </button>
    </form>
  );
}
