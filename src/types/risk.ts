export type RiskYear = number;

export const LEGACY_MIN_RISK_YEAR = 2026;
export const MIN_RISK_YEAR = 2027;
export const MAX_RISK_YEAR = 2100;
export const MIN_DUE_DATE_ISO = `${MIN_RISK_YEAR}-01-01`;
export const DEFAULT_RISK_YEARS: number[] = [2027, 2028, 2029, 2030, 2031];

export function getDefaultSelectedRiskYear(now: Date = new Date()): number {
  const currentWibYear = Number.parseInt(getTodayWibIsoDate(now).slice(0, 4), 10);
  if (
    Number.isInteger(currentWibYear) &&
    currentWibYear >= MIN_RISK_YEAR &&
    currentWibYear <= MAX_RISK_YEAR
  ) {
    return currentWibYear;
  }
  return MIN_RISK_YEAR;
}

export function getAvailableRiskYears(
  risks: Array<{ year: number }>,
  extraYears: number[] = [],
  now: Date = new Date()
): number[] {
  const currentYear = getDefaultSelectedRiskYear(now);
  const dynamicEndYear = Math.min(MAX_RISK_YEAR, Math.max(2031, currentYear + 1));
  const set = new Set<number>();
  for (let y = MIN_RISK_YEAR; y <= dynamicEndYear; y++) {
    set.add(y);
  }
  for (const y of extraYears) {
    if (
      typeof y === 'number' &&
      Number.isInteger(y) &&
      y >= MIN_RISK_YEAR &&
      y <= MAX_RISK_YEAR
    ) {
      set.add(y);
    }
  }
  // Preserve access to any existing valid historical records (including 2026) already stored in DB/Sheets
  for (const r of risks) {
    if (
      typeof r.year === 'number' &&
      Number.isInteger(r.year) &&
      r.year >= LEGACY_MIN_RISK_YEAR &&
      r.year <= MAX_RISK_YEAR
    ) {
      set.add(r.year);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month1To12: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month1To12) || month1To12 < 1 || month1To12 > 12) {
    return 0;
  }
  switch (month1To12) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function isValidCalendarIsoDate(isoDate?: string | null): isoDate is string {
  if (typeof isoDate !== 'string') return false;
  const trimmed = isoDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const y = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  const d = Number.parseInt(match[3], 10);
  if (y < 1900 || y > MAX_RISK_YEAR) return false;
  if (m < 1 || m > 12) return false;
  const maxDay = getDaysInMonth(y, m);
  return d >= 1 && d <= maxDay;
}

export function getIsoDateYear(isoDate?: string | null): number | null {
  if (!isValidCalendarIsoDate(isoDate)) return null;
  return Number.parseInt(isoDate.trim().slice(0, 4), 10);
}

export function shiftIsoDateToYear(
  isoDate: string,
  targetYear: number,
  fallbackMonthDay: string = '06-30'
): string {
  const safeYear = Math.min(MAX_RISK_YEAR, Math.max(MIN_RISK_YEAR, Math.round(targetYear)));
  if (!isValidCalendarIsoDate(isoDate)) {
    return `${safeYear}-${fallbackMonthDay}`;
  }
  const [, mmStr, ddStr] = isoDate.trim().split('-');
  const m = Number.parseInt(mmStr, 10);
  const d = Number.parseInt(ddStr, 10);
  const clampedDay = Math.min(d, getDaysInMonth(safeYear, m));
  return `${safeYear}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export type RiskGrading = 'LOW' | 'MODERATE' | 'HIGH';

export type EvaluationStatus = 'Done' | 'On Progress' | 'Not Yet' | 'Belum Dievaluasi' | 'Closed';

export type RiskAuditAction =
  | 'create'
  | 'update'
  | 'priority_toggle'
  | 'evaluation_update'
  | 'semester_continuity'
  | 'delete';

export interface RiskAuditLogRecord {
  id: string;
  riskId: string;
  year: RiskYear;
  riskCodeMhg: string;
  riskCodeUnit: string;
  category: RiskCategoryName;
  ownerPrimary: string;
  action: RiskAuditAction;
  semester?: 'S1' | 'S2' | 'ALL';
  summary: string;
  beforeGrading?: string;
  afterGrading?: string;
  beforeStatus?: string;
  afterStatus?: string;
  actorUid: string;
  actorName: string;
  actorRole: 'admin_qr' | 'unit';
  createdAt: string;
}

export type RiskCategoryName =
  | 'Operational'
  | 'Clinical/Patient Safety'
  | 'Strategic'
  | 'Financial'
  | 'Human Capital'
  | 'Legal/Regulatory'
  | 'Technology'
  | 'Hazard';

export type NavigationPage =
  | 'dashboard'
  | 'consolidated'
  | 'assessment-all'
  | 'assessment-priority'
  | 'evaluation'
  | 'dictionary'
  | 'accounts'
  | 'units'
  | 'database-sync'
  | 'guide';

export interface RiskTombstoneRecord {
  riskId: string;
  year: RiskYear;
  riskCodeMhg: string;
  riskCodeUnit: string;
  ownerPrimary: string;
  ownerUnitId: string;
  txId: string;
  deletedByUid: string;
  deletedByName: string;
  deletedAt: string;
}

export interface DatabaseSyncConfig {
  gasWebAppUrl: string;
  /** Shared secret sent to the GAS Web App; must match Script Property SYNC_SECRET. */
  syncSecret: string;
  spreadsheetId: string;
  driveFolderId: string;
  syncEnabled: boolean;
  dueWarningDays: number;
  lastSyncedAt: string;
  lastSyncStatus: string;
  syncHistoryCount: number;
}

export const DEFAULT_SYNC_CONFIG: DatabaseSyncConfig = {
  gasWebAppUrl: '',
  syncSecret: '',
  spreadsheetId: '',
  driveFolderId: '',
  syncEnabled: false,
  dueWarningDays: 90,
  lastSyncedAt: '',
  lastSyncStatus: 'Belum Sinkron',
  syncHistoryCount: 0,
};

export type UserRole = 'admin_qr' | 'unit';

export const ADMIN_QR_UNIT_ID = 'unit_29_qr';
export const ADMIN_QR_UNIT_CODE = 'QR';

export function isProtectedAdminQrUnit(unitId: string): boolean {
  return unitId === ADMIN_QR_UNIT_ID;
}

export type AccountEffectiveStatus =
  | 'active'
  | 'active_trial'
  | 'expiring_soon'
  | 'expired'
  | 'inactive';

export interface AuthUser {
  uid: string;
  role: UserRole;
  name: string;
  username: string;
  email: string;
  unitId: string; // "" or "unit_29_qr" for admin_qr, unit doc ID for unit accounts
  unitName: string | null; // null for admin_qr, exact unit name for unit accounts
  unitCode: string; // "ALL" for admin_qr, unit code for unit accounts
  active: boolean;
  jobRole?: string;
  jobLevel?: string;
  fullJobTitle?: string;
  allowedUnitIds?: string[];
  allowedUnitNames?: string[];
  allowedUnitCodes?: string[];
  isTrial?: boolean;
  trialStartDate?: string; // YYYY-MM-DD
  trialEndDate?: string; // YYYY-MM-DD
  lastLoginAt?: string;
}

export interface UserAccountRecord {
  uid: string;
  name: string;
  username: string;
  email: string;
  role: UserRole;
  unitId: string;
  unitName: string;
  unitCode: string;
  active: boolean;
  jobRole?: string;
  jobLevel?: string;
  fullJobTitle?: string;
  allowedUnitIds?: string[];
  allowedUnitNames?: string[];
  allowedUnitCodes?: string[];
  isTrial?: boolean;
  trialStartDate?: string; // YYYY-MM-DD
  trialEndDate?: string; // YYYY-MM-DD
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PreviewTarget {
  uid: string;
  name: string;
  username: string;
  unitId: string;
  unitName: string;
  unitCode: string;
  isTrial: boolean;
  trialEndDate?: string;
  status: AccountEffectiveStatus;
  startedAt: string;
}

export interface PreviewLogRecord {
  id: string;
  adminUid: string;
  adminEmail: string;
  targetUid: string;
  targetName: string;
  unitId: string;
  unitName: string;
  action: 'start' | 'end' | 'simulation_input';
  createdAt: string;
}

export const TRIAL_EXPIRING_SOON_DAYS = 7;
export const DEFAULT_TRIAL_EMAIL_DOMAIN = 'mhkn-trial.mayapadahospital.com';

export function resolveLoginEmailFromIdentifier(
  identifier: string,
  domain: string = DEFAULT_TRIAL_EMAIL_DOMAIN
): string {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const normalizedUser = clean.replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  if (!normalizedUser) return '';
  const cleanDomain = domain
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9.-]/g, '');
  return `${normalizedUser}@${cleanDomain || DEFAULT_TRIAL_EMAIL_DOMAIN}`;
}

export function getRoleDisplayLabel(role: UserRole): 'ADMIN' | 'UNIT' {
  return role === 'admin_qr' ? 'ADMIN' : 'UNIT';
}

export function formatDateTimeWibId(isoString?: string): string {
  if (!isoString) return 'Belum pernah';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return 'Belum pernah';
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(dt)
    .replace(/:/g, '.')} WIB`;
}

export function getTodayWibIsoDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(MIN_RISK_YEAR);
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return getTodayWibIsoDate();
  const [y, m, d] = isoDate.split('-').map((v) => Number.parseInt(v, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function isoDateToTrialEndUtc(isoDate: string): Date {
  // End of day in WIB (23:59:59+07:00 == 16:59:59Z)
  const [y, m, d] = isoDate.split('-').map((v) => Number.parseInt(v, 10));
  return new Date(Date.UTC(y, m - 1, d, 16, 59, 59));
}

export function formatTrialDateId(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—';
  const [y, m, d] = isoDate.split('-').map((v) => Number.parseInt(v, 10));
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function getTrialDaysRemaining(
  trialEndDate?: string,
  now: Date = new Date()
): number | null {
  if (!trialEndDate || !/^\d{4}-\d{2}-\d{2}$/.test(trialEndDate)) return null;
  const today = getTodayWibIsoDate(now);
  const [ty, tm, td] = today.split('-').map((v) => Number.parseInt(v, 10));
  const [ey, em, ed] = trialEndDate.split('-').map((v) => Number.parseInt(v, 10));
  const todayMs = Date.UTC(ty, tm - 1, td);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.round((endMs - todayMs) / 86_400_000);
}

export function getAccountTrialStatus(
  account: Pick<UserAccountRecord, 'active' | 'isTrial' | 'trialEndDate'>,
  now: Date = new Date()
): AccountEffectiveStatus {
  if (!account.active) return 'inactive';
  if (!account.isTrial || !account.trialEndDate) return 'active';
  const daysLeft = getTrialDaysRemaining(account.trialEndDate, now);
  if (daysLeft === null) return 'active_trial';
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= TRIAL_EXPIRING_SOON_DAYS) return 'expiring_soon';
  return 'active_trial';
}

export function isAccountTrialExpired(
  account: Pick<AuthUser, 'active' | 'isTrial' | 'trialEndDate' | 'role'>,
  now: Date = new Date()
): boolean {
  if (account.role === 'admin_qr') return false;
  return getAccountTrialStatus(account, now) === 'expired';
}

export interface RiskCategoryDef {
  id: number;
  name: RiskCategoryName;
  mhgCode: string;
  unitCode: string;
  shortLabel: string;
  description: string;
}

export interface UnitDef {
  id: number;
  docId: string;
  name: string;
  code: string;
}

export interface HospitalUnit {
  id: string;
  code: string;
  name: string;
  order: number;
  isDefault: boolean;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type RiskOriginSemester = 'S1' | 'S2';

export type RiskActiveSemesters = 'BOTH' | 'S1_ONLY' | 'S2_ONLY';

export interface SemesterEvaluation {
  severity: number | null;
  likelihood: number | null;
  status: EvaluationStatus;
  notes?: string;
}

export interface RiskItem {
  id: string;
  year: RiskYear;
  riskCodeMhg: string;
  riskCodeUnit: string;
  category: RiskCategoryName;
  description: string;
  impactDescription: string[];
  reporter: string;
  ownerPrimary: string;
  ownerUnitId?: string;
  ownerAdditional: string;
  severity: number | null; // 1-5 (null for New Risk - Semester 2)
  likelihood: number | null; // 1-5 (null for New Risk - Semester 2)
  mitigationPlan: string[];
  dueDate?: string; // YYYY-MM-DD
  dueDateMonth: string;
  isPriority: boolean;
  originSemester?: RiskOriginSemester;
  activeSemesters?: RiskActiveSemesters;
  semester1: SemesterEvaluation;
  semester2: SemesterEvaluation;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export const RISK_LEVEL_RANGES = {
  LOW: { min: 1, max: 4, label: 'Low (1–4)', color: '#16A34A' },
  MODERATE: { min: 5, max: 11, label: 'Moderate (5–11)', color: '#EAB308' },
  HIGH: { min: 12, max: 25, label: 'High (12–25)', color: '#DC2626' },
} as const;

export const RISK_CATEGORIES: RiskCategoryDef[] = [
  {
    id: 1,
    name: 'Operational',
    mhgCode: 'O',
    unitCode: 'O',
    shortLabel: 'Operational',
    description: 'Gangguan alur layanan, proses harian, dan fasilitas operasional.',
  },
  {
    id: 2,
    name: 'Clinical/Patient Safety',
    mhgCode: 'CPS',
    unitCode: 'CPS',
    shortLabel: 'Clinical / PS',
    description: 'Keselamatan pasien, mutu asuhan klinis, obat, dan tindakan medis.',
  },
  {
    id: 3,
    name: 'Strategic',
    mhgCode: 'S',
    unitCode: 'S',
    shortLabel: 'Strategic',
    description: 'Reputasi, daya saing, arah bisnis, dan layanan unggulan RS.',
  },
  {
    id: 4,
    name: 'Financial',
    mhgCode: 'F',
    unitCode: 'FIN',
    shortLabel: 'Financial',
    description: 'Pendapatan, piutang, klaim penjamin, efisiensi biaya, dan aset.',
  },
  {
    id: 5,
    name: 'Human Capital',
    mhgCode: 'HC',
    unitCode: 'HC',
    shortLabel: 'Human Capital',
    description: 'Kecukupan SDM, kompetensi staf, turnover, dan keselamatan kerja.',
  },
  {
    id: 6,
    name: 'Legal/Regulatory',
    mhgCode: 'CO',
    unitCode: 'CO',
    shortLabel: 'Legal / Reg',
    description: 'Kepatuhan regulasi, izin praktik, lisensi, dan hukum.',
  },
  {
    id: 7,
    name: 'Technology',
    mhgCode: 'IT',
    unitCode: 'IT',
    shortLabel: 'Technology',
    description: 'Keamanan data, SIMRS, infrastruktur jaringan, dan sistem digital.',
  },
  {
    id: 8,
    name: 'Hazard',
    mhgCode: 'H',
    unitCode: 'H',
    shortLabel: 'Hazard',
    description: 'Bahaya fisik, kimia, biologis, limbah medis, dan bencana.',
  },
];

/**
 * 32 Unit Kerja Resmi Mayapada Hospital Kuningan (MHKN)
 * Seluruh 32 unit awal dipertahankan utuh tanpa perubahan nama maupun kode.
 */
export const MHKN_UNITS: UnitDef[] = [
  { id: 1, docId: 'unit_01_lgl', name: 'LEGAL', code: 'LGL' },
  { id: 2, docId: 'unit_02_fmsga', name: 'FMS GA', code: 'FMSGA' },
  { id: 3, docId: 'unit_03_cssd', name: 'CSSD', code: 'CSSD' },
  { id: 4, docId: 'unit_04_fin', name: 'FINANCE', code: 'FIN' },
  { id: 5, docId: 'unit_05_rm', name: 'REKAM MEDIS', code: 'RM' },
  { id: 6, docId: 'unit_06_pr', name: 'PATIENT RELATION', code: 'PR' },
  { id: 7, docId: 'unit_07_it', name: 'IT', code: 'IT' },
  { id: 8, docId: 'unit_08_bo', name: 'BUSINESS OFFICE', code: 'BO' },
  { id: 9, docId: 'unit_09_com', name: 'COMMERCIAL', code: 'COM' },
  { id: 10, docId: 'unit_10_pha', name: 'FARMASI', code: 'PHA' },
  { id: 11, docId: 'unit_11_gizi', name: 'GIZI', code: 'GIZI' },
  { id: 12, docId: 'unit_12_med', name: 'MEDIS', code: 'MED' },
  { id: 13, docId: 'unit_13_rad', name: 'RADIOLOGI', code: 'RAD' },
  { id: 14, docId: 'unit_14_mer', name: 'REHAB MEDIK', code: 'MER' },
  { id: 15, docId: 'unit_15_int', name: 'INTENSIF', code: 'INT' },
  { id: 16, docId: 'unit_16_nq', name: 'NURSING QUALI', code: 'NQ' },
  { id: 17, docId: 'unit_17_mmck', name: 'MMCK', code: 'MMCK' },
  { id: 18, docId: 'unit_18_ldr', name: 'LDR', code: 'LDR' },
  { id: 19, docId: 'unit_19_ipd8', name: 'IPD 8', code: 'IPD8' },
  { id: 20, docId: 'unit_20_ipd7', name: 'IPD 7', code: 'IPD7' },
  { id: 21, docId: 'unit_21_ipd5', name: 'IPD 5', code: 'IPD5' },
  { id: 22, docId: 'unit_22_hd', name: 'HD', code: 'HD' },
  { id: 23, docId: 'unit_23_cath', name: 'CATHLAB', code: 'CATH' },
  { id: 24, docId: 'unit_24_ot', name: 'OT', code: 'OT' },
  { id: 25, docId: 'unit_25_igd', name: 'IGD', code: 'IGD' },
  { id: 26, docId: 'unit_26_opd', name: 'OPD', code: 'OPD' },
  { id: 27, docId: 'unit_27_pur', name: 'PURCHASING', code: 'PUR' },
  { id: 28, docId: 'unit_28_hc', name: 'HUMAN CAPITAL', code: 'HC' },
  { id: 29, docId: 'unit_29_qr', name: 'QR', code: 'QR' },
  { id: 30, docId: 'unit_30_cru', name: 'CRU', code: 'CRU' },
  { id: 31, docId: 'unit_31_lab', name: 'LABORATORIUM', code: 'LAB' },
  { id: 32, docId: 'unit_32_ppi', name: 'PPI', code: 'PPI' },
];

export const DEFAULT_HOSPITAL_UNITS: HospitalUnit[] = MHKN_UNITS.map((u) => ({
  id: u.docId,
  code: u.code,
  name: u.name,
  order: u.id,
  isDefault: true,
  active: true,
}));

export const UNIT_NAME_ALIASES: Record<string, string> = {
  lab: 'LABORATORIUM',
  laboratorium: 'LABORATORIUM',
  pr: 'PATIENT RELATION',
  'patient relation': 'PATIENT RELATION',
  hc: 'HUMAN CAPITAL',
  'human capital': 'HUMAN CAPITAL',
};

export function normalizeUnitNameKey(name?: string | null): string {
  const raw = (name ?? '').trim().toLowerCase();
  if (!raw) return '';
  const aliased = UNIT_NAME_ALIASES[raw];
  return aliased ? aliased.toLowerCase() : raw;
}

export function isSameUnitName(a?: string | null, b?: string | null): boolean {
  const na = normalizeUnitNameKey(a);
  const nb = normalizeUnitNameKey(b);
  return Boolean(na) && na === nb;
}

export function getCanonicalUnitName(name: string): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '';
  const aliased = UNIT_NAME_ALIASES[trimmed.toLowerCase()];
  if (aliased) return aliased;
  const match = MHKN_UNITS.find((u) => isSameUnitName(u.name, trimmed));
  return match ? match.name : trimmed;
}

export function expandUnitNameVariants(names: string[]): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    const canonical = getCanonicalUnitName(trimmed);
    out.add(canonical);
    if (canonical === 'LABORATORIUM') {
      out.add('Lab');
      out.add('LAB');
    } else if (canonical === 'PATIENT RELATION') {
      out.add('PR');
    } else if (canonical === 'HUMAN CAPITAL') {
      out.add('HC');
    }
  }
  return Array.from(out);
}

export const OWNER_ADDITIONAL_ALL_DEPARTMENTS = 'All Departemen';

const ALL_DEPARTMENTS_ALIASES = new Set([
  'all departemen',
  'all department',
  'all departments',
  'all unit',
  'all units',
  'semua departemen',
  'semua unit',
]);

/**
 * Memisahkan daftar Risk Owner Tambahan menjadi nama unit saja (tanpa akhiran PIC lama).
 * Mendukung status khusus "Tidak Berlaku" dan "All Departemen".
 * Tidak mengubah data asli di database; digunakan untuk tampilan, form, pencarian, dan ekspor.
 */
export function parseOwnerAdditionalUnits(raw?: string | null): {
  notApplicable: boolean;
  allDepartments: boolean;
  units: string[];
} {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) {
    return { notApplicable: false, allDepartments: false, units: [] };
  }
  const lower = cleaned.toLowerCase();
  if (lower === 'tidak berlaku') {
    return { notApplicable: true, allDepartments: false, units: [] };
  }
  if (ALL_DEPARTMENTS_ALIASES.has(lower)) {
    return { notApplicable: false, allDepartments: true, units: [] };
  }
  const delimiter = cleaned.includes(';') ? ';' : ',';
  const seen = new Set<string>();
  const units: string[] = [];

  for (const part of cleaned.split(delimiter)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // Strip legacy " — PIC Name" / " – PIC Name" / " - PIC Name" suffix if present
    const unitOnly = trimmed.split(/\s+[—–-]\s+/)[0].trim();
    if (!unitOnly) continue;
    if (ALL_DEPARTMENTS_ALIASES.has(unitOnly.toLowerCase())) {
      return { notApplicable: false, allDepartments: true, units: [] };
    }
    const canonical = getCanonicalUnitName(unitOnly);
    const key = normalizeUnitNameKey(canonical);
    if (seen.has(key)) continue;
    seen.add(key);
    units.push(canonical);
  }

  return { notApplicable: false, allDepartments: false, units };
}

/**
 * Mengembalikan teks tampilan Risk Owner Tambahan berupa nama unit saja (tanpa PIC).
 */
export function formatOwnerAdditionalUnitsOnly(raw?: string | null): string {
  const parsed = parseOwnerAdditionalUnits(raw);
  if (parsed.notApplicable) return 'Tidak Berlaku';
  if (parsed.allDepartments) return OWNER_ADDITIONAL_ALL_DEPARTMENTS;
  return parsed.units.join('; ');
}

export const DUE_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTH_ALIAS_MAP: Record<string, string> = {
  jan: 'Januari',
  januari: 'Januari',
  january: 'Januari',
  feb: 'Februari',
  februari: 'Februari',
  february: 'Februari',
  mar: 'Maret',
  maret: 'Maret',
  march: 'Maret',
  apr: 'April',
  april: 'April',
  mei: 'Mei',
  may: 'Mei',
  jun: 'Juni',
  juni: 'Juni',
  june: 'Juni',
  jul: 'Juli',
  juli: 'Juli',
  july: 'Juli',
  agu: 'Agustus',
  agt: 'Agustus',
  aug: 'Agustus',
  agustus: 'Agustus',
  august: 'Agustus',
  sep: 'September',
  sept: 'September',
  september: 'September',
  okt: 'Oktober',
  oct: 'Oktober',
  oktober: 'Oktober',
  october: 'Oktober',
  nov: 'November',
  november: 'November',
  des: 'Desember',
  dec: 'Desember',
  desember: 'Desember',
  december: 'Desember',
};

export function normalizeDueMonthName(raw?: string | null): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  const key = clean.toLowerCase().replace(/\.$/, '');
  return MONTH_ALIAS_MAP[key] ?? clean;
}

export function monthFromIsoDate(isoDate?: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length < 2) return '';
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  return DUE_MONTHS[monthIdx] ?? '';
}

export function getCategoryDef(name: RiskCategoryName): RiskCategoryDef {
  return RISK_CATEGORIES.find((c) => c.name === name) ?? RISK_CATEGORIES[0];
}

export function getUnitByName(name: string, units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS): HospitalUnit | undefined {
  return (
    units.find((u) => isSameUnitName(u.name, name)) ??
    DEFAULT_HOSPITAL_UNITS.find((u) => isSameUnitName(u.name, name))
  );
}

export function calculateScore(severity: number, likelihood: number): number {
  return severity * likelihood;
}

export function getInherentScore(
  risk: Pick<RiskItem, 'severity' | 'likelihood'>
): number | null {
  if (risk.severity === null || risk.likelihood === null) return null;
  if (!Number.isFinite(risk.severity) || !Number.isFinite(risk.likelihood)) return null;
  if (risk.severity < 1 || risk.likelihood < 1) return null;
  return risk.severity * risk.likelihood;
}

/**
 * Klasifikasi Risk Level MHKN:
 * - LOW: 1–4 (Hijau)
 * - MODERATE: 5–11 (Kuning)
 * - HIGH: 12–25 (Merah; maksimum 25 sesuai matriks 5×5 MHKN)
 */
export function getRiskGrading(score: number): RiskGrading {
  if (score >= 12) return 'HIGH';
  if (score >= 5) return 'MODERATE';
  return 'LOW';
}

export function getResidualScore(evalData: SemesterEvaluation): number | null {
  if (!hasEvalScores(evalData)) return null;
  return evalData.severity! * evalData.likelihood!;
}

export function calculateRpnPercentage(
  inherentScore: number | null,
  residualScore: number | null
): number | null {
  if (inherentScore === null || residualScore === null || inherentScore <= 0) return null;
  return Math.round(((inherentScore - residualScore) / inherentScore) * 100);
}

export function hasEvalScores(evalData: SemesterEvaluation): boolean {
  return (
    evalData.severity !== null &&
    evalData.likelihood !== null &&
    Number.isFinite(evalData.severity) &&
    Number.isFinite(evalData.likelihood) &&
    evalData.severity >= 1 &&
    evalData.likelihood >= 1
  );
}

export function isEvaluated(evalData: SemesterEvaluation): boolean {
  return (
    hasEvalScores(evalData) &&
    evalData.status !== 'Belum Dievaluasi'
  );
}

export function getRiskOriginSemester(risk: RiskItem): RiskOriginSemester {
  return risk.originSemester === 'S2' ? 'S2' : 'S1';
}

export function getRiskActiveSemesters(risk: RiskItem): RiskActiveSemesters {
  if (
    risk.activeSemesters === 'S1_ONLY' ||
    risk.activeSemesters === 'S2_ONLY' ||
    risk.activeSemesters === 'BOTH'
  ) {
    return risk.activeSemesters;
  }
  return risk.originSemester === 'S2' ? 'S2_ONLY' : 'BOTH';
}

export function isNewSemester2Risk(risk: RiskItem): boolean {
  return getRiskOriginSemester(risk) === 'S2' || getRiskActiveSemesters(risk) === 'S2_ONLY';
}

export function hasSemester2Evaluation(risk: Pick<RiskItem, 'semester2'>): boolean {
  return hasEvalScores(risk.semester2) || risk.semester2.status !== 'Belum Dievaluasi';
}

export function isVisibleInSemester(risk: RiskItem, semester: 'S1' | 'S2'): boolean {
  const active = getRiskActiveSemesters(risk);
  const origin = getRiskOriginSemester(risk);
  if (semester === 'S1') {
    return origin !== 'S2' && active !== 'S2_ONLY';
  }
  // Semester 2 includes continuing S1->S2 risks, New Risk - Semester 2,
  // and ANY existing risk that already has a Semester 2 evaluation record.
  return (
    active === 'BOTH' ||
    active === 'S2_ONLY' ||
    origin === 'S2' ||
    hasSemester2Evaluation(risk)
  );
}

export function getSemesterRelation(risk: RiskItem): 'new_s2' | 'continuing' | 's1_only' {
  if (isNewSemester2Risk(risk)) return 'new_s2';
  if (getRiskActiveSemesters(risk) === 'S1_ONLY' && !hasSemester2Evaluation(risk)) {
    return 's1_only';
  }
  return 'continuing';
}

export interface ResolvedEvaluationView {
  periodUsed: 'S1' | 'S2' | 'NONE';
  isNa: boolean;
  evalData: SemesterEvaluation | null;
  severity2: number | null;
  likelihood3: number | null;
  inherentRisk4: number | null;
  grading5: RiskGrading | null;
  rpn: number | null;
  status: EvaluationStatus | 'N/A';
  evaluated: boolean;
}

export function resolveActiveEvaluation(
  risk: RiskItem,
  period: 'ALL' | 'S1' | 'S2'
): ResolvedEvaluationView {
  const inherent = getInherentScore(risk);
  const newS2 = isNewSemester2Risk(risk);
  const hasS2Eval = hasSemester2Evaluation(risk);

  let periodUsed: 'S1' | 'S2' | 'NONE' = 'NONE';
  let evalData: SemesterEvaluation | null = null;

  if (period === 'S1') {
    if (newS2) {
      return {
        periodUsed: 'NONE',
        isNa: true,
        evalData: null,
        severity2: null,
        likelihood3: null,
        inherentRisk4: null,
        grading5: null,
        rpn: null,
        status: 'N/A',
        evaluated: false,
      };
    }
    periodUsed = 'S1';
    evalData = risk.semester1;
  } else if (period === 'S2') {
    if (!isVisibleInSemester(risk, 'S2')) {
      return {
        periodUsed: 'NONE',
        isNa: true,
        evalData: null,
        severity2: null,
        likelihood3: null,
        inherentRisk4: null,
        grading5: null,
        rpn: null,
        status: 'N/A',
        evaluated: false,
      };
    }
    if (newS2 || hasEvalScores(risk.semester2) || risk.semester2.status !== 'Belum Dievaluasi') {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else if (hasEvalScores(risk.semester1) || risk.semester1.status !== 'Belum Dievaluasi') {
      periodUsed = 'S1';
      evalData = risk.semester1;
    } else {
      periodUsed = 'S2';
      evalData = risk.semester2;
    }
  } else {
    if (newS2) {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else if (!isVisibleInSemester(risk, 'S2')) {
      periodUsed = 'S1';
      evalData = risk.semester1;
    } else if (isEvaluated(risk.semester2) || hasEvalScores(risk.semester2)) {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else if (isEvaluated(risk.semester1) || hasEvalScores(risk.semester1)) {
      periodUsed = 'S1';
      evalData = risk.semester1;
    } else if (hasS2Eval) {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else {
      periodUsed = 'S1';
      evalData = risk.semester1;
    }
  }

  const residual = evalData ? getResidualScore(evalData) : null;
  const grading5 = residual !== null ? getRiskGrading(residual) : null;
  const rpn = calculateRpnPercentage(inherent, residual);
  const evaluated = evalData ? isEvaluated(evalData) : false;

  return {
    periodUsed,
    isNa: false,
    evalData,
    severity2: evalData?.severity ?? null,
    likelihood3: evalData?.likelihood ?? null,
    inherentRisk4: residual,
    grading5,
    rpn,
    status: evalData?.status ?? 'Belum Dievaluasi',
    evaluated,
  };
}

export interface MatrixPoint {
  severity: number;
  likelihood: number;
  score: number;
  grading: RiskGrading;
  source: 'residual_s2' | 'residual_s1' | 'inherent';
}

export function resolveMatrixCoordinates(
  risk: RiskItem,
  period: 'ALL' | 'S1' | 'S2'
): MatrixPoint | null {
  if (period === 'S1' && !isVisibleInSemester(risk, 'S1')) return null;
  if (period === 'S2' && !isVisibleInSemester(risk, 'S2')) return null;

  if (period === 'S1') {
    // Semester 1 strictly uses the original Semester 1 baseline assessment (Severity × Likelihood)
    // and must NEVER be overwritten by post-mitigation residual evaluations.
    if (
      risk.severity !== null &&
      risk.likelihood !== null &&
      Number.isFinite(risk.severity) &&
      Number.isFinite(risk.likelihood) &&
      risk.severity >= 1 &&
      risk.likelihood >= 1
    ) {
      const score = calculateScore(risk.severity, risk.likelihood);
      return {
        severity: risk.severity,
        likelihood: risk.likelihood,
        score,
        grading: getRiskGrading(score),
        source: 'inherent',
      };
    }
    if (hasEvalScores(risk.semester1)) {
      const s = risk.semester1.severity!;
      const l = risk.semester1.likelihood!;
      const score = calculateScore(s, l);
      return { severity: s, likelihood: l, score, grading: getRiskGrading(score), source: 'residual_s1' };
    }
    return null;
  } else if (period === 'S2') {
    // Semester 2 uses the latest post-mitigation evaluation:
    // 1) Semester 2 evaluation (covers New Risk - Semester 2 and S1 risks re-evaluated in S2)
    // 2) Continuing S1-origin risks already evaluated in Evaluasi Semester (semester1 residual)
    // Never falls back to initial S1 inherent baseline for unevaluated risks.
    if (hasEvalScores(risk.semester2)) {
      const s = risk.semester2.severity!;
      const l = risk.semester2.likelihood!;
      const score = calculateScore(s, l);
      return { severity: s, likelihood: l, score, grading: getRiskGrading(score), source: 'residual_s2' };
    }
    if (!isNewSemester2Risk(risk) && hasEvalScores(risk.semester1)) {
      const s = risk.semester1.severity!;
      const l = risk.semester1.likelihood!;
      const score = calculateScore(s, l);
      return { severity: s, likelihood: l, score, grading: getRiskGrading(score), source: 'residual_s1' };
    }
    return null;
  } else {
    if (isVisibleInSemester(risk, 'S2') && hasEvalScores(risk.semester2)) {
      const s = risk.semester2.severity!;
      const l = risk.semester2.likelihood!;
      const score = calculateScore(s, l);
      return { severity: s, likelihood: l, score, grading: getRiskGrading(score), source: 'residual_s2' };
    }
    if (isVisibleInSemester(risk, 'S1') && hasEvalScores(risk.semester1)) {
      const s = risk.semester1.severity!;
      const l = risk.semester1.likelihood!;
      const score = calculateScore(s, l);
      return { severity: s, likelihood: l, score, grading: getRiskGrading(score), source: 'residual_s1' };
    }
  }

  // Fallback to initial inherent score ONLY for ALL when it exists (null for New Risk - Semester 2)
  if (risk.severity !== null && risk.likelihood !== null && risk.severity >= 1 && risk.likelihood >= 1) {
    const score = calculateScore(risk.severity, risk.likelihood);
    return {
      severity: risk.severity,
      likelihood: risk.likelihood,
      score,
      grading: getRiskGrading(score),
      source: 'inherent',
    };
  }

  return null;
}

export interface EffectiveRiskGrading {
  score: number;
  grading: RiskGrading;
  source: 'residual_s1' | 'residual_s2' | 'inherent';
  isNa: boolean;
}

/**
 * Resolves the effective score & grading for a risk in the requested semester period.
 * - S1: uses original Semester 1 initial assessment (never overwritten by residual evaluations).
 * - S2: uses latest post-mitigation evaluation (semester2 first, then continuing semester1 residual) & New Risk S2; never inherits S1 initial inherent baseline.
 * - ALL: uses latest active scored semester (S2 -> S1), otherwise falls back to inherent (if non-null).
 * Returns `isNa: true` when the risk does not belong to the requested semester or has no score yet.
 */
export function resolveEffectiveRiskGrading(
  risk: RiskItem,
  period: 'ALL' | 'S1' | 'S2'
): EffectiveRiskGrading {
  const point = resolveMatrixCoordinates(risk, period);
  if (!point) {
    return {
      score: 0,
      grading: 'LOW',
      source: 'inherent',
      isNa: true,
    };
  }
  return {
    score: point.score,
    grading: point.grading,
    source: point.source,
    isNa: false,
  };
}

/**
 * Compares two Risk Code strings numerically by trailing sequence (001, 002, ..., 009, 010),
 * breaking ties naturally with locale numeric comparison.
 */
export function compareRiskCodeStrings(
  codeA: string,
  codeB: string,
  dir: 'asc' | 'desc' = 'asc'
): number {
  const seqA = parseRiskCodeSeq(codeA);
  const seqB = parseRiskCodeSeq(codeB);
  const sign = dir === 'asc' ? 1 : -1;

  if (seqA !== null && seqB !== null && seqA !== seqB) {
    return (seqA - seqB) * sign;
  }

  return codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: 'base' }) * sign;
}

export function compareRisksByCode(
  a: Pick<RiskItem, 'riskCodeMhg' | 'riskCodeUnit'>,
  b: Pick<RiskItem, 'riskCodeMhg' | 'riskCodeUnit'>,
  dir: 'asc' | 'desc' = 'asc',
  field: 'mhg' | 'unit' = 'mhg'
): number {
  const primaryA = field === 'unit' ? a.riskCodeUnit : a.riskCodeMhg;
  const primaryB = field === 'unit' ? b.riskCodeUnit : b.riskCodeMhg;
  const primaryCmp = compareRiskCodeStrings(primaryA, primaryB, dir);
  if (primaryCmp !== 0) return primaryCmp;

  const secondaryA = field === 'unit' ? a.riskCodeMhg : a.riskCodeUnit;
  const secondaryB = field === 'unit' ? b.riskCodeMhg : b.riskCodeUnit;
  return compareRiskCodeStrings(secondaryA, secondaryB, dir);
}

export type MatrixLegendLevel = 'Catastrophic' | 'Unacceptable' | 'Undesirable' | 'Acceptable' | 'Desirable';

export function getMatrixCellLegendLevel(severity: number, likelihood: number): MatrixLegendLevel {
  if ((severity === 5 && likelihood >= 4) || (severity === 4 && likelihood >= 4)) return 'Catastrophic';
  if ((severity === 5 && likelihood === 3) || (severity === 3 && likelihood >= 4) || (severity === 2 && likelihood === 5)) return 'Unacceptable';
  if ((severity === 5 && likelihood === 2) || (severity === 4 && (likelihood === 2 || likelihood === 3)) || (severity === 3 && (likelihood === 2 || likelihood === 3)) || (severity === 2 && (likelihood === 3 || likelihood === 4))) return 'Undesirable';
  if ((severity === 5 && likelihood === 1) || (severity === 4 && likelihood === 1) || (severity === 2 && likelihood === 2) || (severity === 1 && likelihood >= 4)) return 'Acceptable';
  return 'Desirable';
}

export function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

export function parseRiskCodeSeq(code?: string | null): number | null {
  if (!code) return null;
  const trimmed = code.trim();
  const match = trimmed.match(/\.(\d+)$/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isInteger(num) || num < 1 || num > 999999) return null;
  return num;
}

export function normalizeUsedSeqs(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const valid: number[] = [];
  for (const item of raw) {
    const n = typeof item === 'number' ? item : Number.parseInt(String(item), 10);
    if (Number.isInteger(n) && n >= 1 && n <= 999999) {
      valid.push(n);
    }
  }
  valid.sort((a, b) => a - b);
  return valid;
}

export function findSmallestAvailableSeq(usedSeqs: Iterable<number>): number {
  const occupied = new Set<number>();
  for (const s of usedSeqs) {
    if (Number.isInteger(s) && s >= 1) {
      occupied.add(s);
    }
  }
  let candidate = 1;
  while (occupied.has(candidate)) {
    candidate++;
  }
  return candidate;
}

export function addSeqToList(usedSeqs: number[], seq: number): number[] {
  const next = [...usedSeqs];
  if (Number.isInteger(seq) && seq >= 1 && seq <= 999999) {
    next.push(seq);
  }
  next.sort((a, b) => a - b);
  return next;
}

export function removeOneSeqFromList(usedSeqs: number[], seq: number): number[] {
  const idx = usedSeqs.indexOf(seq);
  if (idx === -1) return [...usedSeqs];
  const next = [...usedSeqs];
  next.splice(idx, 1);
  next.sort((a, b) => a - b);
  return next;
}

export function getMaxSeqOrZero(usedSeqs: number[]): number {
  if (usedSeqs.length === 0) return 0;
  let maxVal = 0;
  for (const s of usedSeqs) {
    if (Number.isInteger(s) && s > maxVal) maxVal = s;
  }
  return maxVal;
}

const GRADING_LEVEL_RANK: Record<RiskGrading, number> = {
  LOW: 1,
  MODERATE: 2,
  HIGH: 3,
};

/**
 * Automatically derives evaluation status from grading comparison (Semester 1 baseline vs evaluated grading):
 * - Closed: preserved (admin-controlled lock)
 * - Not scored yet (null): 'Belum Dievaluasi'
 * - Evaluated grading reaches LOW (1–4): 'Done'
 * - Evaluated grading INCREASES compared to baseline (LOW->MOD, MOD->HIGH, LOW->HIGH): 'Not Yet'
 * - Evaluated grading DECREASES without reaching LOW (e.g. HIGH->MOD) or stays non-LOW: 'On Progress'
 */
export function deriveEvaluationStatusFromGrading(
  baselineGrading: RiskGrading | null,
  evaluatedGrading: RiskGrading | null,
  currentStatus?: EvaluationStatus
): EvaluationStatus {
  if (currentStatus === 'Closed') return 'Closed';
  if (evaluatedGrading === null) return 'Belum Dievaluasi';
  if (evaluatedGrading === 'LOW') return 'Done';
  if (
    baselineGrading !== null &&
    GRADING_LEVEL_RANK[evaluatedGrading] > GRADING_LEVEL_RANK[baselineGrading]
  ) {
    return 'Not Yet';
  }
  return 'On Progress';
}

/**
 * Resolves the baseline grading to compare an evaluation against:
 * - For Semester 2: compares against Semester 1 evaluated residual grading when available,
 *   otherwise falls back to original Semester 1 initial assessment.
 *   For New Risk - Semester 2 (no S1 assessment), returns null.
 * - For Semester 1: compares against initial Inherent Risk grading.
 */
export function getBaselineGradingForEvaluation(
  risk: RiskItem,
  semester: 'semester1' | 'semester2'
): RiskGrading | null {
  if (semester === 'semester2') {
    if (isNewSemester2Risk(risk)) return null;
    const s1Residual = getResidualScore(risk.semester1);
    if (s1Residual !== null) return getRiskGrading(s1Residual);
    const s1 = resolveEffectiveRiskGrading(risk, 'S1');
    return s1.isNa ? null : s1.grading;
  }
  const inherent = getInherentScore(risk);
  return inherent !== null ? getRiskGrading(inherent) : null;
}

export function getMhgCounterId(year: RiskYear, categoryMhgCode: string): string {
  return `mhg_${year}_${categoryMhgCode.trim().toUpperCase()}`;
}

export function getUnitCounterId(
  year: RiskYear,
  unitCode: string,
  categoryCode: string
): string {
  return `unit_${year}_${unitCode.trim().toUpperCase()}_${categoryCode.trim().toUpperCase()}`;
}

export function doesRiskBelongToUnit(
  risk: Pick<RiskItem, 'ownerPrimary' | 'ownerUnitId' | 'riskCodeUnit'>,
  unit: Pick<HospitalUnit, 'id' | 'name' | 'code'>
): boolean {
  if (risk.ownerUnitId && risk.ownerUnitId === unit.id) return true;
  if (isSameUnitName(risk.ownerPrimary, unit.name)) return true;
  const codePrefix = `${unit.code.trim().toUpperCase()}.KN.`;
  return Boolean(risk.riskCodeUnit && risk.riskCodeUnit.trim().toUpperCase().startsWith(codePrefix));
}

export function doesRiskMatchUnitAndCategory(
  risk: Pick<RiskItem, 'ownerPrimary' | 'ownerUnitId' | 'riskCodeUnit' | 'category'>,
  unit: Pick<HospitalUnit, 'id' | 'name' | 'code'>,
  categoryName: RiskCategoryName
): boolean {
  return doesRiskBelongToUnit(risk, unit) && risk.category === categoryName;
}

export function generateNextRiskCodes(
  existingRisks: RiskItem[],
  year: RiskYear,
  unitName: string,
  categoryName: RiskCategoryName,
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS
): { riskCodeMhg: string; riskCodeUnit: string } {
  const cat = getCategoryDef(categoryName);
  const unit = getUnitByName(unitName, units) ?? DEFAULT_HOSPITAL_UNITS[0];

  const yearRisks = existingRisks.filter((r) => r.year === year);

  // Global hospital-wide MHG sequence per year AND independent per 8 risk categories (each starts at 001)
  const mhgUsedSeqs: number[] = [];
  for (const r of yearRisks) {
    if (r.category === categoryName) {
      const seq = parseRiskCodeSeq(r.riskCodeMhg);
      if (seq !== null) mhgUsedSeqs.push(seq);
    }
  }

  // Independent per-unit AND per-category sequence (each unit + each of 8 categories starts at 001)
  const unitUsedSeqs: number[] = [];
  for (const r of yearRisks) {
    if (doesRiskMatchUnitAndCategory(r, unit, categoryName)) {
      const seq = parseRiskCodeSeq(r.riskCodeUnit);
      if (seq !== null) unitUsedSeqs.push(seq);
    }
  }

  const nextMhgSeq = findSmallestAvailableSeq(mhgUsedSeqs);
  const nextUnitSeq = findSmallestAvailableSeq(unitUsedSeqs);

  return {
    riskCodeMhg: `MHG/KN.${cat.mhgCode}.${pad3(nextMhgSeq)}`,
    riskCodeUnit: `${unit.code}.KN.${cat.unitCode}.${pad3(nextUnitSeq)}`,
  };
}

// ============================================================================
// Job Roles, Job Levels & 32-Unit Hierarchical Division Grouping
// ============================================================================
export interface JobRoleOption {
  value: string;
  label: string;
  shortPrefix: string;
}

export const JOB_ROLE_OPTIONS: JobRoleOption[] = [
  { value: 'Direktur', label: 'Direktur', shortPrefix: 'Direktur' },
  { value: 'Kepala Divisi', label: 'Kepala Divisi', shortPrefix: 'Kadiv' },
  { value: 'Kepala Departemen', label: 'Kepala Departemen', shortPrefix: 'Kadep' },
  { value: 'Kepala Unit', label: 'Kepala Unit', shortPrefix: 'Kanit' },
  {
    value: 'Staff Pelaksana / Penanggung Jawab',
    label: 'Staff Pelaksana / Penanggung Jawab',
    shortPrefix: 'Staff / PJ',
  },
];

export function buildDefaultJobTitle(jobRole: string, primaryUnitName: string): string {
  const found = JOB_ROLE_OPTIONS.find((opt) => opt.value === jobRole);
  const prefix = found?.shortPrefix ?? jobRole.trim();
  const unit = primaryUnitName.trim();
  if (!unit) return prefix;
  return `${prefix} ${unit}`.trim();
}

export interface UnitDivisionGroup {
  id: string;
  label: string;
  unitIds: string[];
}

/**
 * Pengelompokan hierarki 32 unit resmi MHKN tanpa mengubah ID, nama, maupun kode unit.
 */
export const MHKN_UNIT_DIVISIONS: UnitDivisionGroup[] = [
  {
    id: 'medical',
    label: 'Medical',
    unitIds: ['unit_12_med', 'unit_17_mmck', 'unit_23_cath', 'unit_24_ot', 'unit_26_opd'],
  },
  {
    id: 'ancillary',
    label: 'Ancillary',
    unitIds: ['unit_03_cssd', 'unit_05_rm', 'unit_10_pha', 'unit_11_gizi', 'unit_13_rad', 'unit_14_mer', 'unit_31_lab'],
  },
  {
    id: 'nursing',
    label: 'Nursing',
    unitIds: [
      'unit_15_int',
      'unit_16_nq',
      'unit_18_ldr',
      'unit_19_ipd8',
      'unit_20_ipd7',
      'unit_21_ipd5',
      'unit_22_hd',
      'unit_25_igd',
    ],
  },
  {
    id: 'komite',
    label: 'Komite & Mutu (QR)',
    unitIds: ['unit_29_qr', 'unit_32_ppi'],
  },
  {
    id: 'management',
    label: 'Operasional, Keuangan & Support',
    unitIds: [
      'unit_01_lgl',
      'unit_02_fmsga',
      'unit_04_fin',
      'unit_06_pr',
      'unit_07_it',
      'unit_08_bo',
      'unit_09_com',
      'unit_27_pur',
      'unit_28_hc',
      'unit_30_cru',
    ],
  },
];

export function getUnitDivisionGroup(unitId: string): UnitDivisionGroup {
  return (
    MHKN_UNIT_DIVISIONS.find((d) => d.unitIds.includes(unitId)) ?? {
      id: 'management',
      label: 'Operasional, Keuangan & Support',
      unitIds: [],
    }
  );
}

export function getGroupedUnitsByDivision(units: HospitalUnit[]): Array<{
  id: string;
  label: string;
  units: HospitalUnit[];
}> {
  const byId = new Map(units.map((u) => [u.id, u]));
  const used = new Set<string>();
  const groups = MHKN_UNIT_DIVISIONS.map((div) => {
    const items = div.unitIds
      .map((id) => byId.get(id))
      .filter((u): u is HospitalUnit => Boolean(u));
    items.forEach((u) => used.add(u.id));
    return { id: div.id, label: div.label, units: items };
  }).filter((g) => g.units.length > 0);

  const leftovers = units.filter((u) => !used.has(u.id));
  if (leftovers.length > 0) {
    groups.push({ id: 'other', label: 'Unit Lainnya', units: leftovers });
  }
  return groups;
}

