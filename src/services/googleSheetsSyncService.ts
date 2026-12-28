import {
  AuthUser,
  DEFAULT_HOSPITAL_UNITS,
  DatabaseSyncConfig,
  EvaluationStatus,
  HospitalUnit,
  LEGACY_MIN_RISK_YEAR,
  MAX_RISK_YEAR,
  MIN_RISK_YEAR,
  RISK_CATEGORIES,
  RiskActiveSemesters,
  RiskAuditLogRecord,
  RiskCategoryName,
  RiskItem,
  RiskOriginSemester,
  SemesterEvaluation,
  UserAccountRecord,
  getCanonicalUnitName,
  getCategoryDef,
  getUnitByName,
  isSameUnitName,
  monthFromIsoDate,
  normalizeDueMonthName,
} from '../types/risk';
import {
  ensureRiskCountersInitializedForYears,
  fetchRiskTombstones,
  isValidGasWebAppUrl,
  saveSyncConfig,
  upsertRiskFromGoogleSheets,
} from './firestoreService';
import { buildSyncPayload } from '../utils/gasTemplates';
import { formatFriendlyError } from '../utils/firestoreErrors';

const RETRY_QUEUE_STORAGE_KEY = 'mhkn_gas_sync_queue_v1';
const LOCAL_TOMBSTONES_STORAGE_KEY = 'mhkn_deleted_risk_tombstones_v1';
const SYNC_LOGS_STORAGE_KEY = 'mhkn_gas_sync_logs_v1';

export interface GasSyncLogEntry {
  id: string;
  timeWib: string;
  action: string;
  ok: boolean;
  message: string;
  txId?: string;
}

export interface QueuedGasSyncTransaction {
  txId: string;
  action: 'sync' | 'upsert_risk' | 'delete_risk';
  riskId?: string;
  actorScope: 'admin_qr' | 'unit';
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface PulledSheetRiskRaw {
  id?: string;
  year?: number | string;
  relation?: string;
  riskCodeMhg?: string;
  riskCodeUnit?: string;
  category?: string;
  description?: string;
  impactDescription?: string | string[];
  reporter?: string;
  ownerPrimary?: string;
  ownerAdditional?: string;
  severity?: number | string | null;
  likelihood?: number | string | null;
  inherent?: number | string | null;
  grading?: string;
  mitigationPlan?: string | string[];
  dueDate?: string;
  dueDateMonth?: string;
  isPriority?: boolean | string;
  sem1S?: number | string | null;
  sem1L?: number | string | null;
  sem1Status?: string;
  sem1Notes?: string;
  sem2S?: number | string | null;
  sem2L?: number | string | null;
  sem2Status?: string;
  sem2Notes?: string;
  updatedAt?: string;
}

export interface ReconcileFromSheetsResult {
  ok: boolean;
  version?: string;
  totalInSheets: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  skippedTombstonedCount: number;
  purgedFromSheetsCount: number;
  importedYears: number[];
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  timeWib: string;
  error?: string;
}

// In-memory cache of GAS backend version per URL so unit accounts never call partial payloads against v2.0
const gasVersionCache = new Map<string, { version: string; checkedAt: number }>();
const listeners = new Set<() => void>();

function notifySyncListeners() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeGasSyncStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function nowWibString(): string {
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(new Date())
      .replace(/:/g, '.') + ' WIB'
  );
}

export function createSyncTxId(prefix: 'create' | 'update' | 'delete' | 'sync' | 'eval' | 'prio'): string {
  return `tx_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ============================================================================
// Persistent Local Stores (Retry Queue, Tombstones, Sync Logs)
// ============================================================================
function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/sandbox storage errors
  }
}

export function getSyncLogs(): GasSyncLogEntry[] {
  const list = safeReadStorage<GasSyncLogEntry[]>(SYNC_LOGS_STORAGE_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function appendGasSyncLog(
  action: string,
  ok: boolean,
  message: string,
  txId?: string
): GasSyncLogEntry {
  const entry: GasSyncLogEntry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timeWib: nowWibString(),
    action,
    ok,
    message,
    txId,
  };
  const next = [entry, ...getSyncLogs()].slice(0, 40);
  safeWriteStorage(SYNC_LOGS_STORAGE_KEY, next);
  notifySyncListeners();
  return entry;
}

export function getLocalTombstoneIds(): string[] {
  const list = safeReadStorage<string[]>(LOCAL_TOMBSTONES_STORAGE_KEY, []);
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string' && id.trim().length > 0) : [];
}

export function addLocalTombstoneIds(ids: string[]): string[] {
  const merged = Array.from(
    new Set([
      ...getLocalTombstoneIds(),
      ...ids.map((id) => String(id || '').trim()).filter(Boolean),
    ])
  ).slice(-500);
  safeWriteStorage(LOCAL_TOMBSTONES_STORAGE_KEY, merged);
  notifySyncListeners();
  return merged;
}

export function removeLocalTombstoneId(id: string): void {
  const clean = String(id || '').trim();
  if (!clean) return;
  const filtered = getLocalTombstoneIds().filter((x) => x !== clean);
  safeWriteStorage(LOCAL_TOMBSTONES_STORAGE_KEY, filtered);
  notifySyncListeners();
}

export function getSyncRetryQueue(): QueuedGasSyncTransaction[] {
  const list = safeReadStorage<QueuedGasSyncTransaction[]>(RETRY_QUEUE_STORAGE_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function enqueueFailedSyncTransaction(tx: QueuedGasSyncTransaction): QueuedGasSyncTransaction[] {
  const current = getSyncRetryQueue();
  const filtered = current.filter((item) => {
    if (item.txId === tx.txId) return false;
    // If same riskId already queued, keep only the latest authoritative mutation
    // (a delete supersedes any queued upsert for that riskId; a newer upsert supersedes an older upsert)
    if (tx.riskId && item.riskId === tx.riskId) {
      if (tx.action === 'delete_risk') return false;
      if (tx.action === 'upsert_risk' && item.action === 'upsert_risk') return false;
    }
    // If a full sync is queued, replace older full sync entries
    if (tx.action === 'sync' && item.action === 'sync') return false;
    return true;
  });
  const next = [...filtered, tx].slice(-50);
  safeWriteStorage(RETRY_QUEUE_STORAGE_KEY, next);
  notifySyncListeners();
  return next;
}

export function removeQueuedTransaction(txId: string, riskId?: string): void {
  const current = getSyncRetryQueue();
  const next = current.filter((item) => {
    if (item.txId === txId) return false;
    if (riskId && item.riskId === riskId && item.action === 'upsert_risk') return false;
    return true;
  });
  if (next.length !== current.length) {
    safeWriteStorage(RETRY_QUEUE_STORAGE_KEY, next);
    notifySyncListeners();
  }
}

export function clearSyncRetryQueue(): void {
  safeWriteStorage(RETRY_QUEUE_STORAGE_KEY, []);
  notifySyncListeners();
}

// ============================================================================
// Normalization & Parsing Helpers for Two-Way Pull from Google Sheets
// ============================================================================
export function parseNumberedTextToArray(raw: string | string[] | undefined | null): string[] {
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s ?? '').trim()).filter(Boolean);
  }
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!text || text === '-' || text.toLowerCase() === 'tidak berlaku') return [];

  const lines = text.split('\n');
  const items: string[] = [];
  let current = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const topMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (topMatch) {
      if (current) items.push(current.trim());
      current = topMatch[2].trim();
    } else if (current) {
      current += `\n${rawLine.trimEnd()}`;
    } else {
      current = trimmed;
    }
  }
  if (current) items.push(current.trim());
  return items.filter(Boolean);
}

export function normalizeSheetDateToIso(raw: unknown, fallbackYear: number): string {
  const str = String(raw ?? '').trim();
  if (!str) return `${fallbackYear}-06-30`;

  // Already YYYY-MM-DD or ISO timestamp
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    return `${dmyMatch[3]}-${mm}-${dd}`;
  }

  // JS Date string fallback
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    if (y >= 2020 && y <= MAX_RISK_YEAR) {
      return `${y}-${m}-${d}`;
    }
  }

  return `${fallbackYear}-06-30`;
}

function parseOptionalScore1To5(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim().toUpperCase();
  if (!s || s === 'N/A' || s === '-') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < 1 || rounded > 5) return null;
  return rounded;
}

function normalizeEvalStatus(raw: unknown): EvaluationStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'done' || s === 'selesai') return 'Done';
  if (s === 'on progress' || s === 'in progress' || s === 'proses') return 'On Progress';
  if (s === 'not yet' || s === 'belum dilaksanakan') return 'Not Yet';
  if (s === 'closed' || s === 'ditutup') return 'Closed';
  return 'Belum Dievaluasi';
}

function normalizeCategoryName(raw: unknown): RiskCategoryName {
  const target = String(raw ?? '').trim().toLowerCase();
  const matched = RISK_CATEGORIES.find(
    (c) =>
      c.name.toLowerCase() === target ||
      c.mhgCode.toLowerCase() === target ||
      c.unitCode.toLowerCase() === target
  );
  if (matched) return matched.name;
  if (target.includes('patient') || target.includes('clinical')) return 'Clinical/Patient Safety';
  if (target.includes('legal') || target.includes('regulat') || target.includes('compliance')) {
    return 'Legal/Regulatory';
  }
  if (target.includes('finan')) return 'Financial';
  if (target.includes('strat')) return 'Strategic';
  if (target.includes('tech')) return 'Technology';
  if (target.includes('human')) return 'Human Capital';
  if (target.includes('hazard')) return 'Hazard';
  return 'Operational';
}

/**
 * Converts a raw row pulled from Google Sheets (`Risks_Master`) into a fully normalized RiskItem,
 * preserving its exact original `id`, `year` (including legacy 2026 & 2028 rows), codes, and S1/S2 data.
 */
export function parsePulledSheetRisk(
  raw: PulledSheetRiskRaw,
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS
): RiskItem | null {
  const id = String(raw.id ?? '').trim();
  const description = String(raw.description ?? '').trim();
  if (!id || description.length < 3) return null;

  const parsedYear = Number(raw.year);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= LEGACY_MIN_RISK_YEAR && parsedYear <= MAX_RISK_YEAR
      ? parsedYear
      : MIN_RISK_YEAR;

  const relationStr = String(raw.relation ?? '').trim().toLowerCase();
  const gradingStr = String(raw.grading ?? '').trim().toUpperCase();
  const isNewS2 =
    relationStr.includes('new risk') ||
    relationStr.includes('khusus semester 2') ||
    (gradingStr === 'N/A' && raw.severity === null && raw.likelihood === null);
  const isS1Only = !isNewS2 && relationStr.includes('hanya semester 1');

  const originSemester: RiskOriginSemester = isNewS2 ? 'S2' : 'S1';
  const activeSemesters: RiskActiveSemesters = isNewS2
    ? 'S2_ONLY'
    : isS1Only
    ? 'S1_ONLY'
    : 'BOTH';

  const category = normalizeCategoryName(raw.category);
  const canonicalOwner = getCanonicalUnitName(String(raw.ownerPrimary ?? '').trim()) || 'IT';
  const matchedUnit =
    units.find((u) => isSameUnitName(u.name, canonicalOwner)) ??
    getUnitByName(canonicalOwner, units) ??
    units[0] ??
    DEFAULT_HOSPITAL_UNITS[0];

  const catDef = getCategoryDef(category);
  const riskCodeMhg =
    String(raw.riskCodeMhg ?? '').trim() || `MHG/KN.${catDef.mhgCode}.001`;
  const riskCodeUnit =
    String(raw.riskCodeUnit ?? '').trim() || `${matchedUnit.code}.KN.${catDef.unitCode}.001`;

  const dueDate = normalizeSheetDateToIso(raw.dueDate, year);
  const dueDateMonth =
    normalizeDueMonthName(String(raw.dueDateMonth ?? '').trim()) ||
    monthFromIsoDate(dueDate) ||
    'Juni';

  const impacts = parseNumberedTextToArray(raw.impactDescription);
  const mitigations = parseNumberedTextToArray(raw.mitigationPlan);

  const severity = isNewS2 ? null : (parseOptionalScore1To5(raw.severity) ?? 3);
  const likelihood = isNewS2 ? null : (parseOptionalScore1To5(raw.likelihood) ?? 2);

  const sem1: SemesterEvaluation = isNewS2
    ? { severity: null, likelihood: null, status: 'Belum Dievaluasi', notes: '' }
    : {
        severity: parseOptionalScore1To5(raw.sem1S),
        likelihood: parseOptionalScore1To5(raw.sem1L),
        status: normalizeEvalStatus(raw.sem1Status),
        notes: String(raw.sem1Notes ?? '').trim(),
      };

  const sem2: SemesterEvaluation = {
    severity: parseOptionalScore1To5(raw.sem2S),
    likelihood: parseOptionalScore1To5(raw.sem2L),
    status: normalizeEvalStatus(raw.sem2Status),
    notes: String(raw.sem2Notes ?? '').trim(),
  };

  const rawPriority = raw.isPriority;
  const isPriority =
    typeof rawPriority === 'boolean'
      ? rawPriority
      : String(rawPriority ?? '').trim().toUpperCase() === 'YA' ||
        String(rawPriority ?? '').trim().toUpperCase() === 'TRUE';

  const rawOwnerAdd = String(raw.ownerAdditional ?? '').trim();
  const ownerAdditional =
    !rawOwnerAdd || rawOwnerAdd === '-' ? 'Tidak Berlaku' : rawOwnerAdd;

  const updatedAtRaw = String(raw.updatedAt ?? '').trim();
  const updatedAt =
    updatedAtRaw && !Number.isNaN(new Date(updatedAtRaw).getTime())
      ? new Date(updatedAtRaw).toISOString()
      : new Date().toISOString();

  return {
    id,
    year,
    riskCodeMhg,
    riskCodeUnit,
    category,
    description,
    impactDescription: impacts.length > 0 ? impacts : ['Dampak risiko tercatat dari Google Sheets.'],
    reporter: String(raw.reporter ?? '').trim() || matchedUnit.name,
    ownerPrimary: matchedUnit.name,
    ownerUnitId: matchedUnit.id,
    ownerAdditional,
    severity,
    likelihood,
    mitigationPlan:
      mitigations.length > 0 ? mitigations : ['Monitoring dan tindak lanjut mitigasi oleh unit terkait.'],
    dueDate,
    dueDateMonth,
    isPriority,
    originSemester,
    activeSemesters,
    semester1: sem1,
    semester2: sem2,
    createdAt: updatedAt,
    updatedAt,
  };
}

/**
 * Compares an existing Firestore RiskItem against a pulled Google Sheets RiskItem
 * to detect meaningful edits made directly inside Google Sheets (ignoring formatting-only diffs).
 */
export function hasRiskContentChanged(local: RiskItem, remote: RiskItem, hasFull32Cols: boolean): boolean {
  const normStr = (v: string | undefined | null) => String(v ?? '').trim();
  const normArr = (arr: string[]) => arr.map((s) => s.trim()).filter(Boolean).join('\n');

  if (normStr(local.description) !== normStr(remote.description)) return true;
  if (normArr(local.impactDescription) !== normArr(remote.impactDescription)) return true;
  if (normArr(local.mitigationPlan) !== normArr(remote.mitigationPlan)) return true;
  if (normStr(local.reporter) !== normStr(remote.reporter)) return true;
  if (!isSameUnitName(local.ownerPrimary, remote.ownerPrimary)) return true;
  if (normStr(local.dueDate) !== normStr(remote.dueDate)) return true;
  if (Boolean(local.isPriority) !== Boolean(remote.isPriority)) return true;
  if ((local.severity ?? null) !== (remote.severity ?? null)) return true;
  if ((local.likelihood ?? null) !== (remote.likelihood ?? null)) return true;
  if ((local.originSemester ?? 'S1') !== (remote.originSemester ?? 'S1')) return true;
  if ((local.activeSemesters ?? 'BOTH') !== (remote.activeSemesters ?? 'BOTH')) return true;

  // Only compare S1/S2 evaluation fields if GAS returned full 32-column v3.0 data
  if (hasFull32Cols) {
    if ((local.semester1.severity ?? null) !== (remote.semester1.severity ?? null)) return true;
    if ((local.semester1.likelihood ?? null) !== (remote.semester1.likelihood ?? null)) return true;
    if (local.semester1.status !== remote.semester1.status) return true;
    if (normStr(remote.semester1.notes) && normStr(local.semester1.notes) !== normStr(remote.semester1.notes)) {
      return true;
    }
    if ((local.semester2.severity ?? null) !== (remote.semester2.severity ?? null)) return true;
    if ((local.semester2.likelihood ?? null) !== (remote.semester2.likelihood ?? null)) return true;
    if (local.semester2.status !== remote.semester2.status) return true;
    if (normStr(remote.semester2.notes) && normStr(local.semester2.notes) !== normStr(remote.semester2.notes)) {
      return true;
    }
  }

  return false;
}

// ============================================================================
// GAS Network Layer (Ping, Transactional Push, Retry Queue Flush, Pull & Reconcile)
// ============================================================================
export async function detectGasBackendVersion(
  gasUrl: string,
  spreadsheetId?: string,
  syncSecret?: string
): Promise<string> {
  const trimmed = gasUrl.trim();
  if (!trimmed || !isValidGasWebAppUrl(trimmed)) return 'unknown';

  const cached = gasVersionCache.get(trimmed);
  if (cached && Date.now() - cached.checkedAt < 5 * 60 * 1000) {
    return cached.version;
  }

  try {
    const sep = trimmed.includes('?') ? '&' : '?';
    const sheetParam = spreadsheetId ? `&spreadsheetId=${encodeURIComponent(spreadsheetId)}` : '';
    const secretParam = syncSecret ? `&syncSecret=${encodeURIComponent(syncSecret)}` : '';
    const resp = await fetch(`${trimmed}${sep}action=ping${sheetParam}${secretParam}`, {
      method: 'GET',
      redirect: 'follow',
    });
    if (!resp.ok) return 'unknown';
    const data = (await resp.json()) as { ok?: boolean; version?: string; service?: string };
    const version =
      typeof data.version === 'string' && data.version
        ? data.version
        : String(data.service ?? '').includes('v3')
        ? '3.0'
        : '2.0';
    gasVersionCache.set(trimmed, { version, checkedAt: Date.now() });
    return version;
  } catch {
    return 'unknown';
  }
}

export interface GasPushResult {
  ok: boolean;
  txId: string;
  queued?: boolean;
  skippedReason?: string;
  version?: string;
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  driveFolderId?: string;
  syncedRisks?: number;
  error?: string;
}

/**
 * Executes a single transactional POST to Google Apps Script (`upsert_risk`, `delete_risk`, or `sync`).
 * - Strictly validates HTTP + JSON `{ ok: true }`.
 * - On failure: persists transaction in Retry Queue, logs failure, and NEVER marks as synced.
 * - Safety guard: Unit-scoped surgical payloads require Code.gs v3.0 so an outdated v2.0 deployment
 *   can never accidentally overwrite other units' rows.
 */
export async function pushTransactionToGas(
  config: DatabaseSyncConfig,
  payload: Record<string, unknown>,
  meta: {
    txId: string;
    action: 'sync' | 'upsert_risk' | 'delete_risk';
    riskId?: string;
    actorScope: 'admin_qr' | 'unit';
    label: string;
    enqueueOnFailure?: boolean;
  }
): Promise<GasPushResult> {
  const trimmedUrl = (config.gasWebAppUrl || '').trim();
  if (!trimmedUrl || !isValidGasWebAppUrl(trimmedUrl)) {
    return { ok: false, txId: meta.txId, error: 'URL Web App Google Apps Script belum valid.' };
  }

  // Unit-scope safety guard: verify backend supports v3.0 surgical ID operations before posting
  if (meta.actorScope === 'unit') {
    const backendVer = await detectGasBackendVersion(trimmedUrl, config.spreadsheetId, config.syncSecret);
    const major = Number(String(backendVer).split('.')[0]);
    if (!Number.isFinite(major) || major < 3) {
      const msg =
        'Code.gs di Google Sheets masih versi lama (v2.0). Perbarui Code.gs ke v3.0 agar sinkronisasi otomatis akun Unit aktif tanpa mengganggu data unit lain.';
      if (meta.enqueueOnFailure !== false) {
        enqueueFailedSyncTransaction({
          txId: meta.txId,
          action: meta.action,
          riskId: meta.riskId,
          actorScope: meta.actorScope,
          payload,
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: msg,
        });
      }
      appendGasSyncLog(meta.label, false, msg, meta.txId);
      return { ok: false, txId: meta.txId, queued: true, error: msg };
    }
  }

  try {
    const resp = await fetch(trimmedUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      throw new Error(`Google Apps Script mengembalikan HTTP ${resp.status}.`);
    }

    const result = (await resp.json()) as {
      ok?: boolean;
      version?: string;
      spreadsheetId?: string;
      spreadsheetUrl?: string;
      driveFolderId?: string;
      syncedRisks?: number;
      error?: string;
    };

    if (result.ok === false) {
      throw new Error(result.error || 'Google Apps Script menolak pembaruan data.');
    }

    if (result.version) {
      gasVersionCache.set(trimmedUrl, { version: result.version, checkedAt: Date.now() });
    }

    removeQueuedTransaction(meta.txId, meta.riskId);
    appendGasSyncLog(
      meta.label,
      true,
      `Berhasil disinkronkan ke Google Sheets (${result.syncedRisks ?? '-'} risiko aktif).`,
      meta.txId
    );

    return {
      ok: true,
      txId: meta.txId,
      version: result.version,
      spreadsheetId: result.spreadsheetId,
      spreadsheetUrl: result.spreadsheetUrl,
      driveFolderId: result.driveFolderId,
      syncedRisks: result.syncedRisks,
    };
  } catch (err) {
    const msg =
      err instanceof TypeError
        ? 'Gagal menghubungi endpoint Google Apps Script (cek koneksi / deployment "Who has access: Anyone").'
        : formatFriendlyError(err);

    if (meta.enqueueOnFailure !== false) {
      enqueueFailedSyncTransaction({
        txId: meta.txId,
        action: meta.action,
        riskId: meta.riskId,
        actorScope: meta.actorScope,
        payload,
        createdAt: new Date().toISOString(),
        attempts: 1,
        lastError: msg,
      });
    }
    appendGasSyncLog(meta.label, false, msg, meta.txId);
    return { ok: false, txId: meta.txId, queued: meta.enqueueOnFailure !== false, error: msg };
  }
}

/**
 * Replays all queued failed transactions in FIFO order using their original idempotent `txId`.
 */
export async function flushSyncRetryQueue(
  config: DatabaseSyncConfig
): Promise<{ processed: number; succeeded: number; remaining: number }> {
  const queue = getSyncRetryQueue();
  if (queue.length === 0) return { processed: 0, succeeded: 0, remaining: 0 };
  if (!config.gasWebAppUrl || !isValidGasWebAppUrl(config.gasWebAppUrl)) {
    return { processed: 0, succeeded: 0, remaining: queue.length };
  }

  let processed = 0;
  let succeeded = 0;

  for (const item of queue) {
    processed++;
    const res = await pushTransactionToGas(config, item.payload, {
      txId: item.txId,
      action: item.action,
      riskId: item.riskId,
      actorScope: item.actorScope,
      label: `RETRY_${item.action.toUpperCase()}`,
      enqueueOnFailure: false,
    });
    if (res.ok) {
      succeeded++;
      removeQueuedTransaction(item.txId, item.riskId);
    } else {
      // Update attempt count and stop early to preserve ordering
      enqueueFailedSyncTransaction({
        ...item,
        attempts: (item.attempts || 1) + 1,
        lastError: res.error,
      });
      break;
    }
  }

  return {
    processed,
    succeeded,
    remaining: getSyncRetryQueue().length,
  };
}

/**
 * TRUE TWO-WAY PULL & RECONCILIATION:
 * 1. Fetches all rows from Google Sheets (`?action=pull`).
 * 2. Combines deletion tombstones from Firestore (/risk_tombstones), localStorage, and GAS.
 * 3. Never resurrects deleted IDs; if any tombstoned IDs still linger in Sheets, actively purges them.
 * 4. For Admin QR: imports new/legacy rows (including 2026 & 2028) into Firestore using their exact original ID,
 *    and updates existing Firestore docs in-place if edited directly in Google Sheets (zero duplicates).
 * 5. Syncs atomic risk_counters for all affected years so auto-codes continue seamlessly.
 */
export async function pullAndReconcileFromGoogleSheets(params: {
  user: AuthUser;
  config: DatabaseSyncConfig;
  localRisks: RiskItem[];
  units: HospitalUnit[];
  accounts: UserAccountRecord[];
  auditLogs: RiskAuditLogRecord[];
}): Promise<ReconcileFromSheetsResult> {
  const { user, config, localRisks, units, accounts, auditLogs } = params;
  const trimmedUrl = (config.gasWebAppUrl || '').trim();
  const timeWib = nowWibString();

  if (!trimmedUrl || !isValidGasWebAppUrl(trimmedUrl)) {
    return {
      ok: false,
      totalInSheets: 0,
      createdCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      skippedTombstonedCount: 0,
      purgedFromSheetsCount: 0,
      importedYears: [],
      timeWib,
      error: 'URL Web App Google Apps Script belum diisi atau tidak valid.',
    };
  }

  try {
    const sep = trimmedUrl.includes('?') ? '&' : '?';
    const sheetParam = config.spreadsheetId
      ? `&spreadsheetId=${encodeURIComponent(config.spreadsheetId)}`
      : '';
    const secretParam = config.syncSecret
      ? `&syncSecret=${encodeURIComponent(config.syncSecret)}`
      : '';
    const resp = await fetch(`${trimmedUrl}${sep}action=pull${sheetParam}${secretParam}`, {
      method: 'GET',
      redirect: 'follow',
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} saat mengambil data dari Google Sheets.`);
    }

    const data = (await resp.json()) as {
      ok?: boolean;
      version?: string;
      total?: number;
      risks?: PulledSheetRiskRaw[];
      deletedRiskIds?: string[];
      spreadsheetId?: string;
      spreadsheetUrl?: string;
      error?: string;
    };
    if (data.ok === false) {
      throw new Error(data.error || 'Gagal menarik data dari Google Sheets.');
    }

    if (data.version) {
      gasVersionCache.set(trimmedUrl, { version: data.version, checkedAt: Date.now() });
    }

    // Gather all deletion tombstones (Firestore + Local + GAS)
    const firestoreTombstones = await fetchRiskTombstones(user);
    const tombstoneSet = new Set<string>([
      ...getLocalTombstoneIds(),
      ...firestoreTombstones.map((t) => t.riskId),
      ...(Array.isArray(data.deletedRiskIds) ? data.deletedRiskIds.map(String) : []),
    ]);
    if (tombstoneSet.size > 0) {
      addLocalTombstoneIds(Array.from(tombstoneSet));
    }

    // Deduplicate pulled rows strictly by ID
    const pulledRowsRaw = Array.isArray(data.risks) ? data.risks : [];
    const seenIds = new Set<string>();
    const localById = new Map<string, RiskItem>(localRisks.map((r) => [r.id, r]));

    // Determine if GAS returned full 32-column v3.0 data
    const hasFull32Cols =
      String(data.version || '').startsWith('3') ||
      pulledRowsRaw.some((r) => r.sem1Status !== undefined || r.sem2Status !== undefined);

    let createdCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    let skippedTombstonedCount = 0;
    const staleDeletedIdsInSheets: string[] = [];
    const affectedYears = new Set<number>();
    const mergedRisksForCounters: RiskItem[] = [...localRisks];

    for (const rawRow of pulledRowsRaw) {
      const id = String(rawRow.id ?? '').trim();
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      // Tombstone check: NEVER resurrect a deleted risk; queue purge if it still lingers in Sheets
      if (tombstoneSet.has(id)) {
        skippedTombstonedCount++;
        staleDeletedIdsInSheets.push(id);
        continue;
      }

      const parsed = parsePulledSheetRisk(rawRow, units);
      if (!parsed) continue;

      const existing = localById.get(id) ?? null;
      if (!existing) {
        if (user.role === 'admin_qr') {
          const outcome = await upsertRiskFromGoogleSheets(user, parsed, null, units);
          if (outcome === 'created') {
            createdCount++;
            affectedYears.add(parsed.year);
            mergedRisksForCounters.push(parsed);
          }
        }
      } else if (hasRiskContentChanged(existing, parsed, hasFull32Cols)) {
        // Only apply remote Sheets edit if remote timestamp is >= local OR GAS is v2.0 (where updatedAt wasn't sent)
        const localMs = new Date(existing.updatedAt || 0).getTime();
        const remoteMs = new Date(parsed.updatedAt || 0).getTime();
        const shouldApplyRemoteEdit = !hasFull32Cols || !Number.isFinite(localMs) || remoteMs >= localMs - 5000;
        if (user.role === 'admin_qr' && shouldApplyRemoteEdit) {
          const outcome = await upsertRiskFromGoogleSheets(user, parsed, existing, units);
          if (outcome === 'updated') {
            updatedCount++;
            affectedYears.add(parsed.year);
          } else {
            unchangedCount++;
          }
        } else {
          unchangedCount++;
        }
      } else {
        unchangedCount++;
      }
    }

    // Ensure atomic code counters recognize any newly imported historical/future years (e.g. 2026, 2028)
    if (user.role === 'admin_qr' && affectedYears.size > 0) {
      await ensureRiskCountersInitializedForYears(
        Array.from(affectedYears),
        mergedRisksForCounters,
        units
      );
    }

    // Actively purge any stale tombstoned rows that were still present in Google Sheets
    let purgedFromSheetsCount = 0;
    if (staleDeletedIdsInSheets.length > 0 && user.role === 'admin_qr') {
      const purgeTxId = createSyncTxId('delete');
      const purgePayload = buildSyncPayload(
        mergedRisksForCounters.filter((r) => !tombstoneSet.has(r.id)),
        units,
        accounts,
        config,
        user.name,
        auditLogs,
        {
          action: 'delete_risk',
          txId: purgeTxId,
          actorScope: 'admin_qr',
          targetRiskId: staleDeletedIdsInSheets[0],
          deletedRiskIds: Array.from(tombstoneSet),
        }
      );
      const purgeRes = await pushTransactionToGas(config, purgePayload, {
        txId: purgeTxId,
        action: 'delete_risk',
        riskId: staleDeletedIdsInSheets[0],
        actorScope: 'admin_qr',
        label: 'PURGE_TOMBSTONES',
        enqueueOnFailure: true,
      });
      if (purgeRes.ok) {
        purgedFromSheetsCount = staleDeletedIdsInSheets.length;
      }
    }

    // Persist discovered spreadsheetId & sync metadata when Admin QR runs reconciliation
    if (user.role === 'admin_qr' && (createdCount > 0 || updatedCount > 0 || data.spreadsheetId)) {
      try {
        await saveSyncConfig(user.uid, {
          ...config,
          spreadsheetId: data.spreadsheetId || config.spreadsheetId,
          lastSyncedAt: timeWib,
          lastSyncStatus: 'Tersinkron',
          syncHistoryCount: (config.syncHistoryCount || 0) + (createdCount > 0 || updatedCount > 0 ? 1 : 0),
        });
      } catch {
        // Non-fatal metadata update
      }
    }

    const summaryMsg =
      `Rekonsiliasi Google Sheets selesai: ${pulledRowsRaw.length} baris dibaca · ` +
      `${createdCount} baru masuk website · ${updatedCount} diperbarui · ` +
      `${skippedTombstonedCount} data terhapus dicegah muncul kembali` +
      (purgedFromSheetsCount > 0 ? ` (${purgedFromSheetsCount} dibersihkan di Sheets).` : '.');

    appendGasSyncLog('PULL_RECONCILE', true, summaryMsg);

    return {
      ok: true,
      version: data.version,
      totalInSheets: pulledRowsRaw.length,
      createdCount,
      updatedCount,
      unchangedCount,
      skippedTombstonedCount,
      purgedFromSheetsCount,
      importedYears: Array.from(affectedYears).sort((a, b) => a - b),
      spreadsheetId: data.spreadsheetId,
      spreadsheetUrl: data.spreadsheetUrl,
      timeWib,
    };
  } catch (err) {
    const msg =
      err instanceof TypeError
        ? 'Gagal membaca Google Sheets. Pastikan Web App sudah di-Deploy dengan "Who has access: Anyone".'
        : formatFriendlyError(err);
    appendGasSyncLog('PULL_RECONCILE', false, msg);
    return {
      ok: false,
      totalInSheets: 0,
      createdCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      skippedTombstonedCount: 0,
      purgedFromSheetsCount: 0,
      importedYears: [],
      timeWib,
      error: msg,
    };
  }
}
