'use client';
import { useState, useRef, useEffect } from 'react';
import { searchOptions } from '../../lib/city-search';

type Opt = { value: string; label: string; search?: string };

/** Longer lists get a search box: typing the first letters narrows the options (any language of the option). */
const SEARCH_FROM = 8;

export function MultiSelectDropdown({ label, options, selected, onChange, searchPlaceholder = 'Search…', noMatchesLabel = 'No matches' }: {
  label: string; options: Opt[]; selected: string[]; onChange: (next: string[]) => void;
  searchPlaceholder?: string; noMatchesLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const shown = searchOptions(options, query);
  return (
    <div ref={ref} className="relative">
      <button type="button" data-chevron onClick={() => { setOpen((o) => !o); setQuery(''); }}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-left text-sm">
        {label}{selected.length ? ` (${selected.length})` : ''}
      </button>
      {open && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
          {options.length > SEARCH_FROM && (
            <input
              type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder}
              className="sticky top-0 mb-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
            />
          )}
          {shown.map((o) => (
            <label key={o.value} className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
              {o.label}
            </label>
          ))}
          {shown.length === 0 && <p className="px-2 py-2 text-sm text-gray-400">{options.length === 0 ? 'No options' : noMatchesLabel}</p>}
        </div>
      )}
    </div>
  );
}
