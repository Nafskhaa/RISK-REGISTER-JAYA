import {
  DatabaseSyncConfig,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskAuditLogRecord,
  RiskItem,
  UserAccountRecord,
  calculateRpnPercentage,
  formatOwnerAdditionalUnitsOnly,
  getInherentScore,
  getResidualScore,
  getRiskGrading,
  getSemesterRelation,
  isNewSemester2Risk,
  isSameUnitName,
  isVisibleInSemester,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
} from '../types/risk';

export interface SheetSchemaDef {
  sheetName: string;
  driveFolder: string;
  purpose: string;
  primaryKey: string;
  columns: string[];
}

export const DRIVE_ARCHIVE_SUBFOLDERS = [
  '01_Master_MHG',
  '02_Per_Unit',
  '03_Priority',
  '04_Consolidated',
  '05_Evaluasi_Semester',
  '06_Laporan_dan_Riwayat',
] as const;

export const DATABASE_SHEETS_SCHEMA: SheetSchemaDef[] = [
  {
    sheetName: 'Risks_Master',
    driveFolder: '01_Master_MHG',
    purpose:
      'Master Risk Register MHG: seluruh risiko lintas unit, kode MHG & Unit, kategori, owner, grading S1 & S2, status evaluasi, dan timestamp.',
    primaryKey: 'ID Risiko (risk_id)',
    columns: [
      'ID',
      'Tahun',
      'Relasi Semester',
      'Risk Code (MHG)',
      'Risk Code Unit',
      'Risk Category',
      'Risk Description',
      'Impact Description',
      'Risk Reporter',
      'Risk Owner Utama',
      'Risk Owner Tambahan',
      'Severity',
      'Likelihood',
      'Inherent Risk',
      'Grading S1 Awal',
      'Mitigation Plan',
      'Due Date',
      'Due Month',
      'Priority',
      'Sem1 S',
      'Sem1 L',
      'Sem1 Residual',
      'Sem1 Grading',
      'Sem1 RPN (%)',
      'Sem1 Status',
      'Sem2 S',
      'Sem2 L',
      'Sem2 Residual',
      'Sem2 Grading',
      'Sem2 RPN (%)',
      'Sem2 Status',
      'Updated At',
    ],
  },
  {
    sheetName: 'Risk_Per_Unit',
    driveFolder: '02_Per_Unit',
    purpose:
      'Risk Register terstruktur per unit & 8 kategori risiko (kode unit independen, penilaian awal, mitigasi, evaluasi S1 & S2, dan status).',
    primaryKey: 'Unit + Risk_ID',
    columns: [
      'ID',
      'Tahun',
      'Unit Kerja',
      'Risk Code Unit',
      'Risk Code (MHG)',
      'Risk Category',
      'Risk Description',
      'Inherent Risk',
      'Grading Awal',
      'Mitigation Plan',
      'Due Date',
      'Priority',
      'Grading S1',
      'Status S1',
      'Grading S2',
      'Status S2',
      'Updated At',
    ],
  },
  {
    sheetName: 'Risk_Priority',
    driveFolder: '03_Priority',
    purpose:
      'Daftar risiko prioritas (Priority Risk) lengkap dengan unit pemilik, kategori, kode MHG, grading aktif, status mitigasi, dan waktu pembaruan.',
    primaryKey: 'Priority Risk_ID',
    columns: [
      'ID',
      'Tahun',
      'Risk Code (MHG)',
      'Risk Code Unit',
      'Risk Owner Utama',
      'Risk Category',
      'Risk Description',
      'Grading S1',
      'Grading S2',
      'Grading Aktif',
      'Status Aktif',
      'Due Date',
      'Updated At',
    ],
  },
  {
    sheetName: 'Rekap_Kategori',
    driveFolder: '04_Consolidated',
    purpose:
      'Consolidated Risk per 8 kategori: distribusi LOW/MODERATE/HIGH untuk Semua Periode, Semester 1, Semester 2, Carry Forward, dan New Risk S2.',
    primaryKey: 'Kode Kategori MHG',
    columns: [
      'No',
      'Kode MHG',
      'Kode Unit',
      'Nama Risk Category',
      'Total Risiko',
      'High (All)',
      'Moderate (All)',
      'Low (All)',
      'S1 High',
      'S1 Moderate',
      'S1 Low',
      'S2 High',
      'S2 Moderate',
      'S2 Low',
      'Carry Forward',
      'New Risk S2',
      'Priority Risk',
    ],
  },
  {
    sheetName: 'Consolidated_Unit',
    driveFolder: '04_Consolidated',
    purpose:
      'Consolidated Risk per 32+ unit kerja: ringkasan jumlah risiko S1/S2, grading LOW/MODERATE/HIGH, Carry Forward, New Risk S2, dan status evaluasi.',
    primaryKey: 'Unit ID',
    columns: [
      'Unit ID',
      'Kode Unit',
      'Nama Unit',
      'Total Risiko',
      'High (All)',
      'Moderate (All)',
      'Low (All)',
      'S1 Total',
      'S2 Total',
      'Carry Forward',
      'New Risk S2',
      'Done',
      'On Progress',
      'Not Yet',
      'Closed',
      'Belum Dievaluasi',
    ],
  },
  {
    sheetName: 'Evaluasi_Semester',
    driveFolder: '05_Evaluasi_Semester',
    purpose:
      'Log Evaluasi Semester 1 & 2: perbandingan grading sebelum vs sesudah evaluasi, skor residual, RPN %, mitigasi, status (termasuk Not Yet), dan catatan.',
    primaryKey: 'Risk_ID + Semester',
    columns: [
      'Eval Key',
      'Risk ID',
      'Tahun',
      'Semester',
      'Risk Code (MHG)',
      'Risk Code Unit',
      'Risk Owner Utama',
      'Risk Category',
      'Grading Sebelum',
      'Skor Residual',
      'Grading Sesudah',
      'RPN (%)',
      'Status Evaluasi',
      'Catatan Evaluasi',
      'Mitigation Plan',
      'Updated At',
    ],
  },
  {
    sheetName: 'Laporan_Riwayat_Audit',
    driveFolder: '06_Laporan_dan_Riwayat',
    purpose:
      'Riwayat perubahan & audit trail (tambah, ubah, toggle priority, evaluasi S1/S2, hapus risiko) dari koleksi immutable /risk_audit_logs.',
    primaryKey: 'Audit Log ID',
    columns: [
      'Log ID',
      'Waktu (ISO)',
      'Tahun',
      'Aksi',
      'Semester',
      'Risk Code (MHG)',
      'Risk Code Unit',
      'Unit Kerja',
      'Kategori',
      'Grading Sebelum',
      'Grading Sesudah',
      'Status Sebelum',
      'Status Sesudah',
      'Ringkasan Perubahan',
      'Pelaku',
      'Peran',
    ],
  },
  {
    sheetName: 'Master_Unit_MHKN',
    driveFolder: '02_Per_Unit',
    purpose: 'Daftar resmi 32+ unit kerja Mayapada Hospital Kuningan (unit bawaan + tambahan).',
    primaryKey: 'Unit ID',
    columns: ['Unit ID', 'Urutan', 'Kode Unit', 'Nama Unit', 'Status Unit', 'Aktif', 'Jumlah Risiko'],
  },
  {
    sheetName: 'Daftar_Akun',
    driveFolder: '06_Laporan_dan_Riwayat',
    purpose: 'Daftar akun pengguna & pemetaan unit (tanpa kata sandi / password demi keamanan).',
    primaryKey: 'Firebase UID',
    columns: ['UID', 'Nama Pengguna', 'Username', 'Email', 'Peran', 'Kode Unit', 'Unit Kerja', 'Status Aktif'],
  },
  {
    sheetName: 'Sync_Log',
    driveFolder: '06_Laporan_dan_Riwayat',
    purpose: 'Riwayat aktivitas sinkronisasi Google Sheets & arsip Google Drive, jumlah baris tersimpan, dan status koneksi.',
    primaryKey: 'Timestamp WIB',
    columns: ['Waktu (WIB)', 'Aksi', 'Sumber', 'Jumlah Risiko', 'Jumlah Unit', 'Jumlah Akun', 'Jumlah Audit', 'Status', 'Catatan'],
  },
];

/**
 * Reliable copy-to-clipboard utility that works both in normal browsers
 * and inside sandboxed iframes (using textarea fallback).
 */
export async function copyTextReliable(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface SyncPayloadOptions {
  action?: 'sync' | 'upsert_risk' | 'delete_risk';
  txId?: string;
  actorScope?: 'admin_qr' | 'unit';
  targetRiskId?: string;
  targetRisk?: RiskItem | null;
  deletedRiskIds?: string[];
  latestAuditLogs?: RiskAuditLogRecord[];
}

function relationLabelOfRisk(r: RiskItem): string {
  const rel = getSemesterRelation(r);
  if (rel === 'new_s2') return 'New Risk - Semester 2';
  if (rel === 's1_only') return 'Hanya Semester 1';
  return 'Berlanjut (S1 → S2)';
}

export function buildSingleRiskSheetProjection(r: RiskItem) {
  const inherent = getInherentScore(r);
  const isNewS2 = isNewSemester2Risk(r);
  const res1 = isNewS2 ? null : getResidualScore(r.semester1);
  const res2 = getResidualScore(r.semester2);
  const effS1 = resolveEffectiveRiskGrading(r, 'S1');
  const effS2 = resolveEffectiveRiskGrading(r, 'S2');
  const effAll = resolveEffectiveRiskGrading(r, 'ALL');
  const evalAll = resolveActiveEvaluation(r, 'ALL');
  const inherentGrading = inherent !== null ? getRiskGrading(inherent) : 'N/A';
  const mitigationStr = r.mitigationPlan.map((v, i) => `${i + 1}. ${v}`).join('\n');

  const masterRow = {
    id: r.id,
    year: r.year,
    relation: relationLabelOfRisk(r),
    riskCodeMhg: r.riskCodeMhg,
    riskCodeUnit: r.riskCodeUnit,
    category: r.category,
    description: r.description,
    impactDescription: r.impactDescription.map((v, i) => `${i + 1}. ${v}`).join('\n'),
    reporter: r.reporter,
    ownerPrimary: r.ownerPrimary,
    ownerAdditional: formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '-',
    severity: isNewS2 ? '' : (r.severity ?? ''),
    likelihood: isNewS2 ? '' : (r.likelihood ?? ''),
    inherent: isNewS2 ? '' : (inherent ?? ''),
    grading: inherent !== null ? getRiskGrading(inherent) : 'N/A',
    mitigationPlan: mitigationStr,
    dueDate: r.dueDate || '',
    dueDateMonth: r.dueDateMonth,
    isPriority: r.isPriority ? 'YA' : 'TIDAK',
    sem1S: isNewS2 ? 'N/A' : (r.semester1.severity ?? ''),
    sem1L: isNewS2 ? 'N/A' : (r.semester1.likelihood ?? ''),
    sem1Residual: isNewS2 ? 'N/A' : (res1 ?? ''),
    sem1Grading: isNewS2 ? 'N/A' : (res1 !== null ? getRiskGrading(res1) : ''),
    sem1Rpn: isNewS2 ? 'N/A' : (calculateRpnPercentage(inherent, res1) ?? ''),
    sem1Status: isNewS2 ? 'N/A' : r.semester1.status,
    sem2S: r.semester2.severity ?? '',
    sem2L: r.semester2.likelihood ?? '',
    sem2Residual: res2 ?? '',
    sem2Grading: res2 !== null ? getRiskGrading(res2) : '',
    sem2Rpn: calculateRpnPercentage(inherent, res2) ?? '',
    sem2Status: r.semester2.status,
    updatedAt: r.updatedAt,
  };

  const perUnitRow = {
    id: r.id,
    year: r.year,
    ownerPrimary: r.ownerPrimary,
    riskCodeUnit: r.riskCodeUnit,
    riskCodeMhg: r.riskCodeMhg,
    category: r.category,
    description: r.description,
    inherent: inherent ?? 'N/A',
    gradingAwal: inherentGrading,
    mitigationPlan: mitigationStr,
    dueDate: r.dueDate || '',
    isPriority: r.isPriority ? 'YA' : 'TIDAK',
    gradingS1: effS1.isNa ? 'N/A' : effS1.grading,
    statusS1: isNewS2 ? 'N/A' : r.semester1.status,
    gradingS2: effS2.isNa ? 'Belum Dievaluasi' : effS2.grading,
    statusS2: r.semester2.status,
    updatedAt: r.updatedAt,
  };

  const priorityRow = r.isPriority
    ? {
        id: r.id,
        year: r.year,
        riskCodeMhg: r.riskCodeMhg,
        riskCodeUnit: r.riskCodeUnit,
        ownerPrimary: r.ownerPrimary,
        category: r.category,
        description: r.description,
        gradingS1: effS1.isNa ? 'N/A' : effS1.grading,
        gradingS2: effS2.isNa ? 'Belum Dievaluasi' : effS2.grading,
        gradingActive: effAll.isNa ? 'N/A' : effAll.grading,
        statusActive: evalAll.isNa ? 'N/A' : evalAll.status,
        dueDate: r.dueDate || '',
        updatedAt: r.updatedAt,
      }
    : null;

  const evaluationRows: Array<Record<string, string | number>> = [];
  if (!isNewS2) {
    evaluationRows.push({
      evalKey: `${r.id}__S1`,
      riskId: r.id,
      year: r.year,
      semester: 'Semester 1',
      riskCodeMhg: r.riskCodeMhg,
      riskCodeUnit: r.riskCodeUnit,
      ownerPrimary: r.ownerPrimary,
      category: r.category,
      beforeGrading: inherentGrading,
      residualScore: res1 ?? '',
      afterGrading: res1 !== null ? getRiskGrading(res1) : '',
      rpn: calculateRpnPercentage(inherent, res1) ?? '',
      status: r.semester1.status,
      notes: r.semester1.notes ?? '',
      mitigationPlan: mitigationStr,
      updatedAt: r.updatedAt,
    });
  }
  if (isVisibleInSemester(r, 'S2')) {
    const s1Base = resolveEffectiveRiskGrading(r, 'S1');
    evaluationRows.push({
      evalKey: `${r.id}__S2`,
      riskId: r.id,
      year: r.year,
      semester: 'Semester 2',
      riskCodeMhg: r.riskCodeMhg,
      riskCodeUnit: r.riskCodeUnit,
      ownerPrimary: r.ownerPrimary,
      category: r.category,
      beforeGrading: isNewS2 ? 'New Risk S2' : (s1Base.isNa ? inherentGrading : s1Base.grading),
      residualScore: res2 ?? '',
      afterGrading: res2 !== null ? getRiskGrading(res2) : '',
      rpn: calculateRpnPercentage(inherent, res2) ?? '',
      status: r.semester2.status,
      notes: r.semester2.notes ?? '',
      mitigationPlan: mitigationStr,
      updatedAt: r.updatedAt,
    });
  }

  return { masterRow, perUnitRow, priorityRow, evaluationRows };
}

/**
 * Builds the structured JSON sync payload sent to Google Apps Script (no passwords ever included).
 * Supports both full reconciliation ('sync') and surgical ID-based mutations ('upsert_risk', 'delete_risk')
 * with idempotent txId tracking and backward compatibility for older GAS v2.0 deployments.
 */
export function buildSyncPayload(
  risks: RiskItem[],
  units: HospitalUnit[],
  accounts: UserAccountRecord[],
  config: DatabaseSyncConfig,
  actorName: string,
  auditLogs: RiskAuditLogRecord[] = [],
  options: SyncPayloadOptions = {}
) {
  const action = options.action ?? 'sync';
  const txId = options.txId ?? `tx_${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const actorScope = options.actorScope ?? 'admin_qr';
  const deletedSet = new Set<string>(
    (options.deletedRiskIds ?? []).map((id) => String(id || '').trim()).filter(Boolean)
  );
  if (action === 'delete_risk' && options.targetRiskId) {
    deletedSet.add(options.targetRiskId.trim());
  }

  // Deduplicate strictly by unique risk.id and exclude deleted/tombstoned IDs
  const uniqueMap = new Map<string, RiskItem>();
  for (const r of risks) {
    if (!r.id || deletedSet.has(r.id)) continue;
    uniqueMap.set(r.id, r);
  }
  if (action === 'upsert_risk' && options.targetRisk && !deletedSet.has(options.targetRisk.id)) {
    uniqueMap.set(options.targetRisk.id, options.targetRisk);
  }
  const uniqueRisks = Array.from(uniqueMap.values());

  const riskRows = uniqueRisks.map((r) => buildSingleRiskSheetProjection(r).masterRow);

  const perUnitRows = [...uniqueRisks]
    .sort((a, b) => {
      const unitCmp = a.ownerPrimary.localeCompare(b.ownerPrimary);
      if (unitCmp !== 0) return unitCmp;
      return a.riskCodeUnit.localeCompare(b.riskCodeUnit);
    })
    .map((r) => buildSingleRiskSheetProjection(r).perUnitRow);

  const priorityRows = uniqueRisks
    .filter((r) => r.isPriority)
    .map((r) => buildSingleRiskSheetProjection(r).priorityRow)
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const categoryRows = RISK_CATEGORIES.map((cat, idx) => {
    const subset = uniqueRisks.filter((r) => r.category === cat.name);
    let high = 0, moderate = 0, low = 0;
    let s1High = 0, s1Moderate = 0, s1Low = 0;
    let s2High = 0, s2Moderate = 0, s2Low = 0;
    let carryForward = 0, newRiskS2 = 0, priority = 0;

    for (const r of subset) {
      const effAll = resolveEffectiveRiskGrading(r, 'ALL');
      if (!effAll.isNa) {
        if (effAll.grading === 'HIGH') high++;
        else if (effAll.grading === 'MODERATE') moderate++;
        else low++;
      }
      if (isVisibleInSemester(r, 'S1')) {
        const eff1 = resolveEffectiveRiskGrading(r, 'S1');
        if (!eff1.isNa) {
          if (eff1.grading === 'HIGH') s1High++;
          else if (eff1.grading === 'MODERATE') s1Moderate++;
          else s1Low++;
        }
      }
      if (isVisibleInSemester(r, 'S2')) {
        const eff2 = resolveEffectiveRiskGrading(r, 'S2');
        if (!eff2.isNa) {
          if (eff2.grading === 'HIGH') s2High++;
          else if (eff2.grading === 'MODERATE') s2Moderate++;
          else s2Low++;
        }
      }
      const rel = getSemesterRelation(r);
      if (rel === 'continuing') carryForward++;
      if (rel === 'new_s2') newRiskS2++;
      if (r.isPriority) priority++;
    }
    return {
      no: idx + 1,
      mhgCode: cat.mhgCode,
      unitCode: cat.unitCode,
      name: cat.name,
      total: subset.length,
      high,
      moderate,
      low,
      s1High,
      s1Moderate,
      s1Low,
      s2High,
      s2Moderate,
      s2Low,
      carryForward,
      newRiskS2,
      priority,
    };
  });

  const consolidatedUnitRows = units.map((u) => {
    const subset = uniqueRisks.filter((r) => isSameUnitName(r.ownerPrimary, u.name));
    let high = 0, moderate = 0, low = 0;
    let s1Total = 0, s2Total = 0, carryForward = 0, newRiskS2 = 0;
    let done = 0, onProgress = 0, notYet = 0, closed = 0, belum = 0;

    for (const r of subset) {
      const eff = resolveEffectiveRiskGrading(r, 'ALL');
      if (!eff.isNa) {
        if (eff.grading === 'HIGH') high++;
        else if (eff.grading === 'MODERATE') moderate++;
        else low++;
      }
      if (isVisibleInSemester(r, 'S1')) s1Total++;
      if (isVisibleInSemester(r, 'S2')) s2Total++;
      const rel = getSemesterRelation(r);
      if (rel === 'continuing') carryForward++;
      if (rel === 'new_s2') newRiskS2++;

      const ev = resolveActiveEvaluation(r, 'ALL');
      if (ev.status === 'Done') done++;
      else if (ev.status === 'On Progress') onProgress++;
      else if (ev.status === 'Not Yet') notYet++;
      else if (ev.status === 'Closed') closed++;
      else belum++;
    }

    return {
      unitId: u.id,
      code: u.code,
      name: u.name,
      total: subset.length,
      high,
      moderate,
      low,
      s1Total,
      s2Total,
      carryForward,
      newRiskS2,
      done,
      onProgress,
      notYet,
      closed,
      belum,
    };
  });

  const evaluationRows: Array<Record<string, string | number>> = [];
  for (const r of uniqueRisks) {
    const proj = buildSingleRiskSheetProjection(r);
    evaluationRows.push(...proj.evaluationRows);
  }

  const effectiveAuditSource = options.latestAuditLogs ?? auditLogs;
  const auditRows = effectiveAuditSource.map((log) => ({
    id: log.id,
    createdAt: log.createdAt,
    year: log.year,
    action: log.action,
    semester: log.semester || 'ALL',
    riskCodeMhg: log.riskCodeMhg,
    riskCodeUnit: log.riskCodeUnit,
    ownerPrimary: log.ownerPrimary,
    category: log.category,
    beforeGrading: log.beforeGrading || '-',
    afterGrading: log.afterGrading || '-',
    beforeStatus: log.beforeStatus || '-',
    afterStatus: log.afterStatus || '-',
    summary: log.summary,
    actorName: log.actorName,
    actorRole: log.actorRole === 'admin_qr' ? 'Admin QR' : 'User Unit',
  }));

  const unitRows = units.map((u) => ({
    id: u.id,
    order: u.order,
    code: u.code,
    name: u.name,
    type: u.isDefault ? 'Resmi MHKN (32 Unit)' : 'Tambahan',
    active: u.active ? 'Aktif' : 'Nonaktif',
    riskCount: uniqueRisks.filter((r) => isSameUnitName(r.ownerPrimary, u.name)).length,
  }));

  // Strictly metadata only — NEVER passwords
  const accountRows = accounts.map((a) => ({
    uid: a.uid,
    name: a.name,
    username: a.username,
    email: a.email,
    role: a.role === 'admin_qr' ? 'Admin QR (All Access)' : 'User Unit',
    unitCode: a.unitCode || '-',
    unitName: a.unitName || 'Semua Unit',
    active: a.active ? 'Aktif' : 'Nonaktif',
  }));

  const targetProjection =
    action === 'upsert_risk' && options.targetRisk
      ? buildSingleRiskSheetProjection(options.targetRisk)
      : null;

  return {
    action,
    schemaVersion: 3,
    txId,
    actorScope,
    app: 'Risk Register MHKN',
    exportedAtWib: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(new Date()),
    actor: actorName,
    spreadsheetId: config.spreadsheetId || '',
    syncSecret: config.syncSecret || '',
    driveFolderId: config.driveFolderId || '',
    driveSubfolders: [...DRIVE_ARCHIVE_SUBFOLDERS],
    targetRiskId: options.targetRiskId || options.targetRisk?.id || '',
    targetRisk: targetProjection?.masterRow ?? null,
    targetPerUnit: targetProjection?.perUnitRow ?? null,
    targetPriority: targetProjection?.priorityRow ?? null,
    targetEvaluations: targetProjection?.evaluationRows ?? [],
    deletedRiskIds: Array.from(deletedSet),
    // Include full snapshot for Admin QR (so older Code.gs v2.0 also stays 100% synced)
    // For unit-scoped surgical mutations, keep snapshot arrays empty so older v2.0 can never wipe other units.
    risks: actorScope === 'admin_qr' ? riskRows : [],
    perUnit: actorScope === 'admin_qr' ? perUnitRows : [],
    priorityRisks: actorScope === 'admin_qr' ? priorityRows : [],
    categories: actorScope === 'admin_qr' ? categoryRows : [],
    consolidatedUnits: actorScope === 'admin_qr' ? consolidatedUnitRows : [],
    evaluations: actorScope === 'admin_qr' ? evaluationRows : [],
    auditLogs: auditRows,
    units: actorScope === 'admin_qr' ? unitRows : [],
    accounts: actorScope === 'admin_qr' ? accountRows : [],
  };
}

/**
 * Generates the complete, production-ready Google Apps Script (Code.gs v3.0)
 * tailored specifically for Risk Register MHKN (Mayapada Hospital Kuningan)
 * with TRUE TWO-WAY AUTOMATIC SYNC, surgical ID-based upsert/delete, txId idempotency,
 * deletion tombstones (anti-resurrection), full 32-column Pull, 10 preserved sheets,
 * and 6 organized Google Drive archive folders.
 */
export function generateGasCodeGs(config: DatabaseSyncConfig): string {
  const safeSheetId = (config.spreadsheetId || '').replace(/'/g, '');
  const safeFolderId = (config.driveFolderId || '').replace(/'/g, '');

  return `/**
 * ============================================================================
 * RISK REGISTER MHKN — Google Apps Script Backend (Code.gs v3.0 — Two-Way Sync)
 * Mayapada Hospital Kuningan (Firestore Primary <-> Google Sheets/Drive Two-Way)
 * ============================================================================
 * 10 Sheet Resmi (Struktur & Nama Tetap Dipertahankan) + 6 Folder Arsip Drive:
 * - 01_Master_MHG          -> Risks_Master (32 kolom)
 * - 02_Per_Unit            -> Risk_Per_Unit, Master_Unit_MHKN
 * - 03_Priority            -> Risk_Priority
 * - 04_Consolidated        -> Rekap_Kategori, Consolidated_Unit
 * - 05_Evaluasi_Semester   -> Evaluasi_Semester (Done, On Progress, Not Yet, Closed, Belum Dievaluasi)
 * - 06_Laporan_dan_Riwayat -> Laporan_Riwayat_Audit, Daftar_Akun, Sync_Log + Arsip JSON
 *
 * Fitur Sinkronisasi Otomatis Dua Arah v3.0:
 * - upsert_risk : Tambah/edit 1 baris secara presisi berdasarkan ID (anti duplikasi).
 * - delete_risk : Hapus HANYA baris dengan ID persis pada sheet terkait + simpan tombstone (anti muncul kembali).
 * - pull        : Baca SELURUH 32 kolom Risks_Master + catatan Evaluasi_Semester (termasuk data 2026/2027/2028+).
 * - sync        : Rekonsiliasi penuh 10 sheet tanpa duplikasi & menghormati daftar tombstone.
 * - Idempotensi : Setiap transaksi memiliki txId agar retry jaringan tidak pernah menggandakan baris.
 *
 * Petunjuk Pembaruan / Deploy:
 * 1. Buka Google Sheets -> menu Extensions -> Apps Script.
 * 2. Ganti seluruh isi Code.gs dengan kode ini, lalu Simpan (Ctrl+S).
 * 3. Klik Deploy -> Manage deployments -> ikon Edit (pensil) -> Version: New version -> Deploy.
 *    (Atau New deployment -> Web app -> Execute as: Me, Who has access: Anyone).
 * 4. KEAMANAN (wajib): Project Settings -> Script Properties -> tambah SYNC_SECRET
 *    dengan nilai acak panjang (>= 32 karakter), lalu isi nilai yang sama di
 *    aplikasi (Database Sync -> Sync Secret). Tanpa ini, siapa pun yang tahu URL
 *    Web App dapat membaca/mengubah data Sheets. Setelah SYNC_SECRET diisi,
 *    request tanpa secret yang cocok ditolak.
 */

const CONFIG = {
  VERSION: '3.0',
  SPREADSHEET_ID: '${safeSheetId}', // Kosongkan agar otomatis memakai spreadsheet aktif / membuat DB_RISK_REGISTER_MHKN
  DRIVE_FOLDER_ID: '${safeFolderId}', // Kosongkan agar folder Arsip_Risk_Register_MHKN + 6 subfolder dibuat otomatis
  DEFAULT_DB_NAME: 'DB_RISK_REGISTER_MHKN_Mayapada_Kuningan',
  DEFAULT_FOLDER_NAME: 'Arsip_Risk_Register_MHKN',
  TIMEZONE: 'Asia/Jakarta',
  HEADER_BG: '#00529B',
  HEADER_FG: '#FFFFFF',
};

const DRIVE_SUBFOLDERS = [
  '01_Master_MHG',
  '02_Per_Unit',
  '03_Priority',
  '04_Consolidated',
  '05_Evaluasi_Semester',
  '06_Laporan_dan_Riwayat',
];

const SHEETS = {
  RISKS: 'Risks_Master',
  PER_UNIT: 'Risk_Per_Unit',
  PRIORITY: 'Risk_Priority',
  CATEGORIES: 'Rekap_Kategori',
  CONSOLIDATED_UNIT: 'Consolidated_Unit',
  EVALUATIONS: 'Evaluasi_Semester',
  AUDIT: 'Laporan_Riwayat_Audit',
  UNITS: 'Master_Unit_MHKN',
  ACCOUNTS: 'Daftar_Akun',
  LOG: 'Sync_Log',
};

const CATEGORY_DEFS = [
  { no: 1, mhgCode: 'O', unitCode: 'O', name: 'Operational' },
  { no: 2, mhgCode: 'F', unitCode: 'FIN', name: 'Financial' },
  { no: 3, mhgCode: 'S', unitCode: 'S', name: 'Strategic' },
  { no: 4, mhgCode: 'CO', unitCode: 'CO', name: 'Legal/Regulatory' },
  { no: 5, mhgCode: 'T', unitCode: 'T', name: 'Technology' },
  { no: 6, mhgCode: 'HC', unitCode: 'HC', name: 'Human Capital' },
  { no: 7, mhgCode: 'H', unitCode: 'H', name: 'Hazard' },
  { no: 8, mhgCode: 'CPS', unitCode: 'CPS', name: 'Clinical/Patient Safety' },
];

const HEADERS = {
  RISKS: [
    'ID', 'Tahun', 'Relasi Semester', 'Risk Code (MHG)', 'Risk Code Unit', 'Risk Category',
    'Risk Description', 'Impact Description', 'Risk Reporter',
    'Risk Owner Utama', 'Risk Owner Tambahan', 'Severity', 'Likelihood',
    'Inherent Risk', 'Grading S1 Awal', 'Mitigation Plan', 'Due Date', 'Due Month',
    'Priority', 'Sem1 S', 'Sem1 L', 'Sem1 Residual', 'Sem1 Grading',
    'Sem1 RPN (%)', 'Sem1 Status', 'Sem2 S', 'Sem2 L', 'Sem2 Residual',
    'Sem2 Grading', 'Sem2 RPN (%)', 'Sem2 Status', 'Updated At'
  ],
  PER_UNIT: [
    'ID', 'Tahun', 'Unit Kerja', 'Risk Code Unit', 'Risk Code (MHG)', 'Risk Category',
    'Risk Description', 'Inherent Risk', 'Grading Awal', 'Mitigation Plan', 'Due Date',
    'Priority', 'Grading S1', 'Status S1', 'Grading S2', 'Status S2', 'Updated At'
  ],
  PRIORITY: [
    'ID', 'Tahun', 'Risk Code (MHG)', 'Risk Code Unit', 'Risk Owner Utama', 'Risk Category',
    'Risk Description', 'Grading S1', 'Grading S2', 'Grading Aktif', 'Status Aktif',
    'Due Date', 'Updated At'
  ],
  CATEGORIES: [
    'No', 'Kode MHG', 'Kode Unit', 'Nama Risk Category',
    'Total Risiko', 'High (All)', 'Moderate (All)', 'Low (All)',
    'S1 High', 'S1 Moderate', 'S1 Low', 'S2 High', 'S2 Moderate', 'S2 Low',
    'Carry Forward', 'New Risk S2', 'Priority Risk'
  ],
  CONSOLIDATED_UNIT: [
    'Unit ID', 'Kode Unit', 'Nama Unit', 'Total Risiko',
    'High (All)', 'Moderate (All)', 'Low (All)', 'S1 Total', 'S2 Total',
    'Carry Forward', 'New Risk S2', 'Done', 'On Progress', 'Not Yet', 'Closed', 'Belum Dievaluasi'
  ],
  EVALUATIONS: [
    'Eval Key', 'Risk ID', 'Tahun', 'Semester', 'Risk Code (MHG)', 'Risk Code Unit',
    'Risk Owner Utama', 'Risk Category', 'Grading Sebelum', 'Skor Residual',
    'Grading Sesudah', 'RPN (%)', 'Status Evaluasi', 'Catatan Evaluasi', 'Mitigation Plan', 'Updated At'
  ],
  AUDIT: [
    'Log ID', 'Waktu (ISO)', 'Tahun', 'Aksi', 'Semester', 'Risk Code (MHG)', 'Risk Code Unit',
    'Unit Kerja', 'Kategori', 'Grading Sebelum', 'Grading Sesudah', 'Status Sebelum',
    'Status Sesudah', 'Ringkasan Perubahan', 'Pelaku', 'Peran'
  ],
  UNITS: [
    'Unit ID', 'Urutan', 'Kode Unit', 'Nama Unit', 'Status Unit', 'Aktif', 'Jumlah Risiko'
  ],
  ACCOUNTS: [
    'UID', 'Nama Pengguna', 'Username', 'Email', 'Peran', 'Kode Unit', 'Unit Kerja', 'Status Aktif'
  ],
  LOG: [
    'Waktu (WIB)', 'Aksi', 'Sumber', 'Jumlah Risiko', 'Jumlah Unit', 'Jumlah Akun', 'Jumlah Audit', 'Status', 'Catatan'
  ],
};

/**
 * Inisialisasi seluruh 10 sheet + 6 subfolder arsip Google Drive secara otomatis.
 */
function setupRiskRegisterDatabase() {
  const ss = getOrCreateSpreadsheet_();
  ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  ensureSheetWithHeader_(ss, SHEETS.PER_UNIT, HEADERS.PER_UNIT);
  ensureSheetWithHeader_(ss, SHEETS.PRIORITY, HEADERS.PRIORITY);
  ensureSheetWithHeader_(ss, SHEETS.CATEGORIES, HEADERS.CATEGORIES);
  ensureSheetWithHeader_(ss, SHEETS.CONSOLIDATED_UNIT, HEADERS.CONSOLIDATED_UNIT);
  ensureSheetWithHeader_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS);
  ensureSheetWithHeader_(ss, SHEETS.AUDIT, HEADERS.AUDIT);
  ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
  ensureSheetWithHeader_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS);
  ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);

  const folder = getOrCreateArchiveFolder_();
  const subfolders = ensureArchiveSubfolders_(folder);

  return {
    ok: true,
    version: CONFIG.VERSION,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    driveFolderId: folder ? folder.getId() : '',
    subfolders: Object.keys(subfolders),
    message: 'Database Risk Register MHKN v3.0 (10 Sheet + 6 Folder Drive) siap digunakan.',
  };
}

function isAuthorized_(provided) {
  var expected = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
  if (!expected) return true; // legacy deployment: set SYNC_SECRET to enforce
  return !!provided && String(provided) === String(expected);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).toLowerCase() : '';
  const overrideSheetId = (e && e.parameter && e.parameter.spreadsheetId) ? String(e.parameter.spreadsheetId) : '';

  if ((action === 'ping' || action === 'pull') && !isAuthorized_(e && e.parameter && e.parameter.syncSecret)) {
    return jsonResponse_({ ok: false, error: 'Unauthorized' });
  }

  if (action === 'ping') {
    const ss = getOrCreateSpreadsheet_(overrideSheetId);
    const risksSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
    const unitsSheet = ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
    return jsonResponse_({
      ok: true,
      version: CONFIG.VERSION,
      service: 'Risk Register MHKN GAS Backend v3.0 (Two-Way Sync)',
      spreadsheetId: ss.getId(),
      riskCount: Math.max(0, risksSheet.getLastRow() - 1),
      unitCount: Math.max(0, unitsSheet.getLastRow() - 1),
      deletedCount: getDeletedRiskIds_().length,
      timestampWib: nowWib_(),
    });
  }

  if (action === 'pull') {
    return jsonResponse_(pullAllDatabaseData_(overrideSheetId));
  }

  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Risk Register MHKN — Portal Database Google Sheets & Drive')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    if (!isAuthorized_(payload.syncSecret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized' });
    }
    const action = String(payload.action || 'sync').toLowerCase();
    const txId = String(payload.txId || '').trim();

    if (action === 'ping') {
      const ss = getOrCreateSpreadsheet_(payload.spreadsheetId);
      return jsonResponse_({
        ok: true,
        version: CONFIG.VERSION,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        timestampWib: nowWib_(),
      });
    }

    const ss = getOrCreateSpreadsheet_(payload.spreadsheetId);

    // Idempotency guard: if this exact txId was already committed, do not duplicate
    if (txId && hasProcessedTx_(txId)) {
      const riskSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
      return jsonResponse_({
        ok: true,
        idempotent: true,
        version: CONFIG.VERSION,
        txId: txId,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        syncedRisks: Math.max(0, riskSheet.getLastRow() - 1),
        timestampWib: nowWib_(),
      });
    }

    // ------------------------------------------------------------------------
    // ACTION A: SURGICAL ID-BASED UPSERT (Create or Edit 1 risk without touching other rows)
    // ------------------------------------------------------------------------
    if (action === 'upsert_risk') {
      const target = payload.targetRisk;
      const riskId = String(payload.targetRiskId || (target && target.id) || '').trim();
      if (!target || !riskId) {
        return jsonResponse_({ ok: false, error: 'targetRisk atau riskId tidak valid.', timestampWib: nowWib_() });
      }

      // If this ID was previously deleted and is explicitly re-inserted, clear tombstone
      removeDeletedRiskId_(riskId);

      // 1. Upsert in Risks_Master by exact Column A ID (zero duplicates)
      const masterValues = mapRiskRowToMatrix_(target);
      const upsertMode = upsertRowByKey_(ss, SHEETS.RISKS, HEADERS.RISKS, 0, riskId, masterValues, 15);

      // 2. Upsert in Risk_Per_Unit by exact Column A ID
      if (payload.targetPerUnit) {
        upsertRowByKey_(
          ss,
          SHEETS.PER_UNIT,
          HEADERS.PER_UNIT,
          0,
          riskId,
          mapPerUnitRowToMatrix_(payload.targetPerUnit),
          9
        );
      }

      // 3. Upsert or remove in Risk_Priority by exact Column A ID
      if (payload.targetPriority && String(target.isPriority || '').toUpperCase() === 'YA') {
        upsertRowByKey_(
          ss,
          SHEETS.PRIORITY,
          HEADERS.PRIORITY,
          0,
          riskId,
          mapPriorityRowToMatrix_(payload.targetPriority),
          10
        );
      } else {
        deleteRowsByKey_(ss, SHEETS.PRIORITY, HEADERS.PRIORITY, 0, [riskId]);
      }

      // 4. Replace ONLY rows matching Risk ID (Column B index 1) in Evaluasi_Semester
      deleteRowsByKey_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS, 1, [riskId]);
      const targetEvals = Array.isArray(payload.targetEvaluations) ? payload.targetEvaluations : [];
      if (targetEvals.length > 0) {
        const evalSheet = ensureSheetWithHeader_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS);
        const evalMatrix = targetEvals.map(mapEvalRowToMatrix_);
        const startRow = evalSheet.getLastRow() + 1;
        evalSheet.getRange(startRow, 1, evalMatrix.length, HEADERS.EVALUATIONS.length).setValues(evalMatrix);
        applyGradingColumnColors_(evalSheet, startRow, evalMatrix, 11);
      }

      // 5. Append any new audit logs deduplicated by Log ID (preserving history)
      if (Array.isArray(payload.auditLogs) && payload.auditLogs.length > 0) {
        appendUniqueAuditLogs_(ss, payload.auditLogs);
      }

      // 6. Recalculate Rekap_Kategori, Consolidated_Unit, Master_Unit_MHKN directly from Risks_Master
      const totalRisks = rebuildSummariesFromMaster_(ss);

      // 7. Record Sync_Log & txId
      const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);
      logSheet.appendRow([
        nowWib_(),
        upsertMode === 'updated' ? 'UPSERT_UPDATE' : 'UPSERT_CREATE',
        payload.actor || 'Pengguna',
        totalRisks,
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS).getLastRow() - 1),
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS).getLastRow() - 1),
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.AUDIT, HEADERS.AUDIT).getLastRow() - 1),
        'BERHASIL',
        'ID: ' + riskId + ' (' + upsertMode + ') | txId: ' + (txId || '-')
      ]);
      if (txId) markTxProcessed_(txId);

      return jsonResponse_({
        ok: true,
        version: CONFIG.VERSION,
        mode: upsertMode,
        riskId: riskId,
        txId: txId,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        syncedRisks: totalRisks,
        timestampWib: nowWib_(),
      });
    }

    // ------------------------------------------------------------------------
    // ACTION B: SURGICAL ID-BASED DELETE (Delete ONLY matching riskId + save tombstone)
    // ------------------------------------------------------------------------
    if (action === 'delete_risk') {
      const idsToDelete = [];
      if (payload.targetRiskId) idsToDelete.push(String(payload.targetRiskId).trim());
      if (Array.isArray(payload.deletedRiskIds)) {
        payload.deletedRiskIds.forEach(function (d) {
          const clean = String(d || '').trim();
          if (clean && idsToDelete.indexOf(clean) === -1) idsToDelete.push(clean);
        });
      }
      if (idsToDelete.length === 0) {
        return jsonResponse_({ ok: false, error: 'Tidak ada riskId yang akan dihapus.', timestampWib: nowWib_() });
      }

      // Delete strictly by exact ID (NEVER by row number) and NEVER touch Laporan_Riwayat_Audit!
      const deletedMaster = deleteRowsByKey_(ss, SHEETS.RISKS, HEADERS.RISKS, 0, idsToDelete);
      const deletedPerUnit = deleteRowsByKey_(ss, SHEETS.PER_UNIT, HEADERS.PER_UNIT, 0, idsToDelete);
      const deletedPriority = deleteRowsByKey_(ss, SHEETS.PRIORITY, HEADERS.PRIORITY, 0, idsToDelete);
      const deletedEvals = deleteRowsByKey_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS, 1, idsToDelete);

      // Persist tombstones so deleted rows can NEVER resurrect
      addDeletedRiskIds_(idsToDelete);

      // Append deletion audit record while preserving all historical audit rows
      if (Array.isArray(payload.auditLogs) && payload.auditLogs.length > 0) {
        appendUniqueAuditLogs_(ss, payload.auditLogs);
      }

      // Recalculate summary sheets directly from remaining rows in Risks_Master
      const remainingRisks = rebuildSummariesFromMaster_(ss);

      const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);
      logSheet.appendRow([
        nowWib_(),
        'DELETE_RISK',
        payload.actor || 'Pengguna',
        remainingRisks,
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS).getLastRow() - 1),
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS).getLastRow() - 1),
        Math.max(0, ensureSheetWithHeader_(ss, SHEETS.AUDIT, HEADERS.AUDIT).getLastRow() - 1),
        'BERHASIL',
        'Hapus ID: ' + idsToDelete.join(', ') + ' (Master:' + deletedMaster + ', Unit:' + deletedPerUnit + ', Prio:' + deletedPriority + ', Eval:' + deletedEvals + ') | txId: ' + (txId || '-')
      ]);
      if (txId) markTxProcessed_(txId);

      return jsonResponse_({
        ok: true,
        version: CONFIG.VERSION,
        deletedIds: idsToDelete,
        deletedCount: deletedMaster,
        txId: txId,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        syncedRisks: remainingRisks,
        timestampWib: nowWib_(),
      });
    }

    // ------------------------------------------------------------------------
    // ACTION C: FULL RECONCILIATION SYNC (Admin QR — 10 sheets + 6 Drive folders)
    // ------------------------------------------------------------------------
    if (Array.isArray(payload.deletedRiskIds) && payload.deletedRiskIds.length > 0) {
      addDeletedRiskIds_(payload.deletedRiskIds);
    }
    const tombstoneMap = {};
    getDeletedRiskIds_().forEach(function (id) { tombstoneMap[id] = true; });

    const folder = getOrCreateArchiveFolder_(payload.driveFolderId);
    const subfolders = ensureArchiveSubfolders_(folder);

    const rawRisks = Array.isArray(payload.risks) ? payload.risks : [];
    const seenRiskIds = {};
    const risks = [];
    for (var ri = 0; ri < rawRisks.length; ri++) {
      var item = rawRisks[ri];
      var rid = String(item && item.id || '').trim();
      if (!rid || tombstoneMap[rid] || seenRiskIds[rid]) continue;
      seenRiskIds[rid] = true;
      risks.push(item);
    }

    const perUnit = (Array.isArray(payload.perUnit) ? payload.perUnit : []).filter(function (r) {
      var rid = String(r && r.id || '').trim();
      return rid && !tombstoneMap[rid];
    });
    const priorityRisks = (Array.isArray(payload.priorityRisks) ? payload.priorityRisks : []).filter(function (r) {
      var rid = String(r && r.id || '').trim();
      return rid && !tombstoneMap[rid];
    });
    const categories = Array.isArray(payload.categories) ? payload.categories : [];
    const consolidatedUnits = Array.isArray(payload.consolidatedUnits) ? payload.consolidatedUnits : [];
    const evaluations = (Array.isArray(payload.evaluations) ? payload.evaluations : []).filter(function (ev) {
      var rid = String(ev && ev.riskId || '').trim();
      return rid && !tombstoneMap[rid];
    });
    const auditLogs = Array.isArray(payload.auditLogs) ? payload.auditLogs : [];
    const units = Array.isArray(payload.units) ? payload.units : [];
    const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];

    // 1. Risks_Master (deduplicated by Risk ID)
    replaceTableRows_(ss, SHEETS.RISKS, HEADERS.RISKS, risks.map(mapRiskRowToMatrix_), 15);
    // 2. Risk_Per_Unit
    replaceTableRows_(ss, SHEETS.PER_UNIT, HEADERS.PER_UNIT, perUnit.map(mapPerUnitRowToMatrix_), 9);
    // 3. Risk_Priority
    replaceTableRows_(ss, SHEETS.PRIORITY, HEADERS.PRIORITY, priorityRisks.map(mapPriorityRowToMatrix_), 10);
    // 4. Rekap_Kategori
    const catMatrix = categories.map(function (c) {
      return [
        c.no || '', c.mhgCode || '', c.unitCode || '', c.name || '',
        c.total || 0, c.high || 0, c.moderate || 0, c.low || 0,
        c.s1High || 0, c.s1Moderate || 0, c.s1Low || 0,
        c.s2High || 0, c.s2Moderate || 0, c.s2Low || 0,
        c.carryForward || 0, c.newRiskS2 || 0, c.priority || 0
      ];
    });
    replaceTableRows_(ss, SHEETS.CATEGORIES, HEADERS.CATEGORIES, catMatrix, 0);
    // 5. Consolidated_Unit
    const consUnitMatrix = consolidatedUnits.map(function (u) {
      return [
        u.unitId || '', u.code || '', u.name || '', u.total || 0,
        u.high || 0, u.moderate || 0, u.low || 0, u.s1Total || 0, u.s2Total || 0,
        u.carryForward || 0, u.newRiskS2 || 0,
        u.done || 0, u.onProgress || 0, u.notYet || 0, u.closed || 0, u.belum || 0
      ];
    });
    replaceTableRows_(ss, SHEETS.CONSOLIDATED_UNIT, HEADERS.CONSOLIDATED_UNIT, consUnitMatrix, 0);
    // 6. Evaluasi_Semester
    replaceTableRows_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS, evaluations.map(mapEvalRowToMatrix_), 11);
    // 7. Laporan_Riwayat_Audit (merge unique audit logs so historical audit rows are never lost)
    if (auditLogs.length > 0) {
      appendUniqueAuditLogs_(ss, auditLogs);
    }
    // 8. Master_Unit_MHKN
    const unitMatrix = units.map(function (u) {
      return [
        u.id || '', u.order || 0, u.code || '', u.name || '',
        u.type || 'Resmi MHKN', u.active || 'Aktif', u.riskCount || 0
      ];
    });
    if (unitMatrix.length > 0) {
      replaceTableRows_(ss, SHEETS.UNITS, HEADERS.UNITS, unitMatrix, 0);
    }
    // 9. Daftar_Akun (Tanpa Password)
    const accMatrix = accounts.map(function (a) {
      return [
        a.uid || '', a.name || '', a.username || '', a.email || '',
        a.role || 'User Unit', a.unitCode || '-', a.unitName || '-', a.active || 'Aktif'
      ];
    });
    if (accMatrix.length > 0) {
      replaceTableRows_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS, accMatrix, 0);
    }

    // 10. Arsip JSON Snapshot ke Google Drive (folder 06_Laporan_dan_Riwayat)
    let archiveFileId = '';
    try {
      const targetArchiveFolder = subfolders['06_Laporan_dan_Riwayat'] || folder;
      if (targetArchiveFolder) {
        const stamp = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
        const file = targetArchiveFolder.createFile(
          'Backup_Risk_Register_MHKN_' + stamp + '.json',
          JSON.stringify(payload, null, 2),
          MimeType.PLAIN_TEXT
        );
        archiveFileId = file.getId();
      }
    } catch (driveErr) {}

    // 11. Catat Sync_Log
    const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);
    logSheet.appendRow([
      nowWib_(),
      'SYNC_PUSH_V3',
      payload.actor || 'Admin QR',
      risks.length,
      units.length,
      accounts.length,
      auditLogs.length,
      'BERHASIL',
      'Sinkronisasi penuh 10 sheet + arsip Drive selesai tanpa duplikasi | txId: ' + (txId || '-')
    ]);
    if (txId) markTxProcessed_(txId);

    return jsonResponse_({
      ok: true,
      version: CONFIG.VERSION,
      txId: txId,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      driveFolderId: folder ? folder.getId() : '',
      archiveFileId: archiveFileId,
      syncedRisks: risks.length,
      syncedUnits: units.length,
      syncedAccounts: accounts.length,
      syncedAuditLogs: auditLogs.length,
      timestampWib: nowWib_(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      version: CONFIG.VERSION,
      error: err && err.message ? err.message : String(err),
      timestampWib: nowWib_(),
    });
  } finally {
    lock.releaseLock();
  }
}

function getPortalSummary() {
  const ss = getOrCreateSpreadsheet_();
  const riskSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  const unitSheet = ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
  const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);

  const lastRiskRow = riskSheet.getLastRow();
  let high = 0, moderate = 0, low = 0, priority = 0;
  const preview = [];

  if (lastRiskRow > 1) {
    const vals = riskSheet.getRange(2, 1, lastRiskRow - 1, HEADERS.RISKS.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var idVal = String(vals[i][0] || '').trim();
      if (!idVal) continue;
      var g = resolveRowEffectiveGrading_(vals[i], 'ALL');
      if (g === 'HIGH') high++;
      else if (g === 'MODERATE') moderate++;
      else if (g === 'LOW') low++;
      if (String(vals[i][18]).toUpperCase() === 'YA') priority++;
      if (preview.length < 15) {
        preview.push({
          codeMhg: vals[i][3],
          codeUnit: vals[i][4],
          category: vals[i][5],
          description: vals[i][6],
          unit: vals[i][9],
          inherent: vals[i][13] !== '' ? vals[i][13] : (vals[i][27] || 'N/A'),
          grading: g || 'LOW',
        });
      }
    }
  }

  return {
    version: CONFIG.VERSION,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    totalRisks: Math.max(0, lastRiskRow - 1),
    totalUnits: Math.max(0, unitSheet.getLastRow() - 1),
    totalLogs: Math.max(0, logSheet.getLastRow() - 1),
    high: high,
    moderate: moderate,
    low: low,
    priority: priority,
    preview: preview,
    checkedAtWib: nowWib_(),
  };
}

// ============================================================================
// Row Mappers, Surgical ID-Based Upsert/Delete, Tombstones & Idempotency
// ============================================================================
function mapRiskRowToMatrix_(r) {
  return [
    r.id || '', r.year || 2027, r.relation || 'Berlanjut (S1 → S2)',
    r.riskCodeMhg || '', r.riskCodeUnit || '', r.category || '',
    r.description || '', r.impactDescription || '', r.reporter || '',
    r.ownerPrimary || '', r.ownerAdditional || '-',
    r.severity !== undefined && r.severity !== null ? r.severity : '',
    r.likelihood !== undefined && r.likelihood !== null ? r.likelihood : '',
    r.inherent !== undefined && r.inherent !== null ? r.inherent : '',
    r.grading || '',
    r.mitigationPlan || '', r.dueDate || '', r.dueDateMonth || '',
    r.isPriority || 'TIDAK',
    r.sem1S !== undefined && r.sem1S !== null ? r.sem1S : '',
    r.sem1L !== undefined && r.sem1L !== null ? r.sem1L : '',
    r.sem1Residual !== undefined && r.sem1Residual !== null ? r.sem1Residual : '',
    r.sem1Grading || '',
    r.sem1Rpn !== '' && r.sem1Rpn !== undefined && r.sem1Rpn !== null && r.sem1Rpn !== 'N/A'
      ? (String(r.sem1Rpn).indexOf('%') !== -1 ? String(r.sem1Rpn) : r.sem1Rpn + '%')
      : (r.sem1Rpn === 'N/A' ? 'N/A' : ''),
    r.sem1Status || 'Belum Dievaluasi',
    r.sem2S !== undefined && r.sem2S !== null ? r.sem2S : '',
    r.sem2L !== undefined && r.sem2L !== null ? r.sem2L : '',
    r.sem2Residual !== undefined && r.sem2Residual !== null ? r.sem2Residual : '',
    r.sem2Grading || '',
    r.sem2Rpn !== '' && r.sem2Rpn !== undefined && r.sem2Rpn !== null
      ? (String(r.sem2Rpn).indexOf('%') !== -1 ? String(r.sem2Rpn) : r.sem2Rpn + '%')
      : '',
    r.sem2Status || 'Belum Dievaluasi',
    r.updatedAt || nowIso_()
  ];
}

function mapPerUnitRowToMatrix_(r) {
  return [
    r.id || '', r.year || 2027, r.ownerPrimary || '', r.riskCodeUnit || '',
    r.riskCodeMhg || '', r.category || '', r.description || '',
    r.inherent !== undefined && r.inherent !== null ? r.inherent : '',
    r.gradingAwal || '', r.mitigationPlan || '',
    r.dueDate || '', r.isPriority || 'TIDAK', r.gradingS1 || '', r.statusS1 || '',
    r.gradingS2 || '', r.statusS2 || '', r.updatedAt || nowIso_()
  ];
}

function mapPriorityRowToMatrix_(r) {
  return [
    r.id || '', r.year || 2027, r.riskCodeMhg || '', r.riskCodeUnit || '',
    r.ownerPrimary || '', r.category || '', r.description || '',
    r.gradingS1 || '', r.gradingS2 || '', r.gradingActive || '',
    r.statusActive || '', r.dueDate || '', r.updatedAt || nowIso_()
  ];
}

function mapEvalRowToMatrix_(ev) {
  return [
    ev.evalKey || '', ev.riskId || '', ev.year || 2027, ev.semester || '',
    ev.riskCodeMhg || '', ev.riskCodeUnit || '', ev.ownerPrimary || '',
    ev.category || '', ev.beforeGrading || '',
    ev.residualScore !== undefined && ev.residualScore !== null ? ev.residualScore : '',
    ev.afterGrading || '',
    ev.rpn !== '' && ev.rpn !== undefined && ev.rpn !== null
      ? (String(ev.rpn).indexOf('%') !== -1 ? String(ev.rpn) : ev.rpn + '%')
      : '',
    ev.status || 'Belum Dievaluasi', ev.notes || '', ev.mitigationPlan || '',
    ev.updatedAt || nowIso_()
  ];
}

function upsertRowByKey_(ss, sheetName, headers, keyColIdx, keyVal, rowValues, gradingColIndex) {
  const sheet = ensureSheetWithHeader_(ss, sheetName, headers);
  const lastRow = sheet.getLastRow();
  const targetKey = String(keyVal || '').trim();
  const matchedRows = [];

  if (lastRow > 1) {
    const keys = sheet.getRange(2, keyColIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === targetKey) {
        matchedRows.push(i + 2);
      }
    }
  }

  if (matchedRows.length > 0) {
    // Update the first matching row in place
    const keepRow = matchedRows[0];
    sheet.getRange(keepRow, 1, 1, headers.length).setValues([rowValues]);
    applyGradingColumnColors_(sheet, keepRow, [rowValues], gradingColIndex);
    // Clean any accidental duplicate rows with the exact same ID (bottom-up)
    for (var d = matchedRows.length - 1; d >= 1; d--) {
      sheet.deleteRow(matchedRows[d]);
    }
    return 'updated';
  }

  const nextRow = Math.max(2, lastRow + 1);
  sheet.getRange(nextRow, 1, 1, headers.length).setValues([rowValues]);
  applyGradingColumnColors_(sheet, nextRow, [rowValues], gradingColIndex);
  return 'created';
}

function deleteRowsByKey_(ss, sheetName, headers, keyColIdx, keysToDelete) {
  const sheet = ensureSheetWithHeader_(ss, sheetName, headers);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1 || !keysToDelete || keysToDelete.length === 0) return 0;

  const lookup = {};
  for (var k = 0; k < keysToDelete.length; k++) {
    var clean = String(keysToDelete[k] || '').trim();
    if (clean) lookup[clean] = true;
  }

  const colVals = sheet.getRange(2, keyColIdx + 1, lastRow - 1, 1).getValues();
  let removed = 0;
  // Delete bottom-up so row indices never shift unexpectedly
  for (var i = colVals.length - 1; i >= 0; i--) {
    var cellKey = String(colVals[i][0] || '').trim();
    if (cellKey && lookup[cellKey]) {
      sheet.deleteRow(i + 2);
      removed++;
    }
  }
  return removed;
}

function appendUniqueAuditLogs_(ss, auditLogs) {
  const sheet = ensureSheetWithHeader_(ss, SHEETS.AUDIT, HEADERS.AUDIT);
  const lastRow = sheet.getLastRow();
  const existingIds = {};
  if (lastRow > 1) {
    const colA = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < colA.length; i++) {
      var id = String(colA[i][0] || '').trim();
      if (id) existingIds[id] = true;
    }
  }
  const newRows = [];
  for (var j = 0; j < auditLogs.length; j++) {
    var l = auditLogs[j];
    var lid = String(l && l.id || '').trim();
    if (!lid || existingIds[lid]) continue;
    existingIds[lid] = true;
    newRows.push([
      lid, l.createdAt || nowIso_(), l.year || 2027, l.action || '', l.semester || 'ALL',
      l.riskCodeMhg || '', l.riskCodeUnit || '', l.ownerPrimary || '', l.category || '',
      l.beforeGrading || '-', l.afterGrading || '-', l.beforeStatus || '-',
      l.afterStatus || '-', l.summary || '', l.actorName || '', l.actorRole || ''
    ]);
  }
  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, HEADERS.AUDIT.length).setValues(newRows);
  }
}

function resolveRowEffectiveGrading_(row, period) {
  const rel = String(row[2] || '').toLowerCase();
  const isNewS2 = rel.indexOf('new risk') !== -1 || rel.indexOf('khusus semester 2') !== -1;
  const gAwal = String(row[14] || '').toUpperCase();
  const gS1 = String(row[22] || '').toUpperCase();
  const gS2 = String(row[28] || '').toUpperCase();
  const valid = function (g) { return g === 'HIGH' || g === 'MODERATE' || g === 'LOW'; };

  if (period === 'S1') {
    if (isNewS2) return '';
    return valid(gS1) ? gS1 : (valid(gAwal) ? gAwal : '');
  }
  if (period === 'S2') {
    if (valid(gS2)) return gS2;
    if (isNewS2) return '';
    return valid(gS1) ? gS1 : (valid(gAwal) ? gAwal : '');
  }
  if (valid(gS2)) return gS2;
  if (!isNewS2 && valid(gS1)) return gS1;
  if (!isNewS2 && valid(gAwal)) return gAwal;
  return '';
}

function resolveRowActiveStatus_(row) {
  const rel = String(row[2] || '').toLowerCase();
  const isNewS2 = rel.indexOf('new risk') !== -1 || rel.indexOf('khusus semester 2') !== -1;
  const s1Status = String(row[24] || 'Belum Dievaluasi').trim();
  const s2Status = String(row[30] || 'Belum Dievaluasi').trim();
  const s2Score = row[27];
  if (isNewS2) return s2Status || 'Belum Dievaluasi';
  if ((s2Score !== '' && s2Score !== null) || (s2Status && s2Status !== 'Belum Dievaluasi' && s2Status !== 'N/A')) {
    return s2Status;
  }
  return s1Status || 'Belum Dievaluasi';
}

function rebuildSummariesFromMaster_(ss) {
  const riskSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  const lastRow = riskSheet.getLastRow();
  const rows = [];
  if (lastRow > 1) {
    const raw = riskSheet.getRange(2, 1, lastRow - 1, HEADERS.RISKS.length).getValues();
    for (var i = 0; i < raw.length; i++) {
      if (String(raw[i][0] || '').trim()) rows.push(raw[i]);
    }
  }

  // 1. Rebuild Rekap_Kategori
  const catMatrix = CATEGORY_DEFS.map(function (cat) {
    let total = 0, high = 0, mod = 0, low = 0;
    let s1H = 0, s1M = 0, s1L = 0, s2H = 0, s2M = 0, s2L = 0;
    let cf = 0, newS2 = 0, prio = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (String(r[5] || '').trim().toLowerCase() !== cat.name.toLowerCase()) continue;
      total++;
      var rel = String(r[2] || '').toLowerCase();
      var isNewS2 = rel.indexOf('new risk') !== -1;
      var isS1Only = rel.indexOf('hanya semester 1') !== -1;
      if (isNewS2) newS2++;
      else if (!isS1Only) cf++;
      if (String(r[18] || '').toUpperCase() === 'YA') prio++;

      var gAll = resolveRowEffectiveGrading_(r, 'ALL');
      if (gAll === 'HIGH') high++; else if (gAll === 'MODERATE') mod++; else if (gAll === 'LOW') low++;
      if (!isNewS2) {
        var g1 = resolveRowEffectiveGrading_(r, 'S1');
        if (g1 === 'HIGH') s1H++; else if (g1 === 'MODERATE') s1M++; else if (g1 === 'LOW') s1L++;
      }
      if (!isS1Only) {
        var g2 = resolveRowEffectiveGrading_(r, 'S2');
        if (g2 === 'HIGH') s2H++; else if (g2 === 'MODERATE') s2M++; else if (g2 === 'LOW') s2L++;
      }
    }
    return [cat.no, cat.mhgCode, cat.unitCode, cat.name, total, high, mod, low, s1H, s1M, s1L, s2H, s2M, s2L, cf, newS2, prio];
  });
  replaceTableRows_(ss, SHEETS.CATEGORIES, HEADERS.CATEGORIES, catMatrix, 0);

  // 2. Rebuild Consolidated_Unit and update risk count in Master_Unit_MHKN
  const unitSheet = ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
  const unitLastRow = unitSheet.getLastRow();
  if (unitLastRow > 1) {
    const unitVals = unitSheet.getRange(2, 1, unitLastRow - 1, HEADERS.UNITS.length).getValues();
    const consMatrix = [];
    const updatedUnitMatrix = [];
    for (var u = 0; u < unitVals.length; u++) {
      var unitId = String(unitVals[u][0] || '');
      var unitOrder = unitVals[u][1];
      var unitCode = String(unitVals[u][2] || '');
      var unitName = String(unitVals[u][3] || '');
      var unitType = String(unitVals[u][4] || 'Resmi MHKN');
      var unitActive = String(unitVals[u][5] || 'Aktif');
      var uTotal = 0, uH = 0, uM = 0, uL = 0, s1T = 0, s2T = 0, uCf = 0, uNew = 0;
      var done = 0, onProg = 0, notYet = 0, closed = 0, belum = 0;

      for (var rIdx = 0; rIdx < rows.length; rIdx++) {
        var rr = rows[rIdx];
        if (String(rr[9] || '').trim().toUpperCase() !== unitName.trim().toUpperCase()) continue;
        uTotal++;
        var relStr = String(rr[2] || '').toLowerCase();
        var isNew = relStr.indexOf('new risk') !== -1;
        var isS1Only = relStr.indexOf('hanya semester 1') !== -1;
        if (!isNew) s1T++;
        if (!isS1Only) s2T++;
        if (isNew) uNew++; else if (!isS1Only) uCf++;
        var g = resolveRowEffectiveGrading_(rr, 'ALL');
        if (g === 'HIGH') uH++; else if (g === 'MODERATE') uM++; else if (g === 'LOW') uL++;
        var st = resolveRowActiveStatus_(rr);
        if (st === 'Done') done++;
        else if (st === 'On Progress') onProg++;
        else if (st === 'Not Yet') notYet++;
        else if (st === 'Closed') closed++;
        else belum++;
      }

      consMatrix.push([unitId, unitCode, unitName, uTotal, uH, uM, uL, s1T, s2T, uCf, uNew, done, onProg, notYet, closed, belum]);
      updatedUnitMatrix.push([unitId, unitOrder, unitCode, unitName, unitType, unitActive, uTotal]);
    }
    replaceTableRows_(ss, SHEETS.CONSOLIDATED_UNIT, HEADERS.CONSOLIDATED_UNIT, consMatrix, 0);
    replaceTableRows_(ss, SHEETS.UNITS, HEADERS.UNITS, updatedUnitMatrix, 0);
  }

  return rows.length;
}

function getDeletedRiskIds_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('MHKN_DELETED_RISK_IDS');
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch (e) {
    return [];
  }
}

function addDeletedRiskIds_(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const props = PropertiesService.getScriptProperties();
  const current = getDeletedRiskIds_();
  const map = {};
  current.forEach(function (id) { if (id) map[id] = true; });
  ids.forEach(function (id) {
    var clean = String(id || '').trim();
    if (clean) map[clean] = true;
  });
  const merged = Object.keys(map).slice(-500);
  props.setProperty('MHKN_DELETED_RISK_IDS', JSON.stringify(merged));
}

function removeDeletedRiskId_(id) {
  const clean = String(id || '').trim();
  if (!clean) return;
  const props = PropertiesService.getScriptProperties();
  const filtered = getDeletedRiskIds_().filter(function (x) { return x !== clean; });
  props.setProperty('MHKN_DELETED_RISK_IDS', JSON.stringify(filtered));
}

function hasProcessedTx_(txId) {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('MHKN_PROCESSED_TX_IDS');
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.indexOf(txId) !== -1;
  } catch (e) {
    return false;
  }
}

function markTxProcessed_(txId) {
  if (!txId) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty('MHKN_PROCESSED_TX_IDS');
    const arr = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(arr) ? arr : [];
    if (list.indexOf(txId) === -1) {
      list.push(txId);
    }
    props.setProperty('MHKN_PROCESSED_TX_IDS', JSON.stringify(list.slice(-200)));
  } catch (e) {}
}

// ============================================================================
// Internal Helpers
// ============================================================================
function getOrCreateSpreadsheet_(overrideId) {
  const targetId = String(overrideId || CONFIG.SPREADSHEET_ID || '').trim();
  if (targetId) return SpreadsheetApp.openById(targetId);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('MHKN_RISK_DB_ID');
  if (savedId) {
    try { return SpreadsheetApp.openById(savedId); } catch (e) {}
  }

  const created = SpreadsheetApp.create(CONFIG.DEFAULT_DB_NAME);
  props.setProperty('MHKN_RISK_DB_ID', created.getId());
  return created;
}

function getOrCreateArchiveFolder_(overrideFolderId) {
  try {
    const targetId = String(overrideFolderId || CONFIG.DRIVE_FOLDER_ID || '').trim();
    if (targetId) return DriveApp.getFolderById(targetId);

    const props = PropertiesService.getScriptProperties();
    const savedId = props.getProperty('MHKN_ARCHIVE_FOLDER_ID');
    if (savedId) {
      try { return DriveApp.getFolderById(savedId); } catch (e) {}
    }

    const iter = DriveApp.getFoldersByName(CONFIG.DEFAULT_FOLDER_NAME);
    const folder = iter.hasNext() ? iter.next() : DriveApp.createFolder(CONFIG.DEFAULT_FOLDER_NAME);
    props.setProperty('MHKN_ARCHIVE_FOLDER_ID', folder.getId());
    return folder;
  } catch (e) {
    return null;
  }
}

function ensureArchiveSubfolders_(rootFolder) {
  const result = {};
  if (!rootFolder) return result;
  for (var i = 0; i < DRIVE_SUBFOLDERS.length; i++) {
    var name = DRIVE_SUBFOLDERS[i];
    try {
      var iter = rootFolder.getFoldersByName(name);
      result[name] = iter.hasNext() ? iter.next() : rootFolder.createFolder(name);
    } catch (e) {}
  }
  return result;
}

function ensureSheetWithHeader_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() !== headers.length) {
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setBackground(CONFIG.HEADER_BG);
    headerRange.setFontColor(CONFIG.HEADER_FG);
    headerRange.setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function applyGradingColumnColors_(sheet, startRow, rows, gradingColIndex) {
  if (!gradingColIndex || gradingColIndex <= 0 || rows.length === 0) return;
  const bgColors = rows.map(function (r) {
    const g = String(r[gradingColIndex - 1] || '').toUpperCase();
    if (g === 'HIGH') return ['#FEE2E2'];
    if (g === 'MODERATE') return ['#FEF9C3'];
    if (g === 'LOW') return ['#DCFCE7'];
    return ['#F8FAFC'];
  });
  sheet.getRange(startRow, gradingColIndex, rows.length, 1).setBackgrounds(bgColors).setFontWeight('bold');
}

function replaceTableRows_(ss, name, headers, rows, gradingColIndex) {
  const sheet = ensureSheetWithHeader_(ss, name, headers);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(headers.length, sheet.getLastColumn())).clearContent().clearFormat();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
    applyGradingColumnColors_(sheet, 2, rows, gradingColIndex);
  }
}

function formatCellDate_(val, asIsoDateTime) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(
      val,
      CONFIG.TIMEZONE,
      asIsoDateTime ? "yyyy-MM-dd'T'HH:mm:ss'Z'" : 'yyyy-MM-dd'
    );
  }
  return String(val).trim();
}

function parseOptionalScore_(val) {
  if (val === '' || val === null || val === undefined) return null;
  const str = String(val).trim().toUpperCase();
  if (!str || str === 'N/A' || str === '-') return null;
  const n = Number(str);
  return isNaN(n) ? null : n;
}

function pullAllDatabaseData_(overrideSheetId) {
  const ss = getOrCreateSpreadsheet_(overrideSheetId);
  const sheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  const evalSheet = ensureSheetWithHeader_(ss, SHEETS.EVALUATIONS, HEADERS.EVALUATIONS);

  // Build evaluation notes lookup from Evaluasi_Semester (key = riskId + '__S1' / '__S2')
  const evalNotesMap = {};
  const evalLastRow = evalSheet.getLastRow();
  if (evalLastRow > 1) {
    const evalVals = evalSheet.getRange(2, 1, evalLastRow - 1, HEADERS.EVALUATIONS.length).getValues();
    evalVals.forEach(function (er) {
      const rId = String(er[1] || '').trim();
      const semStr = String(er[3] || '').toLowerCase();
      const note = String(er[13] || '').trim();
      if (!rId || !note) return;
      if (semStr.indexOf('2') !== -1) evalNotesMap[rId + '__S2'] = note;
      else if (semStr.indexOf('1') !== -1) evalNotesMap[rId + '__S1'] = note;
    });
  }

  const deletedIds = getDeletedRiskIds_();
  const deletedLookup = {};
  deletedIds.forEach(function (id) { deletedLookup[id] = true; });

  const lastRow = sheet.getLastRow();
  const seenIds = {};
  const records = [];
  if (lastRow > 1) {
    const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.RISKS.length).getValues();
    values.forEach(function (row) {
      const id = String(row[0] || '').trim();
      if (!id || deletedLookup[id] || seenIds[id]) return;
      seenIds[id] = true;

      const relation = String(row[2] || 'Berlanjut (S1 → S2)').trim();
      const isNewS2 = relation.toLowerCase().indexOf('new risk') !== -1;

      records.push({
        id: id,
        year: Number(row[1]) || 2027,
        relation: relation,
        riskCodeMhg: String(row[3] || '').trim(),
        riskCodeUnit: String(row[4] || '').trim(),
        category: String(row[5] || '').trim(),
        description: String(row[6] || '').trim(),
        impactDescription: String(row[7] || ''),
        reporter: String(row[8] || '').trim(),
        ownerPrimary: String(row[9] || '').trim(),
        ownerAdditional: String(row[10] || '').trim(),
        severity: isNewS2 ? null : parseOptionalScore_(row[11]),
        likelihood: isNewS2 ? null : parseOptionalScore_(row[12]),
        inherent: isNewS2 ? null : parseOptionalScore_(row[13]),
        grading: String(row[14] || '').trim(),
        mitigationPlan: String(row[15] || ''),
        dueDate: formatCellDate_(row[16], false),
        dueDateMonth: String(row[17] || '').trim(),
        isPriority: String(row[18] || '').trim().toUpperCase() === 'YA',
        sem1S: isNewS2 ? null : parseOptionalScore_(row[19]),
        sem1L: isNewS2 ? null : parseOptionalScore_(row[20]),
        sem1Residual: isNewS2 ? null : parseOptionalScore_(row[21]),
        sem1Grading: String(row[22] || '').trim(),
        sem1Rpn: String(row[23] || '').trim(),
        sem1Status: isNewS2 ? 'N/A' : (String(row[24] || 'Belum Dievaluasi').trim() || 'Belum Dievaluasi'),
        sem1Notes: evalNotesMap[id + '__S1'] || '',
        sem2S: parseOptionalScore_(row[25]),
        sem2L: parseOptionalScore_(row[26]),
        sem2Residual: parseOptionalScore_(row[27]),
        sem2Grading: String(row[28] || '').trim(),
        sem2Rpn: String(row[29] || '').trim(),
        sem2Status: String(row[30] || 'Belum Dievaluasi').trim() || 'Belum Dievaluasi',
        sem2Notes: evalNotesMap[id + '__S2'] || '',
        updatedAt: formatCellDate_(row[31], true) || nowIso_(),
      });
    });
  }
  return {
    ok: true,
    version: CONFIG.VERSION,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    total: records.length,
    risks: records,
    deletedRiskIds: deletedIds,
    timestampWib: nowWib_(),
  };
}

function nowWib_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss') + ' WIB';
}

function nowIso_() {
  return Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
}

/**
 * Generates the complete, copy-pasteable Index.html companion file for Google Apps Script Web App.
 */
export function generateGasIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Risk Register MHKN — Database Google Sheets &amp; Drive</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      background: linear-gradient(135deg, #f0f6fc 0%, #eaf6f3 100%);
      color: #0f172a;
      min-height: 100vh;
      padding: 24px 16px;
    }
    .container { max-width: 1080px; margin: 0 auto; }
    .hero {
      background: linear-gradient(125deg, #003865 0%, #00529b 50%, #008c6e 100%);
      color: #ffffff;
      border-radius: 20px;
      padding: 28px 32px;
      box-shadow: 0 12px 32px rgba(0, 82, 155, 0.18);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .badge {
      display: inline-block;
      background: rgba(255, 255, 255, 0.16);
      border: 1px solid rgba(255, 255, 255, 0.28);
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 10px;
    }
    .hero h1 { font-size: 24px; font-weight: 700; margin-bottom: 6px; }
    .hero p { font-size: 13px; color: rgba(255, 255, 255, 0.88); max-width: 620px; line-height: 1.5; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #ffffff;
      color: #00529b;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      padding: 10px 18px;
      border-radius: 12px;
      border: none;
      cursor: pointer;
    }
    .btn:hover { background: #f8fafc; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 14px;
      margin-top: 20px;
    }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 18px 20px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .card-label { font-size: 12px; color: #64748b; font-weight: 600; }
    .card-value { font-size: 28px; font-weight: 800; margin-top: 6px; color: #00529b; }
    .high { color: #dc2626; }
    .mod { color: #ca8a04; }
    .low { color: #16a34a; }
    .table-card {
      margin-top: 20px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .table-header {
      padding: 16px 20px;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .table-header h2 { font-size: 15px; font-weight: 700; }
    .meta { font-size: 12px; color: #64748b; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    thead { background: #00529b; color: #ffffff; }
    th, td { padding: 11px 14px; text-align: left; border-bottom: 1px solid #f1f5f9; }
    .pill {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }
    .pill-HIGH { background: #fee2e2; color: #b91c1c; }
    .pill-MODERATE { background: #fef9c3; color: #854d0e; }
    .pill-LOW { background: #dcfce7; color: #15803d; }
    .footer { text-align: center; font-size: 11px; color: #64748b; margin-top: 20px; }
  </style>
</head>
<body>
  <div class="container">
    <section class="hero">
      <div>
        <div class="badge">Mayapada Hospital Kuningan · Google Sheets &amp; Drive Two-Way Sync v3.0</div>
        <h1>Database Risk Register MHKN (Two-Way Sync)</h1>
        <p>Endpoint Google Apps Script v3.0 aktif dengan sinkronisasi dua arah otomatis berbasis ID (Create, Edit, Delete + Tombstone anti duplikasi) pada 10 sheet resmi serta 6 folder arsip Google Drive.</p>
      </div>
      <div>
        <a id="openSheetBtn" href="#" target="_blank" rel="noopener" class="btn">Buka Google Sheets</a>
      </div>
    </section>

    <section class="grid">
      <div class="card"><div class="card-label">Total Risiko</div><div id="statTotal" class="card-value">-</div></div>
      <div class="card"><div class="card-label">High (12–25)</div><div id="statHigh" class="card-value high">-</div></div>
      <div class="card"><div class="card-label">Moderate (5–11)</div><div id="statMod" class="card-value mod">-</div></div>
      <div class="card"><div class="card-label">Low (1–4)</div><div id="statLow" class="card-value low">-</div></div>
      <div class="card"><div class="card-label">Unit MHKN</div><div id="statUnits" class="card-value">-</div></div>
    </section>

    <section class="table-card">
      <div class="table-header">
        <h2>Pratinjau Data Risiko Tersinkron</h2>
        <span id="checkedAt" class="meta">Memuat data dari Google Sheets...</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Kode MHG</th>
              <th>Kode Unit</th>
              <th>Unit</th>
              <th>Kategori</th>
              <th>Deskripsi Risiko</th>
              <th>Skor</th>
              <th>Grading</th>
            </tr>
          </thead>
          <tbody id="riskBody">
            <tr><td colspan="7" style="text-align:center;color:#64748b;padding:24px;">Memuat data...</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <div class="footer">Risk Register MHKN · Quality &amp; Risk Department · Mayapada Hospital Kuningan</div>
  </div>

  <script>
    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderSummary(data) {
      document.getElementById('statTotal').textContent = data.totalRisks;
      document.getElementById('statHigh').textContent = data.high;
      document.getElementById('statMod').textContent = data.moderate;
      document.getElementById('statLow').textContent = data.low;
      document.getElementById('statUnits').textContent = data.totalUnits;
      document.getElementById('checkedAt').textContent = 'Terakhir dicek: ' + data.checkedAtWib;
      if (data.spreadsheetUrl) {
        document.getElementById('openSheetBtn').href = data.spreadsheetUrl;
      }

      var tbody = document.getElementById('riskBody');
      if (!data.preview || data.preview.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:24px;">Belum ada data risiko tersinkron. Jalankan "Sinkronkan Data" dari aplikasi web Risk Register MHKN.</td></tr>';
        return;
      }

      tbody.innerHTML = data.preview.map(function (r) {
        return '<tr>'
          + '<td><strong>' + escapeHtml(r.codeMhg) + '</strong></td>'
          + '<td>' + escapeHtml(r.codeUnit) + '</td>'
          + '<td>' + escapeHtml(r.unit) + '</td>'
          + '<td>' + escapeHtml(r.category) + '</td>'
          + '<td>' + escapeHtml(r.description) + '</td>'
          + '<td><strong>' + escapeHtml(r.inherent) + '</strong></td>'
          + '<td><span class="pill pill-' + escapeHtml(r.grading) + '">' + escapeHtml(r.grading) + '</span></td>'
          + '</tr>';
      }).join('');
    }

    if (typeof google !== 'undefined' && google.script && google.script.run) {
      google.script.run
        .withSuccessHandler(renderSummary)
        .withFailureHandler(function (err) {
          document.getElementById('checkedAt').textContent = 'Gagal memuat: ' + (err && err.message ? err.message : err);
        })
        .getPortalSummary();
    } else {
      document.getElementById('checkedAt').textContent = 'Pratinjau lokal — jalankan melalui Google Apps Script Web App untuk memuat data Sheets.';
    }
  </script>
</body>
</html>
`;
}
