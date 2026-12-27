import React, { useState } from 'react';
import {
  QrCode,
  User as UserIcon,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Building2,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Loader2,
} from 'lucide-react';
import {
  loginWithEmailPassword,
  loginWithGooglePopup,
  requestPasswordReset,
} from '../../services/firestoreService';
import { formatFriendlyError } from '../../utils/firestoreErrors';
import { cancelPendingLoginSound, primeLoginSound } from '../../utils/loginSound';

const MAYAPADA_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';

interface LoginViewProps {
  externalError?: string | null;
  qrAdminAccess?: boolean;
  onClearExternalError?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  externalError,
  qrAdminAccess = false,
  onClearExternalError,
}) => {
  const [selectedRoleTab, setSelectedRoleTab] = useState<'admin_qr' | 'unit'>(
    qrAdminAccess ? 'admin_qr' : 'unit'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loadingEmail, setLoadingEmail] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSending, setResetSending] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeError = error || externalError;

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    onClearExternalError?.();

    if (!email.trim() || !password) {
      setError('Masukkan username/email dan kata sandi akun Anda.');
      return;
    }

    setLoadingEmail(true);
    primeLoginSound();
    try {
      await loginWithEmailPassword(email, password);
    } catch (err) {
      cancelPendingLoginSound();
      setError(formatFriendlyError(err, 'Gagal masuk dengan username/email dan kata sandi.'));
    } finally {
      setLoadingEmail(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setSuccessMsg(null);
    onClearExternalError?.();
    setLoadingGoogle(true);
    primeLoginSound();
    try {
      await loginWithGooglePopup();
    } catch (err) {
      cancelPendingLoginSound();
      setError(formatFriendlyError(err, 'Gagal masuk menggunakan akun Google.'));
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!email.trim()) {
      setError('Masukkan username atau email akun Anda untuk menerima tautan reset kata sandi.');
      return;
    }
    setResetSending(true);
    try {
      const sentTo = await requestPasswordReset(email);
      setSuccessMsg(
        `Tautan reset kata sandi telah dikirim ke ${sentTo}. Periksa kotak masuk atau spam.`
      );
      setResetMode(false);
    } catch (err) {
      setError(formatFriendlyError(err, 'Gagal mengirim email reset kata sandi.'));
    } finally {
      setResetSending(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full overflow-y-auto bg-mhkn-ambient flex flex-col px-3 py-2.5 sm:px-5 sm:py-4 lg:px-6 lg:py-4">
      <div className="w-full max-w-[1040px] mx-auto my-auto grid grid-cols-1 lg:grid-cols-12 gap-4 xl:gap-5 items-stretch">
        {/* Left Hero Information Card (Desktop — SiKENDI Style, compact proportions) */}
        <section className="hidden lg:flex lg:col-span-6 rounded-3xl bg-white/80 backdrop-blur-md border border-white/90 shadow-lg shadow-[#00529B]/5 p-5 xl:p-7 flex-col justify-between gap-4">
          <div className="space-y-3.5">
            {/* Official Mayapada Hospital Logo Card */}
            <div className="inline-flex items-center rounded-2xl bg-white px-4 py-2 shadow-md shadow-slate-900/5 border border-slate-100">
              <img
                src={MAYAPADA_LOGO_URL}
                alt="Mayapada Hospital Kuningan"
                className="h-8 xl:h-9 w-auto object-contain"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 border border-sky-200/80 px-3 py-1 text-[11px] font-semibold text-[#00529B]">
              <Sparkles className="h-3.5 w-3.5 text-[#009E60] shrink-0" />
              <span>Risk Register — Mayapada Hospital Kuningan (MHKN)</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl xl:text-[30px] font-extrabold tracking-tight leading-[1.16] text-slate-900">
                Risk Register{' '}
                <span className="text-mayapada-gradient">
                  — Sistem Manajemen Risiko Terintegrasi
                </span>
              </h1>
              <p className="text-xs xl:text-[13px] text-slate-600 leading-relaxed">
                Platform resmi Departemen Quality &amp; Risk (QR) Mayapada Hospital Kuningan
                untuk pencatatan risiko, penilaian Inherent &amp; Residual, evaluasi semester,
                serta pelaporan terstandar mulai periode 2027 dan seterusnya.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white/90 border border-slate-200/70 p-3.5 shadow-xs space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-[#00529B]">
                <span className="h-2 w-2 rounded-full bg-[#00529B] shrink-0" />
                <span>Isolasi Akses Per Unit</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Setiap akun unit hanya mengakses data risikonya sendiri, sementara Admin QR
                memantau seluruh unit secara terpusat.
              </p>
            </div>

            <div className="rounded-2xl bg-white/90 border border-slate-200/70 p-3.5 shadow-xs space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-[#009E5B]">
                <span className="h-2 w-2 rounded-full bg-[#009E5B] shrink-0" />
                <span>Database Cloud &amp; Kode Otomatis</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Tersimpan aman di Firebase Cloud dengan penomoran MHG &amp; Unit atomik,
                matriks risiko, serta ekspor PDF &amp; Excel.
              </p>
            </div>
          </div>
        </section>

        {/* Right Login Form Card (Compact single-screen fit on Mobile, Tablet & Desktop) */}
        <section className="lg:col-span-6 w-full max-w-[480px] lg:max-w-none mx-auto rounded-3xl bg-white border border-slate-200/80 shadow-xl shadow-[#00529B]/8 p-4 sm:p-6 xl:p-7 flex flex-col justify-center">
          {/* Compact Mobile & Tablet Brand Header */}
          <div className="flex lg:hidden items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
            <img
              src={MAYAPADA_LOGO_URL}
              alt="Mayapada Hospital Kuningan"
              className="h-7 sm:h-8 w-auto object-contain"
            />
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 border border-sky-200/80 px-2.5 py-0.5 text-[10px] font-bold text-[#00529B] whitespace-nowrap">
              <Sparkles className="h-3 w-3 text-[#009E60]" />
              <span>Risk Register MHKN</span>
            </span>
          </div>

          <div className="space-y-1 mb-3.5">
            <h2 className="text-lg sm:text-xl xl:text-2xl font-extrabold text-slate-900 tracking-tight">
              Masuk ke Risk Register
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 leading-snug">
              Masuk menggunakan akun Firebase resmi MHKN. Hak akses diarahkan otomatis sesuai peran.
            </p>
          </div>

          {qrAdminAccess && (
            <div className="mb-3 flex items-start gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
              <QrCode className="h-4 w-4 shrink-0 mt-0.5 text-[#009E60]" />
              <div>
                <div className="font-bold">Jalur QR Code ADMIN Terdeteksi</div>
                <p className="text-[10.5px] text-emerald-800/90 mt-0.5 leading-snug">
                  Lanjutkan autentikasi menggunakan akun Firebase Admin QR terverifikasi (Google
                  Sign-In atau Email/Password Admin) untuk akses penuh ke seluruh 32 unit.
                </p>
              </div>
            </div>
          )}

          {/* Role Context Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100/90 mb-3">
            <button
              type="button"
              onClick={() => setSelectedRoleTab('admin_qr')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-3 text-xs font-semibold transition-all ${
                selectedRoleTab === 'admin_qr'
                  ? 'bg-mayapada-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>ADMIN (QR)</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedRoleTab('unit')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-3 text-xs font-semibold transition-all ${
                selectedRoleTab === 'unit'
                  ? 'bg-mayapada-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>UNIT</span>
            </button>
          </div>

          <div className="rounded-2xl bg-sky-50/75 border border-sky-200/70 px-3.5 py-2 mb-3.5">
            <div className="text-[11px] sm:text-xs font-bold text-[#00529B]">
              {selectedRoleTab === 'admin_qr'
                ? 'Peran Terpilih: ADMIN (All Access 32 Unit)'
                : 'Peran Terpilih: UNIT (Akses Terisolasi Per Unit)'}
            </div>
            <p className="text-[10.5px] sm:text-[11px] text-slate-600 mt-0.5 leading-snug">
              {selectedRoleTab === 'admin_qr'
                ? 'Akses penuh seluruh 32+ unit kerja, konsolidasi Grand Master, Manajemen Akun, Preview Unit, Manajemen Unit, dan ekspor laporan.'
                : 'Masuk dengan username unit (contoh: unit01 s/d unit32) atau email terdaftar untuk mengelola Risk Register unit Anda.'}
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2 text-[11px] text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span className="leading-snug">{activeError}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mb-3 flex items-start gap-2 rounded-2xl bg-green-50 border border-green-200 px-3.5 py-2 text-[11px] text-green-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-green-600" />
              <span className="leading-snug">{successMsg}</span>
            </div>
          )}

          {resetMode ? (
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div>
                <label
                  htmlFor="reset-email"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Username atau Email Akun MHKN
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="reset-email"
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contoh: unit01 atau email@mayapadahospital.com"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#00529B]/15"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setResetMode(false);
                    setError(null);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={resetSending}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                >
                  {resetSending && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{resetSending ? 'Mengirim...' : 'Kirim Tautan Reset Sandi'}</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleEmailLogin} className="space-y-3">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {selectedRoleTab === 'unit'
                    ? 'Username Unit atau Email'
                    : 'Email Admin atau Username'}
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="text"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      selectedRoleTab === 'unit'
                        ? 'contoh: unit01 (atau email terdaftar)'
                        : 'contoh: admin@mayapadahospital.com'
                    }
                    required
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#00529B]/15"
                  />
                </div>
                {email.trim() && !email.includes('@') && (
                  <p className="mt-1 text-[10.5px] text-slate-500">
                    Gunakan username atau email resmi yang telah terdaftar di sistem.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className="text-[11px] sm:text-xs font-semibold text-[#00529B] hover:text-[#009E60] transition-colors"
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi akun"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-11 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#00529B]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loadingEmail || loadingGoogle}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-mayapada-btn px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md shadow-[#00529B]/20 transition-all disabled:opacity-60"
              >
                {loadingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <>
                    <span>Masuk ke Risk Register</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* Divider */}
          <div className="my-3.5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-[10.5px] sm:text-[11px] font-medium text-slate-400 whitespace-nowrap">
              atau sinkronisasi cloud lintas perangkat
            </span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Google Firebase Sign-In Button */}
          <button
            type="button"
            onClick={() => void handleGoogleLogin()}
            disabled={loadingGoogle || loadingEmail}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:border-[#00529B]/40 hover:bg-sky-50/40 transition-all shadow-xs disabled:opacity-60"
          >
            {loadingGoogle ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#00529B]" />
            ) : (
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.25 14.27A7.22 7.22 0 0 1 4.88 12c0-.79.14-1.56.37-2.27v-3.1H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.37l4-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1c.95-2.85 3.61-4.96 6.75-4.96z"
                />
              </svg>
            )}
            <span>
              {loadingGoogle ? 'Menghubungkan Google...' : 'Masuk dengan Google (Firebase Cloud)'}
            </span>
          </button>

          <p className="mt-3 text-center text-[10.5px] text-slate-400 leading-snug">
            Akses diverifikasi terhadap akun resmi yang dikelola oleh Departemen Quality &amp; Risk
            (QR) Mayapada Hospital Kuningan.
          </p>
        </section>
      </div>
    </div>
  );
};
