import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  AuthUser,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskItem,
  RiskYear,
  calculateScore,
  getRiskGrading,
  isNewSemester2Risk,
  isSameUnitName,
  isVisibleInSemester,
} from '../../types/risk';

interface ConsolidatedViewProps {
  yearRisks: RiskItem[];
  units: HospitalUnit[];
  selectedYear: RiskYear;
  selectedUnit: string;
  user: AuthUser;
  onSelectUnitAndOpenTable: (unitName: string) => void;
}

export const ConsolidatedView: React.FC<ConsolidatedViewProps> = ({
  yearRisks,
  units,
  selectedYear,
  selectedUnit,
  user,
  onSelectUnitAndOpenTable,
}) => {
  const [periodFilter, setPeriodFilter] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const [scopeMode, setScopeMode] = useState<'all' | 'priority'>('all');
  const [catQuery, setCatQuery] = useState('');
  const [unitQuery, setUnitQuery] = useState('');

  const isAdmin = user.role === 'admin_qr';
  const assignedUnitNames = useMemo(() => {
    if (isAdmin) return [];
    return Array.from(
      new Set([...(user.allowedUnitNames ?? []), ...(user.unitName ? [user.unitName] : [])])
    );
  }, [isAdmin, user.allowedUnitNames, user.unitName]);

  const periodRisks = useMemo(() => {
    return yearRisks.filter((r) => {
      if (periodFilter === 'S1' && !isVisibleInSemester(r, 'S1')) return false;
      if (periodFilter === 'S2' && !isVisibleInSemester(r, 'S2')) return false;
      return true;
    });
  }, [yearRisks, periodFilter]);

  const scopedRisks = useMemo(() => {
    return periodRisks.filter((r) => {
      if (scopeMode === 'priority' && !r.isPriority) return false;
      return true;
    });
  }, [periodRisks, scopeMode]);

  const newS2Count = useMemo(
    () =>
      yearRisks.filter(
        (r) =>
          isNewSemester2Risk(r) &&
          (scopeMode === 'all' || r.isPriority) &&
          (selectedUnit === 'ALL' || isSameUnitName(r.ownerPrimary, selectedUnit))
      ).length,
    [yearRisks, scopeMode, selectedUnit]
  );

  const categoryRows = useMemo(() => {
    const unitScoped =
      selectedUnit === 'ALL'
        ? scopedRisks
        : scopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, selectedUnit));

    return RISK_CATEGORIES.map((cat, idx) => {
      const subset = unitScoped.filter((r) => r.category === cat.name);
      let low = 0;
      let moderate = 0;
      let high = 0;
      for (const r of subset) {
        const g = getRiskGrading(calculateScore(r.severity, r.likelihood));
        if (g === 'HIGH') high++;
        else if (g === 'MODERATE') moderate++;
        else low++;
      }
      return {
        no: idx + 1,
        name: cat.name,
        mhgCode: cat.mhgCode,
        unitCode: cat.unitCode,
        total: subset.length,
        low,
        moderate,
        high,
      };
    }).filter((row) =>
      `${row.name} ${row.mhgCode} ${row.unitCode}`
        .toLowerCase()
        .includes(catQuery.trim().toLowerCase())
    );
  }, [scopedRisks, selectedUnit, catQuery]);

  const categoryTotals = useMemo(
    () =>
      categoryRows.reduce(
        (acc, r) => ({
          total: acc.total + r.total,
          low: acc.low + r.low,
          moderate: acc.moderate + r.moderate,
          high: acc.high + r.high,
        }),
        { total: 0, low: 0, moderate: 0, high: 0 }
      ),
    [categoryRows]
  );

  const unitRows = useMemo(() => {
    const visibleUnits = isAdmin
      ? units
      : units.filter((u) => assignedUnitNames.some((name) => isSameUnitName(name, u.name)));

    return visibleUnits
      .map((unit, idx) => {
        const subset = scopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, unit.name));
        let low = 0;
        let moderate = 0;
        let high = 0;
        for (const r of subset) {
          const g = getRiskGrading(calculateScore(r.severity, r.likelihood));
          if (g === 'HIGH') high++;
          else if (g === 'MODERATE') moderate++;
          else low++;
        }
        return {
          no: idx + 1,
          name: unit.name,
          code: unit.code,
          total: subset.length,
          low,
          moderate,
          high,
        };
      })
      .filter((row) =>
        `${row.name} ${row.code}`
          .toLowerCase()
          .includes(unitQuery.trim().toLowerCase())
      );
  }, [scopedRisks, units, unitQuery, isAdmin, assignedUnitNames]);

  const unitTotals = useMemo(
    () =>
      unitRows.reduce(
        (acc, r) => ({
          total: acc.total + r.total,
          low: acc.low + r.low,
          moderate: acc.moderate + r.moderate,
          high: acc.high + r.high,
        }),
        { total: 0, low: 0, moderate: 0, high: 0 }
      ),
    [unitRows]
  );

  const periodLabel =
    periodFilter === 'S1'
      ? 'Semester 1'
      : periodFilter === 'S2'
      ? 'Semester 2'
      : 'Semua Periode (S1 & S2)';

  return (
    <div className="space-y-6">
      {/* Header with Period & Scope Toggles */}
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900">
              Consolidated Risk — {selectedYear}
            </h1>
            {newS2Count > 0 && (
              <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-[#00864C]">
                New S2: {newS2Count}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {isAdmin
              ? `Rekapitulasi risiko (${periodLabel}) per 8 kategori dan ${units.length} unit kerja MHKN.`
              : `Rekapitulasi risiko (${periodLabel}) unit: ${assignedUnitNames.join(', ') || user.unitName || '-'}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Period Filter */}
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: 'ALL', label: 'Semua' },
                { id: 'S1', label: 'Semester 1' },
                { id: 'S2', label: 'Semester 2' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodFilter(p.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  periodFilter === p.id
                    ? 'bg-white text-[#00529B] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Scope Toggle */}
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setScopeMode('all')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                scopeMode === 'all'
                  ? 'bg-mayapada-gradient text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Risk ({periodRisks.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('priority')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                scopeMode === 'priority'
                  ? 'bg-mayapada-gradient text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Risk Priority ({periodRisks.filter((r) => r.isPriority).length})
            </button>
          </div>
        </div>
      </div>

      {/* Color Legend Strip */}
      <div className="flex flex-wrap items-center gap-4 px-1 text-xs text-slate-600">
        <span className="font-semibold text-slate-700">Keterangan Level Risiko:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs bg-green-600 border border-green-700/20" />
          <span className="font-medium text-green-800">Low (1–4)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs bg-yellow-400 border border-yellow-600/30" />
          <span className="font-medium text-yellow-900">Moderate (5–11)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs bg-red-600 border border-red-700/20" />
          <span className="font-medium text-red-800">High (12–25)</span>
        </span>
      </div>

      {/* Two Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Table 1: 8 Risk Categories */}
        <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">8 Risk Category</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedUnit === 'ALL' ? 'Semua unit' : `Unit ${selectedUnit}`} · {periodLabel}
              </p>
            </div>
            <div className="relative w-full sm:w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                placeholder="Cari kategori..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr>
                  <th className="bg-[#004B87] text-white px-3 py-3 font-semibold w-10 text-center">
                    No
                  </th>
                  <th className="bg-[#004B87] text-white px-3 py-3 font-semibold">
                    Risk Category
                  </th>
                  <th className="bg-[#00529B] text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-white/15">
                    Total
                  </th>
                  <th className="bg-green-600 text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-green-700/30">
                    Low (1–4)
                  </th>
                  <th className="bg-yellow-500 text-slate-900 px-3 py-3 font-bold text-right whitespace-nowrap border-l border-yellow-600/25">
                    Moderate (5–11)
                  </th>
                  <th className="bg-red-600 text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-red-700/30">
                    High (12–25)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {categoryRows.map((row) => (
                  <tr key={row.name} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-3 py-2.5 text-center text-slate-500 font-mono tabular-nums">
                      {row.no}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-800">{row.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        MHG: {row.mhgCode} · Unit: {row.unitCode}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-[#00529B] bg-sky-50/40 tabular-nums border-l border-slate-200/60">
                      {row.total}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono bg-green-50/85 text-green-800 tabular-nums border-l border-green-200/70">
                      <span className={row.low > 0 ? 'font-bold text-green-800' : 'text-green-700/40'}>
                        {row.low}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono bg-yellow-50/90 text-yellow-900 tabular-nums border-l border-yellow-200/80">
                      <span className={row.moderate > 0 ? 'font-bold text-yellow-900' : 'text-yellow-800/40'}>
                        {row.moderate}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono bg-red-50/85 text-red-800 tabular-nums border-l border-red-200/70">
                      <span className={row.high > 0 ? 'font-bold text-red-800' : 'text-red-700/40'}>
                        {row.high}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 font-bold">
                  <td
                    colSpan={2}
                    className="bg-slate-100 px-3 py-3 text-right uppercase tracking-wide text-[11px] text-slate-900"
                  >
                    TOTAL
                  </td>
                  <td className="bg-sky-100/80 px-3 py-3 text-right font-mono text-[#004B87] tabular-nums border-l border-slate-200">
                    {categoryTotals.total}
                  </td>
                  <td className="bg-green-100 px-3 py-3 text-right font-mono text-green-900 tabular-nums border-l border-green-300/70">
                    {categoryTotals.low}
                  </td>
                  <td className="bg-yellow-100 px-3 py-3 text-right font-mono text-yellow-950 tabular-nums border-l border-yellow-300/80">
                    {categoryTotals.moderate}
                  </td>
                  <td className="bg-red-100 px-3 py-3 text-right font-mono text-red-900 tabular-nums border-l border-red-300/70">
                    {categoryTotals.high}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Table 2: Unit Risk Owners */}
        <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {isAdmin
                  ? `Unit / Risk Owner (${units.length} Unit)`
                  : assignedUnitNames.length > 1
                  ? `Unit Terakses (${assignedUnitNames.length} Unit)`
                  : `Unit ${user.unitName}`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAdmin ? 'Klik unit untuk membuka daftar risikonya' : 'Data risiko unit Anda'} · {periodLabel}
              </p>
            </div>
            {isAdmin && (
              <div className="relative w-full sm:w-48">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={unitQuery}
                  onChange={(e) => setUnitQuery(e.target.value)}
                  placeholder="Cari unit..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="bg-[#004B87] text-white px-3 py-3 font-semibold w-10 text-center">
                    No
                  </th>
                  <th className="bg-[#004B87] text-white px-3 py-3 font-semibold">
                    Unit / Risk Owner
                  </th>
                  <th className="bg-[#00529B] text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-white/15">
                    Total
                  </th>
                  <th className="bg-green-600 text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-green-700/30">
                    Low (1–4)
                  </th>
                  <th className="bg-yellow-500 text-slate-900 px-3 py-3 font-bold text-right whitespace-nowrap border-l border-yellow-600/25">
                    Moderate (5–11)
                  </th>
                  <th className="bg-red-600 text-white px-3 py-3 font-semibold text-right whitespace-nowrap border-l border-red-700/30">
                    High (12–25)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {unitRows.map((row) => {
                  const isActiveUnit = isSameUnitName(selectedUnit, row.name);
                  return (
                    <tr
                      key={row.name}
                      onClick={() => onSelectUnitAndOpenTable(row.name)}
                      className={`cursor-pointer transition-colors ${
                        isActiveUnit ? 'bg-sky-50/90' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center text-slate-500 font-mono tabular-nums">
                        {row.no}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-semibold text-slate-800 hover:text-[#00529B]">
                          {row.name}
                        </span>
                        <span className="ml-2 font-mono text-[11px] text-slate-400">
                          {row.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-[#00529B] bg-sky-50/40 tabular-nums border-l border-slate-200/60">
                        {row.total}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono bg-green-50/85 text-green-800 tabular-nums border-l border-green-200/70">
                        <span className={row.low > 0 ? 'font-bold text-green-800' : 'text-green-700/40'}>
                          {row.low}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono bg-yellow-50/90 text-yellow-900 tabular-nums border-l border-yellow-200/80">
                        <span className={row.moderate > 0 ? 'font-bold text-yellow-900' : 'text-yellow-800/40'}>
                          {row.moderate}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono bg-red-50/85 text-red-800 tabular-nums border-l border-red-200/70">
                        <span className={row.high > 0 ? 'font-bold text-red-800' : 'text-red-700/40'}>
                          {row.high}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-10">
                <tr className="border-t-2 border-slate-300 font-bold">
                  <td
                    colSpan={2}
                    className="bg-slate-100 px-3 py-3 text-right uppercase tracking-wide text-[11px] text-slate-900"
                  >
                    TOTAL
                  </td>
                  <td className="bg-sky-100/80 px-3 py-3 text-right font-mono text-[#004B87] tabular-nums border-l border-slate-200">
                    {unitTotals.total}
                  </td>
                  <td className="bg-green-100 px-3 py-3 text-right font-mono text-green-900 tabular-nums border-l border-green-300/70">
                    {unitTotals.low}
                  </td>
                  <td className="bg-yellow-100 px-3 py-3 text-right font-mono text-yellow-950 tabular-nums border-l border-yellow-300/80">
                    {unitTotals.moderate}
                  </td>
                  <td className="bg-red-100 px-3 py-3 text-right font-mono text-red-900 tabular-nums border-l border-red-300/70">
                    {unitTotals.high}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

