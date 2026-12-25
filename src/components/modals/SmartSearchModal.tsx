import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  RiskItem,
  RiskYear,
  formatOwnerAdditionalUnitsOnly,
  isNewSemester2Risk,
  resolveEffectiveRiskGrading,
} from '../../types/risk';
import { stripFormattingForSearch } from '../../utils/richList';
import { GradingBadge } from '../ui/RiskBadges';

interface SmartSearchModalProps {
  open: boolean;
  allRisks: RiskItem[];
  selectedYear: RiskYear;
  onClose: () => void;
  onSelectRisk: (risk: RiskItem) => void;
}

export const SmartSearchModal: React.FC<SmartSearchModalProps> = ({
  open,
  allRisks,
  selectedYear,
  onClose,
  onSelectRisk,
}) => {
  const [query, setQuery] = useState('');
  const [searchAllYears, setSearchAllYears] = useState(false);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = searchAllYears
      ? allRisks
      : allRisks.filter((r) => r.year === selectedYear);

    if (!q) return pool.slice(0, 8);

    return pool
      .filter((r) => {
        const text = [
          r.riskCodeMhg,
          r.riskCodeUnit,
          r.category,
          r.ownerPrimary,
          formatOwnerAdditionalUnitsOnly(r.ownerAdditional),
          stripFormattingForSearch(r.description),
          stripFormattingForSearch(r.impactDescription.join(' ')),
          stripFormattingForSearch(r.mitigationPlan.join(' ')),
          r.reporter,
          isNewSemester2Risk(r) ? 'new risk semester 2 sem 2 baru' : 'semester 1',
          (() => {
            const eff = resolveEffectiveRiskGrading(r, 'ALL');
            return eff.isNa ? 'belum dinilai' : eff.grading;
          })(),
        ]
          .join(' ')
          .toLowerCase();
        return text.includes(q);
      })
      .slice(0, 15);
  }, [allRisks, selectedYear, query, searchAllYears]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 backdrop-blur-[1px] p-4 pt-16 sm:pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Risk Register"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-4 w-4 text-[#00529B] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kode risiko, unit, kategori, atau deskripsi..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup pencarian"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 bg-slate-50 px-4 py-2 text-xs text-slate-600 border-b border-slate-200/80">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={searchAllYears}
              onChange={(e) => setSearchAllYears(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#00529B]"
            />
            <span>Cari di semua tahun (2026+)</span>
          </label>
          <span className="tabular-nums text-slate-500">{results.length} hasil</span>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
          {results.map((risk) => {
            const eff = resolveEffectiveRiskGrading(risk, 'ALL');
            const isNewS2 = isNewSemester2Risk(risk);
            return (
              <button
                key={risk.id}
                type="button"
                onClick={() => {
                  onSelectRisk(risk);
                  onClose();
                }}
                className="w-full text-left px-4 py-3 hover:bg-sky-50/70 transition-colors flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-mono font-bold text-[#00529B]">{risk.riskCodeMhg}</span>
                    <span className="text-slate-300">/</span>
                    <span className="font-mono text-slate-600">{risk.riskCodeUnit}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-semibold text-slate-800">{risk.ownerPrimary}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">{risk.year}</span>
                    {isNewS2 && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 border border-indigo-200">
                        New Risk - S2
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-800 line-clamp-2">
                    {stripFormattingForSearch(risk.description)}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  {eff.isNa ? (
                    <span className="font-mono text-xs font-semibold text-slate-400">N/A</span>
                  ) : (
                    <>
                      <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                        {eff.score}
                      </span>
                      <GradingBadge grading={eff.grading} />
                    </>
                  )}
                </div>
              </button>
            );
          })}

          {results.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-500">
              Data tidak ditemukan untuk "{query}".
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
