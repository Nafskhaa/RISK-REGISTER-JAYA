import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Eye,
  Star,
  Pencil,
  Trash2,
  X,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  AuthUser,
  EvaluationStatus,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskGrading,
  RiskItem,
  RiskYear,
  calculateScore,
  formatOwnerAdditionalUnitsOnly,
  getRiskGrading,
  getSemesterRelation,
  isNewSemester2Risk,
  isSameUnitName,
  isVisibleInSemester,
  normalizeDueMonthName,
  resolveActiveEvaluation,
} from '../../types/risk';
import { GradingBadge, ScorePill, StatusLabel } from '../ui/RiskBadges';
import { RichListRenderer } from '../ui/RichListRenderer';
import { TableScrollSlider } from '../ui/TableScrollSlider';
import { stripFormattingForSearch } from '../../utils/richList';
import { exportRisksToXlsx } from '../../utils/exportExcel';
import { exportRisksToPdf } from '../../utils/exportPdf';

interface RiskTableViewProps {
  mode: 'all' | 'priority';
  yearRisks: RiskItem[];
  units: HospitalUnit[];
  selectedYear: RiskYear;
  selectedUnit: string;
  user: AuthUser;
  onSelectUnit: (unit: string) => void;
  onAddRisk: (defaultPriority: boolean) => void;
  onViewDetail: (risk: RiskItem) => void;
  onEditRisk: (risk: RiskItem) => void;
  onTogglePriority: (riskId: string) => void;
  onDeleteRisk: (riskId: string) => void;
  onToast: (msg: string) => void;
  isReadOnly?: boolean;
}

export const RiskTableView: React.FC<RiskTableViewProps> = ({
  mode,
  yearRisks,
  units,
  selectedYear,
  selectedUnit,
  user,
  onSelectUnit,
  onAddRisk,
  onViewDetail,
  onEditRisk,
  onTogglePriority,
  onDeleteRisk,
  onToast,
  isReadOnly = false,
}) => {
  const [periodTab, setPeriodTab] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<'ALL' | RiskGrading>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EvaluationStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'PRIORITY' | 'NON_PRIORITY'>('ALL');
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Column visibility popover
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    impact: true,
    reporter: true,
    ownerAdditional: true,
    mitigation: true,
    dueDate: true,
    dueDateMonth: true,
    evaluation: true,
  });

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const colMenuRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = user.role === 'admin_qr';
  const isGrandMaster = isAdmin && selectedUnit === 'ALL';

  useEffect(() => {
    if (!colMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setColMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [colMenuOpen]);

  const periodCounts = useMemo(() => {
    const base = yearRisks.filter((r) => {
      if (mode === 'priority' && !r.isPriority) return false;
      if (selectedUnit !== 'ALL' && !isSameUnitName(r.ownerPrimary, selectedUnit)) return false;
      return true;
    });
    return {
      all: base.length,
      s1: base.filter((r) => isVisibleInSemester(r, 'S1')).length,
      s2: base.filter((r) => isVisibleInSemester(r, 'S2')).length,
      newS2: base.filter((r) => isNewSemester2Risk(r)).length,
    };
  }, [yearRisks, mode, selectedUnit]);

  const displayedRisks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return yearRisks.filter((r) => {
      if (mode === 'priority' && !r.isPriority) return false;
      if (mode === 'all') {
        if (priorityFilter === 'PRIORITY' && !r.isPriority) return false;
        if (priorityFilter === 'NON_PRIORITY' && r.isPriority) return false;
      }
      if (selectedUnit !== 'ALL' && !isSameUnitName(r.ownerPrimary, selectedUnit)) return false;
      if (periodTab === 'S1' && !isVisibleInSemester(r, 'S1')) return false;
      if (periodTab === 'S2' && !isVisibleInSemester(r, 'S2')) return false;
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;

      const grading = getRiskGrading(calculateScore(r.severity, r.likelihood));
      if (levelFilter !== 'ALL' && grading !== levelFilter) return false;

      if (statusFilter !== 'ALL') {
        const evalView = resolveActiveEvaluation(r, periodTab);
        if (evalView.isNa || evalView.status !== statusFilter) return false;
      }

      if (q) {
        const haystack = [
          r.riskCodeMhg,
          r.riskCodeUnit,
          r.category,
          stripFormattingForSearch(r.description),
          stripFormattingForSearch(r.impactDescription),
          stripFormattingForSearch(r.mitigationPlan),
          r.reporter,
          r.ownerPrimary,
          formatOwnerAdditionalUnitsOnly(r.ownerAdditional),
          r.dueDate ?? '',
          normalizeDueMonthName(r.dueDateMonth),
          r.dueDateMonth,
          isNewSemester2Risk(r) ? 'new risk semester 2 baru sem 2' : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    yearRisks,
    mode,
    priorityFilter,
    isGrandMaster,
    selectedUnit,
    periodTab,
    categoryFilter,
    levelFilter,
    statusFilter,
    searchQuery,
  ]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    periodTab,
    searchQuery,
    categoryFilter,
    levelFilter,
    statusFilter,
    priorityFilter,
    selectedUnit,
    selectedYear,
    pageSize,
    mode,
  ]);

  const totalPages = useMemo(() => {
    if (pageSize <= 0) return 1;
    return Math.max(1, Math.ceil(displayedRisks.length / pageSize));
  }, [displayedRisks.length, pageSize]);

  const safePage = Math.min(currentPage, totalPages);

  const pagedRisks = useMemo(() => {
    if (pageSize <= 0) return displayedRisks;
    const start = (safePage - 1) * pageSize;
    return displayedRisks.slice(start, start + pageSize);
  }, [displayedRisks, safePage, pageSize]);

  const levelCounts = useMemo(() => {
    const base = yearRisks.filter((r) => {
      if (mode === 'priority' && !r.isPriority) return false;
      if (selectedUnit !== 'ALL' && !isSameUnitName(r.ownerPrimary, selectedUnit)) return false;
      if (periodTab === 'S1' && !isVisibleInSemester(r, 'S1')) return false;
      if (periodTab === 'S2' && !isVisibleInSemester(r, 'S2')) return false;
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
      return true;
    });
    let high = 0;
    let moderate = 0;
    let low = 0;
    for (const r of base) {
      const g = getRiskGrading(calculateScore(r.severity, r.likelihood));
      if (g === 'HIGH') high++;
      else if (g === 'MODERATE') moderate++;
      else low++;
    }
    return { all: base.length, HIGH: high, MODERATE: moderate, LOW: low };
  }, [yearRisks, mode, selectedUnit, periodTab, categoryFilter]);

  const buildFilterSummary = () => {
    const parts: string[] = [];
    if (periodTab === 'S1') parts.push('Periode: Semester 1');
    if (periodTab === 'S2') parts.push('Periode: Semester 2');
    if (mode === 'priority' || priorityFilter === 'PRIORITY') parts.push('Priority Risk');
    if (categoryFilter !== 'ALL') parts.push(categoryFilter);
    if (levelFilter !== 'ALL') parts.push(levelFilter);
    if (statusFilter !== 'ALL') parts.push(`Status: ${statusFilter}`);
    if (searchQuery.trim()) parts.push(`Kata kunci: "${searchQuery.trim()}"`);
    return parts.length > 0 ? parts.join(' · ') : 'Semua Data';
  };

  const handleExportFilteredExcel = () => {
    const unitLabel = isGrandMaster ? 'Grand_Master' : selectedUnit;
    exportRisksToXlsx(displayedRisks, {
      year: selectedYear,
      unitLabel,
      filterSummary: buildFilterSummary(),
      period: periodTab,
    });
    onToast(`File Excel (.xlsx) berhasil diunduh (${displayedRisks.length} risiko).`);
  };

  const handleExportFilteredPdf = async () => {
    setExportingPdf(true);
    try {
      const unitLabel = isGrandMaster ? 'Semua Unit (Grand Master)' : selectedUnit;
      await exportRisksToPdf(displayedRisks, {
        title:
          mode === 'priority'
            ? `LAPORAN RISK ASSESSMENT PRIORITY MHKN — ${selectedYear}`
            : `LAPORAN RISK REGISTER MHKN — ${selectedYear}`,
        year: selectedYear,
        unitLabel,
        filterSummary: buildFilterSummary(),
        period: periodTab,
      });
      onToast(`Laporan PDF (.pdf) berhasil diunduh (${displayedRisks.length} risiko).`);
    } catch {
      onToast('Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const visibleColCount =
    12 +
    (visibleCols.impact ? 1 : 0) +
    (visibleCols.reporter ? 1 : 0) +
    (visibleCols.ownerAdditional ? 1 : 0) +
    (visibleCols.mitigation ? 1 : 0) +
    (visibleCols.dueDate ? 1 : 0) +
    (visibleCols.dueDateMonth ? 1 : 0) +
    (visibleCols.evaluation ? 6 : 0);

  return (
    <div className="space-y-4">
      {/* Header & Complete TOP Controls Card */}
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {mode === 'priority'
                ? `Risk Assessment Priority — ${selectedYear}`
                : `Risk Assessment All — ${selectedYear}`}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isGrandMaster
                ? 'Terintegrasi Semester 1 & Semester 2 (termasuk risiko baru Sem 2) seluruh rumah sakit.'
                : `Daftar risiko unit ${selectedUnit} — terintegrasi Semester 1 & Semester 2.`}
            </p>
          </div>

          {/* Primary Top Actions: Column View, Export Excel, Export PDF, Add Risk */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Column visibility toggle */}
            <div className="relative" ref={colMenuRef}>
              <button
                type="button"
                onClick={() => setColMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B]/40 hover:bg-white transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#00529B]" />
                <span>Kolom</span>
              </button>

              {colMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white shadow-xl border border-slate-200 p-3 z-30 space-y-2 text-xs">
                  <div className="font-bold text-slate-800 pb-1.5 border-b border-slate-100">
                    Tampilan Kolom Tabel
                  </div>
                  {(
                    [
                      { key: 'impact', label: 'Impact Description' },
                      { key: 'reporter', label: 'Risk Reporter' },
                      { key: 'ownerAdditional', label: 'Risk Owner Tambahan' },
                      { key: 'mitigation', label: 'Mitigation Plan or Measurement' },
                      { key: 'dueDate', label: 'Due Date' },
                      { key: 'dueDateMonth', label: 'Due Date Month' },
                      { key: 'evaluation', label: 'Evaluasi Residual (Kolom 17–22)' },
                    ] as const
                  ).map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center justify-between gap-2 cursor-pointer py-0.5 text-slate-700"
                    >
                      <span>{col.label}</span>
                      <input
                        type="checkbox"
                        checked={visibleCols[col.key]}
                        onChange={(e) =>
                          setVisibleCols((prev) => ({ ...prev, [col.key]: e.target.checked }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#00529B]"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportFilteredExcel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#009E60]/50 hover:text-[#00864C] transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#009E60]" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportFilteredPdf()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B]/50 hover:text-[#00529B] transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <FileText className="h-3.5 w-3.5 text-[#00529B]" />
              <span>{exportingPdf ? 'Membuat PDF...' : 'Export PDF'}</span>
            </button>

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => onAddRisk(mode === 'priority')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{mode === 'priority' ? 'Tambah Priority' : 'Tambah Risiko'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Period Tabs (Semua / Semester 1 / Semester 2) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="inline-flex flex-wrap items-center rounded-xl bg-slate-100 p-1 gap-1">
            {(
              [
                { id: 'ALL', label: `Semua Periode (${periodCounts.all})` },
                { id: 'S1', label: `Semester 1 (${periodCounts.s1})` },
                { id: 'S2', label: `Semester 2 (${periodCounts.s2})` },
              ] as const
            ).map((tab) => {
              const active = periodTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeriodTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-mayapada-gradient text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {periodCounts.newS2 > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-[#00864C]">
              <span>New Risk - Semester 2:</span>
              <strong className="font-mono">{periodCounts.newS2}</strong>
            </span>
          )}
        </div>

        {/* Search & Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className={`${isAdmin ? 'lg:col-span-4' : 'lg:col-span-5'} relative`}>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode risiko, deskripsi, dampak, mitigasi..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Hapus pencarian"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className={isAdmin ? 'lg:col-span-3' : 'lg:col-span-3'}>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter Risk Category"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
            >
              <option value="ALL">Semua 8 Kategori</option>
              {RISK_CATEGORIES.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({c.mhgCode})
                </option>
              ))}
            </select>
          </div>

          {isAdmin && (
            <div className="lg:col-span-2">
              <select
                value={selectedUnit}
                onChange={(e) => onSelectUnit(e.target.value)}
                aria-label="Filter Unit MHKN"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
              >
                <option value="ALL">Semua Unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={isAdmin ? 'lg:col-span-3' : 'lg:col-span-4'}>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EvaluationStatus)}
                aria-label="Filter Status Evaluasi"
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
              >
                <option value="ALL">Semua Status</option>
                <option value="Belum Dievaluasi">Belum Dievaluasi</option>
                <option value="On Progress">On Progress</option>
                <option value="Done">Done</option>
                <option value="Closed">Closed</option>
              </select>

              {mode === 'all' ? (
                <select
                  value={priorityFilter}
                  onChange={(e) =>
                    setPriorityFilter(e.target.value as 'ALL' | 'PRIORITY' | 'NON_PRIORITY')
                  }
                  aria-label="Filter Priority"
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
                >
                  <option value="ALL">Semua Prioritas</option>
                  <option value="PRIORITY">★ Priority Saja</option>
                  <option value="NON_PRIORITY">Non-Priority</option>
                </select>
              ) : (
                <div className="rounded-xl bg-yellow-50 border border-yellow-200 px-2.5 py-2 text-xs font-semibold text-yellow-900 flex items-center justify-center gap-1">
                  <Star className="h-3.5 w-3.5 text-yellow-500" fill="currentColor" />
                  <span>Priority</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Grading Chips + TOP Pagination & Rows-per-Page Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `Semua (${levelCounts.all})` },
                { id: 'HIGH', label: `High 12–25 (${levelCounts.HIGH})` },
                { id: 'MODERATE', label: `Moderate 5–11 (${levelCounts.MODERATE})` },
                { id: 'LOW', label: `Low 1–4 (${levelCounts.LOW})` },
              ] as const
            ).map((chip) => {
              const active = levelFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setLevelFilter(chip.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-mayapada-gradient text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* TOP Rows Per Page & Pagination */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Baris:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Jumlah baris per halaman"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 focus:border-[#00529B] focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={0}>Semua</option>
              </select>
            </div>

            <div className="tabular-nums text-slate-500">
              <strong className="text-slate-800">{displayedRisks.length}</strong> risiko
            </div>

            {pageSize > 0 && totalPages > 1 && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Halaman sebelumnya"
                  className="rounded-md p-1 text-slate-600 hover:bg-white disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-2 font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Halaman berikutnya"
                  className="rounded-md p-1 text-slate-600 hover:bg-white disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Table Card with TOP Horizontal Scroll Slider & Sticky Header */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <TableScrollSlider
          scrollContainerRef={tableScrollRef}
          label="Geser tabel Risk Assessment"
        />

        <div ref={tableScrollRef} className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[2750px]">
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="bg-mayapada-gradient-soft text-white align-middle">
                <th className="px-2.5 py-3.5 font-semibold text-center w-[44px] min-w-[44px] sticky left-0 z-30 bg-[#004B87] border-r border-white/15">
                  No
                </th>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap w-[144px] min-w-[144px] sticky left-[44px] z-30 bg-[#004E8E] border-r border-white/20">
                  Risk Code
                </th>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap w-36">Risk Code Unit</th>
                <th className="px-3 py-3.5 font-semibold w-40">Risk Category</th>
                <th className="px-3 py-3.5 font-semibold min-w-[230px]">Risk Description</th>
                {visibleCols.impact && (
                  <th className="px-3 py-3.5 font-semibold min-w-[220px]">Impact Description</th>
                )}
                {visibleCols.reporter && (
                  <th className="px-3 py-3.5 font-semibold w-36">Risk Reporter</th>
                )}
                <th className="px-3 py-3.5 font-semibold w-32">Risk Owner Utama</th>
                {visibleCols.ownerAdditional && (
                  <th className="px-3 py-3.5 font-semibold w-36">Risk Owner Tambahan</th>
                )}
                <th className="px-2.5 py-3.5 font-semibold text-center w-20">Severity</th>
                <th className="px-2.5 py-3.5 font-semibold text-center w-28 leading-tight">
                  Likelihood/Probability
                </th>
                <th className="px-2.5 py-3.5 font-semibold text-center w-24">Inherent Risk</th>
                <th className="px-3 py-3.5 font-semibold text-center w-28">Grading</th>
                {visibleCols.mitigation && (
                  <th className="px-3 py-3.5 font-semibold min-w-[240px]">
                    Mitigation Plan or Measurement
                  </th>
                )}
                {visibleCols.dueDate && (
                  <th className="px-2.5 py-3.5 font-semibold text-center w-28">Due Date</th>
                )}
                {visibleCols.dueDateMonth && (
                  <th className="px-2.5 py-3.5 font-semibold text-center w-32">Due Date Month</th>
                )}
                {visibleCols.evaluation && (
                  <>
                    <th className="px-2.5 py-3.5 font-semibold text-center w-24 bg-[#00864C]">
                      Severity 2
                    </th>
                    <th className="px-2.5 py-3.5 font-semibold text-center w-32 leading-tight bg-[#00864C]">
                      Likelihood/Probability 3
                    </th>
                    <th className="px-2.5 py-3.5 font-semibold text-center w-28 bg-[#00864C]">
                      Inherent Risk 4
                    </th>
                    <th className="px-2.5 py-3.5 font-semibold text-center w-28 bg-[#00864C]">
                      Grading 5
                    </th>
                    <th className="px-2.5 py-3.5 font-semibold text-center w-20 bg-[#00864C]">
                      RPN
                    </th>
                    <th className="px-3 py-3.5 font-semibold text-center w-36 bg-[#00864C]">
                      Status
                    </th>
                  </>
                )}
                <th className="px-3 py-3.5 font-semibold text-center w-28">Aksi</th>
                <th className="px-3 py-3.5 font-semibold text-center w-32 sticky right-0 bg-[#00706B] border-l border-white/15">
                  Priority
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 align-top">
              {pagedRisks.map((risk, idx) => {
                const rowNumber = pageSize > 0 ? (safePage - 1) * pageSize + idx + 1 : idx + 1;
                const inherent = calculateScore(risk.severity, risk.likelihood);
                const grading = getRiskGrading(inherent);
                const relation = getSemesterRelation(risk);
                const isNewS2 = relation === 'new_s2';
                const evalView = resolveActiveEvaluation(risk, periodTab);
                const fullDueMonth = normalizeDueMonthName(risk.dueDateMonth) || '—';

                const stickyBg = risk.isPriority
                  ? 'bg-yellow-50'
                  : isNewS2
                  ? 'bg-emerald-50'
                  : 'bg-white';

                return (
                  <tr
                    key={risk.id}
                    className={`transition-colors ${
                      risk.isPriority
                        ? 'bg-yellow-50/45 hover:bg-yellow-50/80'
                        : isNewS2
                        ? 'bg-emerald-50/35 hover:bg-emerald-50/70'
                        : 'hover:bg-sky-50/40'
                    }`}
                  >
                    <td
                      className={`px-2.5 py-3 text-center font-mono text-slate-500 tabular-nums sticky left-0 z-10 w-[44px] min-w-[44px] border-r border-slate-100 ${stickyBg}`}
                    >
                      {rowNumber}
                    </td>

                    <td
                      className={`px-3 py-3 whitespace-nowrap sticky left-[44px] z-10 w-[144px] min-w-[144px] border-r border-slate-200/80 ${stickyBg}`}
                    >
                      <span className="font-mono font-semibold text-[#00529B]">
                        {risk.riskCodeMhg}
                      </span>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-800">
                        {risk.riskCodeUnit}
                      </div>
                      {relation === 'new_s2' && (
                        <div className="mt-1 inline-flex items-center rounded bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-[#00864C]">
                          New Risk - Semester 2
                        </div>
                      )}
                      {relation === 's1_only' && (
                        <div className="mt-1 inline-flex items-center rounded bg-amber-100 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          Hanya Semester 1
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">{risk.category}</div>
                      {risk.isPriority && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-yellow-800">
                          <Star className="h-3 w-3 text-yellow-500" fill="currentColor" />
                          <span>Priority Risk</span>
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3 text-slate-800 leading-relaxed font-medium break-words">
                      <RichListRenderer value={risk.description} />
                    </td>

                    {visibleCols.impact && (
                      <td className="px-3 py-3 text-slate-600 leading-relaxed break-words">
                        <RichListRenderer
                          value={risk.impactDescription}
                          defaultNumberedArray
                        />
                      </td>
                    )}

                    {visibleCols.reporter && (
                      <td className="px-3 py-3 text-slate-700 break-words">{risk.reporter}</td>
                    )}

                    <td className="px-3 py-3 font-semibold text-slate-800 whitespace-nowrap">
                      {risk.ownerPrimary}
                    </td>

                    {visibleCols.ownerAdditional && (
                      <td className="px-3 py-3 text-slate-600 break-words">
                        {formatOwnerAdditionalUnitsOnly(risk.ownerAdditional) || '—'}
                      </td>
                    )}

                    <td className="px-2.5 py-3 text-center font-mono font-semibold text-slate-800 tabular-nums">
                      {risk.severity}
                    </td>

                    <td className="px-2.5 py-3 text-center font-mono font-semibold text-slate-800 tabular-nums">
                      {risk.likelihood}
                    </td>

                    <td className="px-2.5 py-3 text-center">
                      <ScorePill score={inherent} />
                    </td>

                    <td className="px-3 py-3 text-center">
                      <GradingBadge grading={grading} />
                    </td>

                    {visibleCols.mitigation && (
                      <td className="px-3 py-3 text-slate-600 leading-relaxed break-words">
                        <RichListRenderer
                          value={risk.mitigationPlan}
                          defaultNumberedArray
                        />
                      </td>
                    )}

                    {visibleCols.dueDate && (
                      <td className="px-2.5 py-3 text-center whitespace-nowrap font-mono text-slate-700">
                        {risk.dueDate || '—'}
                      </td>
                    )}

                    {visibleCols.dueDateMonth && (
                      <td className="px-2.5 py-3 text-center whitespace-nowrap font-semibold text-slate-700">
                        {fullDueMonth}
                      </td>
                    )}

                    {visibleCols.evaluation && (
                      evalView.isNa ? (
                        <>
                          <td className="px-2.5 py-3 text-center bg-slate-50/70 font-mono text-[11px] text-slate-400">
                            N/A
                          </td>
                          <td className="px-2.5 py-3 text-center bg-slate-50/70 font-mono text-[11px] text-slate-400">
                            N/A
                          </td>
                          <td className="px-2.5 py-3 text-center bg-slate-50/70 font-mono text-[11px] text-slate-400">
                            N/A
                          </td>
                          <td className="px-2.5 py-3 text-center bg-slate-50/70 font-mono text-[11px] text-slate-400">
                            N/A
                          </td>
                          <td className="px-2.5 py-3 text-center bg-slate-50/70 font-mono text-[11px] text-slate-400">
                            N/A
                          </td>
                          <td className="px-3 py-3 text-center bg-slate-50/70">
                            <span className="inline-block rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                              {periodTab === 'S1' ? 'N/A (Baru Semester 2)' : 'Hanya Semester 1'}
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-2.5 py-3 text-center bg-emerald-50/20 font-mono font-semibold text-slate-800 tabular-nums">
                            {evalView.severity2 ?? '—'}
                          </td>
                          <td className="px-2.5 py-3 text-center bg-emerald-50/20 font-mono font-semibold text-slate-800 tabular-nums">
                            {evalView.likelihood3 ?? '—'}
                          </td>
                          <td className="px-2.5 py-3 text-center bg-emerald-50/20">
                            <ScorePill score={evalView.inherentRisk4} />
                          </td>
                          <td className="px-2.5 py-3 text-center bg-emerald-50/20">
                            {evalView.grading5 ? (
                              <GradingBadge grading={evalView.grading5} />
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-3 text-center bg-emerald-50/20 font-mono font-semibold tabular-nums">
                            {evalView.rpn !== null ? (
                              <span
                                className={
                                  evalView.rpn > 0
                                    ? 'text-green-700'
                                    : evalView.rpn < 0
                                    ? 'text-red-600'
                                    : 'text-slate-600'
                                }
                              >
                                {evalView.rpn}%
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center bg-emerald-50/20">
                            <div className="flex flex-col items-center gap-0.5">
                              {evalView.status !== 'N/A' && (
                                <StatusLabel status={evalView.status} />
                              )}
                              {periodTab === 'ALL' && evalView.periodUsed !== 'NONE' && (
                                <span className="font-mono text-[10px] font-medium text-slate-400">
                                  ({evalView.periodUsed})
                                </span>
                              )}
                            </div>
                          </td>
                        </>
                      )
                    )}

                    {/* Standard Actions */}
                    <td className="px-2.5 py-3">
                      {confirmDeleteId === risk.id ? (
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[11px] font-semibold text-red-700">Hapus?</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteRisk(risk.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-300"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => onViewDetail(risk)}
                            title="Lihat Detail"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {!isReadOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => onEditRisk(risk)}
                                title="Edit Risiko"
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(risk.id)}
                                title="Hapus Risiko"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Dedicated Rightmost Sticky Priority Star Column */}
                    <td
                      className={`px-3 py-3 text-center sticky right-0 border-l border-slate-200/80 backdrop-blur-xs ${
                        risk.isPriority ? 'bg-yellow-50/95' : 'bg-white/95'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onTogglePriority(risk.id)}
                        title={
                          isReadOnly
                            ? 'Mode hanya baca aktif'
                            : risk.isPriority
                            ? 'Nonaktifkan Priority Risk'
                            : 'Tandai sebagai Priority Risk'
                        }
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                          risk.isPriority
                            ? 'bg-yellow-100 text-yellow-900 border border-yellow-300 shadow-xs hover:bg-yellow-200/80'
                            : 'bg-slate-50 text-slate-500 border border-slate-200 hover:border-yellow-400 hover:text-yellow-800 hover:bg-yellow-50/60'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            risk.isPriority ? 'text-yellow-500' : 'text-slate-400'
                          }`}
                          fill={risk.isPriority ? 'currentColor' : 'none'}
                        />
                        <span>{risk.isPriority ? 'Prioritas' : 'Tandai'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}

              {pagedRisks.length === 0 && (
                <tr>
                  <td colSpan={visibleColCount} className="px-6 py-14 text-center">
                    <div className="text-sm font-semibold text-slate-700">
                      Belum ada data risiko pada filter ini
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {isReadOnly
                        ? 'Ubah filter periode atau kata kunci pencarian.'
                        : 'Ubah filter periode/pencarian atau tambahkan risiko baru.'}
                    </p>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => onAddRisk(mode === 'priority')}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-semibold text-white"
                      >
                        <Plus className="h-4 w-4" />
                        <span>
                          {mode === 'priority' ? 'Tambah Risk Priority' : 'Tambah Risiko'}
                        </span>
                      </button>
                    )}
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

