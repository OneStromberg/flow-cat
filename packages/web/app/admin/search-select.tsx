'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { filterPick, sortByLabel, type PickOption } from '../../lib/search-select';

/**
 * A dropdown you can type into: lists every option (sorted A–Z in any script) and narrows as you type.
 * Names are shown with dir="auto", so Hebrew names line up on the right and Latin/Cyrillic on the left.
 * `emptyLabel` adds a first "nothing chosen" entry whose value is ''.
 */
export function SearchSelect({
  options, value, onChange, placeholder, emptyLabel, className, disabled, required, ariaLabel, sort = true,
}: {
  options: readonly PickOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  sort?: boolean;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const all = useMemo(() => (sort ? sortByLabel(options) : [...options]), [options, sort]);
  const selected = all.find((o) => o.value === value);
  const shown = useMemo(() => filterPick(all, query), [all, query]);
  const rows = useMemo(
    () => (emptyLabel && !query ? [{ value: '', label: emptyLabel } as PickOption, ...shown] : shown),
    [emptyLabel, query, shown],
  );

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQuery('');
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); if (rows[active]) pick(rows[active].value); }
    else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
  }

  const text = open ? query : selected?.label ?? (value === '' ? emptyLabel ?? '' : value);

  return (
    <div ref={rootRef} className="relative">
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        dir="auto"
        autoComplete="off"
        disabled={disabled}
        required={required && !value}
        placeholder={open ? (selected?.label ?? placeholder) : placeholder}
        value={text}
        onFocus={() => { setOpen(true); setActive(0); }}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKey}
        className={className ?? 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base'}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-300 bg-white py-1 text-sm shadow-lg"
        >
          {rows.length === 0 && <li className="px-3 py-2 text-gray-500">No match</li>}
          {rows.map((o, i) => (
            <li
              key={o.value || '__empty'}
              role="option"
              aria-selected={o.value === value}
              dir="auto"
              onMouseDown={(e) => { e.preventDefault(); pick(o.value); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-gray-100' : ''} ${o.value === value ? 'font-semibold' : ''} ${o.value === '' ? 'text-gray-500' : ''}`}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
