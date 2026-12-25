import React, { useMemo, useState } from 'react';
import {
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  FileSpreadsheet,
  X,
  ChevronLeft,
  ChevronRight,
  Building2,
  Calendar,
  Info,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  RISK_CATEGORIES,
  RiskItem,
  RiskYear,
  compareRiskCodeStrings,
  getAvailableRiskYears,
  getRiskActiveSemesters,
  getRiskOriginSemester,
  isVisibleInSemester,
} from '../../types/risk';
import { RichListRenderer } from '../ui/RichListRenderer';
import { stripFormattingForSearch } from '../../utils/richList';

interface RiskDictionaryViewProps {
  allRisks: RiskItem[];
  selectedYear: RiskYear;
  onSelectYear: (year: RiskYear) => void;
  onViewSourceRisk: (risk: RiskItem) => void;
  onToast: (msg: string) => void;
}

interface DictionaryEntry {
  key: string;
  riskCodeMhg: string;
  description: string;
  category: string;
  sources: RiskItem[];
  units: string[];
  years: number[];
  semesters: string[];
  hasConflict: boolean;
}

interface ConflictGroup {
  riskCodeMhg: string;
  variants: DictionaryEntry[];
}

type SortField = 'riskCodeMhg' | 'category';
type SortDir = 'asc' | 'desc';

function normalizeExactText(s: string): string {
  return s.replace(/\r\n/g, '\n').trim();
}

export const RiskDictionaryView: React.FC<RiskDictionaryViewProps> = ({
  allRisks,
  selectedYear,
  onSelectYear,
  onViewSourceRisk,
  onToast,
}) => {
  const [yearMode, setYearMode] = useState<'ALL' | number>(selectedYear);
  const [semesterFilter, setSemesterFilter] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showConflictsOnly, setShowConflictsOnly] = useState(false);
  const [sortField, setSortField] = useState<SortField>('riskCodeMhg');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedEntry, setSelectedEntry] = useState<DictionaryEntry | null>(null);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  const availableYears = useMemo(() => getAvailableRiskYears(allRisks), [allRisks]);

  // Filter raw risks by chosen year & semester (live from /risks — NO separate DB)
  const yearScopedRisks = useMemo(() => {
    return allRisks.filter((r) => {
      if (yearMode !== 'ALL' && r.year !== yearMode) return false;
      if (semesterFilter !== 'ALL' && !isVisibleInSemester(r, semesterFilter)) return false;
      return true;
    });
  }, [allRisks, yearMode, semesterFilter]);

  // Deduplicate exact (riskCodeMhg + description + category) and detect code conflicts
  const { entries, conflicts, rawCount } = useMemo(() => {
    const exactMap = new Map<string, DictionaryEntry>();
    const codeGroups = new Map<string, Set<string>>();

    for (const r of yearScopedRisks) {
      const code = r.riskCodeMhg.trim();
      const desc = normalizeExactText(r.description);
      const cat = r.category.trim();
      const exactKey = `${code.toUpperCase()}|||${desc}|||${cat.toLowerCase()}`;

      let entry = exactMap.get(exactKey);
      if (!entry) {
        entry = {
          key: exactKey,
          riskCodeMhg: code,
          description: desc,
          category: cat,
          sources: [],
          units: [],
          years: [],
          semesters: [],
          hasConflict: false,
        };
        exactMap.set(exactKey, entry);
      }
      entry.sources.push(r);

      const codeKey = code.toUpperCase();
      let setForCode = codeGroups.get(codeKey);
      if (!setForCode) {
        setForCode = new Set<string>();
        codeGroups.set(codeKey, setForCode);
      }
      setForCode.add(exactKey);
    }

    const builtEntries: DictionaryEntry[] = [];
    for (const entry of exactMap.values()) {
      const unitSet = new Set<string>();
      const yearSet = new Set<number>();
      const semSet = new Set<string>();

      for (const s of entry.sources) {
        if (s.ownerPrimary) unitSet.add(s.ownerPrimary);
        yearSet.add(s.year);
        const origin = getRiskOriginSemester(s);
        const active = getRiskActiveSemesters(s);
        if (origin === 'S2' || active === 'S2_ONLY') {
          semSet.add('Sem 2');
        } else if (active === 'S1_ONLY') {
          semSet.add('Sem 1');
        } else {
          semSet.add('Sem 1 & 2');
        }
      }

      entry.units = Array.from(unitSet).sort((a, b) => a.localeCompare(b));
      entry.years = Array.from(yearSet).sort((a, b) => a - b);
      entry.semesters = Array.from(semSet).sort();

      const distinctVariants = codeGroups.get(entry.riskCodeMhg.toUpperCase());
      entry.hasConflict = Boolean(distinctVariants && distinctVariants.size > 1);
      builtEntries.push(entry);
    }

    const builtConflicts: ConflictGroup[] = [];
    for (const [, variantKeys] of codeGroups.entries()) {
      if (variantKeys.size > 1) {
        const variants = Array.from(variantKeys)
          .map((k) => exactMap.get(k))
          .filter((v): v is DictionaryEntry => Boolean(v));
        if (variants.length > 1) {
          builtConflicts.push({
            riskCodeMhg: variants[0].riskCodeMhg,
            variants,
          });
        }
      }
    }
    builtConflicts.sort((a, b) => compareRiskCodeStrings(a.riskCodeMhg, b.riskCodeMhg, 'asc'));

    return {
      entries: builtEntries,
      conflicts: builtConflicts,
      rawCount: yearScopedRisks.length,
    };
  }, [yearScopedRisks]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = entries.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (showConflictsOnly && !item.hasConflict) return false;
      if (!q) return true;
      const hay = `${item.riskCodeMhg} ${stripFormattingForSearch(item.description)} ${item.category} ${item.units.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    list.sort((a, b) => {
      if (sortField === 'riskCodeMhg') {
        return compareRiskCodeStrings(a.riskCodeMhg, b.riskCodeMhg, sortDir);
      }
      const cmp = a.category.localeCompare(b.category, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp;
      return compareRiskCodeStrings(a.riskCodeMhg, b.riskCodeMhg, 'asc');
    });

    return list;
  }, [entries, searchQuery, categoryFilter, showConflictsOnly, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, currentPage, pageSize]);

  const titleYearLabel = yearMode === 'ALL' ? 'SEMUA TAHUN' : String(yearMode);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
    setPage(1);
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-white/75" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-white" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-white" />
    );
  };

  const handleExportMasterExcel = () => {
    if (filteredAndSorted.length === 0) {
      onToast('Tidak ada data Kamus Register Risiko untuk diekspor.');
      return;
    }
    const rows = filteredAndSorted.map((item, idx) => ({
      NO: idx + 1,
      'RISK CODE': item.riskCodeMhg,
      'RISK DESCRIPTION': stripFormattingForSearch(item.description),
      'RISK CATEGORY': item.category,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 6 }, { wch: 22 }, { wch: 70 }, { wch: 26 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Grand Master');
    XLSX.writeFile(wb, `Grand_Master_Risk_Register_MHKN_${titleYearLabel.replace(/\s+/g, '_')}.xlsx`);
    onToast(`Kamus Register Risiko (${filteredAndSorted.length} entri) berhasil diekspor ke Excel.`);
  };

  return (
    <div className="space-y-4">
      {/* Compact Header & Filter Bar (langsung ke tabel Kamus Register) */}
      <div className="rounded-2xl bg-mhkn-page-banner p-4 text-white shadow-[0_12px_32px_rgba(7,56,130,0.2)] border border-[#38BDF8]/25 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.2)]">
              Kamus Register Risiko {yearMode === 'ALL' ? '— Semua Tahun' : `— ${yearMode}`}
            </h1>
            <p className="text-xs text-sky-100/95 mt-0.5 tabular-nums">
              <strong className="text-white font-semibold">{filteredAndSorted.length}</strong> entri master dari{' '}
              <strong className="text-white font-semibold">{rawCount}</strong> data Risk Assessment · Klik
              baris untuk detail sumber unit &amp; semester.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {conflicts.length > 0 && (
              <button
                type="button"
                onClick={() => setConflictModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-100 px-3 py-2 text-xs font-bold text-amber-950 shadow-xs hover:bg-amber-200 transition-colors"
              >
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <span>{conflicts.length} Konflik Kode</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportMasterExcel}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#008A48] to-[#00A658] hover:from-[#00783E] hover:to-[#00934D] border border-white/40 px-4 py-2 text-xs font-bold text-white shadow-[0_6px_16px_rgba(4,24,60,0.28)] hover:-translate-y-0.5 transition-all whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>

        {/* Search + Year + Semester + Category + Sort Controls */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-white/20">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari Risk Code MHG, deskripsi risiko, atau unit..."
              className="w-full rounded-xl border border-white/80 bg-white pl-9 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
            />
          </div>

          <select
            value={yearMode}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'ALL') {
                setYearMode('ALL');
              } else {
                const y = Number(v);
                setYearMode(y);
                onSelectYear(y);
              }
              setPage(1);
            }}
            aria-label="Filter Tahun Kamus"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Tahun</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Tahun {y}
              </option>
            ))}
          </select>

          <select
            value={semesterFilter}
            onChange={(e) => {
              setSemesterFilter(e.target.value as 'ALL' | 'S1' | 'S2');
              setPage(1);
            }}
            aria-label="Filter Semester Kamus"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Semester</option>
            <option value="S1">Semester 1</option>
            <option value="S2">Semester 2</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Kategori Risiko"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="ALL">Semua Kategori</option>
            {RISK_CATEGORIES.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={`${sortField}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':') as [SortField, SortDir];
              setSortField(field);
              setSortDir(dir);
              setPage(1);
            }}
            aria-label="Urutkan Kamus Register"
            className="rounded-xl border border-white/80 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-[0_2px_8px_rgba(6,28,70,0.14)] focus:border-white focus:ring-2 focus:ring-sky-200/70 focus:outline-none"
          >
            <option value="riskCodeMhg:asc">Kode A–Z (001→...)</option>
            <option value="riskCodeMhg:desc">Kode Z–A (...→001)</option>
            <option value="category:asc">Kategori A–Z</option>
            <option value="category:desc">Kategori Z–A</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-white cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={showConflictsOnly}
              onChange={(e) => {
                setShowConflictsOnly(e.target.checked);
                setPage(1);
              }}
              className="h-3.5 w-3.5 rounded border-white/70 bg-white text-amber-500 accent-[#FACC15] focus:ring-amber-300"
            />
            <span>Konflik saja</span>
          </label>
        </div>
      </div>

      {/* Main Table matching Risk Register design with vertical scroll & sticky header */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[820px]">
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="bg-mayapada-gradient-soft text-white align-middle">
                <th className="px-3 py-3.5 font-semibold text-center w-14 border-r border-white/15">
                  No
                </th>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap w-48 border-r border-white/15">
                  <button
                    type="button"
                    onClick={() => toggleSort('riskCodeMhg')}
                    className="inline-flex items-center gap-1.5 hover:text-sky-100"
                  >
                    <span>Risk Code</span>
                    {renderSortIcon('riskCodeMhg')}
                  </button>
                </th>
                <th className="px-3 py-3.5 font-semibold">Risk Description</th>
                <th className="px-3 py-3.5 font-semibold w-56 border-l border-white/15">
                  <button
                    type="button"
                    onClick={() => toggleSort('category')}
                    className="inline-flex items-center gap-1.5 hover:text-sky-100"
                  >
                    <span>Risk Category</span>
                    {renderSortIcon('category')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 align-top">
              {pageRows.map((entry, idx) => {
                const rowNumber = (currentPage - 1) * pageSize + idx + 1;
                const rowClass = entry.hasConflict
                  ? 'bg-amber-50/70 hover:bg-amber-50'
                  : 'hover:bg-sky-50/40';

                return (
                  <tr
                    key={entry.key}
                    onClick={() => setSelectedEntry(entry)}
                    className={`${rowClass} cursor-pointer transition-colors`}
                  >
                    <td className="px-3 py-3 text-center font-mono text-slate-500 tabular-nums border-r border-slate-100">
                      {rowNumber}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold text-[#00529B] whitespace-nowrap border-r border-slate-100">
                      <div className="inline-flex items-center gap-1.5">
                        <span>{entry.riskCodeMhg}</span>
                        {entry.hasConflict && (
                          <span
                            title="Konflik: Kode MHG ini memiliki lebih dari satu deskripsi/kategori berbeda"
                            className="inline-flex items-center text-amber-600"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-800 leading-relaxed font-medium break-words">
                      <RichListRenderer value={entry.description} />
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-800 border-l border-slate-100">
                      <div>{entry.category}</div>
                      <div className="mt-1 text-[10px] font-normal text-slate-500">
                        {entry.units.length} unit · {entry.semesters.join(', ')}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-14 text-center text-sm text-slate-500">
                    {yearMode === 'ALL'
                      ? 'Belum ada data risiko di Risk All Assessment.'
                      : `Belum ada data risiko pada filter tahun ${yearMode}${
                          semesterFilter !== 'ALL' ? ` (${semesterFilter})` : ''
                        }.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Tampilkan:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Baris per halaman kamus"
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
            >
              <option value={15}>15 baris</option>
              <option value={25}>25 baris</option>
              <option value={50}>50 baris</option>
              <option value={100}>100 baris</option>
            </select>
            <span className="text-slate-500">
              · Halaman <strong>{currentPage}</strong> dari <strong>{totalPages}</strong> (
              <strong>{filteredAndSorted.length}</strong> total)
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Source Detail Modal */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-mayapada-gradient px-5 py-4 text-white flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-sm font-bold">{selectedEntry.riskCodeMhg}</div>
                <div className="text-[11px] text-white/85">{selectedEntry.category}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-lg p-1 text-white/90 hover:bg-white/15"
                aria-label="Tutup detail kamus"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {selectedEntry.hasConflict && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-300 p-3 text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Perhatian Konflik Kode:</strong> Ditemukan entri lain dengan Kode MHG{' '}
                    <code className="font-mono font-bold">{selectedEntry.riskCodeMhg}</code> namun
                    memiliki deskripsi atau kategori berbeda. Sistem tidak menggabungkannya secara
                    otomatis agar dapat ditinjau oleh Admin QR.
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  Deskripsi Risiko (Master)
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-slate-900 leading-relaxed">
                  <RichListRenderer value={selectedEntry.description} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    Tahun Tercatat
                  </div>
                  <div className="mt-1 flex items-center gap-1 font-bold text-[#00529B]">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{selectedEntry.years.join(', ')}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    Semester Aktif
                  </div>
                  <div className="mt-1 font-bold text-[#00864C]">
                    {selectedEntry.semesters.join(', ')}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    Jumlah Sumber Unit
                  </div>
                  <div className="mt-1 flex items-center gap-1 font-bold text-slate-800">
                    <Building2 className="h-3.5 w-3.5 text-[#00529B]" />
                    <span>{selectedEntry.units.length} unit ({selectedEntry.sources.length} baris)</span>
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">
                  Sumber Risk All Assessment Terhubung
                </div>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  {selectedEntry.sources.map((src) => (
                    <div
                      key={src.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-sky-50/60"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">
                          {src.ownerPrimary}{' '}
                          <span className="font-mono text-[11px] text-[#00529B]">
                            ({src.riskCodeUnit})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Tahun {src.year} ·{' '}
                          {getRiskOriginSemester(src) === 'S2'
                            ? 'New Risk - Semester 2'
                            : getRiskActiveSemesters(src) === 'S1_ONLY'
                            ? 'Hanya Semester 1'
                            : 'Semester 1 & 2'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEntry(null);
                          onViewSourceRisk(src);
                        }}
                        className="shrink-0 rounded-lg border border-[#00529B]/30 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#00529B] hover:bg-[#00529B] hover:text-white transition-colors"
                      >
                        Buka Detail
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-xl bg-white border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conflict Validation Modal */}
      {conflictModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-amber-300 overflow-hidden">
            <div className="bg-amber-600 px-5 py-4 text-white flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Validasi Konflik Kode Risiko ({conflicts.length})</span>
                </h2>
                <p className="text-[11px] text-white/90">
                  Kode MHG sama dengan deskripsi atau kategori berbeda tidak digabung otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConflictModalOpen(false)}
                className="rounded-lg p-1 text-white/90 hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {conflicts.map((group) => (
                <div
                  key={group.riskCodeMhg}
                  className="rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden"
                >
                  <div className="px-3.5 py-2 bg-amber-100/80 font-mono font-bold text-amber-950 flex items-center justify-between">
                    <span>{group.riskCodeMhg}</span>
                    <span className="font-sans text-[11px] font-semibold">
                      {group.variants.length} versi berbeda
                    </span>
                  </div>
                  <div className="divide-y divide-amber-200/70">
                    {group.variants.map((v) => (
                      <div key={v.key} className="p-3 bg-white flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="text-slate-900 font-medium">
                            {stripFormattingForSearch(v.description)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Kategori: <strong>{v.category}</strong> · Unit:{' '}
                            <strong>{v.units.join(', ')}</strong> · Tahun:{' '}
                            <strong>{v.years.join(', ')}</strong>
                          </div>
                        </div>
                        {v.sources[0] && (
                          <button
                            type="button"
                            onClick={() => {
                              setConflictModalOpen(false);
                              onViewSourceRisk(v.sources[0]);
                            }}
                            className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#00529B] hover:bg-sky-50"
                          >
                            Periksa
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-200">
                <Info className="h-4 w-4 text-[#00529B] shrink-0 mt-0.5" />
                <span>
                  Untuk menyelaraskan konflik, buka salah satu risiko sumber melalui menu{' '}
                  <strong>Risk Assessment All</strong> lalu perbaiki deskripsi atau kategorinya.
                  Kamus Register Risiko akan langsung memperbarui tampilan otomatis.
                </span>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setConflictModalOpen(false)}
                className="rounded-xl bg-white border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
