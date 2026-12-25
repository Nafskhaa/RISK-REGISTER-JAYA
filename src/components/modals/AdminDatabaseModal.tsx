import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ShieldCheck,
  FileSpreadsheet,
  Code2,
  FileCode2,
  Copy,
  Check,
  Upload,
  Bell,
  Save,
  Loader2,
  AlertCircle,
  CheckCircle2,
  LogOut,
  FileCheck2,
  Database,
} from 'lucide-react';
import {
  AuthUser,
  DatabaseSyncConfig,
  HospitalUnit,
  NavigationPage,
  RiskAuditLogRecord,
  RiskItem,
  UserAccountRecord,
  isEvaluated,
  resolveEffectiveRiskGrading,
} from '../../types/risk';
import {
  copyTextReliable,
  downloadTextFile,
  generateGasCodeGs,
  generateGasIndexHtml,
} from '../../utils/gasTemplates';
import {
  ImportedRiskDraft,
  exportMasterRiskWorkbook,
  parseImportedRisksFile,
} from '../../utils/exportExcel';
import { createRiskAtomic, saveSyncConfig } from '../../services/firestoreService';
import { formatFriendlyError } from '../../utils/firestoreErrors';

interface AdminDatabaseModalProps {
  open: boolean;
  user: AuthUser;
  risks: RiskItem[];
  units: HospitalUnit[];
  accounts: UserAccountRecord[];
  auditLogs?: RiskAuditLogRecord[];
  syncConfig: DatabaseSyncConfig;
  onClose: () => void;
  onNavigate: (page: NavigationPage) => void;
  onToast: (msg: string) => void;
}

export const AdminDatabaseModal: React.FC<AdminDatabaseModalProps> = ({
  open,
  user,
  risks,
  units,
  accounts,
  auditLogs = [],
  syncConfig,
  onClose,
  onNavigate,
  onToast,
}) => {
  const [warningDays, setWarningDays] = useState<number>(syncConfig.dueWarningDays || 90);
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'gs' | 'html' | null>(null);

  // Import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportedRiskDraft[] | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    setWarningDays(syncConfig.dueWarningDays || 90);
  }, [syncConfig.dueWarningDays, open]);

  const dataStats = useMemo(() => {
    let evaluatedS1 = 0;
    let unevaluatedS1 = 0;
    let highCount = 0;
    let missingDueDate = 0;

    for (const r of risks) {
      if (isEvaluated(r.semester1)) evaluatedS1++;
      else unevaluatedS1++;
      const eff = resolveEffectiveRiskGrading(r, 'ALL');
      if (!eff.isNa && eff.grading === 'HIGH') highCount++;
      if (!r.dueDate) missingDueDate++;
    }

    return { evaluatedS1, unevaluatedS1, highCount, missingDueDate };
  }, [risks]);

  if (!open) return null;

  const codeGsText = generateGasCodeGs(syncConfig);
  const indexHtmlText = generateGasIndexHtml();

  const handleDownloadMasterExcel = () => {
    try {
      exportMasterRiskWorkbook(risks, units, accounts, auditLogs);
      onToast(
        `Excel Master (.xlsx) berhasil diunduh (${risks.length} risiko, ${units.length} unit, 10 sheet terstruktur siap Google Sheets).`
      );
    } catch (err) {
      onToast(formatFriendlyError(err));
    }
  };

  const handleDownloadCodeGs = () => {
    downloadTextFile('Code.gs', codeGsText, 'application/javascript;charset=utf-8');
    onToast('File Code.gs berhasil diunduh.');
  };

  const handleDownloadHtml = () => {
    downloadTextFile('Index.html', indexHtmlText, 'text/html;charset=utf-8');
    onToast('File Index.html berhasil diunduh.');
  };

  const handleCopy = async (kind: 'gs' | 'html') => {
    const ok = await copyTextReliable(kind === 'gs' ? codeGsText : indexHtmlText);
    if (ok) {
      setCopiedKey(kind);
      onToast(
        kind === 'gs'
          ? 'Seluruh kode Code.gs berhasil disalin ke clipboard.'
          : 'Seluruh kode Index.html berhasil disalin ke clipboard.'
      );
      window.setTimeout(() => setCopiedKey(null), 2200);
    } else {
      onToast('Gagal menyalin otomatis. Gunakan tombol Unduh atau salin dari tab Kode.');
    }
  };

  const handleSaveWarningDays = async () => {
    setSavingSettings(true);
    try {
      const clamped = Math.min(365, Math.max(1, Math.round(Number(warningDays) || 90)));
      await saveSyncConfig(user.uid, {
        ...syncConfig,
        dueWarningDays: clamped,
      });
      setWarningDays(clamped);
      onToast(`Ambang notifikasi H-${clamped} hari berhasil disimpan ke Firestore.`);
    } catch (err) {
      onToast(formatFriendlyError(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    setImportPreview(null);
    setImportFileName(file.name);

    try {
      const parsed = await parseImportedRisksFile(file, units);
      if (parsed.length === 0) {
        setImportError(
          'Tidak ditemukan baris risiko yang valid. Pastikan kolom "Risk Description" tersedia.'
        );
        return;
      }
      setImportPreview(parsed);
    } catch (err) {
      setImportError(formatFriendlyError(err, 'Gagal membaca berkas spreadsheet.'));
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.length === 0) return;
    setImporting(true);
    setImportError(null);

    let successCount = 0;
    try {
      for (const draft of importPreview) {
        await createRiskAtomic(user, draft, units);
        successCount++;
      }
      onToast(`${successCount} data risiko dari "${importFileName}" berhasil diimpor ke Firestore.`);
      setImportPreview(null);
      setImportFileName('');
    } catch (err) {
      setImportError(
        `Berhasil mengimpor ${successCount} risiko sebelum terjadi kendala: ${formatFriendlyError(err)}`
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-db-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col">
        {/* Top Green Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#00529B] via-[#008C6E] to-[#009E3D]" />

        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#009E3D] shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-db-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                Pengaturan Admin &amp; Database Google Sheets
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Mode Edit Aktif · Admin QR Terverifikasi ({user.name})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Tutup panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/50">
          {/* Section 1: Download Excel Master & Paket Connect Spreadsheet */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#009E3D]" />
                <span>1. Download Excel Master &amp; Paket Connect Spreadsheet</span>
              </h3>
              <span className="text-xs font-semibold text-[#009E3D]">
                Siap Unggah ke Google Sheets
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Unduh <strong>Excel Master (.xlsx)</strong> berisi 10 sheet terstruktur (Master MHG,
              Per Unit, Priority, Consolidated Kategori &amp; Unit, Evaluasi Semester 1 &amp; 2,
              Riwayat Audit, <strong>{units.length} Unit MHKN</strong>, Daftar Akun &amp; Panduan)
              untuk <strong>{risks.length} risiko aktif</strong>, lalu unggah ke Google Drive →{' '}
              <strong>Buka dengan Google Sheets</strong> dan masukkan <strong>Code.gs</strong> &amp;{' '}
              <strong>Index.html</strong> agar data langsung sinkron ke 6 folder arsip Drive.
            </p>

            {/* Primary Green Master Download CTA */}
            <button
              type="button"
              onClick={handleDownloadMasterExcel}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00A859] hover:bg-[#00914C] px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Download Excel Master (.xlsx) — Siap Connect Sheets</span>
            </button>

            {/* 4 Quick Code & HTML Action Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadCodeGs}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B] transition-colors"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Unduh Code.gs</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B] transition-colors"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>Unduh File HTML</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopy('gs')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#009E3D] hover:text-[#009E3D] transition-colors"
              >
                {copiedKey === 'gs' ? (
                  <Check className="h-3.5 w-3.5 text-[#009E3D]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === 'gs' ? 'Tersalin!' : 'Salin Code.gs'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopy('html')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#009E3D] hover:text-[#009E3D] transition-colors"
              >
                {copiedKey === 'html' ? (
                  <Check className="h-3.5 w-3.5 text-[#009E3D]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === 'html' ? 'Tersalin!' : 'Salin Index.html'}</span>
              </button>
            </div>

            {/* Active Data Info + Real Impor Spreadsheet (.xlsx / .csv) */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Data aktif di web:{' '}
                <strong className="text-[#00529B]">{units.length} Unit MHKN</strong> · Total{' '}
                <strong className="text-slate-900">{risks.length} risiko</strong> ·{' '}
                <strong className="text-slate-900">{accounts.length} akun</strong>
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => void handleSelectImportFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs font-semibold text-[#00529B] hover:bg-sky-100/80 transition-colors"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Impor Spreadsheet (.xlsx / .csv)</span>
                </button>
              </div>
            </div>

            {importError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{importError}</span>
              </div>
            )}

            {importPreview && (
              <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      Siap mengimpor {importPreview.length} risiko dari {importFileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => setImportPreview(null)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => void handleConfirmImport()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#00529B] px-3 py-1 text-xs font-semibold text-white hover:bg-[#003F7A] disabled:opacity-60"
                    >
                      {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{importing ? 'Mengimpor...' : 'Konfirmasi Impor'}</span>
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-emerald-800">
                  Setiap baris akan dibuatkan nomor otomatis Risk Code MHG &amp; Unit secara atomik di Firestore.
                </p>
              </div>
            )}
          </section>

          {/* Section 2: Pengaturan Ambang Notifikasi Target Evaluasi */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#00529B]" />
                <span>2. Pengaturan Ambang Notifikasi Target Mitigasi (Due Date)</span>
              </h3>
              <span className="text-xs font-semibold text-[#00529B]">
                Aktif: H-{syncConfig.dueWarningDays} hari
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="due-warning-days" className="text-xs text-slate-600">
                Tampilkan peringatan <strong>MENDEKATI DUE DATE</strong> mulai:
              </label>
              <input
                id="due-warning-days"
                type="number"
                min={1}
                max={365}
                value={warningDays}
                onChange={(e) => setWarningDays(Number(e.target.value))}
                className="w-20 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-900 text-center focus:border-[#00529B] focus:outline-none"
              />
              <span className="text-xs text-slate-600">hari sebelum target mitigasi</span>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveWarningDays()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0066B2] hover:bg-[#00529B] px-3.5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60"
              >
                {savingSettings ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>Simpan Pengaturan</span>
              </button>
            </div>
          </section>

          {/* Section 3: Kelengkapan Data & Pintasan Halaman Sinkronisasi */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-[#009E3D]" />
                <span>3. Master Data Risk Register — Kelengkapan &amp; Evaluasi</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('database-sync');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00529B] hover:underline"
              >
                <Database className="h-3.5 w-3.5" />
                <span>Buka Halaman Sinkronisasi Penuh →</span>
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Pantau status kelengkapan evaluasi Semester 1, risiko tingkat High, serta target tanggal mitigasi seluruh unit MHKN.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="inline-flex items-center rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 tabular-nums">
                Evaluasi S1 Selesai: {dataStats.evaluatedS1}
              </span>
              <span className="inline-flex items-center rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-800 tabular-nums">
                Belum Dievaluasi S1: {dataStats.unevaluatedS1}
              </span>
              <span className="inline-flex items-center rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 tabular-nums">
                Risiko High (12–25): {dataStats.highCount}
              </span>
              <span className="inline-flex items-center rounded-lg bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 tabular-nums">
                Belum Ada Tanggal Target: {dataStats.missingDueDate}
              </span>
            </div>
          </section>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            Tutup panel untuk kembali ke tampilan Risk Register MHKN.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Tutup Panel</span>
          </button>
        </div>
      </div>
    </div>
  );
};
