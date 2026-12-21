'use client';
import { useEffect, useRef, useState } from 'react';
import { searchOptions } from '../../lib/city-search';

type Opt = { value: string; label: string; search?: string };

/**
 * A single-choice picker with type-ahead: type the first letters of a name (in any language of the option)
 * and the list narrows; Enter takes the first match. A stored value that is not in the list still shows.
 */
export function SearchableSelect({ id, value, options, onChange, placeholder = 'Choose…', searchPlaceholder = 'Search…', noMatchesLabel = 'No matches', className = '' }: {
  id?: string;
  value: string;
  options: readonly Opt[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  noMatchesLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const current = options.find((o) => o.value === value);
  const shown = searchOptions(options, query);
  const pick = (v: string) => { onChange(v); setOpen(false); setQuery(''); };

  return (
    <div ref={ref} className="relative">
      <button
        type="button" id={id} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { setOpen((o) => !o); setQuery(''); }}
        className={`w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-left ${className} ${value ? '' : 'text-gray-500'}`}
      >
        {value ? (current?.label ?? value) : placeholder}
      </button>
      {open && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg" role="listbox">
          <input
            type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); if (shown[0]) pick(shown[0].value); }
              if (e.key === 'Escape') setOpen(false);
            }}
            className="sticky top-0 mb-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
          />
          {!query && (
            <button type="button" onClick={() => pick('')} className="block w-full rounded-md px-2 py-2 text-left text-sm text-gray-500 hover:bg-gray-50">
              {placeholder}
            </button>
          )}
          {shown.map((o) => (
            <button
              key={o.value} type="button" role="option" aria-selected={o.value === value} onClick={() => pick(o.value)}
              className={`block w-full rounded-md px-2 py-2 text-left text-sm hover:bg-gray-50 ${o.value === value ? 'bg-gray-100 font-medium' : ''}`}
            >
              {o.label}
            </button>
          ))}
          {shown.length === 0 && <p className="px-2 py-2 text-sm text-gray-400">{noMatchesLabel}</p>}
        </div>
      )}
    </div>
  );
}
