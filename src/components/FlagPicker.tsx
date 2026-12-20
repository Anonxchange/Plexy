import { useEffect, useMemo, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon, Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { COUNTRY_LIST, CountryName, DIAL_CODES } from '../data/checkoutData';

const COUNTRY_ISO_MAP: Record<string, string> = Object.fromEntries(
  COUNTRY_LIST.map((c) => [c.name, c.iso.toLowerCase()])
);

export function CountryFlag({
  iso,
  label,
  className = 'h-[14px] w-[20px]',
}: {
  iso: string;
  label: string;
  className?: string;
}) {
  return (
    <img
      src={`/flags/${iso.toLowerCase()}.svg`}
      alt={label}
      referrerPolicy="no-referrer"
      className={`${className} shrink-0 rounded-[2px] border border-[rgba(10,33,31,0.12)] object-cover`}
    />
  );
}

interface DialCodePickerProps {
  value: string;
  preferredCountry?: CountryName;
  onChange: (code: string) => void;
}

export function DialCodePicker({
  value,
  preferredCountry,
  onChange,
}: DialCodePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const selected =
    DIAL_CODES.find((d) => d.country === preferredCountry && d.code === value) ??
    DIAL_CODES.find((d) => d.code === value) ??
    DIAL_CODES[0];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DIAL_CODES;
    return DIAL_CODES.filter(
      (entry) =>
        entry.country.toLowerCase().includes(q) ||
        entry.code.includes(q) ||
        entry.iso.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative w-[112px] shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Country calling code"
        className="field-control flex items-center gap-1.5 !px-2.5 text-[13.5px] font-medium tabular-nums"
      >
        <CountryFlag iso={selected.iso} label={selected.country} />
        <span className="truncate text-[var(--color-ink)]">{selected.code}</span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={14}
          strokeWidth={1.85}
          className={`ml-auto shrink-0 text-[var(--color-sub)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+4px)] z-30 w-[260px] overflow-hidden rounded-[8px] border border-[var(--color-line)] bg-white shadow-[0_12px_28px_-10px_rgba(10,33,31,0.22)]">
          <div className="border-b border-[var(--color-hairline)] p-2">
            <div className="relative">
              <HugeiconsIcon
                icon={Search01Icon}
                size={14}
                strokeWidth={1.75}
                className="pointer-events-none absolute left-2.5 top-[9px] text-[var(--color-faint)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search country or code"
                autoFocus
                className="h-8 w-full rounded-[6px] border border-[#d4d9cd] bg-[#fafbf8] pl-8 pr-2.5 text-[12.5px] text-[var(--color-ink)] outline-none focus:border-[#0a211f]"
              />
            </div>
          </div>
          <ul
            role="listbox"
            aria-label="Select country calling code"
            className="max-h-[250px] overflow-y-auto py-1"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-[12.5px] text-[var(--color-faint)]">
                No matching countries
              </li>
            ) : (
              filtered.map((entry) => {
                const active =
                  entry.iso === selected.iso && entry.code === selected.code;
                return (
                  <li key={entry.iso} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(entry.code);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] transition-colors ${
                        active
                          ? 'bg-[var(--color-surface-subtle)] font-semibold text-[var(--color-ink)]'
                          : 'text-[var(--color-sub)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <CountryFlag iso={entry.iso} label={entry.country} />
                      <span className="flex-1 truncate">{entry.country}</span>
                      <span className="text-[12.5px] text-[var(--color-faint)] tabular-nums">
                        {entry.code}
                      </span>
                      {active && (
                        <HugeiconsIcon
                          icon={Tick02Icon}
                          size={14}
                          strokeWidth={2.25}
                          className="shrink-0 text-[#0a211f]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

interface CountryPickerProps {
  id: string;
  value: CountryName;
  onChange: (country: CountryName) => void;
}

export function CountryPicker({ id, value, onChange }: CountryPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRY_LIST;
    return COUNTRY_LIST.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.currency.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        id={id}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="field-control flex items-center gap-2.5 pr-3 text-left text-[14.5px]"
      >
        <CountryFlag iso={COUNTRY_ISO_MAP[value] ?? 'ng'} label={value} />
        <span className="flex-1 truncate text-[var(--color-ink)]">{value}</span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={16}
          strokeWidth={1.85}
          className={`shrink-0 text-[var(--color-sub)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 overflow-hidden rounded-[8px] border border-[var(--color-line)] bg-white shadow-[0_12px_28px_-10px_rgba(10,33,31,0.22)]">
          <div className="border-b border-[var(--color-hairline)] p-2">
            <div className="relative">
              <HugeiconsIcon
                icon={Search01Icon}
                size={14}
                strokeWidth={1.75}
                className="pointer-events-none absolute left-2.5 top-[9px] text-[var(--color-faint)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search country or currency"
                autoFocus
                className="h-8 w-full rounded-[6px] border border-[#d4d9cd] bg-[#fafbf8] pl-8 pr-2.5 text-[13px] text-[var(--color-ink)] outline-none focus:border-[#0a211f]"
              />
            </div>
          </div>
          <ul
            role="listbox"
            aria-label="Select country or region"
            className="max-h-[260px] overflow-y-auto py-1"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-[13px] text-[var(--color-faint)]">
                No matching countries
              </li>
            ) : (
              filtered.map((country) => {
                const active = country.name === value;
                return (
                  <li key={country.iso} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(country.name);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[14px] transition-colors ${
                        active
                          ? 'bg-[var(--color-surface-subtle)] font-semibold text-[var(--color-ink)]'
                          : 'text-[var(--color-sub)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <CountryFlag iso={country.iso} label={country.name} />
                      <span className="flex-1 truncate">{country.name}</span>
                      <span className="text-[11.5px] font-medium text-[var(--color-faint)]">
                        {country.currency}
                      </span>
                      {active && (
                        <HugeiconsIcon
                          icon={Tick02Icon}
                          size={16}
                          strokeWidth={2.25}
                          className="shrink-0 text-[#0a211f]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
