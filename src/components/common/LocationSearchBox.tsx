import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import {
  matchLocalLocations,
  searchLocations,
  type ResolvedLocationResult,
} from '../../utils/locationSearch';

interface LocationSearchBoxProps {
  onSelect: (loc: ResolvedLocationResult) => void;
  placeholder?: string;
  initialQuery?: string;
  buttonLabel?: string;
  className?: string;
}

export const LocationSearchBox: React.FC<LocationSearchBoxProps> = ({
  onSelect,
  placeholder = 'Type PIN code (e.g. 411021) or street / area (e.g. Sus Gaon, Baner)',
  initialQuery = '',
  buttonLabel = 'Pin on Map',
  className = '',
}) => {
  const [queryText, setQueryText] = useState(initialQuery);
  const [results, setResults] = useState<ResolvedLocationResult[]>(() =>
    initialQuery ? matchLocalLocations(initialQuery) : []
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const q = queryText.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }

    setResults(matchLocalLocations(q).slice(0, 6));

    if (q.length < 3) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const list = await searchLocations(q, controller.signal);
      if (!controller.signal.aborted) {
        setResults(list);
        setLoading(false);
      }
    }, 320);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [queryText]);

  const handleChoose = (loc: ResolvedLocationResult) => {
    setQueryText(loc.displayName);
    setOpen(false);
    onSelect(loc);
  };

  const handleQuickPin = async () => {
    const q = queryText.trim();
    if (!q) return;
    if (results.length > 0) {
      handleChoose(results[0]);
      return;
    }
    setLoading(true);
    const list = await searchLocations(q);
    setLoading(false);
    setResults(list);
    if (list.length > 0) {
      handleChoose(list[0]);
    } else {
      setOpen(true);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={queryText}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQueryText(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleQuickPin();
              }
            }}
            placeholder={placeholder}
            className="w-full rounded-xl border border-black/15 bg-white py-2.5 pl-10 pr-9 text-sm text-[#172019] focus:border-[#16A34A] focus:outline-none"
          />
          {loading && (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#16A34A]" />
          )}
        </div>
        <button
          type="button"
          onClick={handleQuickPin}
          disabled={!queryText.trim() || loading}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#172019] px-4 py-2.5 text-xs font-bold text-white hover:bg-black disabled:opacity-50"
        >
          <MapPin className="h-3.5 w-3.5 text-[#FFD600]" />
          {buttonLabel}
        </button>
      </div>

      {open && (results.length > 0 || (queryText.trim().length >= 3 && !loading)) && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-black/10 bg-white p-1.5 shadow-xl">
          {results.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-neutral-500">
              No exact match found. Try another PIN code or tap any point on the map below.
            </p>
          ) : (
            results.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => handleChoose(loc)}
                className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[#16A34A]/8"
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-[#172019]">
                    {loc.street || loc.area}
                    {loc.pincode ? ` · ${loc.pincode}` : ''}
                  </p>
                  <p className="truncate text-[11px] text-neutral-500">{loc.displayName}</p>
                </div>
                <span className="shrink-0 rounded-md bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-600">
                  {loc.source === 'local' ? 'Quick' : 'Map'}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
