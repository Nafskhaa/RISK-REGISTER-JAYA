import React from 'react';
import {
  LayoutDashboard,
  Layers,
  ClipboardList,
  AlertTriangle,
  CheckSquare,
  BookOpen,
  Calendar,
  Building2,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Lock,
  LogOut,
  Users,
  ShieldCheck,
  Database,
  KeyRound,
  Library,
} from 'lucide-react';
import {
  AuthUser,
  DEFAULT_RISK_YEARS,
  HospitalUnit,
  MIN_RISK_YEAR,
  NavigationPage,
  RiskYear,
} from '../../types/risk';

interface SidebarProps {
  activePage: NavigationPage;
  onSelectPage: (page: NavigationPage) => void;
  selectedYear: RiskYear;
  onSelectYear: (year: RiskYear) => void;
  availableYears?: number[];
  onAddYear?: (year: number) => void;
  selectedUnit: string;
  onSelectUnit: (unit: string) => void;
  units: HospitalUnit[];
  counts: {
    all: number;
    priority: number;
    unevaluatedSem1: number;
    accounts?: number;
    units?: number;
  };
  user: AuthUser;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenChangePassword?: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const CORE_NAV_ITEMS: {
  id: NavigationPage;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'consolidated', label: 'Consolidated Risk', icon: Layers },
  { id: 'assessment-all', label: 'Risk Assessment All', icon: ClipboardList },
  { id: 'assessment-priority', label: 'Risk Assessment Priority', icon: AlertTriangle },
  { id: 'evaluation', label: 'Evaluasi Semester', icon: CheckSquare },
];

const ADMIN_NAV_ITEMS: {
  id: NavigationPage;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'dictionary', label: 'Kamus Register Risiko', icon: Library },
  { id: 'accounts', label: 'Manajemen Akun', icon: Users },
  { id: 'units', label: 'Manajemen Unit', icon: Building2 },
  { id: 'database-sync', label: 'Sinkronisasi Database', icon: Database },
];

const GUIDE_NAV_ITEM = {
  id: 'guide' as NavigationPage,
  label: 'Panduan & Kamus Kode',
  icon: BookOpen,
};

const MAYAPADA_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';

const MayapadaMiniMark: React.FC = () => (
  <div className="h-10 w-10 rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-white/30 flex items-center justify-center overflow-hidden">
    <img
      src={MAYAPADA_LOGO_URL}
      alt="Logo Mayapada Hospital"
      className="h-7 w-auto max-w-none object-cover object-left"
      style={{ width: '108px', objectPosition: 'left center' }}
    />
  </div>
);

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onSelectPage,
  selectedYear,
  onSelectYear,
  availableYears = DEFAULT_RISK_YEARS,
  onAddYear,
  selectedUnit,
  onSelectUnit,
  units,
  counts,
  user,
  collapsed,
  onToggleCollapse,
  onOpenChangePassword,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) => {
  const isAdmin = user.role === 'admin_qr';
  const maxYear = Math.max(...availableYears, MIN_RISK_YEAR);

  const allNavItems = isAdmin
    ? [...CORE_NAV_ITEMS, ...ADMIN_NAV_ITEMS, GUIDE_NAV_ITEM]
    : [...CORE_NAV_ITEMS, GUIDE_NAV_ITEM];

  const getCountForPage = (id: NavigationPage): number | null => {
    if (id === 'assessment-all') return counts.all;
    if (id === 'assessment-priority') return counts.priority;
    if (id === 'evaluation' && counts.unevaluatedSem1 > 0) return counts.unevaluatedSem1;
    if (id === 'accounts' && typeof counts.accounts === 'number') return counts.accounts;
    if (id === 'units' && typeof counts.units === 'number') return counts.units;
    return null;
  };

  const renderDesktopContent = () => {
    if (collapsed) {
      return (
        <div className="flex h-full flex-col items-center justify-between bg-white/95 backdrop-blur-md border-r border-slate-200/80 py-4 transition-all duration-300 shadow-sm">
          {/* Minimalist Brand Header */}
          <div className="flex flex-col items-center gap-2.5 px-2 w-full">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Buka Sidebar"
              className="rounded-2xl bg-mayapada-gradient p-1.5 shadow-sm hover:opacity-95 transition-opacity"
              aria-label="Buka sidebar"
            >
              <MayapadaMiniMark />
            </button>

            <button
              type="button"
              onClick={onToggleCollapse}
              title="Perluas Sidebar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#00529B] hover:text-[#00529B] transition-colors"
              aria-label="Perluas sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>

          {/* Icon Navigation */}
          <nav className="flex-1 flex flex-col items-center justify-center gap-1.5 px-2 my-3 overflow-y-auto">
            {allNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => onSelectPage(item.id)}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all shrink-0 ${
                    isActive
                      ? 'bg-mayapada-gradient text-white shadow-sm'
                      : 'text-slate-500 hover:bg-sky-50 hover:text-[#00529B]'
                  }`}
                  aria-label={item.label}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </nav>

          {/* Bottom Logout */}
          <div className="flex flex-col items-center gap-2 px-2">
            <button
              type="button"
              onClick={onLogout}
              title="Keluar"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 transition-colors"
              aria-label="Keluar"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      );
    }

    return renderExpandedContent(false);
  };

  const renderNavButton = (item: {
    id: NavigationPage;
    label: string;
    icon: React.FC<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const isActive = activePage === item.id;
    const count = getCountForPage(item.id);
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectPage(item.id);
          onCloseMobile();
        }}
        className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-[13px] font-medium transition-all text-left ${
          isActive
            ? 'bg-mayapada-gradient text-white shadow-md shadow-[#00529B]/15'
            : 'text-slate-700 hover:bg-sky-50/80 hover:text-[#00529B]'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
          <span className="truncate">{item.label}</span>
        </span>
        {count !== null && (
          <span
            className={`font-mono text-[11px] tabular-nums shrink-0 rounded-md px-1.5 py-0.5 ${
              isActive
                ? 'bg-white/20 text-white font-semibold'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  const renderExpandedContent = (isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col bg-white/95 backdrop-blur-md border-r border-slate-200/80 text-slate-800 shadow-sm">
      {/* Brand Header */}
      <div className="bg-mayapada-gradient px-4 py-4 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="rounded-xl bg-white px-2.5 py-1.5 shadow-sm flex items-center min-w-0">
            <img
              src={MAYAPADA_LOGO_URL}
              alt="Mayapada Hospital"
              className="h-7 w-auto object-contain"
            />
          </div>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-xl p-1.5 text-white/90 hover:bg-white/15 transition-colors"
              aria-label="Tutup menu"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Kecilkan Sidebar"
              className="rounded-xl p-1.5 text-white/90 hover:bg-white/15 transition-colors shrink-0"
              aria-label="Kecilkan sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="mt-2.5 flex items-center justify-between text-xs text-white/95">
          <span className="font-bold tracking-tight">Risk Register MHKN</span>
          <span className="rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-semibold">
            {MIN_RISK_YEAR}–{maxYear}+
          </span>
        </div>
      </div>

      {/* Period & Unit Scope Filter */}
      <div className="px-4 py-3.5 border-b border-slate-200/80 space-y-2.5 bg-slate-50/70">
        <div>
          <label
            htmlFor={isMobileDrawer ? 'mobile-year-select' : 'sidebar-year-select'}
            className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1"
          >
            <span className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#00529B]" />
              <span>Periode</span>
            </span>
            {isAdmin && onAddYear && (
              <button
                type="button"
                onClick={() => {
                  const next = maxYear + 1;
                  onAddYear(next);
                  onSelectYear(next);
                }}
                className="text-[10px] font-bold normal-case text-[#00529B] hover:underline"
              >
                + {maxYear + 1}
              </button>
            )}
          </label>
          <select
            id={isMobileDrawer ? 'mobile-year-select' : 'sidebar-year-select'}
            value={selectedYear}
            onChange={(e) => onSelectYear(Number(e.target.value))}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#00529B] focus:outline-none focus:ring-2 focus:ring-[#00529B]/15"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Tahun {y}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={isMobileDrawer ? 'mobile-unit-select' : 'sidebar-unit-select'}
            className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1"
          >
            <span className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#009E60]" />
              <span>Unit Kerja</span>
            </span>
            {!isAdmin && units.length <= 1 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium normal-case text-slate-500">
                <Lock className="h-3 w-3" /> Terkunci
              </span>
            )}
          </label>

          {isAdmin || units.length > 1 ? (
            <select
              id={isMobileDrawer ? 'mobile-unit-select' : 'sidebar-unit-select'}
              value={selectedUnit}
              onChange={(e) => onSelectUnit(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#00529B] focus:outline-none focus:ring-2 focus:ring-[#00529B]/15"
            >
              <option value="ALL">
                {isAdmin
                  ? `Semua Unit (${units.length} Unit)`
                  : `Semua Unit Akses (${units.length} Unit)`}
              </option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.name}>
                  {unit.name} ({unit.code})
                </option>
              ))}
            </select>
          ) : (
            <div className="w-full rounded-xl border border-slate-200 bg-slate-100/90 px-3 py-2 text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span className="truncate">{user.unitName}</span>
              <span className="font-mono text-[11px] text-[#00529B]">{user.unitCode}</span>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-1" aria-label="Menu Utama">
        <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Manajemen Risiko
        </div>
        {CORE_NAV_ITEMS.map(renderNavButton)}

        {isAdmin && (
          <>
            <div className="pt-3 px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Administrasi QR
            </div>
            {ADMIN_NAV_ITEMS.map(renderNavButton)}
          </>
        )}

        <div className="pt-3 px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Referensi
        </div>
        {renderNavButton(GUIDE_NAV_ITEM)}
      </nav>

      {/* Active Account Footer */}
      <div className="p-3.5 border-t border-slate-200/80 bg-slate-50/75 space-y-2.5">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 border border-slate-200/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-mayapada-gradient text-white text-xs font-bold shrink-0">
              {isAdmin ? <ShieldCheck className="h-4 w-4" /> : user.unitCode.slice(0, 3)}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">{user.name}</div>
              <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
            </div>
          </div>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
              isAdmin
                ? 'bg-emerald-50 text-[#009E5B] border border-emerald-200'
                : 'bg-sky-50 text-[#00529B] border border-sky-200'
            }`}
          >
            {isAdmin ? 'ADMIN' : user.unitCode}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenChangePassword && (
            <button
              type="button"
              onClick={() => {
                onOpenChangePassword();
                onCloseMobile();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:border-[#00529B]/40 hover:bg-sky-50 hover:text-[#00529B] transition-colors whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Ganti Sandi</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition-colors whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:flex-col transition-all duration-300 ease-out ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-[276px]'
        }`}
      >
        {renderDesktopContent()}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[284px] max-w-[85vw] h-full shadow-xl">
            {renderExpandedContent(true)}
          </div>
        </div>
      )}
    </>
  );
};
