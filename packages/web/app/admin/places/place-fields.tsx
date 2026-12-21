'use client';

import type { ChangeEvent } from 'react';

/** The place settings shared by the "Add place" and "Edit place" forms. */
export type PlaceExtra = {
  client: string;
  contactName: string;
  contactPhone: string;
  baseRate: string;
  geofenceRadiusM: string;
  graceMins: string;
  arriveEarlyMins: string;
  roundShiftTimes: boolean;
  roundMaxMins: string;
  requiredAttributes: string;
  notes: string;
};

export const EMPTY_EXTRA: PlaceExtra = {
  client: '', contactName: '', contactPhone: '', baseRate: '', geofenceRadiusM: '100',
  graceMins: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', requiredAttributes: '', notes: '',
};

export const INPUT_CLASS = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder-gray-400';

export function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-sm text-red-600">{message}</p> : null;
}

export function PlaceExtraFields({ extra, setExtra, isAdmin, errors = {} }: {
  extra: PlaceExtra;
  setExtra: (e: PlaceExtra) => void;
  isAdmin: boolean;
  errors?: Record<string, string>;
}) {
  const on = (k: 'client' | 'contactName' | 'contactPhone' | 'baseRate' | 'geofenceRadiusM' | 'graceMins' | 'arriveEarlyMins' | 'roundMaxMins' | 'requiredAttributes' | 'notes') =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setExtra({ ...extra, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <div>
        <label className="block text-sm font-medium text-gray-700">Client</label>
        <input type="text" value={extra.client} onChange={on('client')} className={INPUT_CLASS} placeholder="Client name" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700">Contact name</label>
          <input type="text" value={extra.contactName} onChange={on('contactName')} className={INPUT_CLASS} placeholder="Name" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Contact phone</label>
          <input type="tel" inputMode="tel" value={extra.contactPhone} onChange={on('contactPhone')} className={INPUT_CLASS} placeholder="050-123-4567" />
          <FieldError message={errors.contactPhone} />
        </div>
      </div>
      {isAdmin && (
        <div>
          <label className="block text-sm font-medium text-gray-700">Billing rate</label>
          <input type="text" value={extra.baseRate} onChange={on('baseRate')} className={INPUT_CLASS} placeholder="Billing rate" />
          <FieldError message={errors.baseRate} />
        </div>
      )}
      <div>
        <label className="block text-sm font-medium text-gray-700">Geofence radius (m)</label>
        <input type="text" value={extra.geofenceRadiusM} onChange={on('geofenceRadiusM')} className={INPUT_CLASS} placeholder="100" />
        <FieldError message={errors.geofenceRadiusM} />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">Grace minutes (missed-checkin alert)</label>
        <input type="number" value={extra.graceMins} onChange={on('graceMins')} className={INPUT_CLASS} placeholder="Default: 10" min="0" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">Arrive early (minutes before shift start)</label>
        <input type="number" inputMode="numeric" value={extra.arriveEarlyMins} onChange={on('arriveEarlyMins')} className={INPUT_CLASS} placeholder="Empty = no requirement" min="0" max="240" step="1" />
        <p className="mt-1 text-xs text-gray-500">Shown to the worker with the shift. It is not a reminder.</p>
        <FieldError message={errors.arriveEarlyMins} />
      </div>
      <div className="rounded-lg border border-gray-200 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input
            type="checkbox"
            checked={extra.roundShiftTimes}
            onChange={(e) => setExtra({ ...extra, roundShiftTimes: e.target.checked })}
          />
          Round shift start and end in reports
        </label>
        {extra.roundShiftTimes && (
          <div className="mt-2">
            <label className="block text-sm font-medium text-gray-700">Maximum rounding (minutes)</label>
            <input type="number" inputMode="numeric" value={extra.roundMaxMins} onChange={on('roundMaxMins')} className={INPUT_CLASS} placeholder="e.g. 10" min="1" max="120" step="1" />
            <p className="mt-1 text-xs text-gray-500">A check-in or check-out within this many minutes of the schedule counts as on schedule. Individual workers can override this.</p>
            <FieldError message={errors.roundMaxMins} />
          </div>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">Required attributes</label>
        <input type="text" value={extra.requiredAttributes} onChange={on('requiredAttributes')} className={INPUT_CLASS} placeholder="Comma-separated attributes" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">Notes</label>
        <textarea value={extra.notes} onChange={on('notes')} rows={3} className={INPUT_CLASS} placeholder="Additional notes" />
      </div>
    </div>
  );
}
