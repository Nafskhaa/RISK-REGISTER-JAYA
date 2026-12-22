import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  FileSpreadsheet,
  FileText,
  Menu,
  ChevronRight,
  Clock,
  MapPin,
  Bell,
  ShieldCheck,
  Building2,
  AlertTriangle,
  Star,
  CheckSquare,
  LogOut,
  Settings,
} from 'lucide-react';
import { AuthUser, NavigationPage, RiskYear } from '../../types/risk';

const MAYAPADA_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';

interface TopHeaderProps {
  activePage: NavigationPage;
  selectedYear: RiskYear;
  selectedUnit: string;
  activeRiskCount: number;
  highRiskCount: number;
  priorityRiskCount: number;
  unevaluatedCount: number;
  user: AuthUser;
  onOpenMobileMenu: () => void;
  onOpenSmartSearch: () => void;
  onOpenAdminSettings: () => void;
  onNavigate: (page: NavigationPage) => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onLogout: () => void;
}

const PAGE_TITLES: Record<NavigationPage, string> = {
  dashboard: 'Dashboard',
  consolidated: 'Consolidated Risk',
  'assessment-all': 'Risk Assessment All',
  'assessment-priority': 'Risk Assessment Priority',
  evaluation: 'Evaluasi Semester',
  dictionary: 'Kamus Register Risiko',
  accounts: 'Manajemen Akun',
  units: 'Manajemen Unit',
  'database-sync': 'Sinkronisasi Database',
  guide: 'Panduan & Kamus Kode',
};

function formatFullIndonesianDate(now: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
}

function formatWibClock(now: Date): string {
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  return `${parts.replace(/:/g, '.')} WIB`;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  activePage,
  selectedYear,
  selectedUnit,
  highRiskCount,
  priorityRiskCount,
  unevaluatedCount,
  user,
  onOpenMobileMenu,
  onOpenSmartSearch,
  onOpenAdminSettings,
  onNavigate,
  onExportExcel,
  onExportPdf,
  onLogout,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const isAdmin = user.role === 'admin_qr';
  const alertTotalCount = highRiskCount + unevaluatedCount;

  return (
    <header className="sticky top-0 z-20 px-4 sm:px-6 lg:px-8 pt-3 pb-1 no-print">
      <div className="max-w-[1600px] w-full mx-auto rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm px-3.5 sm:px-4 py-2 space-y-1.5 lg:space-y-0">
        <div className="flex items-center justify-between gap-2 flex-nowrap">
          {/* Left: Mobile Trigger + Official Mayapada Hospital Kuningan Logo + Single-Line Breadcrumb */}
          <div className="flex items-center gap-2.5 shrink-0 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-[#00529B] shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              title="Mayapada Hospital Kuningan — Risk Register"
              className="flex items-center gap-2 shrink-0 focus:outline-none"
            >
              <img
                src={MAYAPADA_LOGO_URL}
                alt="Mayapada Hospital Kuningan"
                className="h-6 sm:h-7 w-auto object-contain shrink-0"
              />
              <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider text-[#00529B] border-l border-slate-200 pl-2 whitespace-nowrap leading-none">
                Kuningan
              </span>
            </button>

            <div className="hidden md:flex items-center gap-1 text-xs shrink-0 whitespace-nowrap pl-1">
              <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
              <span className="font-bold text-slate-900 whitespace-nowrap">
                {PAGE_TITLES[activePage]}
              </span>
              <span className="hidden 2xl:inline text-[11px] font-medium text-slate-400 ml-0.5">
                ({selectedYear})
              </span>
            </div>
          </div>

          {/* Right Group: Role, Admin Settings, Action Icons & Single-Line Date/Time WIB */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap">
            {/* Role Badge + Active Unit */}
            <div className="hidden xl:inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border whitespace-nowrap ${
                  isAdmin
                    ? 'bg-sky-50 border-sky-200 text-[#00529B]'
                    : 'bg-emerald-50 border-emerald-200 text-[#00864C]'
                }`}
              >
                {isAdmin ? (
                  <ShieldCheck className="h-3 w-3 shrink-0" />
                ) : (
                  <Building2 className="h-3 w-3 shrink-0" />
                )}
                <span>{isAdmin ? 'ADMIN (QR)' : user.unitCode}</span>
              </span>
              <span className="hidden 2xl:inline text-[11px] text-slate-500 whitespace-nowrap">
                Unit{' '}
                <strong className="font-bold text-slate-800">
                  {selectedUnit === 'ALL' ? 'QR' : selectedUnit}
                </strong>
              </span>
            </div>

            {/* Pengaturan Admin */}
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdminSettings}
                title="Pengaturan Admin & Database Google Sheets"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50/90 hover:bg-emerald-100/90 px-2.5 xl:px-3 py-1 text-[11px] font-semibold text-[#00864C] transition-colors whitespace-nowrap shrink-0"
              >
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">Pengaturan</span>
              </button>
            )}

            {/* Uniform Single-Line Icon Controls */}
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenSmartSearch}
                title="Cari Risiko"
                aria-label="Cari Risiko"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:border-[#00529B]/40 hover:bg-sky-50/60 hover:text-[#00529B] transition-colors shrink-0"
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onExportExcel}
                title="Ekspor Excel (.xlsx)"
                aria-label="Ekspor Excel"
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-[#009E60] hover:border-emerald-300 hover:bg-emerald-50/70 transition-colors shrink-0"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onExportPdf}
                title="Ekspor Laporan PDF (.pdf)"
                aria-label="Ekspor PDF"
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-[#00529B] hover:border-sky-300 hover:bg-sky-50/70 transition-colors shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
              </button>

              {/* Notification Bell */}
              <div className="relative shrink-0" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifikasi Risiko"
                  title="Notifikasi Risiko"
                  className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:border-[#00529B]/40 hover:text-[#00529B] transition-colors shrink-0"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {alertTotalCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex min-w-[16px] h-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white shadow-xs">
                      {alertTotalCount > 9 ? '9+' : alertTotalCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed sm:absolute right-4 sm:right-0 mt-2 w-80 rounded-2xl bg-white shadow-xl border border-slate-200/90 p-4 z-40 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <span className="text-xs font-bold text-slate-900">Ringkasan Notifikasi</span>
                      <span className="font-mono text-[11px] text-[#00529B]">
                        {formatWibClock(now)}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('assessment-all');
                        }}
                        className="w-full flex items-start gap-2.5 rounded-xl bg-red-50/70 border border-red-100 p-2.5 text-left hover:bg-red-50 transition-colors"
                      >
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-red-900">
                            {highRiskCount} Risiko Kategori HIGH (12–25)
                          </div>
                          <div className="text-[11px] text-red-700/80">
                            Perlu pemantauan ketat &amp; rencana mitigasi prioritas.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('evaluation');
                        }}
                        className="w-full flex items-start gap-2.5 rounded-xl bg-amber-50/90 border border-amber-200/80 p-2.5 text-left hover:bg-amber-100/70 transition-colors"
                      >
                        <CheckSquare className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-amber-900">
                            {unevaluatedCount} Risiko Belum Dievaluasi (Semester 1)
                          </div>
                          <div className="text-[11px] text-amber-800/80">
                            Lengkapi skor residual pada menu Evaluasi Semester.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('assessment-priority');
                        }}
                        className="w-full flex items-start gap-2.5 rounded-xl bg-sky-50/70 border border-sky-100 p-2.5 text-left hover:bg-sky-50 transition-colors"
                      >
                        <Star className="h-4 w-4 text-yellow-500 shrink-0 mt-0.5" fill="currentColor" />
                        <div>
                          <div className="font-semibold text-slate-900">
                            {priorityRiskCount} Risiko Priority Aktif
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Klik untuk melihat daftar Risk Assessment Priority.
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Logout */}
              <button
                type="button"
                onClick={onLogout}
                title="Keluar"
                aria-label="Keluar"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition-colors shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Single-Line Divider + Location · Full Indonesian Date | Live WIB Clock */}
            <div className="hidden lg:flex items-center gap-2 shrink-0 whitespace-nowrap">
              <div className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />
              <div className="flex items-center gap-1.5 rounded-full bg-slate-50/90 border border-slate-200/80 px-3 py-1 text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                <MapPin className="hidden 2xl:inline h-3 w-3 text-[#00529B] shrink-0" />
                <span className="hidden 2xl:inline font-bold text-slate-800 whitespace-nowrap">
                  Jakarta Selatan
                </span>
                <span className="hidden 2xl:inline text-slate-300">·</span>
                <span className="font-medium text-slate-700 whitespace-nowrap">
                  {formatFullIndonesianDate(now)}
                </span>
                <span className="text-slate-300">|</span>
                <Clock className="h-3 w-3 text-[#009E60] shrink-0" />
                <span className="font-mono font-bold text-[#0066B2] tabular-nums whitespace-nowrap">
                  {formatWibClock(now)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile & Tablet Full Indonesian Date & WIB Clock Strip */}
        <div className="flex lg:hidden items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="h-3 w-3 text-[#00529B] shrink-0" />
            <span className="font-medium text-slate-700 truncate">
              {formatFullIndonesianDate(now)}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
            <Clock className="h-3 w-3 text-[#009E60] shrink-0" />
            <span className="font-mono font-bold text-[#0066B2] tabular-nums">
              {formatWibClock(now)}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};

