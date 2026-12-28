import * as XLSX from 'xlsx';
import {
  HospitalUnit,
  MAX_RISK_YEAR,
  MIN_RISK_YEAR,
  RISK_CATEGORIES,
  RiskAuditLogRecord,
  RiskCategoryName,
  RiskItem,
  RiskYear,
  UserAccountRecord,
  calculateRpnPercentage,
  formatOwnerAdditionalUnitsOnly,
  getInherentScore,
  getIsoDateYear,
  getResidualScore,
  getRiskGrading,
  getSemesterRelation,
  isNewSemester2Risk,
  isSameUnitName,
  isValidCalendarIsoDate,
  isVisibleInSemester,
  monthFromIsoDate,
  normalizeDueMonthName,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
} from '../types/risk';
import { toDisplayPlainText } from './richList';

export interface ExportContext {
  year: RiskYear;
  unitLabel: string;
  filterSummary?: string;
  period?: 'ALL' | 'S1' | 'S2';
}

function getExact22Headers(period: 'ALL' | 'S1' | 'S2'): string[] {
  const semLabel = period === 'S1' ? 'Semester 1' : 'Semester 2';
  return [
    'No',
    'Risk Code',
    'Risk Code Unit',
    'Risk Category',
    'Risk Description',
    'Impact Description',
    'Risk Reporter',
    'Risk Owner Utama',
    'Risk Owner Tambahan',
    'Severity',
    'Likelihood/Probability',
    'Inherent Risk',
    'Grading',
    'Mitigation Plan or Measurement',
    'Due Date',
    'Due Date Month',
    `Severity ${semLabel}`,
    `Likelihood/Probability ${semLabel}`,
    `Inherent Risk ${semLabel}`,
    `Grading ${semLabel}`,
    'RPN',
    'Status',
  ];
}

/**
 * Generates and downloads a formatted Excel (.xlsx) workbook
 * containing the EXACT 22 Risk Register columns in exact website order,
 * full Indonesian month names, proper number/percentage formatting,
 * auto widths, wrapped text hints, and a Ringkasan metadata sheet.
 */
export function exportRisksToXlsx(risks: RiskItem[], ctx: ExportContext): void {
  const period = ctx.period ?? 'ALL';
  const periodLabel =
    period === 'S1'
      ? 'Semester 1'
      : period === 'S2'
      ? 'Semester 2'
      : 'Keseluruhan (S1 & S2)';

  const dataRows: Array<Array<string | number>> = [getExact22Headers(period)];

  risks.forEach((r, idx) => {
    const inherent = getInherentScore(r);
    const inherentGrading = inherent !== null ? getRiskGrading(inherent) : 'N/A';
    const evalView = resolveActiveEvaluation(r, period);
    const fullMonth = normalizeDueMonthName(r.dueDateMonth) || '';
    const statusText = evalView.isNa
      ? period === 'S1'
        ? 'N/A (Baru Sem 2)'
        : 'Hanya Sem 1'
      : String(evalView.status);

    dataRows.push([
      idx + 1,
      r.riskCodeMhg,
      r.riskCodeUnit,
      r.category,
      toDisplayPlainText(r.description),
      toDisplayPlainText(r.impactDescription),
      r.reporter || '',
      r.ownerPrimary,
      formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '',
      r.severity ?? 'N/A',
      r.likelihood ?? 'N/A',
      inherent ?? 'N/A',
      inherentGrading,
      toDisplayPlainText(r.mitigationPlan),
      r.dueDate || '',
      fullMonth,
      evalView.isNa ? 'N/A' : (evalView.severity2 ?? ''),
      evalView.isNa ? 'N/A' : (evalView.likelihood3 ?? ''),
      evalView.isNa ? 'N/A' : (evalView.inherentRisk4 ?? ''),
      evalView.isNa ? 'N/A' : (evalView.grading5 ?? ''),
      evalView.isNa ? 'N/A' : (evalView.rpn !== null ? evalView.rpn / 100 : ''),
      statusText,
    ]);
  });

  if (risks.length === 0) {
    const emptyRow: Array<string | number> = Array(22).fill('');
    emptyRow[4] = 'Tidak ada data risiko pada filter ini.';
    dataRows.push(emptyRow);
  }

  const wsData = XLSX.utils.aoa_to_sheet(dataRows);

  // Format RPN percentage column (column U, index 20) properly as numeric percentage
  for (let rowIdx = 1; rowIdx <= risks.length; rowIdx++) {
    const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c: 20 });
    const cell = wsData[cellRef];
    if (cell && typeof cell.v === 'number') {
      cell.t = 'n';
      cell.z = '0%';
    }
  }

  // Auto column widths clamped cleanly for readability and wrapped multi-line text
  const baseWidths = [
    5,  // No
    18, // Risk Code
    18, // Risk Code Unit
    24, // Risk Category
    44, // Risk Description
    44, // Impact Description
    22, // Risk Reporter
    18, // Risk Owner Utama
    22, // Risk Owner Tambahan
    10, // Severity
    22, // Likelihood/Probability
    14, // Inherent Risk
    12, // Grading
    46, // Mitigation Plan or Measurement
    13, // Due Date
    16, // Due Date Month
    18, // Severity Semester 1/2
    30, // Likelihood/Probability Semester 1/2
    22, // Inherent Risk Semester 1/2
    18, // Grading Semester 1/2
    10, // RPN
    18, // Status
  ];
  wsData['!cols'] = baseWidths.map((wch) => ({ wch }));
  wsData['!autofilter'] = { ref: `A1:V${Math.max(1, dataRows.length)}` };

  // Row height hint for multi-line wrapped descriptions
  wsData['!rows'] = dataRows.map((row, i) => {
    if (i === 0) return { hpt: 28 };
    const descLines = String(row[4] ?? '').split('\n').length;
    const impLines = String(row[5] ?? '').split('\n').length;
    const mitLines = String(row[13] ?? '').split('\n').length;
    const maxLines = Math.max(descLines, impLines, mitLines, 1);
    return { hpt: Math.min(180, Math.max(22, maxLines * 14)) };
  });

  const highCount = risks.filter((r) => {
    const eff = resolveEffectiveRiskGrading(r, period);
    return !eff.isNa && eff.grading === 'HIGH';
  }).length;
  const modCount = risks.filter((r) => {
    const eff = resolveEffectiveRiskGrading(r, period);
    return !eff.isNa && eff.grading === 'MODERATE';
  }).length;
  const lowCount = risks.filter((r) => {
    const eff = resolveEffectiveRiskGrading(r, period);
    return !eff.isNa && eff.grading === 'LOW';
  }).length;
  const prioCount = risks.filter((r) => r.isPriority).length;

  const generatedAt = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'full',
    timeStyle: 'medium',
  }).format(new Date());

  const summaryRows = [
    { Informasi: 'Rumah Sakit', Nilai: 'Mayapada Hospital Kuningan (MHKN)' },
    { Informasi: 'Judul Laporan', Nilai: `Risk Register MHKN Tahun ${ctx.year}` },
    { Informasi: 'Periode Evaluasi', Nilai: periodLabel },
    { Informasi: 'Cakupan Unit', Nilai: ctx.unitLabel },
    { Informasi: 'Filter Aktif', Nilai: ctx.filterSummary || 'Semua Data Terfilter' },
    { Informasi: 'Tanggal Ekspor (WIB)', Nilai: `${generatedAt} WIB` },
    { Informasi: 'Jumlah Kolom', Nilai: '22 Kolom Resmi Risk Register MHKN' },
    { Informasi: 'Total Risiko', Nilai: risks.length },
    { Informasi: 'High (12–25)', Nilai: highCount },
    { Informasi: 'Moderate (5–11)', Nilai: modCount },
    { Informasi: 'Low (1–4)', Nilai: lowCount },
    { Informasi: 'Priority Risk', Nilai: prioCount },
  ];

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 26 }, { wch: 50 }];

  XLSX.utils.book_append_sheet(wb, wsData, 'Risk Register');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');

  const safeUnit = ctx.unitLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Risk_Register_MHKN_${ctx.year}_${safeUnit}_${dateStamp}.xlsx`);
}

export interface ImportedRiskDraft {
  year: RiskYear;
  category: RiskCategoryName;
  description: string;
  impactDescription: string[];
  reporter: string;
  ownerPrimary: string;
  ownerAdditional: string;
  severity: number;
  likelihood: number;
  mitigationPlan: string[];
  dueDate: string;
  dueDateMonth: string;
  isPriority: boolean;
}

/**
 * Generates and downloads the full 10-sheet Master Excel (.xlsx) workbook
 * specifically formatted to upload to Google Drive -> Open with Google Sheets
 * and connect seamlessly with Code.gs (zero duplication across sheets).
 */
export function exportMasterRiskWorkbook(
  risks: RiskItem[],
  units: HospitalUnit[],
  accounts: UserAccountRecord[],
  auditLogs: RiskAuditLogRecord[] = []
): void {
  const wb = XLSX.utils.book_new();
  const uniqueRisks = Array.from(new Map(risks.map((r) => [r.id, r])).values());

  // Sheet 1: Risks_Master (Master Risk Register MHG)
  const riskRows = uniqueRisks.map((r) => {
    const inherent = getInherentScore(r);
    const isNewS2 = isNewSemester2Risk(r);
    const relation = getSemesterRelation(r);
    const relationLabel =
      relation === 'new_s2'
        ? 'New Risk - Semester 2'
        : relation === 's1_only'
        ? 'Hanya Semester 1'
        : 'Berlanjut (S1 → S2)';
    const res1 = isNewS2 ? null : getResidualScore(r.semester1);
    const res2 = getResidualScore(r.semester2);
    const rpn1 = isNewS2 ? null : calculateRpnPercentage(inherent, res1);
    const rpn2 = calculateRpnPercentage(inherent, res2);
    return {
      ID: r.id,
      Tahun: r.year,
      'Relasi Semester': relationLabel,
      'Risk Code (MHG)': r.riskCodeMhg,
      'Risk Code Unit': r.riskCodeUnit,
      'Risk Category': r.category,
      'Risk Description': toDisplayPlainText(r.description),
      'Impact Description': toDisplayPlainText(r.impactDescription),
      'Risk Reporter': r.reporter,
      'Risk Owner Utama': r.ownerPrimary,
      'Risk Owner Tambahan': formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '-',
      Severity: r.severity ?? 'N/A',
      Likelihood: r.likelihood ?? 'N/A',
      'Inherent Risk': inherent ?? 'N/A',
      'Grading S1 Awal': inherent !== null ? getRiskGrading(inherent) : 'N/A',
      'Mitigation Plan': toDisplayPlainText(r.mitigationPlan),
      'Due Date': r.dueDate || '',
      'Due Month': normalizeDueMonthName(r.dueDateMonth),
      Priority: r.isPriority ? 'YA' : 'TIDAK',
      'Sem1 S': isNewS2 ? 'N/A' : (r.semester1.severity ?? ''),
      'Sem1 L': isNewS2 ? 'N/A' : (r.semester1.likelihood ?? ''),
      'Sem1 Residual': isNewS2 ? 'N/A' : (res1 ?? ''),
      'Sem1 Grading': isNewS2 ? 'N/A' : (res1 !== null ? getRiskGrading(res1) : ''),
      'Sem1 RPN (%)': isNewS2 ? 'N/A' : (rpn1 !== null ? `${rpn1}%` : ''),
      'Sem1 Status': isNewS2 ? 'N/A' : r.semester1.status,
      'Sem2 S': relation === 's1_only' ? '' : (r.semester2.severity ?? ''),
      'Sem2 L': relation === 's1_only' ? '' : (r.semester2.likelihood ?? ''),
      'Sem2 Residual': relation === 's1_only' ? '' : (res2 ?? ''),
      'Sem2 Grading': relation === 's1_only' ? '' : (res2 !== null ? getRiskGrading(res2) : ''),
      'Sem2 RPN (%)': relation === 's1_only' ? '' : (rpn2 !== null ? `${rpn2}%` : ''),
      'Sem2 Status': relation === 's1_only' ? 'Hanya Sem 1' : r.semester2.status,
      'Updated At': r.updatedAt,
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      riskRows.length > 0 ? riskRows : [{ ID: '', Tahun: MIN_RISK_YEAR, 'Risk Category': 'Operational' }]
    ),
    'Risks_Master'
  );

  // Sheet 2: Risk_Per_Unit (terurut per unit & kode unit kategori)
  const perUnitRows = [...uniqueRisks]
    .sort((a, b) => {
      const unitCmp = a.ownerPrimary.localeCompare(b.ownerPrimary);
      return unitCmp !== 0 ? unitCmp : a.riskCodeUnit.localeCompare(b.riskCodeUnit);
    })
    .map((r) => {
      const inherent = getInherentScore(r);
      const effS1 = resolveEffectiveRiskGrading(r, 'S1');
      const effS2 = resolveEffectiveRiskGrading(r, 'S2');
      return {
        ID: r.id,
        Tahun: r.year,
        'Unit Kerja': r.ownerPrimary,
        'Risk Code Unit': r.riskCodeUnit,
        'Risk Code (MHG)': r.riskCodeMhg,
        'Risk Category': r.category,
        'Risk Description': toDisplayPlainText(r.description),
        'Inherent Risk': inherent ?? 'N/A',
        'Grading Awal': inherent !== null ? getRiskGrading(inherent) : 'N/A',
        'Mitigation Plan': toDisplayPlainText(r.mitigationPlan),
        'Due Date': r.dueDate || '',
        Priority: r.isPriority ? 'YA' : 'TIDAK',
        'Grading S1': effS1.isNa ? 'N/A' : effS1.grading,
        'Status S1': isNewSemester2Risk(r) ? 'N/A' : r.semester1.status,
        'Grading S2': effS2.isNa ? 'Belum Dievaluasi' : effS2.grading,
        'Status S2': r.semester2.status,
        'Updated At': r.updatedAt,
      };
    });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      perUnitRows.length > 0 ? perUnitRows : [{ Info: 'Belum ada data risiko per unit.' }]
    ),
    'Risk_Per_Unit'
  );

  // Sheet 3: Risk_Priority
  const priorityRows = uniqueRisks
    .filter((r) => r.isPriority)
    .map((r) => {
      const effS1 = resolveEffectiveRiskGrading(r, 'S1');
      const effS2 = resolveEffectiveRiskGrading(r, 'S2');
      const effAll = resolveEffectiveRiskGrading(r, 'ALL');
      const evalAll = resolveActiveEvaluation(r, 'ALL');
      return {
        ID: r.id,
        Tahun: r.year,
        'Risk Code (MHG)': r.riskCodeMhg,
        'Risk Code Unit': r.riskCodeUnit,
        'Risk Owner Utama': r.ownerPrimary,
        'Risk Category': r.category,
        'Risk Description': toDisplayPlainText(r.description),
        'Grading S1': effS1.isNa ? 'N/A' : effS1.grading,
        'Grading S2': effS2.isNa ? 'Belum Dievaluasi' : effS2.grading,
        'Grading Aktif': effAll.isNa ? 'N/A' : effAll.grading,
        'Status Aktif': evalAll.isNa ? 'N/A' : evalAll.status,
        'Due Date': r.dueDate || '',
        'Updated At': r.updatedAt,
      };
    });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      priorityRows.length > 0 ? priorityRows : [{ Info: 'Belum ada risiko prioritas (Priority Risk).' }]
    ),
    'Risk_Priority'
  );

  // Sheet 4: Rekap_Kategori (8 Risk Category MHKN — All, S1, S2, Carry Forward, New Risk S2)
  const catRows = RISK_CATEGORIES.map((cat, idx) => {
    const sub = uniqueRisks.filter((r) => r.category === cat.name);
    let high = 0, moderate = 0, low = 0;
    let s1High = 0, s1Moderate = 0, s1Low = 0;
    let s2High = 0, s2Moderate = 0, s2Low = 0;
    let carryForward = 0, newRiskS2 = 0, priority = 0;

    for (const r of sub) {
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
      No: idx + 1,
      'Kode MHG': cat.mhgCode,
      'Kode Unit': cat.unitCode,
      'Nama Risk Category': cat.name,
      'Total Risiko': sub.length,
      'High (All)': high,
      'Moderate (All)': moderate,
      'Low (All)': low,
      'S1 High': s1High,
      'S1 Moderate': s1Moderate,
      'S1 Low': s1Low,
      'S2 High': s2High,
      'S2 Moderate': s2Moderate,
      'S2 Low': s2Low,
      'Carry Forward': carryForward,
      'New Risk S2': newRiskS2,
      'Priority Risk': priority,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catRows), 'Rekap_Kategori');

  // Sheet 5: Consolidated_Unit
  const consolidatedUnitRows = units.map((u) => {
    const unitRisks = uniqueRisks.filter((r) => isSameUnitName(r.ownerPrimary, u.name));
    let high = 0, moderate = 0, low = 0;
    let s1Total = 0, s2Total = 0, carryForward = 0, newRiskS2 = 0;
    let done = 0, onProgress = 0, notYet = 0, closed = 0, belum = 0;

    for (const r of unitRisks) {
      const effAll = resolveEffectiveRiskGrading(r, 'ALL');
      if (!effAll.isNa) {
        if (effAll.grading === 'HIGH') high++;
        else if (effAll.grading === 'MODERATE') moderate++;
        else low++;
      }
      if (isVisibleInSemester(r, 'S1')) s1Total++;
      if (isVisibleInSemester(r, 'S2')) s2Total++;
      const rel = getSemesterRelation(r);
      if (rel === 'continuing') carryForward++;
      if (rel === 'new_s2') newRiskS2++;

      const evalAll = resolveActiveEvaluation(r, 'ALL');
      if (!evalAll.isNa) {
        if (evalAll.status === 'Done') done++;
        else if (evalAll.status === 'On Progress') onProgress++;
        else if (evalAll.status === 'Not Yet') notYet++;
        else if (evalAll.status === 'Closed') closed++;
        else belum++;
      }
    }

    return {
      'Unit ID': u.id,
      'Kode Unit': u.code,
      'Nama Unit': u.name,
      'Total Risiko': unitRisks.length,
      'High (All)': high,
      'Moderate (All)': moderate,
      'Low (All)': low,
      'S1 Total': s1Total,
      'S2 Total': s2Total,
      'Carry Forward': carryForward,
      'New Risk S2': newRiskS2,
      Done: done,
      'On Progress': onProgress,
      'Not Yet': notYet,
      Closed: closed,
      'Belum Dievaluasi': belum,
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(consolidatedUnitRows),
    'Consolidated_Unit'
  );

  // Sheet 6: Evaluasi_Semester (Semester 1 & Semester 2 log terstruktur)
  const evaluationRows: Array<Record<string, string | number>> = [];
  for (const r of uniqueRisks) {
    const inherent = getInherentScore(r);
    const inherentGrading = inherent !== null ? getRiskGrading(inherent) : 'N/A';
    const isNewS2 = isNewSemester2Risk(r);
    const mitigationText = toDisplayPlainText(r.mitigationPlan);

    if (!isNewS2) {
      const res1 = getResidualScore(r.semester1);
      const rpn1 = calculateRpnPercentage(inherent, res1);
      evaluationRows.push({
        'Eval Key': `${r.id}__S1`,
        'Risk ID': r.id,
        Tahun: r.year,
        Semester: 'Semester 1',
        'Risk Code (MHG)': r.riskCodeMhg,
        'Risk Code Unit': r.riskCodeUnit,
        'Risk Owner Utama': r.ownerPrimary,
        'Risk Category': r.category,
        'Grading Sebelum': inherentGrading,
        'Skor Residual': res1 ?? '',
        'Grading Sesudah': res1 !== null ? getRiskGrading(res1) : 'Belum Dievaluasi',
        'RPN (%)': rpn1 !== null ? `${rpn1}%` : '',
        'Status Evaluasi': r.semester1.status,
        'Catatan Evaluasi': r.semester1.notes || '',
        'Mitigation Plan': mitigationText,
        'Updated At': r.updatedAt,
      });
    }

    const res1 = isNewS2 ? null : getResidualScore(r.semester1);
    const baselineS2 = isNewS2
      ? 'New Risk S2'
      : res1 !== null
      ? getRiskGrading(res1)
      : inherentGrading;
    const res2 = getResidualScore(r.semester2);
    const rpn2 = calculateRpnPercentage(inherent, res2);
    evaluationRows.push({
      'Eval Key': `${r.id}__S2`,
      'Risk ID': r.id,
      Tahun: r.year,
      Semester: 'Semester 2',
      'Risk Code (MHG)': r.riskCodeMhg,
      'Risk Code Unit': r.riskCodeUnit,
      'Risk Owner Utama': r.ownerPrimary,
      'Risk Category': r.category,
      'Grading Sebelum': baselineS2,
      'Skor Residual': res2 ?? '',
      'Grading Sesudah': res2 !== null ? getRiskGrading(res2) : 'Belum Dievaluasi',
      'RPN (%)': rpn2 !== null ? `${rpn2}%` : '',
      'Status Evaluasi': r.semester2.status,
      'Catatan Evaluasi': r.semester2.notes || '',
      'Mitigation Plan': mitigationText,
      'Updated At': r.updatedAt,
    });
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      evaluationRows.length > 0 ? evaluationRows : [{ Info: 'Belum ada data evaluasi semester.' }]
    ),
    'Evaluasi_Semester'
  );

  // Sheet 7: Laporan_Riwayat_Audit
  const auditRows = auditLogs.map((log) => ({
    'Log ID': log.id,
    'Waktu (ISO)': log.createdAt,
    Tahun: log.year,
    Aksi: log.action,
    Semester: log.semester || '-',
    'Risk Code (MHG)': log.riskCodeMhg,
    'Risk Code Unit': log.riskCodeUnit,
    'Unit Kerja': log.ownerPrimary,
    Kategori: log.category,
    'Grading Sebelum': log.beforeGrading || '-',
    'Grading Sesudah': log.afterGrading || '-',
    'Status Sebelum': log.beforeStatus || '-',
    'Status Sesudah': log.afterStatus || '-',
    'Ringkasan Perubahan': log.summary,
    Pelaku: log.actorName,
    Peran: log.actorRole === 'admin_qr' ? 'Admin QR' : 'Unit',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      auditRows.length > 0 ? auditRows : [{ Info: 'Belum ada riwayat perubahan (audit log).' }]
    ),
    'Laporan_Riwayat_Audit'
  );

  // Sheet 8: Master_Unit_MHKN
  const unitRows = units.map((u) => ({
    'Unit ID': u.id,
    Urutan: u.order,
    'Kode Unit': u.code,
    'Nama Unit': u.name,
    'Status Unit': u.isDefault ? 'Resmi MHKN (32 Unit)' : 'Tambahan',
    Aktif: u.active ? 'Aktif' : 'Nonaktif',
    'Jumlah Risiko': uniqueRisks.filter((r) => isSameUnitName(r.ownerPrimary, u.name)).length,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(unitRows), 'Master_Unit_MHKN');

  // Sheet 9: Daftar_Akun (Tanpa Password)
  const accRows = accounts.map((a) => ({
    UID: a.uid,
    'Nama Pengguna': a.name,
    'Username / Email': a.email || a.username,
    Jabatan: a.jobRole || '-',
    Peran: a.role === 'admin_qr' ? 'Admin QR (All Access)' : 'User Unit',
    'Unit Akses':
      a.role === 'admin_qr'
        ? 'Semua Unit'
        : (a.allowedUnitNames && a.allowedUnitNames.length > 0
            ? a.allowedUnitNames.join(', ')
            : a.unitName || '-'),
    'Status Aktif': a.active ? 'Aktif' : 'Nonaktif',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      accRows.length > 0 ? accRows : [{ Info: 'Belum ada akun terdaftar.' }]
    ),
    'Daftar_Akun'
  );

  // Sheet 10: Panduan_Connect_GAS
  const guideRows = [
    { Langkah: 1, Instruksi: 'Unggah file Excel Master (10 Sheet) ini ke Google Drive lalu klik kanan -> Buka dengan Google Sheets.' },
    { Langkah: 2, Instruksi: 'Di Google Sheets, buka menu Extensions -> Apps Script.' },
    { Langkah: 3, Instruksi: 'Salin kode Code.gs terbaru dari menu Sinkronisasi Database lalu tempel ke file Code.gs di Apps Script.' },
    { Langkah: 4, Instruksi: 'Buat file HTML baru bernama Index (Index.html) lalu tempel kode Index.html dari aplikasi.' },
    { Langkah: 5, Instruksi: 'Klik Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).' },
    { Langkah: 6, Instruksi: 'Salin URL Web App (/exec) dan simpan di menu Sinkronisasi Database. Saat sinkron, 6 subfolder arsip Drive otomatis terbentuk.' },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(guideRows), 'Panduan_Connect_GAS');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Master_Risk_Register_MHKN_10Sheet_${dateStamp}.xlsx`);
}

/**
 * Parses an uploaded .xlsx or .csv file into validated risk drafts ready for atomic Firestore import.
 */
export async function parseImportedRisksFile(
  file: File,
  units: HospitalUnit[]
): Promise<ImportedRiskDraft[]> {
  // Guard the spreadsheet parser: only small .xlsx/.csv files from trusted sources.
  // NOTE: xlsx@0.18.5 has known advisories (CVE-2023-30533, CVE-2024-22363);
  // upgrade to SheetJS >= 0.20.3 from cdn.sheetjs.com or migrate to ExcelJS.
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('Ukuran file impor maksimal 5 MB.');
  }
  if (!/\.(xlsx|csv)$/i.test(file.name)) {
    throw new Error('Format file harus .xlsx atau .csv.');
  }
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((n) => /risk/i.test(n)) || wb.SheetNames[0];
  if (!sheetName) return [];

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
    defval: '',
  });

  const validCategoryNames = new Set(RISK_CATEGORIES.map((c) => c.name));
  const fallbackUnit = units[0]?.name ?? 'IT';

  const drafts: ImportedRiskDraft[] = [];

  for (const row of rawRows) {
    const getCol = (...keys: string[]): string => {
      for (const k of keys) {
        for (const rowKey of Object.keys(row)) {
          if (rowKey.trim().toLowerCase() === k.toLowerCase()) {
            const val = String(row[rowKey] ?? '').trim();
            if (val) return val;
          }
        }
      }
      return '';
    };

    const description = getCol('Risk Description', 'RISK DESCRIPTION', 'Deskripsi', 'description');
    if (description.length < 3) continue;

    const rawYear = Number.parseInt(getCol('Tahun', 'Year', 'year'), 10);
    const year: RiskYear =
      !Number.isNaN(rawYear) && rawYear >= MIN_RISK_YEAR && rawYear <= MAX_RISK_YEAR
        ? rawYear
        : MIN_RISK_YEAR;

    const rawCat = getCol('Risk Category', 'RISK CATEGORY', 'Kategori', 'category');
    const matchedCat =
      Array.from(validCategoryNames).find(
        (c) => c.toLowerCase() === rawCat.toLowerCase()
      ) ?? 'Operational';

    const rawOwner = getCol('Risk Owner Utama', 'RISK OWNER UTAMA', 'Unit', 'ownerPrimary');
    const matchedUnit =
      units.find((u) => isSameUnitName(u.name, rawOwner))?.name ?? fallbackUnit;

    const rawImpact = getCol('Impact Description', 'IMPACT DESCRIPTION', 'Dampak', 'impactDescription');
    const impacts = rawImpact
      ? rawImpact
          .split(/\r?\n/)
          .map((s) => s.replace(/^\d+\.\s*/, '').trim())
          .filter(Boolean)
      : ['Berpotensi mengganggu mutu layanan unit terkait.'];

    const rawMitigation = getCol(
      'Mitigation Plan or Measurement',
      'Mitigation Plan',
      'MITIGATION PLAN OR MEASUREMENT',
      'Mitigasi',
      'mitigationPlan'
    );
    const mitigations = rawMitigation
      ? rawMitigation
          .split(/\r?\n/)
          .map((s) => s.replace(/^\d+\.\s*/, '').trim())
          .filter(Boolean)
      : ['Melakukan monitoring dan evaluasi berkala oleh kepala unit.'];

    const sev = Math.min(5, Math.max(1, Number.parseInt(getCol('Severity', 'SEVERITY', 'severity'), 10) || 3));
    const lik = Math.min(
      5,
      Math.max(
        1,
        Number.parseInt(
          getCol('Likelihood/Probability', 'Likelihood', 'LIKELIHOOD', 'likelihood'),
          10
        ) || 2
      )
    );

    const rawDueDate = getCol('Due Date', 'DUE DATE', 'dueDate');
    const parsedDueYear = getIsoDateYear(rawDueDate);
    const dueDate =
      isValidCalendarIsoDate(rawDueDate) &&
      parsedDueYear !== null &&
      parsedDueYear >= MIN_RISK_YEAR &&
      parsedDueYear <= MAX_RISK_YEAR
        ? rawDueDate
        : `${year}-06-30`;
    const dueMonth =
      normalizeDueMonthName(getCol('Due Date Month', 'Due Month', 'DUE DATE MONTH', 'dueDateMonth')) ||
      monthFromIsoDate(dueDate) ||
      'Juni';
    const prioRaw = getCol('Priority', 'PRIORITY RISK', 'isPriority').toLowerCase();
    const isPriority = ['ya', 'yes', 'true', '1', 'priority'].includes(prioRaw);

    drafts.push({
      year,
      category: matchedCat,
      description,
      impactDescription: impacts,
      reporter: getCol('Risk Reporter', 'RISK REPORTER', 'Pelapor', 'reporter') || matchedUnit,
      ownerPrimary: matchedUnit,
      ownerAdditional: getCol('Risk Owner Tambahan', 'RISK OWNER TAMBAHAN', 'ownerAdditional').replace(/^-$/, ''),
      severity: sev,
      likelihood: lik,
      mitigationPlan: mitigations,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : '',
      dueDateMonth: dueMonth,
      isPriority,
    });
  }

  return drafts.slice(0, 200);
}
