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
  ClipboardCheck,
  CalendarClock,
  TrendingUp,
  ShieldCheck as ShieldSafeIcon,
  LogOut,
  Settings,
} from 'lucide-react';
import { AuthUser, NavigationPage, RiskYear } from '../../types/risk';
import {
  NotificationCategoryKey,
  RiskNotificationsSummary,
} from '../../utils/riskNotifications';

const MAYAPADA_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';

interface TopHeaderProps {
  activePage: NavigationPage;
  selectedYear: RiskYear;
  selectedUnit: string;
  notifications: RiskNotificationsSummary;
  user: AuthUser;
  onOpenMobileMenu: () => void;
  onOpenSmartSearch: () => void;
  onOpenAdminSettings: () => void;
  onOpenNotificationCategory: (category: NotificationCategoryKey) => void;
  onOpenNotificationSummary: () => void;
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
  notifications,
  user,
  onOpenMobileMenu,
  onOpenSmartSearch,
  onOpenAdminSettings,
  onOpenNotificationCategory,
  onOpenNotificationSummary,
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
  const alertTotalCount = notifications.attentionCount;

  return (
    <header className="sticky top-0 z-40 px-3 sm:px-6 lg:px-8 pt-2.5 sm:pt-3 pb-1 no-print">
      <div className="max-w-[1600px] w-full mx-auto rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm px-3 sm:px-4 py-2 space-y-1.5 min-[1680px]:space-y-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          {/* Left: Mobile Trigger + Official Mayapada Hospital Kuningan Logo + Single-Line Breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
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
                className="h-5 sm:h-6 md:h-7 w-auto object-contain shrink-0"
              />
              <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider text-[#00529B] border-l border-slate-200 pl-2 whitespace-nowrap leading-none">
                Kuningan
              </span>
            </button>

            <div className="hidden md:flex items-center gap-1 text-xs min-w-0 pl-0.5">
              <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
              <span
                className="font-bold text-slate-900 truncate"
                title={PAGE_TITLES[activePage]}
              >
                {PAGE_TITLES[activePage]}
              </span>
              <span className="hidden xl:inline text-[11px] font-medium text-slate-400 ml-0.5 shrink-0">
                ({selectedYear})
              </span>
            </div>
          </div>

          {/* Right Group: Role, Admin Settings, Action Icons & Extra-Wide Inline Date/Time WIB */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Role Badge + Active Unit */}
            <div className="hidden xl:inline-flex items-center gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border whitespace-nowrap max-w-[140px] ${
                  isAdmin
                    ? 'bg-sky-50 border-sky-200 text-[#00529B]'
                    : 'bg-emerald-50 border-emerald-200 text-[#00864C]'
                }`}
                title={isAdmin ? 'ADMIN (QR)' : `${user.unitName} (${user.unitCode})`}
              >
                {isAdmin ? (
                  <ShieldCheck className="h-3 w-3 shrink-0" />
                ) : (
                  <Building2 className="h-3 w-3 shrink-0" />
                )}
                <span className="truncate">{isAdmin ? 'ADMIN (QR)' : user.unitCode}</span>
              </span>
              <span
                className="hidden 2xl:inline-flex items-center gap-1 text-[11px] text-slate-500 max-w-[165px]"
                title={selectedUnit === 'ALL' ? 'Unit QR' : `Unit ${selectedUnit}`}
              >
                <span className="shrink-0">Unit</span>
                <strong className="font-bold text-slate-800 truncate">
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
                  <div className="fixed sm:absolute right-4 sm:right-0 mt-2 w-[348px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white shadow-2xl border border-slate-200/90 p-3.5 z-50 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">Ringkasan Notifikasi</div>
                        <div className="text-[10px] text-slate-500">
                          {selectedYear} · {notifications.periodLabel}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#00529B]">
                        {formatWibClock(now)}
                      </span>
                    </div>

                    {!notifications.hasAnyNotification ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-2 text-xs text-emerald-800">
                        <ShieldSafeIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>Kondisi risiko aman &amp; tidak ada notifikasi baru.</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-xs max-h-[calc(100vh-11rem)] overflow-y-auto pr-0.5">
                        {(
                          [
                            {
                              key: 'high' as const,
                              icon: AlertTriangle,
                              count: notifications.high.length,
                              label: 'Risiko Kategori HIGH (12–25)',
                              sub: `Aktif pada ${notifications.periodLabel}`,
                              wrap: 'bg-red-50/75 border-red-100 hover:bg-red-50',
                              iconCls: 'text-red-600',
                              textCls: 'text-red-900',
                            },
                            {
                              key: 'unevaluated' as const,
                              icon: ClipboardCheck,
                              count: notifications.unevaluated.length,
                              label: 'Risiko Belum Dievaluasi',
                              sub: `Periode ${notifications.periodLabel}`,
                              wrap: 'bg-amber-50/85 border-amber-200/80 hover:bg-amber-100/70',
                              iconCls: 'text-amber-700',
                              textCls: 'text-amber-900',
                            },
                            {
                              key: 'priority' as const,
                              icon: Star,
                              count: notifications.priority.length,
                              label: 'Priority Aktif',
                              sub: 'Lihat daftar Risk Assessment Priority',
                              wrap: 'bg-yellow-50/75 border-yellow-200/80 hover:bg-yellow-50',
                              iconCls: 'text-yellow-500',
                              textCls: 'text-slate-900',
                            },
                            {
                              key: 'overdue' as const,
                              icon: CalendarClock,
                              count: notifications.overdue.length,
                              label: 'Mitigasi Melewati Due Date',
                              sub: 'Belum Done/Closed · lewat jatuh tempo',
                              wrap: 'bg-rose-50/75 border-rose-200/70 hover:bg-rose-50',
                              iconCls: 'text-rose-600',
                              textCls: 'text-rose-900',
                            },
                            {
                              key: 'dueSoon' as const,
                              icon: Clock,
                              count: notifications.dueSoon.length,
                              label: 'Mitigasi Mendekati Due Date',
                              sub: 'Jatuh tempo 0–7 hari ke depan (WIB)',
                              wrap: 'bg-orange-50/75 border-orange-200/70 hover:bg-orange-50',
                              iconCls: 'text-orange-600',
                              textCls: 'text-orange-900',
                            },
                            {
                              key: 'escalated' as const,
                              icon: TrendingUp,
                              count: notifications.escalated.length,
                              label: 'Perubahan Grading Risiko',
                              sub: 'Kenaikan level setelah evaluasi',
                              wrap: 'bg-purple-50/75 border-purple-200/70 hover:bg-purple-50',
                              iconCls: 'text-purple-600',
                              textCls: 'text-purple-900',
                            },
                          ]
                        ).map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false);
                                onOpenNotificationCategory(item.key);
                              }}
                              className={`w-full flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${item.wrap}`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${item.iconCls}`} />
                                <div className="min-w-0">
                                  <div className={`font-semibold leading-tight ${item.textCls}`}>
                                    {item.label}
                                  </div>
                                  <div className="text-[10px] text-slate-600 truncate mt-0.5">
                                    {item.sub}
                                  </div>
                                </div>
                              </div>
                              <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                                {item.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onOpenNotificationSummary();
                      }}
                      className="w-full rounded-xl bg-mayapada-btn py-2 text-[11px] font-bold text-white shadow-xs"
                    >
                      Buka Pop-up Ringkasan Lengkap
                    </button>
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

            {/* Extra-Wide Desktop Inline Location · Full Indonesian Date | Live WIB Clock */}
            <div className="hidden min-[1680px]:flex items-center gap-2 shrink-0 whitespace-nowrap">
              <div className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />
              <div className="flex items-center gap-1.5 rounded-full bg-slate-50/90 border border-slate-200/80 px-3 py-1 text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                <MapPin className="h-3 w-3 text-[#00529B] shrink-0" />
                <span className="font-bold text-slate-800 whitespace-nowrap">
                  Jakarta Selatan
                </span>
                <span className="text-slate-300">·</span>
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

        {/* Clean Contained Date & Live WIB Clock Strip (Mobile, Tablet & Standard Desktop) */}
        <div className="flex min-[1680px]:hidden flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="h-3 w-3 text-[#00529B] shrink-0" />
            <span className="hidden sm:inline font-bold text-slate-800 shrink-0">
              Jakarta Selatan
            </span>
            <span className="hidden sm:inline text-slate-300 shrink-0">·</span>
            <span className="font-medium text-slate-700 truncate">
              {formatFullIndonesianDate(now)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {/* Compact Role/Unit indicator on Tablet & Medium Desktop */}
            <span
              className={`hidden sm:inline-flex xl:hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border whitespace-nowrap max-w-[150px] ${
                isAdmin
                  ? 'bg-sky-50 border-sky-200 text-[#00529B]'
                  : 'bg-emerald-50 border-emerald-200 text-[#00864C]'
              }`}
              title={isAdmin ? 'ADMIN (QR)' : `${user.unitName} (${user.unitCode})`}
            >
              {isAdmin ? (
                <ShieldCheck className="h-2.5 w-2.5 shrink-0" />
              ) : (
                <Building2 className="h-2.5 w-2.5 shrink-0" />
              )}
              <span className="truncate">
                {isAdmin ? 'ADMIN (QR)' : user.unitCode}
              </span>
            </span>

            <div className="inline-flex items-center gap-1 rounded-full bg-slate-50 border border-slate-200/80 px-2.5 py-0.5 whitespace-nowrap">
              <Clock className="h-3 w-3 text-[#009E60] shrink-0" />
              <span className="font-mono font-bold text-[#0066B2] tabular-nums">
                {formatWibClock(now)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};

