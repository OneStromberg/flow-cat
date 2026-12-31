'use client';

/** Night shift control of one shift (or a template's default). The stored value is '' (follow the place), 'on' or 'off'. Admins only, like the Shabbat one. */
export function NightSelect({ value, setValue, id, hint }: { value: string; setValue: (v: string) => void; id: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <label className="block text-sm font-medium text-gray-700" htmlFor={id}>Night shift hours</label>
      <select id={id} value={value} onChange={(e) => setValue(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
        <option value="">Follow the place&apos;s setting</option>
        <option value="on">Count night hours for this shift</option>
        <option value="off">Don&apos;t count night hours for this shift</option>
      </select>
      <p className="mt-1 text-xs text-gray-500">
        Counts as a night shift with at least 2 hours between 22:00 and 6:00: 7 regular hours, the rest is overtime in the By site and By worker reports. Pay does not change.
        {hint && ` ${hint}`}
      </p>
    </div>
  );
}
