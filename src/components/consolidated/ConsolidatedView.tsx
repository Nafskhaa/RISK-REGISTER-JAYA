import React, { useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Eye,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Star,
} from 'lucide-react';
import {
  AuthUser,
  EvaluationStatus,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskGrading,
  RiskItem,
  RiskYear,
  compareRisksByCode,
  getSemesterRelation,
  isSameUnitName,
  isVisibleInSemester,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
} from '../../types/risk';
import { GradingBadge, ScorePill, StatusLabel } from '../ui/RiskBadges';
import { RichListRenderer } from '../ui/RichListRenderer';
import { stripFormattingForSearch } from '../../utils/richList';

interface ConsolidatedViewProps {
  yearRisks: RiskItem[];
  units: HospitalUnit[];
  selectedYear: RiskYear;
  selectedSemester?: 'ALL' | 'S1' | 'S2';
  selectedUnit: string;
  user: AuthUser;
  onSelectSemester?: (sem: 'ALL' | 'S1' | 'S2') => void;
  onSelectUnit?: (unit: string) => void;
  onSelectUnitAndOpenTable: (unitName: string) => void;
  onViewDetail?: (risk: RiskItem) => void;
}

const STATUS_OPTIONS: EvaluationStatus[] = ['Belum Dievaluasi', 'On Progress', 'Not Yet', 'Done', 'Closed'];

export const ConsolidatedView: React.FC<ConsolidatedViewProps> = ({
  yearRisks,
  units,
  selectedYear,
  selectedSemester,
  selectedUnit,
  user,
  onSelectSemester,
  onSelectUnit,
  onSelectUnitAndOpenTable,
  onViewDetail,
}) => {
  const [localPeriodFilter, setLocalPeriodFilter] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const periodFilter = selectedSemester ?? localPeriodFilter;
  const setPeriodFilter = (next: 'ALL' | 'S1' | 'S2') => {
    setLocalPeriodFilter(next);
    onSelectSemester?.(next);
  };
  const [scopeMode, setScopeMode] = useState<'all' | 'priority'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [gradingFilter, setGradingFilter] = useState<'ALL' | RiskGrading>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EvaluationStatus>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [codeSort, setCodeSort] = useState<'DEFAULT' | 'ASC' | 'DESC'>('ASC');
  const [catQuery, setCatQuery] = useState('');
  const [unitQuery, setUnitQuery] = useState('');

  const isAdmin = user.role === 'admin_qr';
  const assignedUnitNames = useMemo(() => {
    if (isAdmin) return [];
    return Array.from(
      new Set([...(user.allowedUnitNames ?? []), ...(user.unitName ? [user.unitName] : [])])
    );
  }, [isAdmin, user.allowedUnitNames, user.unitName]);

  const visibleUnits = useMemo(
    () =>
      isAdmin
        ? units
        : units.filter((u) => assignedUnitNames.some((name) => isSameUnitName(name, u.name))),
    [isAdmin, units, assignedUnitNames]
  );

  const canSwitchUnit = isAdmin || visibleUnits.length > 1;
  const effectiveUnit = canSwitchUnit
    ? selectedUnit
    : visibleUnits[0]?.name ?? user.unitName ?? 'ALL';

  const hasExtraFilters =
    periodFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    gradingFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    listSearch.trim() !== '' ||
    (canSwitchUnit && effectiveUnit !== 'ALL');

  const handleResetFilters = () => {
    setPeriodFilter('ALL');
    setCategoryFilter('ALL');
    setGradingFilter('ALL');
    setStatusFilter('ALL');
    setListSearch('');
    setCatQuery('');
    setUnitQuery('');
    if (canSwitchUnit && onSelectUnit) onSelectUnit('ALL');
  };

  // Deduplicated risks by id within the active year & semester
  const deduplicatedYearRisks = useMemo(() => {
    const map = new Map<string, RiskItem>();
    for (const r of yearRisks) {
      if (!map.has(r.id)) map.set(r.id, r);
    }
    return Array.from(map.values());
  }, [yearRisks]);

  const periodRisks = useMemo(() => {
    return deduplicatedYearRisks.filter((r) => {
      if (periodFilter === 'S1' && !isVisibleInSemester(r, 'S1')) return false;
      if (periodFilter === 'S2' && !isVisibleInSemester(r, 'S2')) return false;
      return true;
    });
  }, [deduplicatedYearRisks, periodFilter]);

  const scopedRisks = useMemo(() => {
    return periodRisks.filter((r) => {
      if (scopeMode === 'priority' && !r.isPriority) return false;
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
      if (gradingFilter !== 'ALL') {
        const eff = resolveEffectiveRiskGrading(r, periodFilter);
        if (eff.isNa || eff.grading !== gradingFilter) return false;
      }
      if (statusFilter !== 'ALL') {
        const ev = resolveActiveEvaluation(r, periodFilter);
        if (ev.isNa || ev.status !== statusFilter) return false;
      }
      return true;
    });
  }, [periodRisks, scopeMode, categoryFilter, gradingFilter, statusFilter, periodFilter]);

  const unitScopedRisks = useMemo(() => {
    return effectiveUnit === 'ALL'
      ? scopedRisks
      : scopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, effectiveUnit));
  }, [scopedRisks, effectiveUnit]);

  const relationBadges = useMemo(() => {
    let carryForward = 0;
    let newS2 = 0;
    let s1Only = 0;
    for (const r of unitScopedRisks) {
      const rel = getSemesterRelation(r);
      if (rel === 'new_s2') newS2++;
      else if (rel === 's1_only') s1Only++;
      else carryForward++;
    }
    return { carryForward, newS2, s1Only };
  }, [unitScopedRisks]);

  const categoryRows = useMemo(() => {
    return RISK_CATEGORIES.map((cat, idx) => {
      const subset = unitScopedRisks.filter((r) => r.category === cat.name);
      let low = 0;
      let moderate = 0;
      let high = 0;
      for (const r of subset) {
        const eff = resolveEffectiveRiskGrading(r, periodFilter);
        if (eff.isNa) continue;
        if (eff.grading === 'HIGH') high++;
        else if (eff.grading === 'MODERATE') moderate++;
        else low++;
      }
      return {
        no: idx + 1,
        name: cat.name,
        mhgCode: cat.mhgCode,
        unitCode: cat.unitCode,
        total: low + moderate + high,
        low,
        moderate,
        high,
      };
    }).filter((row) =>
      `${row.name} ${row.mhgCode} ${row.unitCode}`
        .toLowerCase()
        .includes(catQuery.trim().toLowerCase())
    );
  }, [unitScopedRisks, periodFilter, catQuery]);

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
    const targetUnits =
      effectiveUnit === 'ALL'
        ? visibleUnits
        : visibleUnits.filter((u) => isSameUnitName(u.name, effectiveUnit));

    return targetUnits
      .map((unit, idx) => {
        const subset = scopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, unit.name));
        let low = 0;
        let moderate = 0;
        let high = 0;
        for (const r of subset) {
          const eff = resolveEffectiveRiskGrading(r, periodFilter);
          if (eff.isNa) continue;
          if (eff.grading === 'HIGH') high++;
          else if (eff.grading === 'MODERATE') moderate++;
          else low++;
        }
        return {
          no: idx + 1,
          name: unit.name,
          code: unit.code,
          total: low + moderate + high,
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
  }, [scopedRisks, visibleUnits, effectiveUnit, periodFilter, unitQuery]);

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

  const consolidatedList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    const filtered = unitScopedRisks.filter((r) => {
      if (!q) return true;
      const rel = getSemesterRelation(r);
      const relLabel =
        rel === 'new_s2'
          ? 'new risk semester 2 baru'
          : rel === 's1_only'
          ? 'hanya semester 1 s1 only'
          : 'carry forward berlanjut s1 s2';
      const hay = [
        r.riskCodeMhg,
        r.riskCodeUnit,
        r.ownerPrimary,
        r.category,
        stripFormattingForSearch(r.description),
        relLabel,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    if (codeSort !== 'DEFAULT') {
      const sortField = effectiveUnit === 'ALL' && isAdmin ? 'mhg' : 'unit';
      return [...filtered].sort((a, b) =>
        compareRisksByCode(a, b, codeSort === 'DESC' ? 'desc' : 'asc', sortField)
      );
    }
    return filtered;
  }, [unitScopedRisks, listSearch, codeSort, effectiveUnit, isAdmin]);

  const periodLabel =
    periodFilter === 'S1'
      ? 'Semester 1'
      : periodFilter === 'S2'
      ? 'Semester 2'
      : 'Semua Semester (S1 & S2)';

  const toggleCodeSort = () => {
    setCodeSort((prev) => (prev === 'ASC' ? 'DESC' : 'ASC'));
  };

  return (
    <div className="space-y-6">
      {/* Header with Semester, Scope, Unit & Attribute Filters */}
      <div className="rounded-2xl bg-mhkn-page-banner p-5 text-white shadow-[0_12px_32px_rgba(7,56,130,0.2)] border border-[#38BDF8]/25 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.2)]">
                Consolidated Risk — {selectedYear}
              </h1>
              <span className="inline-flex items-center rounded-md bg-white border border-white/80 px-2.5 py-0.5 text-[11px] font-bold text-[#004B87] shadow-xs tabular-nums">
                Carry Forward: {relationBadges.carryForward}
              </span>
              <span className="inline-flex items-center rounded-md bg-white border border-white/80 px-2.5 py-0.5 text-[11px] font-bold text-[#007A44] shadow-xs tabular-nums">
                New Risk: {relationBadges.newS2}
              </span>
              {periodFilter !== 'S2' && relationBadges.s1Only > 0 && (
                <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 shadow-xs tabular-nums">
                  Hanya S1: {relationBadges.s1Only}
                </span>
              )}
            </div>
            <p className="text-xs text-sky-100/95">
              {effectiveUnit === 'ALL'
                ? `Rekapitulasi risiko tanpa duplikasi (${periodLabel}) berdasarkan evaluasi aktif pada periode terpilih.`
                : `Rekapitulasi risiko tanpa duplikasi (${periodLabel}) khusus Unit ${effectiveUnit} berdasarkan evaluasi aktif.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Semester Filter */}
            <div className="inline-flex items-center rounded-xl bg-[#052960]/40 border border-white/20 p-1">
              {(
                [
                  { id: 'ALL', label: 'Semua Semester' },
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
                      ? 'bg-white text-[#073882] font-bold shadow-[0_3px_10px_rgba(4,24,60,0.28)]'
                      : 'text-white/90 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Scope Toggle */}
            <div className="inline-flex items-center rounded-xl bg-[#052960]/40 border border-white/20 p-1">
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                  scopeMode === 'all'
                    ? 'bg-gradient-to-r from-[#008A48] to-[#00A658] text-white font-bold shadow-[0_3px_10px_rgba(4,24,60,0.28)]'
                    : 'text-white/90 hover:bg-white/15 hover:text-white'
                }`}
              >
                All Risk ({periodRisks.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('priority')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                  scopeMode === 'priority'
                    ? 'bg-gradient-to-r from-[#008A48] to-[#00A658] text-white font-bold shadow-[0_3px_10px_rgba(4,24,60,0.28)]'
                    : 'text-white/90 hover:bg-white/15 hover:text-white'
                }`}
              >
                Risk Priority ({periodRisks.filter((r) => r.isPriority).length})
              </button>
            </div>
          </div>
        </div>

        {/* Filter Bar: Unit, Category, Grading, Status */}
        <div className="pt-3 border-t border-white/20 flex flex-wrap items-center gap-2.5 text-xs">
          {canSwitchUnit ? (
            <select
              value={effectiveUnit}
              onChange={(e) => onSelectUnit?.(e.target.value)}
              aria-label="Filter Unit Consolidated Risk"
              className="rounded-xl border border-white/80 bg-white px-3 py-2 font-semibold text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none max-w-[220px]"
            >
              <option value="ALL">Semua Unit ({visibleUnits.length})</option>
              {visibleUnits.map((u) => (
                <option key={u.id} value={u.name}>
                  {u.name} ({u.code})
                </option>
              ))}
            </select>
          ) : (
            <div className="rounded-xl border border-white/80 bg-white px-3 py-2 font-bold text-[#073882] shadow-xs">
              Unit: {visibleUnits[0]?.name ?? user.unitName ?? '-'}
            </div>
          )}

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter Kategori Consolidated Risk"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 font-medium text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Kategori</option>
            {RISK_CATEGORIES.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={gradingFilter}
            onChange={(e) => setGradingFilter(e.target.value as 'ALL' | RiskGrading)}
            aria-label="Filter Grading Consolidated Risk"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 font-medium text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Grading</option>
            <option value="HIGH">HIGH (12–25)</option>
            <option value="MODERATE">MODERATE (5–11)</option>
            <option value="LOW">LOW (1–4)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EvaluationStatus)}
            aria-label="Filter Status Consolidated Risk"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 font-medium text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Status</option>
            {STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {hasExtraFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-white/85 bg-white px-3 py-2 font-semibold text-[#004B87] shadow-[0_3px_10px_rgba(6,28,70,0.18)] hover:bg-sky-50 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>
      </div>

      {/* Color & Period Legend Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-slate-600">
        <span className="font-semibold text-slate-700">Keterangan:</span>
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
        <span className="text-slate-300">|</span>
        <span className="inline-flex items-center rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
          Carry Forward
        </span>
        <span className="inline-flex items-center rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
          New Risk (S2)
        </span>
      </div>

      {/* Two Consolidated Summary Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Table 1: 8 Risk Categories */}
        <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">8 Risk Category</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {effectiveUnit === 'ALL' ? 'Semua unit' : `Unit ${effectiveUnit}`} · {periodLabel}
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
                {effectiveUnit === 'ALL'
                  ? `Unit / Risk Owner (${visibleUnits.length} Unit)`
                  : `Unit ${effectiveUnit}`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAdmin || visibleUnits.length > 1
                  ? 'Klik unit untuk membuka daftar risikonya'
                  : 'Data risiko unit Anda'}{' '}
                · {periodLabel}
              </p>
            </div>
            {canSwitchUnit && effectiveUnit === 'ALL' && (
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
                  const isActiveUnit = isSameUnitName(effectiveUnit, row.name);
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

      {/* Table 3: Deduplicated Consolidated Risk List */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Daftar Risiko Terkonsolidasi ({consolidatedList.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Histori tanpa duplikasi — risiko Carry Forward mempertahankan kode MHG &amp; Unit yang sama.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={codeSort}
              onChange={(e) => setCodeSort(e.target.value as 'DEFAULT' | 'ASC' | 'DESC')}
              aria-label="Urutkan Kode Risiko"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
            >
              <option value="ASC">Kode A–Z (001→...)</option>
              <option value="DESC">Kode Z–A (...→001)</option>
              <option value="DEFAULT">Urutan Default</option>
            </select>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Cari kode, deskripsi, unit..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[1040px]">
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="bg-mayapada-gradient-soft text-white align-middle">
                <th className="px-3 py-3 font-semibold text-center w-12">No</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap w-40">
                  <button
                    type="button"
                    onClick={toggleCodeSort}
                    className="inline-flex items-center gap-1.5 hover:text-sky-100"
                  >
                    <span>Risk Code</span>
                    {codeSort === 'ASC' ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : codeSort === 'DESC' ? (
                      <ArrowDown className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-75" />
                    )}
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap w-32">Unit</th>
                <th className="px-3 py-3 font-semibold w-36">Risk Category</th>
                <th className="px-3 py-3 font-semibold min-w-[240px]">Risk Description</th>
                <th className="px-3 py-3 font-semibold text-center w-36">Periode / Relasi</th>
                <th className="px-3 py-3 font-semibold text-center w-36">
                  Skor &amp; Grading ({periodFilter === 'S1' ? 'S1' : periodFilter === 'S2' ? 'S2' : 'Aktif'})
                </th>
                <th className="px-3 py-3 font-semibold text-center w-32">Status</th>
                {onViewDetail && (
                  <th className="px-3 py-3 font-semibold text-center w-20">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 align-top">
              {consolidatedList.map((risk, idx) => {
                const rel = getSemesterRelation(risk);
                const eff = resolveEffectiveRiskGrading(risk, periodFilter);
                const evalView = resolveActiveEvaluation(risk, periodFilter);
                const sourceLabel =
                  eff.source === 'residual_s2'
                    ? 'Residual S2'
                    : eff.source === 'residual_s1'
                    ? 'Residual S1'
                    : 'Inherent';

                return (
                  <tr
                    key={risk.id}
                    className={`transition-colors ${
                      rel === 'new_s2'
                        ? 'bg-emerald-50/35 hover:bg-emerald-50/70'
                        : 'hover:bg-sky-50/40'
                    }`}
                  >
                    <td className="px-3 py-3 text-center font-mono text-slate-500 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-[#00529B]">
                        {risk.riskCodeMhg}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {risk.riskCodeUnit}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-800 whitespace-nowrap">
                      {risk.ownerPrimary}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">{risk.category}</div>
                      {risk.isPriority && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-yellow-800">
                          <Star className="h-3 w-3 text-yellow-500" fill="currentColor" />
                          <span>Priority</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-800 leading-relaxed">
                      <RichListRenderer value={risk.description} />
                    </td>
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      {rel === 'new_s2' ? (
                        <span className="inline-flex items-center rounded bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          New Risk (S2)
                        </span>
                      ) : rel === 's1_only' ? (
                        <span className="inline-flex items-center rounded bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Hanya Semester 1
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded bg-blue-100 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                          Carry Forward
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {eff.isNa ? (
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                            Belum Dievaluasi
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {periodFilter === 'S2' ? 'Belum ada skor S2' : '—'}
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-center gap-1">
                          <div className="flex items-center gap-1.5">
                            <ScorePill score={eff.score} />
                            <GradingBadge grading={eff.grading} />
                          </div>
                          <span className="text-[10px] font-medium text-slate-500">
                            {sourceLabel}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {evalView.status !== 'N/A' ? (
                        <StatusLabel status={evalView.status} />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    {onViewDetail && (
                      <td className="px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => onViewDetail(risk)}
                          title="Lihat Detail"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}

              {consolidatedList.length === 0 && (
                <tr>
                  <td
                    colSpan={onViewDetail ? 9 : 8}
                    className="px-6 py-12 text-center text-sm text-slate-500"
                  >
                    Tidak ada data risiko yang sesuai dengan filter semester, unit, kategori, grading, dan status saat ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
