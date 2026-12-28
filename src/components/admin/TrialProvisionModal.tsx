import React, { useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Download,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  ShieldCheck,
  Calendar,
  KeyRound,
  Shuffle,
  FileText,
} from 'lucide-react';
import {
  DEFAULT_TRIAL_EMAIL_DOMAIN,
  HospitalUnit,
  UserAccountRecord,
  addDaysToIsoDate,
  getTodayWibIsoDate,
  isProtectedAdminQrUnit,
  resolveLoginEmailFromIdentifier,
} from '../../types/risk';
import {
  ProvisionedTrialCredential,
  TrialPasswordMode,
  provisionTrialAccountsBatch,
} from '../../services/firestoreService';

interface TrialProvisionModalProps {
  open: boolean;
  units: HospitalUnit[];
  existingAccounts: UserAccountRecord[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

function escapeCsvCell(val: string): string {
  const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  return `"${safe.replace(/"/g, '""')}"`;
}

function parseCustomPasswordMap(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sepIdx = trimmed.indexOf(',');
    const tabIdx = trimmed.indexOf('\t');
    const idx = sepIdx >= 0 ? sepIdx : tabIdx;
    if (idx <= 0) continue;
    const u = trimmed.slice(0, idx).trim().toLowerCase();
    const p = trimmed.slice(idx + 1).trim();
    if (u && p) map[u] = p;
  }
  return map;
}

export const TrialProvisionModal: React.FC<TrialProvisionModalProps> = ({
  open,
  units,
  existingAccounts,
  onClose,
  onToast,
}) => {
  const today = useMemo(() => getTodayWibIsoDate(), []);
  const [emailDomain, setEmailDomain] = useState(DEFAULT_TRIAL_EMAIL_DOMAIN);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => addDaysToIsoDate(today, 30));

  const [passwordMode, setPasswordMode] = useState<TrialPasswordMode>('random');
  const [passwordPrefix, setPasswordPrefix] = useState('');
  const [customCsvText, setCustomCsvText] = useState('');

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string }>({
    current: 0,
    total: 0,
    label: '',
  });
  const [results, setResults] = useState<ProvisionedTrialCredential[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const summary = useMemo(() => {
    const occupiedIds = new Set(
      existingAccounts.filter((a) => a.role === 'unit' && a.unitId).map((a) => a.unitId)
    );
    const first32 = [...units]
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
      .slice(0, 32);
    const alreadyExists = first32.filter(
      (u) => occupiedIds.has(u.id) || isProtectedAdminQrUnit(u.id)
    ).length;
    const toCreate = first32.length - alreadyExists;
    return { first32, totalUnits: first32.length, alreadyExists, toCreate, occupiedIds };
  }, [units, existingAccounts]);

  const parsedCustomMap = useMemo(() => parseCustomPasswordMap(customCsvText), [customCsvText]);

  if (!open) return null;

  const createdList = results?.filter((r) => r.status === 'created') ?? [];
  const skippedList = results?.filter((r) => r.status === 'skipped') ?? [];
  const errorList = results?.filter((r) => r.status === 'error') ?? [];

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResults(null);

    if (passwordMode === 'pattern' && passwordPrefix.trim().length < 10) {
      setError('Masukkan prefiks pola kata sandi minimal 10 karakter (total minimal 12). Mode random lebih disarankan.');
      return;
    }
    if (passwordMode === 'custom_map' && Object.keys(parsedCustomMap).length === 0) {
      setError('Tempel daftar username,password (minimal 1 baris valid) terlebih dahulu.');
      return;
    }

    setRunning(true);
    setProgress({ current: 0, total: summary.totalUnits, label: 'Menyiapkan akun...' });

    try {
      const batchResults = await provisionTrialAccountsBatch(
        units,
        existingAccounts,
        {
          emailDomain,
          trialStartDate: startDate,
          trialEndDate: endDate,
          passwordMode,
          passwordPrefix: passwordPrefix.trim(),
          customPasswordMap: parsedCustomMap,
        },
        (current, total, label) => {
          setProgress({ current, total, label });
        }
      );
      setResults(batchResults);
      const createdCount = batchResults.filter((r) => r.status === 'created').length;
      if (createdCount > 0) {
        onToast(`${createdCount} akun trial berhasil dibuat di Firebase Auth & Firestore.`);
      } else {
        const firstErr = batchResults.find((r) => r.status === 'error')?.message;
        if (firstErr) {
          setError(firstErr);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun trial secara massal.');
    } finally {
      setRunning(false);
    }
  };

  const handleDownloadCsv = () => {
    if (createdList.length === 0) return;
    const header = [
      'No',
      'Nama Akun',
      'Nama Unit',
      'Kode Unit',
      'Username',
      'Email Internal Firebase',
      'Password Awal (Sekali Lihat)',
      'UID Firebase',
      'Mulai Trial',
      'Akhir Trial',
    ].join(',');
    const rows = createdList.map((r) =>
      [
        String(r.order),
        escapeCsvCell(r.label),
        escapeCsvCell(r.unitName),
        escapeCsvCell(r.unitCode),
        escapeCsvCell(r.username),
        escapeCsvCell(r.email),
        escapeCsvCell(r.oneTimePassword),
        escapeCsvCell(r.uid),
        escapeCsvCell(startDate),
        escapeCsvCell(endDate),
      ].join(',')
    );
    const csv = [header, ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kredensial_Trial_32_Unit_MHKN_${startDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Daftar kredensial sekali-lihat berhasil diunduh sebagai CSV.');
  };

  const handleCopyCredentials = async () => {
    if (createdList.length === 0) return;
    const text = createdList
      .map(
        (r) =>
          `${r.label} (${r.unitName}) | Username: ${r.username} | Password: ${r.oneTimePassword} | Email Internal: ${r.email} | UID: ${r.uid}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onToast('Daftar kredensial sekali-lihat disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onToast('Gagal menyalin otomatis. Gunakan tombol Unduh CSV.');
    }
  };

  const handleClose = () => {
    if (running) return;
    setResults(null);
    setError(null);
    setCopied(false);
    setPasswordPrefix('');
    setCustomCsvText('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-batch-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-mayapada-gradient px-6 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="trial-batch-title" className="text-base font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              <span>Buat 32 Akun Trial Unit MHKN (Firebase Auth)</span>
            </h2>
            <p className="text-xs text-white/85 mt-0.5">
              Mendaftarkan unit01–unit32 langsung ke Firebase Authentication &amp; Firestore dengan
              UID unik per unit.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={handleClose}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 disabled:opacity-40"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {!results ? (
            <form id="batch-trial-form" onSubmit={handleRun} className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-sky-50 border border-sky-200/80 p-3 text-center">
                  <div className="text-[11px] font-medium text-slate-600">Target Unit</div>
                  <div className="mt-1 text-xl font-extrabold text-[#00529B] font-mono tabular-nums">
                    {summary.totalUnits}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3 text-center">
                  <div className="text-[11px] font-medium text-slate-600">Akan Didaftarkan</div>
                  <div className="mt-1 text-xl font-extrabold text-[#009E60] font-mono tabular-nums">
                    {summary.toCreate}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div className="text-[11px] font-medium text-slate-600">Sudah Terdaftar</div>
                  <div className="mt-1 text-xl font-extrabold text-slate-700 font-mono tabular-nums">
                    {summary.alreadyExists}
                  </div>
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Domain Email Internal Pemetaan Username *
                </label>
                <input
                  type="text"
                  value={emailDomain}
                  disabled={running}
                  onChange={(e) => setEmailDomain(e.target.value)}
                  placeholder={DEFAULT_TRIAL_EMAIL_DOMAIN}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#00529B] focus:outline-none disabled:bg-slate-100"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Pemetaan otomatis tanpa lookup publik: ketik{' '}
                  <code className="font-mono font-semibold text-[#00529B]">unit01</code> saat login
                  → otomatis dipetakan ke{' '}
                  <code className="font-mono text-[#00529B]">
                    {resolveLoginEmailFromIdentifier('unit01', emailDomain)}
                  </code>
                  . Gunakan domain default agar login username langsung cocok.
                </p>
              </div>

              {/* Password Mode Selection */}
              <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#00529B]" />
                  <span>Mode Password Awal (Tidak disimpan di Firestore)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setPasswordMode('random')}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                      passwordMode === 'random'
                        ? 'border-[#00529B] bg-sky-50 text-[#00529B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Shuffle className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-bold text-[11px]">Acak Aman</div>
                      <div className="text-[10px] opacity-80">12 karakter unik</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setPasswordMode('pattern')}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                      passwordMode === 'pattern'
                        ? 'border-[#00529B] bg-sky-50 text-[#00529B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <KeyRound className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-bold text-[11px]">Pola Awal (Input)</div>
                      <div className="text-[10px] opacity-80">Prefiks + 01 s/d 32</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setPasswordMode('custom_map')}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                      passwordMode === 'custom_map'
                        ? 'border-[#00529B] bg-sky-50 text-[#00529B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <FileText className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-bold text-[11px]">Daftar Kustom</div>
                      <div className="text-[10px] opacity-80">Format username,password</div>
                    </div>
                  </button>
                </div>

                {passwordMode === 'pattern' && (
                  <div className="pt-1 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Prefiks Password Awal (ditambah nomor unit 01–32 otomatis)
                    </label>
                    <input
                      type="password"
                      value={passwordPrefix}
                      disabled={running}
                      onChange={(e) => setPasswordPrefix(e.target.value)}
                      placeholder="Masukkan prefiks pilihan Anda (min. 10 karakter)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#00529B] focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-500">
                      Nilai prefiks hanya dipakai saat pembuatan akun di sesi ini dan tidak pernah
                      disimpan dalam kode sumber atau database.
                    </p>
                  </div>
                )}

                {passwordMode === 'custom_map' && (
                  <div className="pt-1 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Tempel Pasangan <code className="font-mono">username,password</code> (1 akun
                      per baris)
                    </label>
                    <textarea
                      rows={4}
                      value={customCsvText}
                      disabled={running}
                      onChange={(e) => setCustomCsvText(e.target.value)}
                      placeholder={'unit01,PasswordUnik01\nunit02,PasswordUnik02'}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 focus:border-[#00529B] focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-500">
                      Terdeteksi <strong>{Object.keys(parsedCustomMap).length}</strong> baris valid.
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-[#00529B]" />
                    <span>Tanggal Mulai Trial (WIB) *</span>
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    disabled={running}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#00529B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-[#009E60]" />
                    <span>Tanggal Berakhir Trial (WIB) *</span>
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    min={startDate}
                    disabled={running}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#00529B] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-1">Durasi cepat:</span>
                {[7, 14, 30, 60, 90].map((days) => (
                  <button
                    key={days}
                    type="button"
                    disabled={running}
                    onClick={() => setEndDate(addDaysToIsoDate(startDate, days))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B]"
                  >
                    +{days} Hari
                  </button>
                ))}
              </div>

              {/* Target Units Preview List */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 text-[11px] font-semibold text-slate-700 flex items-center justify-between">
                  <span>Pratinjau Pemetaan 32 Unit Trial</span>
                  <span className="font-mono text-slate-500">Status Awal: Active Trial</span>
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-[11px]">
                  {summary.first32.map((u, i) => {
                    const num = String(i + 1).padStart(2, '0');
                    const uname = `unit${num}`;
                    const isQrAdmin = isProtectedAdminQrUnit(u.id);
                    const occupied = summary.occupiedIds.has(u.id);
                    return (
                      <div key={u.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-slate-400 mr-2">{num}.</span>
                          <span className="font-semibold text-slate-800">Unit {num} — {u.name}</span>
                          <span className="ml-2 font-mono text-[#00529B]">
                            {isQrAdmin ? 'ADMIN QR' : uname}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isQrAdmin
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : occupied
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-sky-50 text-[#00529B]'
                          }`}
                        >
                          {isQrAdmin ? 'ADMIN QR (Dilewati)' : occupied ? 'Sudah Ada' : 'Siap Dibuat'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-amber-900">
                <ShieldCheck className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Pastikan metode login <strong>Email/Password</strong> sudah diaktifkan di{' '}
                  <strong>Firebase Console → Authentication → Sign-in method</strong>. Seluruh akun
                  didaftarkan langsung ke Firebase Authentication (UID berbeda) dan password{' '}
                  <strong>tidak pernah disimpan di Firestore</strong>.
                </p>
              </div>

              {running && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#00529B]">
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Mendaftarkan {progress.label}...</span>
                    </span>
                    <span className="font-mono tabular-nums">
                      {progress.current}/{progress.total}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-sky-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-mayapada-gradient transition-all duration-300"
                      style={{
                        width: `${
                          progress.total > 0
                            ? Math.round((progress.current / progress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-green-50 border border-green-200 p-3 text-center">
                  <div className="text-[11px] font-medium text-green-800">Berhasil Dibuat</div>
                  <div className="mt-1 text-xl font-extrabold text-green-700 font-mono tabular-nums">
                    {createdList.length}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div className="text-[11px] font-medium text-slate-600">Dilewati</div>
                  <div className="mt-1 text-xl font-extrabold text-slate-700 font-mono tabular-nums">
                    {skippedList.length}
                  </div>
                </div>
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-center">
                  <div className="text-[11px] font-medium text-red-700">Gagal</div>
                  <div className="mt-1 text-xl font-extrabold text-red-600 font-mono tabular-nums">
                    {errorList.length}
                  </div>
                </div>
              </div>

              {createdList.length > 0 && (
                <>
                  <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-[11px] text-amber-900">
                    <strong>Simpan sekarang!</strong> Daftar password awal di bawah ini{' '}
                    <strong>tidak disimpan di database</strong> dan akan hilang setelah jendela ini
                    ditutup. Unduh file CSV untuk dibagikan aman ke PIC masing-masing unit.
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Unduh CSV Kredensial ({createdList.length} Akun)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCredentials()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Disalin' : 'Salin Semua'}</span>
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-slate-100 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-2 font-semibold text-slate-700">Unit</th>
                          <th className="px-2.5 py-2 font-semibold text-slate-700">Username</th>
                          <th className="px-2.5 py-2 font-semibold text-slate-700">Email Internal</th>
                          <th className="px-2.5 py-2 font-semibold text-slate-700">Password Awal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {createdList.map((r) => (
                          <tr key={r.uid}>
                            <td className="px-2.5 py-1.5 font-semibold text-slate-800 whitespace-nowrap">
                              {r.label} ({r.unitCode})
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-700">{r.username}</td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-600">{r.email}</td>
                            <td className="px-2.5 py-1.5 font-mono font-bold text-[#00529B]">
                              {r.oneTimePassword}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {errorList.length > 0 && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-1 text-[11px] text-red-800">
                  <div className="font-bold">Kendala pada beberapa akun:</div>
                  {errorList.slice(0, 6).map((r) => (
                    <div key={`${r.order}_${r.unitId}`}>
                      • {r.label} ({r.unitName}): {r.message}
                    </div>
                  ))}
                  {errorList.some((r) => r.message?.includes('operation-not-allowed')) && (
                    <div className="pt-1 font-semibold">
                      Aktifkan metode login Email/Password di Firebase Console → Authentication →
                      Sign-in method lalu ulangi proses ini.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          {!results ? (
            <>
              <button
                type="button"
                disabled={running}
                onClick={handleClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                form="batch-trial-form"
                disabled={running || summary.toCreate === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-5 py-2 text-xs font-semibold text-white shadow-xs disabled:opacity-50"
              >
                {running ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Memproses...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {summary.toCreate > 0
                        ? `Daftarkan ${summary.toCreate} Akun ke Firebase`
                        : 'Seluruh 32 Unit Sudah Terdaftar'}
                    </span>
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl bg-mayapada-btn px-5 py-2 text-xs font-semibold text-white"
            >
              Selesai &amp; Tutup
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
