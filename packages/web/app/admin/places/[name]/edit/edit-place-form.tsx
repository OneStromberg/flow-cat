'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Place } from '@scourage/worklog-core';
import { INPUT_CLASS, PlaceExtraFields, type PlaceExtra } from '../../place-fields';
import { NightField, RestFields } from '../../rest-fields';
import { restToForm, formToRest, type RestForm } from '../../../../../lib/rest-form';

export function EditPlaceForm({ place, isAdmin }: { place: Place; isAdmin: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(place.name);
  const [lat, setLat] = useState(place.lat);
  const [lng, setLng] = useState(place.lng);
  const [address, setAddress] = useState(place.address);
  const [extra, setExtra] = useState<PlaceExtra>({
    client: place.client,
    contactName: place.contactName,
    contactPhone: place.contactPhone,
    baseRate: place.baseRate,
    geofenceRadiusM: place.geofenceRadiusM,
    graceMins: place.graceMins,
    arriveEarlyMins: place.arriveEarlyMins,
    roundShiftTimes: place.roundShiftTimes,
    roundMaxMins: place.roundMaxMins,
    requiredAttributes: place.requiredAttributes.join(', '),
    notes: place.notes,
  });
  const [restForm, setRestForm] = useState<RestForm>(restToForm(place.rest));
  const [countNight, setCountNight] = useState(place.countNight === true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const renaming = name.trim() !== '' && name.trim() !== place.name;

  async function save() {
    setBusy(true);
    setErr(null);
    setErrors({});
    try {
      const { baseRate, ...rest } = extra;
      const res = await fetch('/api/admin/places', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingName: place.name,
          name: name.trim(),
          lat,
          lng,
          placeId: place.placeId,
          address,
          ...rest,
          ...(isAdmin ? { baseRate, rest: formToRest(restForm), countNight } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const target = encodeURIComponent((data.name as string | undefined) ?? place.name);
        // After a rename the place page shows how many records were moved to the new name.
        const c = data.renamed as { templates: number; shifts: number; worklogs: number; workers: number } | undefined;
        const note = c ? `?renamed=${c.templates},${c.shifts},${c.worklogs},${c.workers}` : '';
        router.replace(`/admin/places/${target}${note}`);
        router.refresh();
      } else {
        if (data.errors) setErrors(data.errors as Record<string, string>);
        setErr((data.error as string | undefined) ?? 'Could not save. Please try again.');
        setBusy(false);
      }
    } catch {
      setErr('Network error. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 space-y-4">
      <div>
        <label className="block text-sm font-medium text-gray-700">Place name</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={INPUT_CLASS} placeholder="Place name" />
        {renaming && (
          <p className="mt-1 text-xs text-amber-700">
            Renaming updates this place in shift templates, shifts, work logs and workers&apos; place lists. Names cannot contain a comma.
          </p>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700">Address</label>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className={INPUT_CLASS} placeholder="Address" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700">Latitude</label>
          <input type="number" value={lat} onChange={(e) => setLat(e.target.value)} className={INPUT_CLASS} placeholder="31.5" step="any" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Longitude</label>
          <input type="number" value={lng} onChange={(e) => setLng(e.target.value)} className={INPUT_CLASS} placeholder="34.8" step="any" />
        </div>
      </div>

      <PlaceExtraFields extra={extra} setExtra={setExtra} isAdmin={isAdmin} />

      {/* Shabbat and holiday hours change what is paid, so like the rate and rounding they are an admin setting. */}
      {isAdmin && <RestFields rest={restForm} setRest={setRestForm} errors={errors} />}
      {isAdmin && <NightField checked={countNight} setChecked={setCountNight} />}

      {err && <p className="text-sm text-red-600">{err}</p>}
      <button
        onClick={save}
        disabled={busy || !name.trim()}
        className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50"
      >
        {busy ? 'Saving…' : renaming ? 'Rename and save' : 'Save changes'}
      </button>
    </div>
  );
}
