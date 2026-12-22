import * as XLSX from 'xlsx';
import {
  HospitalUnit,
  MIN_RISK_YEAR,
  RISK_CATEGORIES,
  RiskCategoryName,
  RiskItem,
  RiskYear,
  UserAccountRecord,
  calculateRpnPercentage,
  calculateScore,
  formatOwnerAdditionalUnitsOnly,
  getResidualScore,
  getRiskGrading,
  getSemesterRelation,
  isNewSemester2Risk,
  isSameUnitName,
  normalizeDueMonthName,
  resolveActiveEvaluation,
} from '../types/risk';
import { toDisplayPlainText } from './richList';

export interface ExportContext {
  year: RiskYear;
  unitLabel: string;
  filterSummary?: string;
  period?: 'ALL' | 'S1' | 'S2';
}

const EXACT_22_HEADERS = [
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
  'Severity 2',
  'Likelihood/Probability 3',
  'Inherent Risk 4',
  'Grading 5',
  'RPN',
  'Status',
];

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

  const dataRows: Array<Array<string | number>> = [EXACT_22_HEADERS];

  risks.forEach((r, idx) => {
    const inherent = calculateScore(r.severity, r.likelihood);
    const inherentGrading = getRiskGrading(inherent);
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
      r.severity,
      r.likelihood,
      inherent,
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
    12, // Severity 2
    24, // Likelihood/Probability 3
    15, // Inherent Risk 4
    12, // Grading 5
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

  const highCount = risks.filter((r) => getRiskGrading(calculateScore(r.severity, r.likelihood)) === 'HIGH').length;
  const modCount = risks.filter((r) => getRiskGrading(calculateScore(r.severity, r.likelihood)) === 'MODERATE').length;
  const lowCount = risks.filter((r) => getRiskGrading(calculateScore(r.severity, r.likelihood)) === 'LOW').length;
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
 * Generates and downloads the full 5-sheet Master Excel (.xlsx) workbook
 * specifically formatted to upload to Google Drive -> Open with Google Sheets
 * and connect seamlessly with Code.gs.
 */
export function exportMasterRiskWorkbook(
  risks: RiskItem[],
  units: HospitalUnit[],
  accounts: UserAccountRecord[]
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Risks_Master
  const riskRows = risks.map((r) => {
    const inherent = calculateScore(r.severity, r.likelihood);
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
      'Periode Risiko': relationLabel,
      'Risk Code': r.riskCodeMhg,
      'Risk Code Unit': r.riskCodeUnit,
      'Risk Category': r.category,
      'Risk Description': toDisplayPlainText(r.description),
      'Impact Description': toDisplayPlainText(r.impactDescription),
      'Risk Reporter': r.reporter,
      'Risk Owner Utama': r.ownerPrimary,
      'Risk Owner Tambahan': formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '-',
      Severity: r.severity,
      'Likelihood/Probability': r.likelihood,
      'Inherent Risk': inherent,
      Grading: getRiskGrading(inherent),
      'Mitigation Plan or Measurement': toDisplayPlainText(r.mitigationPlan),
      'Due Date': r.dueDate || '',
      'Due Date Month': normalizeDueMonthName(r.dueDateMonth),
      Priority: r.isPriority ? 'YA' : 'TIDAK',
      'Semester 1 Severity 2': isNewS2 ? 'N/A' : (r.semester1.severity ?? ''),
      'Semester 1 Likelihood/Probability 3': isNewS2 ? 'N/A' : (r.semester1.likelihood ?? ''),
      'Semester 1 Inherent Risk 4': isNewS2 ? 'N/A' : (res1 ?? ''),
      'Semester 1 Grading 5': isNewS2 ? 'N/A' : (res1 !== null ? getRiskGrading(res1) : ''),
      'Semester 1 RPN (%)': isNewS2 ? 'N/A' : (rpn1 !== null ? `${rpn1}%` : ''),
      'Semester 1 Status': isNewS2 ? 'N/A (Baru Sem 2)' : r.semester1.status,
      'Semester 2 Severity 2': relation === 's1_only' ? '' : (r.semester2.severity ?? ''),
      'Semester 2 Likelihood/Probability 3': relation === 's1_only' ? '' : (r.semester2.likelihood ?? ''),
      'Semester 2 Inherent Risk 4': relation === 's1_only' ? '' : (res2 ?? ''),
      'Semester 2 Grading 5': relation === 's1_only' ? '' : (res2 !== null ? getRiskGrading(res2) : ''),
      'Semester 2 RPN (%)': relation === 's1_only' ? '' : (rpn2 !== null ? `${rpn2}%` : ''),
      'Semester 2 Status': relation === 's1_only' ? 'Hanya Sem 1' : r.semester2.status,
      'Updated At': r.updatedAt,
    };
  });
  const wsRisks = XLSX.utils.json_to_sheet(
    riskRows.length > 0 ? riskRows : [{ ID: '', Tahun: 2026, 'Risk Category': 'Operational' }]
  );
  XLSX.utils.book_append_sheet(wb, wsRisks, 'Risks_Master');

  // Sheet 2: Rekap_Kategori (8 Risk Category MHKN)
  const catRows = RISK_CATEGORIES.map((cat, idx) => {
    const sub = risks.filter((r) => r.category === cat.name);
    let high = 0;
    let moderate = 0;
    let low = 0;
    let priority = 0;
    for (const r of sub) {
      const g = getRiskGrading(calculateScore(r.severity, r.likelihood));
      if (g === 'HIGH') high++;
      else if (g === 'MODERATE') moderate++;
      else low++;
      if (r.isPriority) priority++;
    }
    return {
      No: idx + 1,
      'Kode MHG': cat.mhgCode,
      'Kode Unit': cat.unitCode,
      'Nama Risk Category': cat.name,
      'Total Risiko': sub.length,
      'High (12-25)': high,
      'Moderate (5-11)': moderate,
      'Low (1-4)': low,
      'Priority Risk': priority,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catRows), 'Rekap_Kategori');

  // Sheet 3: Master_Unit_MHKN
  const unitRows = units.map((u) => ({
    'Unit ID': u.id,
    Urutan: u.order,
    'Kode Unit': u.code,
    'Nama Unit': u.name,
    'Status Unit': u.isDefault ? 'Resmi MHKN (32 Unit)' : 'Tambahan',
    Aktif: u.active ? 'Aktif' : 'Nonaktif',
    'Jumlah Risiko': risks.filter((r) => isSameUnitName(r.ownerPrimary, u.name)).length,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(unitRows), 'Master_Unit_MHKN');

  // Sheet 4: Daftar_Akun (Tanpa Password)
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

  // Sheet 5: Sync_Log & Panduan
  const guideRows = [
    { Langkah: 1, Instruksi: 'Unggah file Excel Master ini ke Google Drive lalu klik kanan -> Buka dengan Google Sheets.' },
    { Langkah: 2, Instruksi: 'Di Google Sheets, buka menu Extensions -> Apps Script.' },
    { Langkah: 3, Instruksi: 'Salin kode Code.gs dari menu Sinkronisasi Database lalu tempel ke file Code.gs di Apps Script.' },
    { Langkah: 4, Instruksi: 'Buat file HTML baru bernama Index (Index.html) lalu tempel kode Index.html dari aplikasi.' },
    { Langkah: 5, Instruksi: 'Klik Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).' },
    { Langkah: 6, Instruksi: 'Salin URL Web App (/exec) dan simpan di menu Sinkronisasi Database Risk Register MHKN.' },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(guideRows), 'Panduan_Connect_GAS');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Master_Risk_Register_MHKN_Connect_Sheets_${dateStamp}.xlsx`);
}

/**
 * Parses an uploaded .xlsx or .csv file into validated risk drafts ready for atomic Firestore import.
 */
export async function parseImportedRisksFile(
  file: File,
  units: HospitalUnit[]
): Promise<ImportedRiskDraft[]> {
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
      !Number.isNaN(rawYear) && rawYear >= MIN_RISK_YEAR && rawYear <= 2100 ? rawYear : 2026;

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

    const dueDate = getCol('Due Date', 'DUE DATE', 'dueDate');
    const dueMonth =
      normalizeDueMonthName(getCol('Due Date Month', 'Due Month', 'DUE DATE MONTH', 'dueDateMonth')) ||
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
