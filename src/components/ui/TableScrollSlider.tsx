import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface TableScrollSliderProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  label?: string;
}

/**
 * Top horizontal table scroll bar + left/right step buttons.
 * Stays synchronized bidirectionally with the wide table container below it.
 */
export const TableScrollSlider: React.FC<TableScrollSliderProps> = ({
  scrollContainerRef,
  label = 'Geser kolom tabel',
}) => {
  const [maxScroll, setMaxScroll] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateMetrics = () => {
      const nextMax = Math.max(0, el.scrollWidth - el.clientWidth);
      setMaxScroll(nextMax);
      setScrollLeft(Math.min(el.scrollLeft, nextMax));
    };

    updateMetrics();

    const handleScroll = () => {
      setScrollLeft(el.scrollLeft);
    };

    const resizeObserver = new ResizeObserver(updateMetrics);
    resizeObserver.observe(el);
    if (el.firstElementChild) {
      resizeObserver.observe(el.firstElementChild);
    }

    el.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', updateMetrics);

    return () => {
      resizeObserver.disconnect();
      el.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', updateMetrics);
    };
  }, [scrollContainerRef]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = Number(e.target.value);
    setScrollLeft(nextVal);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = nextVal;
    }
  };

  const nudge = (delta: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  if (maxScroll <= 4) {
    return null;
  }

  const pct = maxScroll > 0 ? Math.round((scrollLeft / maxScroll) * 100) : 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/90 px-4 py-2.5 border-b border-slate-200/80 no-print">
      <div className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
        <span className="font-medium">{label}</span>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums">{pct}%</span>
      </div>

      <div className="flex flex-1 min-w-[200px] max-w-md items-center gap-2">
        <button
          type="button"
          onClick={() => nudge(-320)}
          disabled={scrollLeft <= 2}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-[#00529B] hover:text-[#00529B] disabled:opacity-40 transition-colors shrink-0"
          aria-label="Geser tabel ke kiri"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <input
          type="range"
          min={0}
          max={maxScroll}
          value={scrollLeft}
          onChange={handleSliderChange}
          aria-label="Geser posisi horizontal tabel"
          className="mhkn-table-slider w-full"
        />

        <button
          type="button"
          onClick={() => nudge(320)}
          disabled={scrollLeft >= maxScroll - 2}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-[#00529B] hover:text-[#00529B] disabled:opacity-40 transition-colors shrink-0"
          aria-label="Geser tabel ke kanan"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
