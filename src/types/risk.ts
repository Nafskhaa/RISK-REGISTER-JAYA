export type RiskYear = number;

export const MIN_RISK_YEAR = 2026;
export const DEFAULT_RISK_YEARS: number[] = [2026, 2027, 2028, 2029, 2030];

export function getAvailableRiskYears(
  risks: Array<{ year: number }>,
  extraYears: number[] = []
): number[] {
  const set = new Set<number>([...DEFAULT_RISK_YEARS, ...extraYears]);
  for (const r of risks) {
    if (typeof r.year === 'number' && Number.isInteger(r.year) && r.year >= MIN_RISK_YEAR) {
      set.add(r.year);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export type RiskGrading = 'LOW' | 'MODERATE' | 'HIGH';

export type EvaluationStatus = 'Done' | 'On Progress' | 'Belum Dievaluasi' | 'Closed';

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

export interface DatabaseSyncConfig {
  gasWebAppUrl: string;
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
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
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
  severity: number; // 1-5
  likelihood: number; // 1-5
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
  { id: 6, docId: 'unit_06_pr', name: 'PR', code: 'PR' },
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
  { id: 28, docId: 'unit_28_hc', name: 'HC', code: 'HC' },
  { id: 29, docId: 'unit_29_qr', name: 'QR', code: 'QR' },
  { id: 30, docId: 'unit_30_cru', name: 'CRU', code: 'CRU' },
  { id: 31, docId: 'unit_31_lab', name: 'Lab', code: 'LAB' },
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

export function normalizeUnitNameKey(name?: string | null): string {
  return (name ?? '').trim().toLowerCase();
}

export function isSameUnitName(a?: string | null, b?: string | null): boolean {
  const na = normalizeUnitNameKey(a);
  const nb = normalizeUnitNameKey(b);
  return Boolean(na) && na === nb;
}

export function getCanonicalUnitName(name: string): string {
  const match = MHKN_UNITS.find((u) => isSameUnitName(u.name, name));
  return match ? match.name : name.trim();
}

export function expandUnitNameVariants(names: string[]): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    const canonical = getCanonicalUnitName(trimmed);
    out.add(canonical);
    if (canonical === 'Lab') {
      out.add('LAB');
    }
  }
  return Array.from(out);
}

/**
 * Memisahkan daftar Risk Owner Tambahan menjadi nama unit saja (tanpa akhiran PIC lama).
 * Tidak mengubah data asli di database; digunakan untuk tampilan, form, pencarian, dan ekspor.
 */
export function parseOwnerAdditionalUnits(raw?: string | null): {
  notApplicable: boolean;
  units: string[];
} {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) {
    return { notApplicable: false, units: [] };
  }
  if (cleaned.toLowerCase() === 'tidak berlaku') {
    return { notApplicable: true, units: [] };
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
    const key = unitOnly.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    units.push(unitOnly);
  }

  return { notApplicable: false, units };
}

/**
 * Mengembalikan teks tampilan Risk Owner Tambahan berupa nama unit saja (tanpa PIC).
 */
export function formatOwnerAdditionalUnitsOnly(raw?: string | null): string {
  const parsed = parseOwnerAdditionalUnits(raw);
  if (parsed.notApplicable) return 'Tidak Berlaku';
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
  if (evalData.severity === null || evalData.likelihood === null) return null;
  return evalData.severity * evalData.likelihood;
}

export function calculateRpnPercentage(
  inherentScore: number,
  residualScore: number | null
): number | null {
  if (residualScore === null || inherentScore <= 0) return null;
  return Math.round(((inherentScore - residualScore) / inherentScore) * 100);
}

export function isEvaluated(evalData: SemesterEvaluation): boolean {
  return (
    evalData.severity !== null &&
    evalData.likelihood !== null &&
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

export function isVisibleInSemester(risk: RiskItem, semester: 'S1' | 'S2'): boolean {
  const active = getRiskActiveSemesters(risk);
  const origin = getRiskOriginSemester(risk);
  if (semester === 'S1') {
    return origin !== 'S2' && active !== 'S2_ONLY';
  }
  // Semester 2 includes continuing S1->S2 risks and New Risk - Semester 2
  return active === 'BOTH' || active === 'S2_ONLY' || origin === 'S2';
}

export function getSemesterRelation(risk: RiskItem): 'new_s2' | 'continuing' | 's1_only' {
  if (isNewSemester2Risk(risk)) return 'new_s2';
  if (getRiskActiveSemesters(risk) === 'S1_ONLY') return 's1_only';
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
  const inherent = calculateScore(risk.severity, risk.likelihood);
  const newS2 = isNewSemester2Risk(risk);
  const activeSem = getRiskActiveSemesters(risk);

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
    if (activeSem === 'S1_ONLY') {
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
    periodUsed = 'S2';
    evalData = risk.semester2;
  } else {
    if (newS2) {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else if (activeSem === 'S1_ONLY') {
      periodUsed = 'S1';
      evalData = risk.semester1;
    } else if (isEvaluated(risk.semester2)) {
      periodUsed = 'S2';
      evalData = risk.semester2;
    } else if (isEvaluated(risk.semester1)) {
      periodUsed = 'S1';
      evalData = risk.semester1;
    } else if (risk.semester2.status !== 'Belum Dievaluasi') {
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
    if (isEvaluated(risk.semester1) && risk.semester1.severity !== null && risk.semester1.likelihood !== null) {
      const score = calculateScore(risk.semester1.severity, risk.semester1.likelihood);
      return { severity: risk.semester1.severity, likelihood: risk.semester1.likelihood, score, grading: getRiskGrading(score), source: 'residual_s1' };
    }
  } else if (period === 'S2') {
    if (isEvaluated(risk.semester2) && risk.semester2.severity !== null && risk.semester2.likelihood !== null) {
      const score = calculateScore(risk.semester2.severity, risk.semester2.likelihood);
      return { severity: risk.semester2.severity, likelihood: risk.semester2.likelihood, score, grading: getRiskGrading(score), source: 'residual_s2' };
    }
  } else {
    if (isVisibleInSemester(risk, 'S2') && isEvaluated(risk.semester2) && risk.semester2.severity !== null && risk.semester2.likelihood !== null) {
      const score = calculateScore(risk.semester2.severity, risk.semester2.likelihood);
      return { severity: risk.semester2.severity, likelihood: risk.semester2.likelihood, score, grading: getRiskGrading(score), source: 'residual_s2' };
    }
    if (isVisibleInSemester(risk, 'S1') && isEvaluated(risk.semester1) && risk.semester1.severity !== null && risk.semester1.likelihood !== null) {
      const score = calculateScore(risk.semester1.severity, risk.semester1.likelihood);
      return { severity: risk.semester1.severity, likelihood: risk.semester1.likelihood, score, grading: getRiskGrading(score), source: 'residual_s1' };
    }
  }

  const score = calculateScore(risk.severity, risk.likelihood);
  return { severity: risk.severity, likelihood: risk.likelihood, score, grading: getRiskGrading(score), source: 'inherent' };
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

  const mhgPrefix = `MHG/KN.${cat.mhgCode}.`;
  let maxMhgSeq = 0;
  for (const r of yearRisks) {
    if (r.riskCodeMhg.startsWith(mhgPrefix)) {
      const seqPart = Number.parseInt(r.riskCodeMhg.slice(mhgPrefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxMhgSeq) {
        maxMhgSeq = seqPart;
      }
    }
  }

  const unitPrefix = `${unit.code}.KN.${cat.unitCode}.`;
  let maxUnitSeq = 0;
  for (const r of yearRisks) {
    if (r.riskCodeUnit.startsWith(unitPrefix)) {
      const seqPart = Number.parseInt(r.riskCodeUnit.slice(unitPrefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxUnitSeq) {
        maxUnitSeq = seqPart;
      }
    }
  }

  return {
    riskCodeMhg: `${mhgPrefix}${pad3(maxMhgSeq + 1)}`,
    riskCodeUnit: `${unitPrefix}${pad3(maxUnitSeq + 1)}`,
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

