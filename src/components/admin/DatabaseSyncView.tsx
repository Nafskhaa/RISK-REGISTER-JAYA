import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  Settings,
  Copy,
  Check,
  FileJson,
  RefreshCw,
  Table2,
  Code2,
  FileCode2,
  Link2,
  Wifi,
  Activity,
  AlertCircle,
  RotateCcw,
  CloudDownload,
  Save,
  Download,
  Loader2,
  CheckCircle2,
  ExternalLink,
  FolderArchive,
  ShieldCheck,
} from 'lucide-react';
import {
  AuthUser,
  DatabaseSyncConfig,
  HospitalUnit,
  RiskAuditLogRecord,
  RiskItem,
  UserAccountRecord,
  isNewSemester2Risk,
} from '../../types/risk';
import {
  DATABASE_SHEETS_SCHEMA,
  DRIVE_ARCHIVE_SUBFOLDERS,
  buildSyncPayload,
  copyTextReliable,
  downloadTextFile,
  generateGasCodeGs,
  generateGasIndexHtml,
} from '../../utils/gasTemplates';
import {
  fetchRiskTombstones,
  isValidGasWebAppUrl,
  saveSyncConfig,
} from '../../services/firestoreService';
import {
  GasSyncLogEntry,
  QueuedGasSyncTransaction,
  appendGasSyncLog,
  createSyncTxId,
  flushSyncRetryQueue,
  getLocalTombstoneIds,
  getSyncLogs,
  getSyncRetryQueue,
  nowWibString,
  pullAndReconcileFromGoogleSheets,
  pushTransactionToGas,
  subscribeGasSyncStore,
} from '../../services/googleSheetsSyncService';
import { formatFriendlyError } from '../../utils/firestoreErrors';

interface DatabaseSyncViewProps {
  user: AuthUser;
  risks: RiskItem[];
  units: HospitalUnit[];
  accounts: UserAccountRecord[];
  auditLogs?: RiskAuditLogRecord[];
  syncConfig: DatabaseSyncConfig;
  onSelectYear?: (year: number) => void;
  onOpenAdminModal: () => void;
  onToast: (msg: string) => void;
}

type SyncTab = 'status' | 'schema' | 'code_gs' | 'html_guide';

export const DatabaseSyncView: React.FC<DatabaseSyncViewProps> = ({
  user,
  risks,
  units,
  accounts,
  auditLogs = [],
  syncConfig,
  onSelectYear,
  onOpenAdminModal,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<SyncTab>('status');

  // Form inputs bound to Firestore syncConfig
  const [gasUrl, setGasUrl] = useState(syncConfig.gasWebAppUrl);
  const [syncSecret, setSyncSecret] = useState(syncConfig.syncSecret);
  const [driveFolderId, setDriveFolderId] = useState(syncConfig.driveFolderId);
  const [spreadsheetId, setSpreadsheetId] = useState(syncConfig.spreadsheetId);
  const [syncReady, setSyncReady] = useState(syncConfig.syncEnabled);

  // Action states
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [retryingQueue, setRetryingQueue] = useState(false);
  const [pullingNow, setPullingNow] = useState(false);
  const [showErrorPanel, setShowErrorPanel] = useState(false);

  // Copy states
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedGs, setCopiedGs] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);

  // Shared reactive logs, retry queue & pulled reconciliation summary
  const [logs, setLogs] = useState<GasSyncLogEntry[]>(() => getSyncLogs());
  const [retryQueue, setRetryQueue] = useState<QueuedGasSyncTransaction[]>(() => getSyncRetryQueue());
  const [lastPulledSummary, setLastPulledSummary] = useState<{
    total: number;
    createdCount: number;
    updatedCount: number;
    skippedTombstonedCount: number;
    purgedFromSheetsCount: number;
    importedYears: number[];
    spreadsheetUrl?: string;
    timeWib: string;
  } | null>(null);

  useEffect(() => {
    return subscribeGasSyncStore(() => {
      setLogs(getSyncLogs());
      setRetryQueue(getSyncRetryQueue());
    });
  }, []);

  useEffect(() => {
    setGasUrl(syncConfig.gasWebAppUrl);
    setSyncSecret(syncConfig.syncSecret);
    setDriveFolderId(syncConfig.driveFolderId);
    setSpreadsheetId(syncConfig.spreadsheetId);
    setSyncReady(syncConfig.syncEnabled);
  }, [syncConfig]);

  const errorLogs = useMemo(() => logs.filter((l) => !l.ok), [logs]);
  const pendingRetryCount = retryQueue.length;

  const draftConfig: DatabaseSyncConfig = useMemo(
    () => ({
      ...syncConfig,
      gasWebAppUrl: gasUrl.trim(),
      syncSecret: syncSecret.trim(),
      driveFolderId: driveFolderId.trim(),
      spreadsheetId: spreadsheetId.trim(),
      syncEnabled: syncReady,
    }),
    [syncConfig, gasUrl, syncSecret, driveFolderId, spreadsheetId, syncReady]
  );

  const codeGsContent = useMemo(() => generateGasCodeGs(draftConfig), [draftConfig]);
  const indexHtmlContent = useMemo(() => generateGasIndexHtml(), []);

  const pushLog = (action: string, ok: boolean, message: string) => {
    appendGasSyncLog(action, ok, message);
  };

  const handleSaveEndpoint = async () => {
    const trimmedUrl = gasUrl.trim();
    if (!isValidGasWebAppUrl(trimmedUrl)) {
      onToast(
        'URL Web App harus diawali https://script.google.com/macros/s/ dari deployment resmi Google Apps Script.'
      );
      return;
    }

    setSavingConfig(true);
    try {
      await saveSyncConfig(user.uid, {
        ...draftConfig,
        gasWebAppUrl: trimmedUrl,
      });
      pushLog('SIMPAN_KONFIG', true, 'Konfigurasi endpoint GAS tersimpan permanen di Firestore.');
      onToast('Pengaturan endpoint Google Apps Script berhasil disimpan ke Firestore.');
    } catch (err) {
      const msg = formatFriendlyError(err);
      pushLog('SIMPAN_KONFIG', false, msg);
      onToast(msg);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestConnection = async () => {
    const trimmedUrl = gasUrl.trim();
    if (!trimmedUrl) {
      onToast('Masukkan URL Web App Deployment Google Apps Script terlebih dahulu.');
      return;
    }
    if (!isValidGasWebAppUrl(trimmedUrl)) {
      onToast('URL tidak valid. Harus dimulai dengan https://script.google.com/macros/s/');
      return;
    }

    setTestingConn(true);
    const start = performance.now();
    try {
      const sep = trimmedUrl.includes('?') ? '&' : '?';
      const secretParam = syncSecret.trim()
        ? `&syncSecret=${encodeURIComponent(syncSecret.trim())}`
        : '';
      const resp = await fetch(`${trimmedUrl}${sep}action=ping${secretParam}`, {
        method: 'GET',
        redirect: 'follow',
      });
      const elapsed = Math.round(performance.now() - start);
      if (!resp.ok) {
        throw new Error(`Endpoint merespons HTTP ${resp.status}. Pastikan akses Web App diatur ke "Anyone".`);
      }
      const data = (await resp.json()) as {
        ok?: boolean;
        spreadsheetId?: string;
        riskCount?: number;
        error?: string;
      };
      if (data.ok === false) {
        throw new Error(data.error || 'Tes koneksi ditolak oleh Google Apps Script.');
      }
      pushLog(
        'TES_KONEKSI',
        true,
        `Koneksi berhasil (${elapsed} ms). Spreadsheet ID: ${data.spreadsheetId || 'Aktif'} (${data.riskCount ?? 0} risiko).`
      );
      onToast(`Koneksi Google Apps Script berhasil (${elapsed} ms)!`);
    } catch (err) {
      const msg =
        err instanceof TypeError
          ? 'Tidak dapat menjangkau endpoint GAS (pastikan Web App sudah di-Deploy dengan "Who has access: Anyone").'
          : formatFriendlyError(err);
      pushLog('TES_KONEKSI', false, msg);
      onToast(msg);
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncData = async () => {
    const trimmedUrl = gasUrl.trim();
    if (!trimmedUrl) {
      onToast('Masukkan dan simpan URL Web App Google Apps Script terlebih dahulu.');
      return;
    }
    if (!isValidGasWebAppUrl(trimmedUrl)) {
      onToast('URL Web App harus menggunakan domain resmi https://script.google.com/macros/s/');
      return;
    }

    setSyncingNow(true);
    try {
      const firestoreTombstones = await fetchRiskTombstones(user);
      const deletedRiskIds = Array.from(
        new Set([...getLocalTombstoneIds(), ...firestoreTombstones.map((t) => t.riskId)])
      );
      const txId = createSyncTxId('sync');
      const payload = buildSyncPayload(risks, units, accounts, draftConfig, user.name, auditLogs, {
        action: 'sync',
        txId,
        actorScope: 'admin_qr',
        deletedRiskIds,
      });

      const result = await pushTransactionToGas(draftConfig, payload, {
        txId,
        action: 'sync',
        actorScope: 'admin_qr',
        label: 'SYNC_PUSH_PENUH',
        enqueueOnFailure: true,
      });

      if (!result.ok) {
        await saveSyncConfig(user.uid, {
          ...draftConfig,
          lastSyncStatus: 'Gagal Sinkron',
        }).catch(() => {});
        setShowErrorPanel(true);
        onToast(result.error || 'Sinkronisasi gagal dan masuk antrean retry.');
        return;
      }

      // Also flush any earlier queued mutations now that endpoint is reachable
      await flushSyncRetryQueue(draftConfig);

      const syncedTime = nowWibString();
      await saveSyncConfig(user.uid, {
        ...draftConfig,
        spreadsheetId: result.spreadsheetId || draftConfig.spreadsheetId,
        driveFolderId: result.driveFolderId || draftConfig.driveFolderId,
        lastSyncedAt: syncedTime,
        lastSyncStatus: 'Tersinkron',
        syncHistoryCount: (syncConfig.syncHistoryCount || 0) + 1,
      });

      onToast(
        `Sinkronisasi ke Google Sheets & Drive berhasil (${result.syncedRisks ?? risks.length} risiko, 10 sheet)!`
      );
    } catch (err) {
      const msg = formatFriendlyError(err);
      pushLog('SYNC_PUSH_PENUH', false, msg);
      setShowErrorPanel(true);
      onToast(msg);
    } finally {
      setSyncingNow(false);
    }
  };

  const handleRetryFailed = async () => {
    const trimmedUrl = gasUrl.trim();
    if (!trimmedUrl || !isValidGasWebAppUrl(trimmedUrl)) {
      onToast('Isi URL Web App Google Apps Script yang valid terlebih dahulu.');
      return;
    }

    setRetryingQueue(true);
    try {
      const queueRes = await flushSyncRetryQueue(draftConfig);
      if (queueRes.processed > 0 && queueRes.remaining === 0) {
        await saveSyncConfig(user.uid, {
          ...draftConfig,
          lastSyncedAt: nowWibString(),
          lastSyncStatus: 'Tersinkron',
          syncHistoryCount: (syncConfig.syncHistoryCount || 0) + 1,
        }).catch(() => {});
        onToast(`Berhasil mengirim ulang ${queueRes.succeeded} transaksi gagal ke Google Sheets.`);
      } else if (queueRes.processed === 0) {
        // Fallback to full reconciliation push if only historical error logs remain
        await handleSyncData();
      } else {
        setShowErrorPanel(true);
        onToast(
          `Retry parsial: ${queueRes.succeeded}/${queueRes.processed} berhasil, ${queueRes.remaining} masih dalam antrean.`
        );
      }
    } finally {
      setRetryingQueue(false);
    }
  };

  const handlePullData = async () => {
    const trimmedUrl = gasUrl.trim();
    if (!trimmedUrl || !isValidGasWebAppUrl(trimmedUrl)) {
      onToast('Isi URL Web App Google Apps Script yang valid terlebih dahulu.');
      return;
    }

    setPullingNow(true);
    try {
      const result = await pullAndReconcileFromGoogleSheets({
        user,
        config: draftConfig,
        localRisks: risks,
        units,
        accounts,
        auditLogs,
      });

      if (!result.ok) {
        setShowErrorPanel(true);
        onToast(result.error || 'Gagal menarik & menyinkronkan data dari Google Sheets.');
        return;
      }

      setLastPulledSummary({
        total: result.totalInSheets,
        createdCount: result.createdCount,
        updatedCount: result.updatedCount,
        skippedTombstonedCount: result.skippedTombstonedCount,
        purgedFromSheetsCount: result.purgedFromSheetsCount,
        importedYears: result.importedYears,
        spreadsheetUrl: result.spreadsheetUrl,
        timeWib: result.timeWib,
      });

      onToast(
        `Pull & rekonsiliasi selesai: ${result.createdCount} risiko dimuat, ${result.updatedCount} diperbarui` +
          (result.skippedTombstonedCount > 0
            ? `, ${result.skippedTombstonedCount} data terhapus dijaga tidak muncul kembali.`
            : '.')
      );
    } finally {
      setPullingNow(false);
    }
  };

  const handleCopyAllCode = async () => {
    const combined = `// ======================== FILE 1: Code.gs ========================\n\n${codeGsContent}\n\n\n<!-- ======================== FILE 2: Index.html ======================== -->\n\n${indexHtmlContent}`;
    const ok = await copyTextReliable(combined);
    if (ok) {
      setCopiedAll(true);
      onToast('Seluruh kode Code.gs + Index.html berhasil disalin ke clipboard.');
      window.setTimeout(() => setCopiedAll(false), 2400);
    } else {
      onToast('Gagal menyalin otomatis. Buka tab Kode Backend / Index.html untuk menyalin manual.');
    }
  };

  const handleCopyCodeGs = async () => {
    const ok = await copyTextReliable(codeGsContent);
    if (ok) {
      setCopiedGs(true);
      onToast('Kode backend Code.gs berhasil disalin!');
      window.setTimeout(() => setCopiedGs(false), 2200);
    } else {
      onToast('Gagal menyalin otomatis. Silakan blok teks kode lalu tekan Ctrl+C.');
    }
  };

  const handleCopyIndexHtml = async () => {
    const ok = await copyTextReliable(indexHtmlContent);
    if (ok) {
      setCopiedHtml(true);
      onToast('Kode Index.html berhasil disalin!');
      window.setTimeout(() => setCopiedHtml(false), 2200);
    } else {
      onToast('Gagal menyalin otomatis. Silakan blok teks HTML lalu tekan Ctrl+C.');
    }
  };

  const handleExportSnapshotJson = () => {
    const snapshot = buildSyncPayload(risks, units, accounts, draftConfig, user.name, auditLogs);
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `Snapshot_Risk_Register_MHKN_${dateStamp}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json;charset=utf-8'
    );
    onToast(
      `Snapshot JSON berhasil diunduh (${risks.length} risiko, ${units.length} unit, ${auditLogs.length} audit log).`
    );
  };

  const uniqueRiskCount = useMemo(() => new Set(risks.map((r) => r.id)).size, [risks]);
  const priorityRiskCount = useMemo(() => risks.filter((r) => r.isPriority).length, [risks]);
  const evaluationRowCount = useMemo(
    () => risks.reduce((sum, r) => sum + (isNewSemester2Risk(r) ? 1 : 2), 0),
    [risks]
  );

  const schemaRowCounts: Record<string, number> = {
    Risks_Master: uniqueRiskCount,
    Risk_Per_Unit: uniqueRiskCount,
    Risk_Priority: priorityRiskCount,
    Rekap_Kategori: 8,
    Consolidated_Unit: units.length,
    Evaluasi_Semester: evaluationRowCount,
    Laporan_Riwayat_Audit: auditLogs.length,
    Master_Unit_MHKN: units.length,
    Daftar_Akun: accounts.length,
    Sync_Log: syncConfig.syncHistoryCount + logs.length,
  };

  return (
    <div className="space-y-6">
      {/* Top Mayapada Gradient Hero Card (Matching Screenshot 2) */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#003366] via-[#005B9A] to-[#009688] p-6 sm:p-7 text-white shadow-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/10 blur-2xl"
        />

        <div className="relative flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-[11px] font-semibold text-white/95">
              <Database className="h-3.5 w-3.5" />
              <span>RISK REGISTER MHKN · Integrasi Google Sheets &amp; Drive</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
              Sinkronisasi Database — Risk Register MHKN
            </h1>

            <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
              Sinkronkan 10 sheet terstruktur (Master MHG, Risk Per Unit, Priority, Consolidated
              Kategori &amp; Unit, Evaluasi Semester 1 &amp; 2, Riwayat Audit, Master Unit, Daftar
              Akun tanpa sandi, serta Log Sinkronisasi) ke Google Sheets dan 6 folder arsip Google
              Drive tanpa duplikasi data.
            </p>
          </div>

          {/* Right Side Status Chips + Action Buttons */}
          <div className="flex flex-col items-start xl:items-end gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-white/15 border border-white/25 px-3 py-1 font-medium">
                Struktur Sinkron <strong className="font-bold">10 Sheet · 6 Folder Drive</strong>
              </span>
              <span className="rounded-full bg-white/15 border border-white/25 px-3 py-1 font-medium">
                Status Terakhir{' '}
                <strong className="font-bold">{syncConfig.lastSyncStatus || 'Belum Sinkron'}</strong>
              </span>
              <span className="rounded-full bg-white/15 border border-white/25 px-3 py-1 font-medium tabular-nums">
                Log Sinkronisasi{' '}
                <strong className="font-bold">{syncConfig.syncHistoryCount} riwayat</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAdminModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00A859] hover:bg-[#00914C] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Pengaturan Admin &amp; Excel Master</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyAllCode()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors"
              >
                {copiedAll ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedAll ? 'Semua Kode Tersalin!' : 'Salin Semua Kode'}</span>
              </button>

              <button
                type="button"
                onClick={handleExportSnapshotJson}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-[#00529B] shadow-xs transition-colors"
              >
                <FileJson className="h-3.5 w-3.5" />
                <span>Ekspor Snapshot JSON</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Pill Sub-Navigation Tabs (Matching Screenshot 2 & 4) */}
      <div className="rounded-2xl bg-white p-2 shadow-sm border border-slate-200/80 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'status', label: 'Status & Sinkronisasi Langsung', icon: RefreshCw },
            { id: 'schema', label: 'Skema Database (10 Sheet)', icon: Table2 },
            { id: 'code_gs', label: 'Kode Backend (Code.gs)', icon: Code2 },
            { id: 'html_guide', label: 'Panduan Deploy & Index.html', icon: FileCode2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all ${
                active
                  ? 'bg-sky-50 text-[#00529B] shadow-2xs ring-1 ring-[#00529B]/20'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Status & Sinkronisasi Langsung */}
      {activeTab === 'status' && (
        <div className="space-y-5">
          {/* Endpoint Connection Card */}
          <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-mayapada-gradient flex items-center justify-center text-white shrink-0">
                  <Link2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Koneksi Endpoint Google Apps Script (Web App)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Endpoint divalidasi ketat khusus domain resmi{' '}
                    <code className="font-mono text-[#00529B]">script.google.com/macros/s/</code>{' '}
                    dan tersimpan permanen di Firestore.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border ${
                  syncConfig.gasWebAppUrl
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  {syncConfig.gasWebAppUrl
                    ? 'URL Aktif Tersimpan Permanen di Server'
                    : 'Belum Dikonfigurasi'}
                </span>
              </span>
            </div>

            {/* URL Web App Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="gas-webapp-url"
                className="block text-xs font-semibold text-slate-700"
              >
                URL Web App Deployment Google Apps Script
              </label>
              <input
                id="gas-webapp-url"
                type="url"
                value={gasUrl}
                onChange={(e) => setGasUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 font-mono text-xs text-slate-800 focus:bg-white focus:border-[#00529B] focus:outline-none"
              />
            </div>

            {/* Sync Secret Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="gas-sync-secret"
                className="block text-xs font-semibold text-slate-700"
              >
                Sync Secret{' '}
                <span className="font-normal text-slate-400">
                  (harus sama dengan Script Property SYNC_SECRET di Apps Script)
                </span>
              </label>
              <input
                id="gas-sync-secret"
                type="password"
                autoComplete="off"
                value={syncSecret}
                onChange={(e) => setSyncSecret(e.target.value)}
                placeholder="Nilai acak panjang, minimal 32 karakter"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 font-mono text-xs text-slate-800 focus:bg-white focus:border-[#00529B] focus:outline-none"
              />
              <p className="text-[11px] text-amber-700">
                Tanpa secret ini, siapa pun yang tahu URL Web App dapat membaca dan
                mengubah data Google Sheets. Isi secret yang sama di Apps Script
                (Project Settings → Script Properties → SYNC_SECRET), lalu deploy
                ulang Code.gs versi terbaru.
              </p>
            </div>

            {/* Optional Folder ID + Spreadsheet ID + Save */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-5 space-y-1.5">
                <label
                  htmlFor="drive-folder-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Google Drive Folder ID Arsip Berkas{' '}
                  <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <input
                  id="drive-folder-id"
                  type="text"
                  value={driveFolderId}
                  onChange={(e) => setDriveFolderId(e.target.value)}
                  placeholder="Kosongkan agar folder Arsip_Risk_Register_MHKN dibuat otomatis"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs text-slate-800 focus:bg-white focus:border-[#00529B] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-4 space-y-1.5">
                <label
                  htmlFor="spreadsheet-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Google Spreadsheet ID{' '}
                  <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <input
                  id="spreadsheet-id"
                  type="text"
                  value={spreadsheetId}
                  onChange={(e) => setSpreadsheetId(e.target.value)}
                  placeholder="Kosongkan agar DB_RISK_REGISTER_MHKN dibuat otomatis"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs text-slate-800 focus:bg-white focus:border-[#00529B] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3 flex items-center gap-3">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveEndpoint()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#00529B] hover:bg-[#003F7A] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-60"
                >
                  {savingConfig ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Simpan</span>
                </button>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncReady}
                    onChange={(e) => setSyncReady(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#00529B]"
                  />
                  <span>Siap sinkron</span>
                </label>
              </div>
            </div>

            {/* Action Pills Row (Matching Screenshot 4) */}
            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={testingConn}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white hover:border-[#00529B] hover:text-[#00529B] px-4 py-2 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-60"
              >
                {testingConn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wifi className="h-3.5 w-3.5" />
                )}
                <span>Tes Koneksi</span>
              </button>

              <button
                type="button"
                disabled={syncingNow}
                onClick={() => void handleSyncData()}
                className="inline-flex items-center gap-1.5 rounded-full bg-mayapada-btn px-5 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-60"
              >
                {syncingNow ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>{syncingNow ? 'Menyinkronkan...' : 'Sinkronkan Data'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('schema')}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50/70 hover:bg-sky-100 px-4 py-2 text-xs font-semibold text-[#00529B] transition-colors"
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Lihat Status Sinkronisasi</span>
              </button>

              <button
                type="button"
                onClick={() => setShowErrorPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50/60 hover:bg-red-100/70 px-4 py-2 text-xs font-semibold text-red-700 transition-colors"
              >
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Lihat Log Error ({errorLogs.length})</span>
              </button>

              <button
                type="button"
                disabled={(pendingRetryCount === 0 && errorLogs.length === 0) || syncingNow || retryingQueue}
                onClick={() => void handleRetryFailed()}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/70 px-4 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50"
              >
                {retryingQueue ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span>
                  Sinkron Ulang Data Gagal ({pendingRetryCount > 0 ? pendingRetryCount : errorLogs.length})
                </span>
              </button>

              <button
                type="button"
                disabled={pullingNow}
                onClick={() => void handlePullData()}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 px-4 py-2 text-xs font-semibold text-emerald-700 transition-colors disabled:opacity-60"
              >
                {pullingNow ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="h-3.5 w-3.5" />
                )}
                <span>{pullingNow ? 'Menarik & Rekonsiliasi...' : 'Pull Data Sheets'}</span>
              </button>
            </div>

            {lastPulledSummary && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                <div className="space-y-1">
                  <div>
                    Terakhir ditarik ({lastPulledSummary.timeWib}):{' '}
                    <strong>{lastPulledSummary.total} baris risiko</strong> di Google Sheets ·{' '}
                    <strong>{lastPulledSummary.createdCount} baru dimuat ke website</strong> ·{' '}
                    <strong>{lastPulledSummary.updatedCount} diperbarui</strong>
                    {lastPulledSummary.skippedTombstonedCount > 0 && (
                      <>
                        {' '}· <strong>{lastPulledSummary.skippedTombstonedCount} terhapus dicegah muncul kembali</strong>
                      </>
                    )}
                    .
                  </div>
                  {lastPulledSummary.importedYears.length > 0 && onSelectYear && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] text-emerald-800">Buka periode tahun yang dimuat:</span>
                      {lastPulledSummary.importedYears.map((yr) => (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => {
                            onSelectYear(yr);
                            onToast(`Periode filter dipindahkan ke Tahun ${yr}.`);
                          }}
                          className="rounded-md bg-white border border-emerald-300 px-2 py-0.5 text-[11px] font-bold text-[#00529B] hover:bg-sky-50"
                        >
                          Tahun {yr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {lastPulledSummary.spreadsheetUrl && (
                  <a
                    href={lastPulledSummary.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#00529B] hover:underline"
                  >
                    <span>Buka Google Sheets</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}

            {showErrorPanel && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Riwayat Aktivitas &amp; Error Sesi Ini ({logs.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowErrorPanel(false)}
                    className="text-xs font-semibold text-[#00529B] hover:underline"
                  >
                    Tutup
                  </button>
                </div>
                {logs.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada log aktivitas pada sesi ini.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-1.5">
                    {logs.map((entry) => (
                      <div
                        key={entry.id}
                        className={`rounded-lg px-3 py-2 text-xs border ${
                          entry.ok
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-red-50/80 border-red-200 text-red-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>{entry.action}</span>
                          <span className="font-mono text-[11px] opacity-80">{entry.timeWib}</span>
                        </div>
                        <p className="mt-0.5 text-[11px]">{entry.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Architecture & Sync Status Cards Grid (Matching Screenshot 4 Bottom) */}
          <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Status Sinkronisasi &amp; Arsitektur Integrasi Database
              </h3>
              <span className="rounded-full bg-sky-50 border border-sky-200 px-3 py-1 text-[11px] font-semibold text-[#00529B]">
                {syncConfig.gasWebAppUrl ? 'Siap Dihubungkan' : 'Menunggu URL GAS'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#00529B]" />
                  <span>Database Utama Real-Time</span>
                </div>
                <div className="text-xs font-bold text-slate-900">Cloud Firestore + Firebase Auth</div>
                <div className="text-[11px] text-slate-500">
                  {risks.length} risiko · {units.length} unit · {accounts.length} akun
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                  <Table2 className="h-3.5 w-3.5 text-[#009E3D]" />
                  <span>Target Spreadsheet Mirror</span>
                </div>
                <div className="text-xs font-bold text-slate-900 truncate">
                  DB_RISK_REGISTER_MHKN
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {syncConfig.spreadsheetId || 'Otomatis saat sinkron pertama'}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                  <FolderArchive className="h-3.5 w-3.5 text-[#00529B]" />
                  <span>Folder Arsip Google Drive</span>
                </div>
                <div className="text-xs font-bold text-slate-900 truncate">
                  Arsip_Risk_Register_MHKN
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {syncConfig.driveFolderId || 'Otomatis dibuat oleh Code.gs'}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 text-[#009E3D]" />
                  <span>Sinkronisasi Terakhir</span>
                </div>
                <div className="text-xs font-bold text-slate-900">
                  {syncConfig.lastSyncedAt || 'Belum pernah sinkron'}
                </div>
                <div className="text-[11px] text-slate-500">
                  Riwayat: {syncConfig.syncHistoryCount} · Error sesi: {errorLogs.length}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Skema Database (10 Sheet + 6 Folder Drive) */}
      {activeTab === 'schema' && (
        <section className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Struktur 10 Sheet Resmi Database &amp; 6 Folder Arsip Google Drive MHKN
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Firestore tetap menjadi database utama real-time. Seluruh 10 sheet dan 6 subfolder
                  Google Drive otomatis dibentuk oleh <code>Code.gs</code> maupun file Excel Master (
                  <code>.xlsx</code>) tanpa duplikasi data.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAdminModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00A859] hover:bg-[#00914C] px-4 py-2 text-xs font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Excel Master (.xlsx)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <FolderArchive className="h-3.5 w-3.5 text-[#00529B]" />
                <span>Subfolder Google Drive:</span>
              </span>
              {DRIVE_ARCHIVE_SUBFOLDERS.map((folder) => (
                <span
                  key={folder}
                  className="rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#00529B]"
                >
                  /{folder}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {DATABASE_SHEETS_SCHEMA.map((sheet, idx) => (
              <div
                key={sheet.sheetName}
                className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#00529B] text-[11px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <h3 className="font-mono text-sm font-bold text-[#00529B]">
                        {sheet.sheetName}
                      </h3>
                      <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                        /{sheet.driveFolder}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5">{sheet.purpose}</p>
                  </div>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 tabular-nums shrink-0">
                    {schemaRowCounts[sheet.sheetName] ?? 0} baris
                  </span>
                </div>

                <div className="text-[11px] text-slate-500">
                  Kunci Utama: <strong className="text-slate-800">{sheet.primaryKey}</strong> ·{' '}
                  {sheet.columns.length} kolom
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {sheet.columns.map((col) => (
                    <span
                      key={col}
                      className="rounded-md bg-slate-50 border border-slate-200 px-2 py-0.5 font-mono text-[10px] text-slate-700"
                    >
                      {col}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 3: Kode Backend (Code.gs) — Guaranteed Copyable + Downloadable */}
      {activeTab === 'code_gs' && (
        <section className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Code2 className="h-4 w-4 text-[#00529B]" />
                <span>Code.gs — Google Apps Script Backend (Risk Register MHKN)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Salin seluruh kode di bawah ini ke editor Apps Script (file <code>Code.gs</code>)
                pada Google Sheets Anda.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyCodeGs()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-bold text-white shadow-xs"
              >
                {copiedGs ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedGs ? 'Code.gs Tersalin!' : 'Salin Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('Code.gs', codeGsContent, 'application/javascript;charset=utf-8');
                  onToast('File Code.gs berhasil diunduh.');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Unduh Code.gs</span>
              </button>
            </div>
          </div>

          <div className="p-4 bg-[#0B1526]">
            <textarea
              readOnly
              aria-label="Kode Google Apps Script Code.gs"
              value={codeGsContent}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full h-[520px] resize-y rounded-xl bg-[#0F1E36] p-4 font-mono text-xs leading-relaxed text-sky-100 border border-slate-700/80 focus:outline-none focus:border-sky-400 selection:bg-sky-500/40"
            />
          </div>
        </section>
      )}

      {/* TAB 4: Panduan Deploy & Index.html — Guaranteed Copyable + Downloadable */}
      {activeTab === 'html_guide' && (
        <div className="space-y-5">
          {/* Step-by-Step Deployment Guide */}
          <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">
              Panduan Cepat Membuat Database Google Sheets &amp; Deploy Web App
            </h2>
            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {[
                {
                  step: '1',
                  title: 'Unduh & Unggah Excel Master',
                  desc: 'Klik "Pengaturan Admin & Excel Master" lalu unduh Excel Master (.xlsx). Unggah ke Google Drive dan buka dengan Google Sheets.',
                },
                {
                  step: '2',
                  title: 'Buka Google Apps Script',
                  desc: 'Di Google Sheets, klik menu Extensions → Apps Script untuk membuka editor proyek.',
                },
                {
                  step: '3',
                  title: 'Tempel Kode Code.gs',
                  desc: 'Hapus isi default Code.gs, lalu tempel seluruh kode dari tab "Kode Backend (Code.gs)" dan klik Simpan (Ctrl+S).',
                },
                {
                  step: '4',
                  title: 'Buat File Index.html',
                  desc: 'Klik ikon (+) → HTML, beri nama persis "Index" (menjadi Index.html), lalu tempel seluruh kode HTML di bawah ini.',
                },
                {
                  step: '5',
                  title: 'Deploy sebagai Web App',
                  desc: 'Klik Deploy → New deployment → pilih Web app. Atur Execute as: Me dan Who has access: Anyone, lalu klik Deploy.',
                },
                {
                  step: '6',
                  title: 'Hubungkan URL /exec',
                  desc: 'Salin URL Web App (.../exec), tempel pada tab "Status & Sinkronisasi Langsung", klik Simpan, lalu klik Tes Koneksi & Sinkronkan Data.',
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-mayapada-gradient text-[11px] font-bold text-white">
                      {item.step}
                    </span>
                    <span className="font-bold text-slate-900">{item.title}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{item.desc}</p>
                </li>
              ))}
            </ol>
          </section>

          {/* Index.html Code Block */}
          <section className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 text-[#009E3D]" />
                  <span>Index.html — Halaman Web Portal Google Apps Script</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin seluruh kode HTML di bawah ini ke file <code>Index.html</code> di Google
                  Apps Script agar URL Web App menampilkan ringkasan database.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyIndexHtml()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-bold text-white shadow-xs"
                >
                  {copiedHtml ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedHtml ? 'Index.html Tersalin!' : 'Salin Index.html'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile('Index.html', indexHtmlContent, 'text/html;charset=utf-8');
                    onToast('File Index.html berhasil diunduh.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh Index.html</span>
                </button>
              </div>
            </div>

            <div className="p-4 bg-[#0B1526]">
              <textarea
                readOnly
                aria-label="Kode HTML Index.html untuk Google Apps Script"
                value={indexHtmlContent}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full h-[500px] resize-y rounded-xl bg-[#0F1E36] p-4 font-mono text-xs leading-relaxed text-emerald-100 border border-slate-700/80 focus:outline-none focus:border-emerald-400 selection:bg-emerald-500/35"
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
