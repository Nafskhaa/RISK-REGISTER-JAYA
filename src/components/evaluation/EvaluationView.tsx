import React, { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, FileText, Lock, Plus, GitCompareArrows } from 'lucide-react';
import {
  AuthUser,
  EvaluationStatus,
  HospitalUnit,
  RiskActiveSemesters,
  RiskItem,
  RiskYear,
  SemesterEvaluation,
  calculateRpnPercentage,
  calculateScore,
  getResidualScore,
  getRiskGrading,
  getSemesterRelation,
  isEvaluated,
  isNewSemester2Risk,
  isSameUnitName,
  isVisibleInSemester,
  normalizeDueMonthName,
} from '../../types/risk';
import { GradingBadge, ScorePill } from '../ui/RiskBadges';
import { RichListRenderer } from '../ui/RichListRenderer';
import { TableScrollSlider } from '../ui/TableScrollSlider';
import { exportRisksToXlsx } from '../../utils/exportExcel';
import { exportRisksToPdf } from '../../utils/exportPdf';

interface EvaluationViewProps {
  yearRisks: RiskItem[];
  units: HospitalUnit[];
  selectedYear: RiskYear;
  selectedUnit: string;
  user: AuthUser;
  onSelectUnit: (unit: string) => void;
  onUpdateEvaluation: (
    riskId: string,
    semester: 'semester1' | 'semester2',
    nextEval: SemesterEvaluation
  ) => void;
  onUpdateActiveSemesters: (riskId: string, active: RiskActiveSemesters) => void;
  onAddNewRiskSem2: () => void;
  onToast: (msg: string) => void;
  isReadOnly?: boolean;
}

type RelationFilter = 'ALL' | 'continuing' | 'new_s2' | 's1_only';

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  yearRisks,
  units,
  selectedYear,
  selectedUnit,
  user,
  onSelectUnit,
  onUpdateEvaluation,
  onUpdateActiveSemesters,
  onAddNewRiskSem2,
  onToast,
  isReadOnly = false,
}) => {
  const [activeSemester, setActiveSemester] = useState<'semester1' | 'semester2'>('semester1');
  const [scopeMode, setScopeMode] = useState<'all' | 'priority'>('all');
  const [relationFilter, setRelationFilter] = useState<RelationFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EvaluationStatus>('ALL');
  const [highlightUnevaluated, setHighlightUnevaluated] = useState<boolean>(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = user.role === 'admin_qr';
  const isGrandMaster = isAdmin && selectedUnit === 'ALL';

  const scopedBase = useMemo(() => {
    return yearRisks.filter((r) => {
      if (scopeMode === 'priority' && !r.isPriority) return false;
      if (selectedUnit !== 'ALL' && !isSameUnitName(r.ownerPrimary, selectedUnit)) return false;
      return true;
    });
  }, [yearRisks, scopeMode, selectedUnit]);

  const relationCounts = useMemo(() => {
    let continuing = 0;
    let newS2 = 0;
    let s1Only = 0;
    for (const r of scopedBase) {
      const rel = getSemesterRelation(r);
      if (rel === 'new_s2') newS2++;
      else if (rel === 's1_only') s1Only++;
      else continuing++;
    }
    return { total: scopedBase.length, continuing, newS2, s1Only };
  }, [scopedBase]);

  const filteredRows = useMemo(() => {
    return scopedBase.filter((r) => {
      const rel = getSemesterRelation(r);
      if (relationFilter !== 'ALL' && rel !== relationFilter) return false;

      // In Semester 1 tab, hide S2-only risks unless user specifically inspects "new_s2"
      if (relationFilter === 'ALL') {
        if (activeSemester === 'semester1' && !isVisibleInSemester(r, 'S1')) return false;
        if (activeSemester === 'semester2' && !isVisibleInSemester(r, 'S2')) return false;
      }

      const evalObj = r[activeSemester];
      const isNaCell = activeSemester === 'semester1' && isNewSemester2Risk(r);
      if (statusFilter !== 'ALL') {
        if (isNaCell || evalObj.status !== statusFilter) return false;
      }
      return true;
    });
  }, [scopedBase, relationFilter, activeSemester, statusFilter]);

  const summary = useMemo(() => {
    const semKey = activeSemester === 'semester1' ? 'S1' : 'S2';
    const base = scopedBase.filter((r) => isVisibleInSemester(r, semKey));

    let done = 0;
    let closed = 0;
    let onProgress = 0;
    let belum = 0;
    let rpnSum = 0;
    let rpnCount = 0;

    for (const r of base) {
      const ev = r[activeSemester];
      if (ev.status === 'Closed') closed++;
      else if (ev.status === 'Done') done++;
      else if (ev.status === 'On Progress') onProgress++;
      else belum++;

      const res = getResidualScore(ev);
      if (res !== null && isEvaluated(ev)) {
        const inherent = calculateScore(r.severity, r.likelihood);
        const rpn = calculateRpnPercentage(inherent, res);
        if (rpn !== null) {
          rpnSum += rpn;
          rpnCount++;
        }
      }
    }

    return {
      total: base.length,
      done,
      closed,
      onProgress,
      belum,
      avgRpn: rpnCount > 0 ? Math.round(rpnSum / rpnCount) : 0,
    };
  }, [scopedBase, activeSemester]);

  const handleFieldChange = (
    risk: RiskItem,
    field: 'severity' | 'likelihood' | 'status',
    rawValue: string
  ) => {
    if (activeSemester === 'semester1' && isNewSemester2Risk(risk)) return;
    const current = risk[activeSemester];
    if (current.status === 'Closed' && !isAdmin) return;

    const next: SemesterEvaluation = { ...current };

    if (field === 'severity') {
      next.severity = rawValue === '' ? null : Number(rawValue);
      if (next.severity !== null && next.likelihood !== null && next.status === 'Belum Dievaluasi') {
        next.status = 'On Progress';
      }
    } else if (field === 'likelihood') {
      next.likelihood = rawValue === '' ? null : Number(rawValue);
      if (next.severity !== null && next.likelihood !== null && next.status === 'Belum Dievaluasi') {
        next.status = 'On Progress';
      }
    } else if (field === 'status') {
      next.status = rawValue as EvaluationStatus;
    }

    onUpdateEvaluation(risk.id, activeSemester, next);
  };

  const handleExportExcel = () => {
    exportRisksToXlsx(filteredRows, {
      year: selectedYear,
      unitLabel: isGrandMaster ? 'Grand_Master' : selectedUnit,
      filterSummary: `Evaluasi ${activeSemester === 'semester1' ? 'Semester 1' : 'Semester 2'} · ${statusFilter}`,
      period: activeSemester === 'semester1' ? 'S1' : 'S2',
    });
    onToast(`Data evaluasi berhasil diekspor ke Excel (${filteredRows.length} risiko).`);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportRisksToPdf(filteredRows, {
        title: `EVALUASI ${activeSemester === 'semester1' ? 'SEMESTER 1' : 'SEMESTER 2'} RISK REGISTER MHKN — ${selectedYear}`,
        year: selectedYear,
        unitLabel: isGrandMaster ? 'Semua Unit (Grand Master)' : selectedUnit,
        filterSummary: `${scopeMode === 'priority' ? 'Priority Risk' : 'All Risk'} · Status: ${statusFilter}`,
        period: activeSemester === 'semester1' ? 'S1' : 'S2',
      });
      onToast(`Laporan PDF evaluasi berhasil diunduh (${filteredRows.length} risiko).`);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls & Summary */}
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Evaluasi {activeSemester === 'semester1' ? 'Semester 1' : 'Semester 2'} — {selectedYear}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Ubah nilai residual langsung di tabel atau tambahkan risiko baru khusus Semester 2.
              Skor, grading (max 25), dan RPN tersinkron otomatis ke Risk Assessment All.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setActiveSemester('semester1');
                  if (relationFilter === 'new_s2') setRelationFilter('ALL');
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  activeSemester === 'semester1'
                    ? 'bg-mayapada-gradient text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semester 1
              </button>
              <button
                type="button"
                onClick={() => setActiveSemester('semester2')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  activeSemester === 'semester2'
                    ? 'bg-mayapada-gradient text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semester 2
                {relationCounts.newS2 > 0 && (
                  <span
                    className={`ml-1.5 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      activeSemester === 'semester2'
                        ? 'bg-white/25 text-white'
                        : 'bg-emerald-100 text-[#00864C]'
                    }`}
                  >
                    +{relationCounts.newS2}
                  </span>
                )}
              </button>
            </div>

            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scopeMode === 'all'
                    ? 'bg-white text-[#00529B] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Risk
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('priority')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scopeMode === 'priority'
                    ? 'bg-white text-[#00529B] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Risk Priority
              </button>
            </div>

            {!isReadOnly && (
              <button
                type="button"
                onClick={onAddNewRiskSem2}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all whitespace-nowrap ${
                  activeSemester === 'semester2'
                    ? 'bg-[#009E60] hover:bg-[#00864C]'
                    : 'bg-[#007C7B] hover:bg-[#006665]'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Risiko Baru Semester 2</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#009E60]/50 hover:text-[#00864C]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#009E60]" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{exportingPdf ? '...' : 'PDF'}</span>
            </button>
          </div>
        </div>

        {/* Semester Comparison Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setRelationFilter('ALL')}
            className={`rounded-xl border px-3 py-2 text-left transition-all ${
              relationFilter === 'ALL'
                ? 'border-[#00529B] bg-sky-50/90 shadow-xs'
                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <GitCompareArrows className="h-3.5 w-3.5 text-[#00529B]" />
              <span>Semua Relasi</span>
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-[#00529B] tabular-nums">
              {relationCounts.total}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRelationFilter('continuing')}
            className={`rounded-xl border px-3 py-2 text-left transition-all ${
              relationFilter === 'continuing'
                ? 'border-[#00529B] bg-sky-50/90 shadow-xs'
                : 'border-slate-200 bg-white hover:bg-sky-50/40'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-600">Berlanjut (S1 → S2)</div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
              {relationCounts.continuing}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRelationFilter('new_s2');
              setActiveSemester('semester2');
            }}
            className={`rounded-xl border px-3 py-2 text-left transition-all ${
              relationFilter === 'new_s2'
                ? 'border-[#009E60] bg-emerald-50 shadow-xs'
                : 'border-emerald-200/80 bg-emerald-50/40 hover:bg-emerald-50/80'
            }`}
          >
            <div className="text-[11px] font-semibold text-[#00864C]">New Risk - Semester 2</div>
            <div className="mt-0.5 font-mono text-base font-bold text-[#00864C] tabular-nums">
              {relationCounts.newS2}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRelationFilter('s1_only')}
            className={`rounded-xl border px-3 py-2 text-left transition-all ${
              relationFilter === 's1_only'
                ? 'border-amber-500 bg-amber-50 shadow-xs'
                : 'border-amber-200/80 bg-amber-50/40 hover:bg-amber-50/80'
            }`}
          >
            <div className="text-[11px] font-semibold text-amber-900">Hanya Semester 1</div>
            <div className="mt-0.5 font-mono text-base font-bold text-amber-800 tabular-nums">
              {relationCounts.s1Only}
            </div>
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
            <div className="text-[11px] text-slate-500">
              Total {activeSemester === 'semester1' ? 'S1' : 'S2'}
            </div>
            <div className="text-base font-bold text-slate-900 font-mono tabular-nums">
              {summary.total}
            </div>
          </div>
          <div className="rounded-xl bg-green-50/70 border border-green-200/70 px-3 py-2">
            <div className="text-[11px] text-green-800">Done</div>
            <div className="text-base font-bold text-green-700 font-mono tabular-nums">
              {summary.done}
            </div>
          </div>
          <div className="rounded-xl bg-sky-50/80 border border-sky-200/80 px-3 py-2">
            <div className="text-[11px] text-[#00529B]">Closed</div>
            <div className="text-base font-bold text-[#00529B] font-mono tabular-nums">
              {summary.closed}
            </div>
          </div>
          <div className="rounded-xl bg-yellow-50/90 border border-yellow-200 px-3 py-2">
            <div className="text-[11px] text-yellow-900">On Progress</div>
            <div className="text-base font-bold text-yellow-800 font-mono tabular-nums">
              {summary.onProgress}
            </div>
          </div>
          <div className="rounded-xl bg-slate-100/80 border border-slate-200 px-3 py-2">
            <div className="text-[11px] text-slate-600">Belum Dievaluasi</div>
            <div className="text-base font-bold text-slate-700 font-mono tabular-nums">
              {summary.belum}
            </div>
          </div>
          <div className="rounded-xl bg-emerald-50/80 border border-emerald-200/80 px-3 py-2">
            <div className="text-[11px] text-[#00864C]">Rata-rata RPN</div>
            <div className="text-base font-bold text-[#00864C] font-mono tabular-nums">
              {summary.avgRpn}%
            </div>
          </div>
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <select
                value={selectedUnit}
                onChange={(e) => onSelectUnit(e.target.value)}
                aria-label="Filter Unit Evaluasi"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
              >
                <option value="ALL">Semua Unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex flex-wrap items-center gap-1">
              {(['ALL', 'Done', 'Closed', 'On Progress', 'Belum Dievaluasi'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-mayapada-gradient text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'ALL' ? 'Semua Status' : st}
                </button>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={highlightUnevaluated}
              onChange={(e) => setHighlightUnevaluated(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#00529B] focus:ring-[#00529B]"
            />
            <span>Sorot kuning belum dievaluasi</span>
          </label>
        </div>
      </div>

      {/* Interactive Table with TOP Horizontal Scroll Slider & Sticky Header */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <TableScrollSlider
          scrollContainerRef={tableScrollRef}
          label="Geser tabel Evaluasi Semester"
        />

        <div ref={tableScrollRef} className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[2350px]">
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="text-white text-[11px] uppercase tracking-wider">
                <th
                  colSpan={2}
                  className="bg-[#004B87] px-3 py-2 font-semibold sticky left-0 z-30 border-r border-white/20"
                >
                  Identitas Risiko
                </th>
                <th
                  colSpan={8}
                  className="bg-[#004B87] px-3 py-2 font-semibold border-r border-white/15"
                >
                  Informasi Risiko &amp; Periode
                </th>
                <th
                  colSpan={4}
                  className="bg-[#006CA4] px-3 py-2 font-semibold text-center border-r border-white/15"
                >
                  Inherent Awal
                </th>
                <th
                  colSpan={6}
                  className="bg-[#009457] px-3 py-2 font-semibold text-center"
                >
                  Evaluasi Residual ({activeSemester === 'semester1' ? 'Semester 1' : 'Semester 2'})
                </th>
              </tr>

              <tr className="bg-[#004B87] text-white border-t border-white/15 align-middle">
                <th className="px-2.5 py-3 font-semibold text-center w-[44px] min-w-[44px] sticky left-0 z-30 bg-[#004B87] border-r border-white/15">
                  No
                </th>
                <th className="px-3 py-3 font-semibold w-[168px] min-w-[168px] whitespace-nowrap sticky left-[44px] z-30 bg-[#004B87] border-r border-white/20">
                  Risk Code
                </th>
                <th className="px-3 py-3 font-semibold w-40 text-center">Relasi Semester</th>
                <th className="px-3 py-3 font-semibold w-36">Risk Category</th>
                <th className="px-3 py-3 font-semibold min-w-[220px]">Risk Description</th>
                <th className="px-3 py-3 font-semibold min-w-[200px]">Impact Description</th>
                <th className="px-3 py-3 font-semibold w-28">Risk Owner Utama</th>
                <th className="px-3 py-3 font-semibold min-w-[220px]">Mitigation Plan or Measurement</th>
                <th className="px-2.5 py-3 font-semibold text-center w-24">Due Date</th>
                <th className="px-2.5 py-3 font-semibold text-center w-28">Due Date Month</th>

                <th className="px-2 py-3 font-semibold text-center w-20 bg-[#006CA4]">Severity</th>
                <th className="px-2 py-3 font-semibold text-center w-28 leading-tight bg-[#006CA4]">Likelihood/Probability</th>
                <th className="px-2 py-3 font-semibold text-center w-24 bg-[#006CA4]">Inherent Risk</th>
                <th className="px-2.5 py-3 font-semibold text-center w-26 bg-[#006CA4]">Grading</th>

                <th className="px-2 py-3 font-semibold text-center w-24 bg-[#009457]">Severity 2</th>
                <th className="px-2 py-3 font-semibold text-center w-32 leading-tight bg-[#009457]">Likelihood/Probability 3</th>
                <th className="px-2 py-3 font-semibold text-center w-26 bg-[#009457]">Inherent Risk 4</th>
                <th className="px-2.5 py-3 font-semibold text-center w-26 bg-[#009457]">Grading 5</th>
                <th className="px-2.5 py-3 font-semibold text-center w-20 bg-[#009457]">RPN</th>
                <th className="px-3 py-3 font-semibold text-center w-38 bg-[#009457]">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 align-top">
              {filteredRows.map((risk, idx) => {
                const relation = getSemesterRelation(risk);
                const isNewS2 = relation === 'new_s2';
                const isSem1Na = activeSemester === 'semester1' && isNewS2;
                const isSem2Inactive = activeSemester === 'semester2' && relation === 's1_only';

                const inherent = calculateScore(risk.severity, risk.likelihood);
                const inherentGrading = getRiskGrading(inherent);

                const evalObj = risk[activeSemester];
                const residual = isSem1Na ? null : getResidualScore(evalObj);
                const residualGrading = residual !== null ? getRiskGrading(residual) : null;
                const rpn = isSem1Na ? null : calculateRpnPercentage(inherent, residual);
                const unevaluated = !isSem1Na && !isSem2Inactive && !isEvaluated(evalObj);
                const lockedClosed = isReadOnly || (evalObj.status === 'Closed' && !isAdmin);

                const rowBg = isNewS2
                  ? 'bg-emerald-50/40 hover:bg-emerald-50/75'
                  : highlightUnevaluated && unevaluated
                  ? 'bg-yellow-50/80 hover:bg-yellow-50'
                  : 'hover:bg-sky-50/40';

                const stickyBg = isNewS2
                  ? 'bg-emerald-50'
                  : highlightUnevaluated && unevaluated
                  ? 'bg-yellow-50'
                  : 'bg-white';

                return (
                  <tr key={risk.id} className={`transition-colors ${rowBg}`}>
                    <td
                      className={`px-2.5 py-3 text-center font-mono text-slate-500 tabular-nums sticky left-0 z-10 w-[44px] min-w-[44px] border-r border-slate-100 ${stickyBg}`}
                    >
                      {idx + 1}
                    </td>

                    <td
                      className={`px-3 py-3 whitespace-nowrap sticky left-[44px] z-10 w-[168px] min-w-[168px] border-r border-slate-200/80 ${stickyBg}`}
                    >
                      <div className="font-mono font-semibold text-[#00529B]">
                        {isGrandMaster ? risk.riskCodeMhg : risk.riskCodeUnit}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                        {isGrandMaster ? risk.riskCodeUnit : risk.riskCodeMhg}
                      </div>
                    </td>

                    <td className="px-2.5 py-3 text-center">
                      {isNewS2 ? (
                        <span className="inline-block rounded-md bg-emerald-100 border border-emerald-200 px-2 py-1 text-[10px] font-bold text-[#00864C] leading-tight">
                          New Risk - Semester 2
                        </span>
                      ) : (
                        <select
                          disabled={isReadOnly}
                          value={relation === 's1_only' ? 'S1_ONLY' : 'BOTH'}
                          onChange={(e) =>
                            onUpdateActiveSemesters(
                              risk.id,
                              e.target.value as RiskActiveSemesters
                            )
                          }
                          aria-label={`Kontinuitas semester untuk ${risk.riskCodeUnit}`}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold focus:outline-none disabled:opacity-65 disabled:cursor-not-allowed ${
                            relation === 's1_only'
                              ? 'border-amber-300 bg-amber-50 text-amber-900'
                              : 'border-sky-200 bg-sky-50 text-[#00529B]'
                          }`}
                        >
                          <option value="BOTH">Lanjut Semester 2</option>
                          <option value="S1_ONLY">Hanya Semester 1</option>
                        </select>
                      )}
                    </td>

                    <td className="px-3 py-3 font-semibold text-slate-800">{risk.category}</td>

                    <td className="px-3 py-3 text-slate-800 font-medium leading-relaxed">
                      <RichListRenderer value={risk.description} />
                    </td>

                    <td className="px-3 py-3 text-slate-600 leading-relaxed">
                      <RichListRenderer
                        value={risk.impactDescription}
                        defaultNumberedArray
                      />
                    </td>

                    <td className="px-3 py-3 font-semibold text-slate-800 whitespace-nowrap">
                      {risk.ownerPrimary}
                    </td>

                    <td className="px-3 py-3 text-slate-600 leading-relaxed">
                      <RichListRenderer
                        value={risk.mitigationPlan}
                        defaultNumberedArray
                      />
                    </td>

                    <td className="px-2.5 py-3 text-center whitespace-nowrap font-mono text-slate-700">
                      {risk.dueDate || '—'}
                    </td>

                    <td className="px-2.5 py-3 text-center whitespace-nowrap font-semibold text-slate-700">
                      {normalizeDueMonthName(risk.dueDateMonth) || '—'}
                    </td>

                    <td className="px-2 py-3 text-center font-mono font-semibold text-slate-700 bg-slate-50/60 tabular-nums">
                      {risk.severity}
                    </td>
                    <td className="px-2 py-3 text-center font-mono font-semibold text-slate-700 bg-slate-50/60 tabular-nums">
                      {risk.likelihood}
                    </td>
                    <td className="px-2 py-3 text-center bg-slate-50/60">
                      <ScorePill score={inherent} />
                    </td>
                    <td className="px-2.5 py-3 text-center bg-slate-50/60 border-r border-slate-200/70">
                      <GradingBadge grading={inherentGrading} />
                    </td>

                    {isSem1Na ? (
                      <td colSpan={6} className="px-3 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-3 py-1 text-[11px] font-semibold text-slate-500">
                          <span className="font-mono">N/A</span>
                          <span>— Risiko baru teridentifikasi pada Semester 2</span>
                        </span>
                      </td>
                    ) : (
                      <>
                        <td className="px-2 py-2.5 text-center">
                          <select
                            value={evalObj.severity ?? ''}
                            disabled={lockedClosed}
                            onChange={(e) => handleFieldChange(risk, 'severity', e.target.value)}
                            aria-label={`Severity 2 untuk ${risk.riskCodeUnit}`}
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#00529B] focus:outline-none"
                          >
                            <option value="">—</option>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          <select
                            value={evalObj.likelihood ?? ''}
                            disabled={lockedClosed}
                            onChange={(e) => handleFieldChange(risk, 'likelihood', e.target.value)}
                            aria-label={`Likelihood/Probability 3 untuk ${risk.riskCodeUnit}`}
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#00529B] focus:outline-none"
                          >
                            <option value="">—</option>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="px-2 py-3 text-center">
                          <ScorePill score={residual} />
                        </td>

                        <td className="px-2.5 py-3 text-center">
                          {residualGrading ? (
                            <GradingBadge grading={residualGrading} />
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="px-2.5 py-3 text-center font-mono font-semibold tabular-nums">
                          {rpn !== null ? (
                            <span
                              className={
                                rpn > 0
                                  ? 'text-green-700'
                                  : rpn < 0
                                  ? 'text-red-600'
                                  : 'text-slate-600'
                              }
                            >
                              {rpn}%
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-center">
                          <div className="flex items-center gap-1">
                            <select
                              value={evalObj.status}
                              disabled={lockedClosed}
                              onChange={(e) => handleFieldChange(risk, 'status', e.target.value)}
                              aria-label={`Status evaluasi untuk ${risk.riskCodeUnit}`}
                              className={`w-full rounded-lg border px-2 py-1.5 text-xs font-semibold focus:outline-none disabled:opacity-75 ${
                                evalObj.status === 'Closed'
                                  ? 'border-sky-300 bg-sky-50 text-[#00529B]'
                                  : evalObj.status === 'Done'
                                  ? 'border-green-300 bg-green-50 text-green-800'
                                  : evalObj.status === 'On Progress'
                                  ? 'border-yellow-300 bg-yellow-100 text-yellow-900'
                                  : 'border-slate-300 bg-white text-slate-600'
                              }`}
                            >
                              <option value="Done">Done</option>
                              <option value="Closed">Closed</option>
                              <option value="On Progress">On Progress</option>
                              <option value="Belum Dievaluasi">Belum Dievaluasi</option>
                            </select>
                            {lockedClosed && (
                              <span title="Status Closed hanya dapat diubah oleh Admin QR">
                                <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              </span>
                            )}
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}

              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={20} className="px-6 py-12 text-center text-sm text-slate-500">
                    Tidak ada data evaluasi pada filter saat ini.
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

