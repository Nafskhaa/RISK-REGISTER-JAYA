import {
  DatabaseSyncConfig,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskItem,
  UserAccountRecord,
  calculateRpnPercentage,
  calculateScore,
  formatOwnerAdditionalUnitsOnly,
  getResidualScore,
  getRiskGrading,
} from '../types/risk';

export interface SheetSchemaDef {
  sheetName: string;
  purpose: string;
  primaryKey: string;
  columns: string[];
}

export const DATABASE_SHEETS_SCHEMA: SheetSchemaDef[] = [
  {
    sheetName: 'Risks_Master',
    purpose: 'Seluruh data risiko periode 2026 & 2027 (Inherent, Mitigasi, Due Date, Residual S1/S2, RPN %).',
    primaryKey: 'ID Risiko (risk_id)',
    columns: [
      'ID',
      'Tahun',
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
      'Grading',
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
    sheetName: 'Rekap_Kategori',
    purpose: 'Rekapitulasi otomatis 8 Risk Category MHKN (Total, High, Moderate, Low, Priority).',
    primaryKey: 'Kode Kategori MHG',
    columns: [
      'No',
      'Kode MHG',
      'Kode Unit',
      'Nama Risk Category',
      'Total Risiko',
      'High (12-25)',
      'Moderate (5-11)',
      'Low (1-4)',
      'Priority Risk',
    ],
  },
  {
    sheetName: 'Master_Unit_MHKN',
    purpose: 'Daftar resmi 32+ unit kerja Mayapada Hospital Kuningan (unit bawaan + tambahan).',
    primaryKey: 'Unit ID',
    columns: ['Unit ID', 'Urutan', 'Kode Unit', 'Nama Unit', 'Status Unit', 'Aktif', 'Jumlah Risiko'],
  },
  {
    sheetName: 'Daftar_Akun',
    purpose: 'Daftar akun pengguna & pemetaan unit (tanpa kata sandi / password demi keamanan).',
    primaryKey: 'Firebase UID',
    columns: ['UID', 'Nama Pengguna', 'Username', 'Email', 'Peran', 'Kode Unit', 'Unit Kerja', 'Status Aktif'],
  },
  {
    sheetName: 'Sync_Log',
    purpose: 'Riwayat aktivitas sinkronisasi dua arah, jumlah baris tersimpan, dan status koneksi.',
    primaryKey: 'Timestamp WIB',
    columns: ['Waktu (WIB)', 'Aksi', 'Sumber', 'Jumlah Risiko', 'Jumlah Unit', 'Jumlah Akun', 'Status', 'Catatan'],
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

/**
 * Builds the structured JSON sync payload sent to Google Apps Script (no passwords ever included).
 */
export function buildSyncPayload(
  risks: RiskItem[],
  units: HospitalUnit[],
  accounts: UserAccountRecord[],
  config: DatabaseSyncConfig,
  actorName: string
) {
  const riskRows = risks.map((r) => {
    const inherent = calculateScore(r.severity, r.likelihood);
    const res1 = getResidualScore(r.semester1);
    const res2 = getResidualScore(r.semester2);
    return {
      id: r.id,
      year: r.year,
      riskCodeMhg: r.riskCodeMhg,
      riskCodeUnit: r.riskCodeUnit,
      category: r.category,
      description: r.description,
      impactDescription: r.impactDescription.map((v, i) => `${i + 1}. ${v}`).join('\n'),
      reporter: r.reporter,
      ownerPrimary: r.ownerPrimary,
      ownerAdditional: formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '-',
      severity: r.severity,
      likelihood: r.likelihood,
      inherent,
      grading: getRiskGrading(inherent),
      mitigationPlan: r.mitigationPlan.map((v, i) => `${i + 1}. ${v}`).join('\n'),
      dueDate: r.dueDate || '',
      dueDateMonth: r.dueDateMonth,
      isPriority: r.isPriority ? 'YA' : 'TIDAK',
      sem1S: r.semester1.severity ?? '',
      sem1L: r.semester1.likelihood ?? '',
      sem1Residual: res1 ?? '',
      sem1Grading: res1 !== null ? getRiskGrading(res1) : '',
      sem1Rpn: calculateRpnPercentage(inherent, res1) ?? '',
      sem1Status: r.semester1.status,
      sem2S: r.semester2.severity ?? '',
      sem2L: r.semester2.likelihood ?? '',
      sem2Residual: res2 ?? '',
      sem2Grading: res2 !== null ? getRiskGrading(res2) : '',
      sem2Rpn: calculateRpnPercentage(inherent, res2) ?? '',
      sem2Status: r.semester2.status,
      updatedAt: r.updatedAt,
    };
  });

  const categoryRows = RISK_CATEGORIES.map((cat, idx) => {
    const subset = risks.filter((r) => r.category === cat.name);
    let high = 0;
    let moderate = 0;
    let low = 0;
    let priority = 0;
    for (const r of subset) {
      const g = getRiskGrading(calculateScore(r.severity, r.likelihood));
      if (g === 'HIGH') high++;
      else if (g === 'MODERATE') moderate++;
      else low++;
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
      priority,
    };
  });

  const unitRows = units.map((u) => ({
    id: u.id,
    order: u.order,
    code: u.code,
    name: u.name,
    type: u.isDefault ? 'Resmi MHKN (32 Unit)' : 'Tambahan',
    active: u.active ? 'Aktif' : 'Nonaktif',
    riskCount: risks.filter((r) => r.ownerPrimary === u.name).length,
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

  return {
    action: 'sync',
    app: 'Risk Register MHKN',
    exportedAtWib: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(new Date()),
    actor: actorName,
    spreadsheetId: config.spreadsheetId || '',
    driveFolderId: config.driveFolderId || '',
    risks: riskRows,
    categories: categoryRows,
    units: unitRows,
    accounts: accountRows,
  };
}

/**
 * Generates the complete, production-ready Google Apps Script (Code.gs)
 * tailored specifically for Risk Register MHKN (Mayapada Hospital Kuningan).
 */
export function generateGasCodeGs(config: DatabaseSyncConfig): string {
  const safeSheetId = (config.spreadsheetId || '').replace(/'/g, '');
  const safeFolderId = (config.driveFolderId || '').replace(/'/g, '');

  return `/**
 * ============================================================================
 * RISK REGISTER MHKN — Google Apps Script Backend (Code.gs)
 * Mayapada Hospital Kuningan (Periode 2026 & 2027)
 * ============================================================================
 * Petunjuk Singkat:
 * 1. Buka Google Sheets -> menu Extensions -> Apps Script.
 * 2. Hapus isi default Code.gs, tempel (paste) seluruh kode ini, lalu Simpan.
 * 3. Tambah file HTML baru bernama "Index" (Index.html), tempel kode Index.html.
 * 4. Klik Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Salin URL Web App (/exec) dan tempel di menu Sinkronisasi Database.
 */

const CONFIG = {
  SPREADSHEET_ID: '${safeSheetId}', // Kosongkan agar otomatis memakai spreadsheet aktif / membuat DB_RISK_REGISTER_MHKN
  DRIVE_FOLDER_ID: '${safeFolderId}', // Kosongkan agar folder Arsip_Risk_Register_MHKN dibuat otomatis
  DEFAULT_DB_NAME: 'DB_RISK_REGISTER_MHKN_Mayapada_Kuningan',
  DEFAULT_FOLDER_NAME: 'Arsip_Risk_Register_MHKN',
  TIMEZONE: 'Asia/Jakarta',
  HEADER_BG: '#00529B',
  HEADER_FG: '#FFFFFF',
};

const SHEETS = {
  RISKS: 'Risks_Master',
  CATEGORIES: 'Rekap_Kategori',
  UNITS: 'Master_Unit_MHKN',
  ACCOUNTS: 'Daftar_Akun',
  LOG: 'Sync_Log',
};

const HEADERS = {
  RISKS: [
    'ID', 'Tahun', 'Risk Code (MHG)', 'Risk Code Unit', 'Risk Category',
    'Risk Description', 'Impact Description', 'Risk Reporter',
    'Risk Owner Utama', 'Risk Owner Tambahan', 'Severity', 'Likelihood',
    'Inherent Risk', 'Grading', 'Mitigation Plan', 'Due Date', 'Due Month',
    'Priority', 'Sem1 S', 'Sem1 L', 'Sem1 Residual', 'Sem1 Grading',
    'Sem1 RPN (%)', 'Sem1 Status', 'Sem2 S', 'Sem2 L', 'Sem2 Residual',
    'Sem2 Grading', 'Sem2 RPN (%)', 'Sem2 Status', 'Updated At'
  ],
  CATEGORIES: [
    'No', 'Kode MHG', 'Kode Unit', 'Nama Risk Category',
    'Total Risiko', 'High (12-25)', 'Moderate (5-11)', 'Low (1-4)', 'Priority Risk'
  ],
  UNITS: [
    'Unit ID', 'Urutan', 'Kode Unit', 'Nama Unit', 'Status Unit', 'Aktif', 'Jumlah Risiko'
  ],
  ACCOUNTS: [
    'UID', 'Nama Pengguna', 'Username', 'Email', 'Peran', 'Kode Unit', 'Unit Kerja', 'Status Aktif'
  ],
  LOG: [
    'Waktu (WIB)', 'Aksi', 'Sumber', 'Jumlah Risiko', 'Jumlah Unit', 'Jumlah Akun', 'Status', 'Catatan'
  ],
};

/**
 * Inisialisasi seluruh 5 sheet + folder Google Drive secara otomatis.
 * Dapat dijalankan manual dari editor Apps Script (menu Run -> setupRiskRegisterDatabase).
 */
function setupRiskRegisterDatabase() {
  const ss = getOrCreateSpreadsheet_();
  ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  ensureSheetWithHeader_(ss, SHEETS.CATEGORIES, HEADERS.CATEGORIES);
  ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
  ensureSheetWithHeader_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS);
  ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);
  const folder = getOrCreateArchiveFolder_();
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    driveFolderId: folder ? folder.getId() : '',
    message: 'Database Risk Register MHKN (5 Sheet) siap digunakan.',
  };
}

/**
 * Endpoint GET:
 * - ?action=ping  -> Tes koneksi cepat
 * - ?action=pull  -> Ambil seluruh data Risks_Master & Master_Unit_MHKN dalam JSON
 * - tanpa action  -> Tampilkan portal HTML (Index.html)
 */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).toLowerCase() : '';

  if (action === 'ping') {
    const ss = getOrCreateSpreadsheet_();
    const risksSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
    const unitsSheet = ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
    return jsonResponse_({
      ok: true,
      service: 'Risk Register MHKN GAS Backend',
      spreadsheetId: ss.getId(),
      spreadsheetName: ss.getName(),
      spreadsheetUrl: ss.getUrl(),
      riskCount: Math.max(0, risksSheet.getLastRow() - 1),
      unitCount: Math.max(0, unitsSheet.getLastRow() - 1),
      timestampWib: nowWib_(),
    });
  }

  if (action === 'pull') {
    return jsonResponse_(pullAllDatabaseData_());
  }

  // Render halaman status Index.html jika dibuka langsung di browser
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Risk Register MHKN — Portal Database Google Sheets')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Endpoint POST:
 * Menerima payload JSON dari tombol "Sinkronkan Data" pada aplikasi web Risk Register MHKN.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const action = String(payload.action || 'sync').toLowerCase();

    if (action === 'ping') {
      const ss = getOrCreateSpreadsheet_(payload.spreadsheetId);
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        timestampWib: nowWib_(),
      });
    }

    const ss = getOrCreateSpreadsheet_(payload.spreadsheetId);
    const folder = getOrCreateArchiveFolder_(payload.driveFolderId);

    const risks = Array.isArray(payload.risks) ? payload.risks : [];
    const categories = Array.isArray(payload.categories) ? payload.categories : [];
    const units = Array.isArray(payload.units) ? payload.units : [];
    const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];

    // 1. Upsert Risks_Master (tanpa duplikasi berdasarkan kolom ID)
    const riskMatrix = risks.map(function (r) {
      return [
        r.id || '', r.year || 2026, r.riskCodeMhg || '', r.riskCodeUnit || '',
        r.category || '', r.description || '', r.impactDescription || '',
        r.reporter || '', r.ownerPrimary || '', r.ownerAdditional || '-',
        r.severity || '', r.likelihood || '', r.inherent || '', r.grading || '',
        r.mitigationPlan || '', r.dueDate || '', r.dueDateMonth || '',
        r.isPriority || 'TIDAK', r.sem1S || '', r.sem1L || '',
        r.sem1Residual || '', r.sem1Grading || '', r.sem1Rpn !== '' ? r.sem1Rpn + '%' : '',
        r.sem1Status || 'Belum Dievaluasi', r.sem2S || '', r.sem2L || '',
        r.sem2Residual || '', r.sem2Grading || '', r.sem2Rpn !== '' ? r.sem2Rpn + '%' : '',
        r.sem2Status || 'Belum Dievaluasi', r.updatedAt || nowWib_()
      ];
    });
    replaceTableRows_(ss, SHEETS.RISKS, HEADERS.RISKS, riskMatrix, 14);

    // 2. Rekap 8 Kategori
    const catMatrix = categories.map(function (c) {
      return [
        c.no || '', c.mhgCode || '', c.unitCode || '', c.name || '',
        c.total || 0, c.high || 0, c.moderate || 0, c.low || 0, c.priority || 0
      ];
    });
    replaceTableRows_(ss, SHEETS.CATEGORIES, HEADERS.CATEGORIES, catMatrix, 0);

    // 3. Master Unit MHKN
    const unitMatrix = units.map(function (u) {
      return [
        u.id || '', u.order || 0, u.code || '', u.name || '',
        u.type || 'Resmi MHKN', u.active || 'Aktif', u.riskCount || 0
      ];
    });
    replaceTableRows_(ss, SHEETS.UNITS, HEADERS.UNITS, unitMatrix, 0);

    // 4. Daftar Akun (Tanpa Password)
    const accMatrix = accounts.map(function (a) {
      return [
        a.uid || '', a.name || '', a.username || '', a.email || '',
        a.role || 'User Unit', a.unitCode || '-', a.unitName || '-', a.active || 'Aktif'
      ];
    });
    replaceTableRows_(ss, SHEETS.ACCOUNTS, HEADERS.ACCOUNTS, accMatrix, 0);

    // 5. Catat Log Sinkronisasi
    const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);
    logSheet.appendRow([
      nowWib_(),
      'SYNC_PUSH',
      payload.actor || 'Admin QR',
      risks.length,
      units.length,
      accounts.length,
      'BERHASIL',
      'Sinkronisasi 5 sheet selesai tanpa duplikasi.'
    ]);

    return jsonResponse_({
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      driveFolderId: folder ? folder.getId() : '',
      syncedRisks: risks.length,
      syncedUnits: units.length,
      syncedAccounts: accounts.length,
      timestampWib: nowWib_(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
      timestampWib: nowWib_(),
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Fungsi yang dipanggil oleh Index.html (google.script.run.getPortalSummary())
 */
function getPortalSummary() {
  const ss = getOrCreateSpreadsheet_();
  const riskSheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  const unitSheet = ensureSheetWithHeader_(ss, SHEETS.UNITS, HEADERS.UNITS);
  const logSheet = ensureSheetWithHeader_(ss, SHEETS.LOG, HEADERS.LOG);

  const lastRiskRow = riskSheet.getLastRow();
  let high = 0, moderate = 0, low = 0, priority = 0;
  const preview = [];

  if (lastRiskRow > 1) {
    const vals = riskSheet.getRange(2, 1, lastRiskRow - 1, 18).getValues();
    for (var i = 0; i < vals.length; i++) {
      var g = String(vals[i][13] || '').toUpperCase();
      if (g === 'HIGH') high++;
      else if (g === 'MODERATE') moderate++;
      else low++;
      if (String(vals[i][17]).toUpperCase() === 'YA') priority++;
      if (preview.length < 15) {
        preview.push({
          codeMhg: vals[i][2],
          codeUnit: vals[i][3],
          category: vals[i][4],
          description: vals[i][5],
          unit: vals[i][8],
          inherent: vals[i][12],
          grading: g || 'LOW',
        });
      }
    }
  }

  return {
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
// Internal Helpers
// ============================================================================
function getOrCreateSpreadsheet_(overrideId) {
  const targetId = String(overrideId || CONFIG.SPREADSHEET_ID || '').trim();
  if (targetId) {
    return SpreadsheetApp.openById(targetId);
  }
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

function ensureSheetWithHeader_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setBackground(CONFIG.HEADER_BG);
    headerRange.setFontColor(CONFIG.HEADER_FG);
    headerRange.setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function replaceTableRows_(ss, name, headers, rows, gradingColIndex) {
  const sheet = ensureSheetWithHeader_(ss, name, headers);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, headers.length).clearContent().clearFormat();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
    if (gradingColIndex > 0) {
      const bgColors = rows.map(function (r) {
        const g = String(r[gradingColIndex - 1] || '').toUpperCase();
        if (g === 'HIGH') return ['#FEE2E2'];
        if (g === 'MODERATE') return ['#FEF9C3'];
        return ['#DCFCE7'];
      });
      sheet.getRange(2, gradingColIndex, rows.length, 1).setBackgrounds(bgColors).setFontWeight('bold');
    }
  }
}

function pullAllDatabaseData_() {
  const ss = getOrCreateSpreadsheet_();
  const sheet = ensureSheetWithHeader_(ss, SHEETS.RISKS, HEADERS.RISKS);
  const lastRow = sheet.getLastRow();
  const records = [];
  if (lastRow > 1) {
    const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.RISKS.length).getValues();
    values.forEach(function (row) {
      records.push({
        id: row[0],
        year: Number(row[1]) || 2026,
        riskCodeMhg: row[2],
        riskCodeUnit: row[3],
        category: row[4],
        description: row[5],
        impactDescription: String(row[6] || ''),
        reporter: row[7],
        ownerPrimary: row[8],
        ownerAdditional: row[9],
        severity: Number(row[10]) || 1,
        likelihood: Number(row[11]) || 1,
        inherent: Number(row[12]) || 1,
        grading: row[13],
        mitigationPlan: String(row[14] || ''),
        dueDate: String(row[15] || ''),
        dueDateMonth: String(row[16] || 'Juni'),
        isPriority: String(row[17]).toUpperCase() === 'YA',
      });
    });
  }
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    total: records.length,
    risks: records,
    timestampWib: nowWib_(),
  };
}

function nowWib_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss') + ' WIB';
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
  <title>Risk Register MHKN — Database Google Sheets</title>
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
    .hero p { font-size: 13px; color: rgba(255, 255, 255, 0.88); max-width: 580px; line-height: 1.5; }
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
        <div class="badge">Mayapada Hospital Kuningan · Google Sheets Sync</div>
        <h1>Database Risk Register MHKN (2026+)</h1>
        <p>Endpoint Google Apps Script aktif dan siap menerima sinkronisasi 5 sheet (Risks_Master, Rekap_Kategori, Master_Unit_MHKN, Daftar_Akun, Sync_Log).</p>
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
