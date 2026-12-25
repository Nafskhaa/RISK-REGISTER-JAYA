import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  RiskItem,
  RiskYear,
  formatOwnerAdditionalUnitsOnly,
  getInherentScore,
  getRiskGrading,
  getSemesterRelation,
  normalizeDueMonthName,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
} from '../types/risk';
import { toDisplayPlainText } from './richList';

const MAYAPADA_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';

export interface PdfExportOptions {
  title?: string;
  year: RiskYear;
  unitLabel: string;
  filterSummary?: string;
  period?: 'ALL' | 'S1' | 'S2';
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Generates and downloads a formatted Landscape A3 PDF (.pdf) report
 * containing ALL 22 exact Risk Register columns (no abbreviations),
 * full Indonesian month names, repeated table headers, wrapped text, and page numbers.
 */
export async function exportRisksToPdf(
  risks: RiskItem[],
  options: PdfExportOptions
): Promise<void> {
  const period = options.period ?? 'ALL';
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a3', // 420mm x 297mm — fits all 22 columns cleanly with wrapped text
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const logoDataUrl = await loadImageAsDataUrl(MAYAPADA_LOGO_URL);

  const generatedDate = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

  const periodLabel =
    period === 'S1'
      ? 'Semester 1'
      : period === 'S2'
      ? 'Semester 2'
      : 'Keseluruhan (S1 & S2)';

  // Top Brand Accent Bar
  doc.setFillColor(0, 82, 155);
  doc.rect(0, 0, pageWidth * 0.65, 3.2, 'F');
  doc.setFillColor(0, 158, 96);
  doc.rect(pageWidth * 0.65, 0, pageWidth * 0.35, 3.2, 'F');

  // Logo
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', marginX, 7, 44, 12.5);
    } catch {
      // Continue without logo if unavailable
    }
  }

  // Title & Metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 59, 115);
  doc.text(
    options.title || `LAPORAN RISK REGISTER MHKN — TAHUN ${options.year}`,
    logoDataUrl ? marginX + 48 : marginX,
    12.5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Mayapada Hospital Kuningan (MHKN)  |  Unit: ${options.unitLabel}  |  Tahun: ${options.year}  |  Periode: ${periodLabel}`,
    logoDataUrl ? marginX + 48 : marginX,
    18
  );

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Dicetak: ${generatedDate} WIB`, pageWidth - marginX, 12.5, { align: 'right' });
  doc.text(
    `Filter: ${options.filterSummary || 'Semua Data Terfilter'}`,
    pageWidth - marginX,
    18,
    { align: 'right' }
  );

  // Summary KPI Strip (synced to effective grading for active period)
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

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, 22.5, pageWidth - marginX * 2, 10, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Total Risiko: ${risks.length}`, marginX + 5, 28.8);
  doc.setTextColor(220, 38, 38);
  doc.text(`HIGH (12–25): ${highCount}`, marginX + 48, 28.8);
  doc.setTextColor(161, 98, 7);
  doc.text(`MODERATE (5–11): ${modCount}`, marginX + 94, 28.8);
  doc.setTextColor(22, 163, 74);
  doc.text(`LOW (1–4): ${lowCount}`, marginX + 148, 28.8);
  doc.setTextColor(0, 82, 155);
  doc.text(`Priority Risk: ${prioCount}`, marginX + 190, 28.8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Struktur: 22 Kolom Resmi MHKN`, pageWidth - marginX - 5, 28.8, { align: 'right' });

  // Build exact 22-column body matching RiskTableView order & naming
  const tableBody = risks.map((r, index) => {
    const inherent = getInherentScore(r);
    const grading = inherent !== null ? getRiskGrading(inherent) : 'N/A';
    const evalView = resolveActiveEvaluation(r, period);
    const relation = getSemesterRelation(r);
    const fullMonth = normalizeDueMonthName(r.dueDateMonth) || '-';

    const tags: string[] = [];
    if (r.isPriority) tags.push('[PRIORITY]');
    if (relation === 'new_s2') tags.push('[NEW S2]');
    else if (relation === 's1_only') tags.push('[HANYA S1]');

    const categoryText = `${r.category}${tags.length > 0 ? `\n${tags.join(' ')}` : ''}`;

    const statusText = evalView.isNa
      ? period === 'S1'
        ? 'N/A (Baru Sem 2)'
        : 'Hanya Sem 1'
      : period === 'ALL' && evalView.periodUsed !== 'NONE'
      ? `${evalView.status}\n(${evalView.periodUsed})`
      : String(evalView.status);

    return [
      String(index + 1),
      r.riskCodeMhg,
      r.riskCodeUnit,
      categoryText,
      toDisplayPlainText(r.description),
      toDisplayPlainText(r.impactDescription),
      r.reporter || '-',
      r.ownerPrimary,
      formatOwnerAdditionalUnitsOnly(r.ownerAdditional) || '-',
      r.severity !== null ? String(r.severity) : 'N/A',
      r.likelihood !== null ? String(r.likelihood) : 'N/A',
      inherent !== null ? String(inherent) : 'N/A',
      grading,
      toDisplayPlainText(r.mitigationPlan),
      r.dueDate || '-',
      fullMonth,
      evalView.isNa ? 'N/A' : evalView.severity2 !== null ? String(evalView.severity2) : '-',
      evalView.isNa ? 'N/A' : evalView.likelihood3 !== null ? String(evalView.likelihood3) : '-',
      evalView.isNa ? 'N/A' : evalView.inherentRisk4 !== null ? String(evalView.inherentRisk4) : '-',
      evalView.isNa ? 'N/A' : evalView.grading5 ?? '-',
      evalView.isNa ? 'N/A' : evalView.rpn !== null ? `${evalView.rpn}%` : '-',
      statusText,
    ];
  });

  const emptyRow = Array.from({ length: 22 }, (_, i) =>
    i === 4 ? 'Belum ada data risiko pada filter ini.' : '-'
  );

  // Column widths sum to exactly 404mm (= 420mm A3 width - 16mm margins)
  autoTable(doc, {
    startY: 36,
    margin: { left: marginX, right: marginX, bottom: 14 },
    showHead: 'everyPage',
    head: [
      [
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
        `Severity ${period === 'S1' ? 'Semester 1' : 'Semester 2'}`,
        `Likelihood/Probability ${period === 'S1' ? 'Semester 1' : 'Semester 2'}`,
        `Inherent Risk ${period === 'S1' ? 'Semester 1' : 'Semester 2'}`,
        `Grading ${period === 'S1' ? 'Semester 1' : 'Semester 2'}`,
        'RPN',
        'Status',
      ],
    ],
    body: tableBody.length > 0 ? tableBody : [emptyRow],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.0,
      cellPadding: 1.5,
      valign: 'top',
      overflow: 'linebreak',
      lineColor: [203, 213, 225],
      lineWidth: 0.18,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [0, 82, 155],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      fontSize: 5.8,
      cellPadding: 1.6,
    },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },         // No
      1: { cellWidth: 20, fontStyle: 'bold' },        // Risk Code
      2: { cellWidth: 19 },                           // Risk Code Unit
      3: { cellWidth: 20 },                           // Risk Category
      4: { cellWidth: 42 },                           // Risk Description
      5: { cellWidth: 40 },                           // Impact Description
      6: { cellWidth: 16 },                           // Risk Reporter
      7: { cellWidth: 17, fontStyle: 'bold' },        // Risk Owner Utama
      8: { cellWidth: 18 },                           // Risk Owner Tambahan
      9: { cellWidth: 10, halign: 'center' },         // Severity
      10: { cellWidth: 14, halign: 'center' },        // Likelihood/Probability
      11: { cellWidth: 11, halign: 'center' },        // Inherent Risk
      12: { cellWidth: 14, halign: 'center', fontStyle: 'bold' }, // Grading
      13: { cellWidth: 44 },                          // Mitigation Plan or Measurement
      14: { cellWidth: 15, halign: 'center' },        // Due Date
      15: { cellWidth: 15, halign: 'center' },        // Due Date Month
      16: { cellWidth: 11, halign: 'center' },        // Severity 2
      17: { cellWidth: 15, halign: 'center' },        // Likelihood/Probability 3
      18: { cellWidth: 13, halign: 'center' },        // Inherent Risk 4
      19: { cellWidth: 14, halign: 'center', fontStyle: 'bold' }, // Grading 5
      20: { cellWidth: 11, halign: 'center' },        // RPN
      21: { cellWidth: 18, halign: 'center' },        // Status
    },
    didParseCell(data) {
      // Distinguish Evaluation Residual header columns (16–21) in Mayapada green
      if (data.section === 'head' && data.column.index >= 16) {
        data.cell.styles.fillColor = [0, 134, 76];
      }
      if (data.section === 'body' && (data.column.index === 12 || data.column.index === 19)) {
        const val = String(data.cell.raw ?? '');
        if (val === 'HIGH') {
          data.cell.styles.fillColor = [254, 226, 226];
          data.cell.styles.textColor = [185, 28, 28];
        } else if (val === 'MODERATE') {
          data.cell.styles.fillColor = [254, 249, 195];
          data.cell.styles.textColor = [133, 77, 14];
        } else if (val === 'LOW') {
          data.cell.styles.fillColor = [220, 252, 231];
          data.cell.styles.textColor = [21, 128, 61];
        }
      }
    },
  });

  // Add accurate "Halaman X dari Y" page numbers after all pages are drawn
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Dokumen Risk Register Resmi — Departemen Quality & Risk (QR) Mayapada Hospital Kuningan',
      marginX,
      pageHeight - 6
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 6,
      { align: 'right' }
    );
  }

  const safeUnit = options.unitLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`Laporan_Risk_Register_MHKN_${options.year}_${safeUnit}_${dateStamp}.pdf`);
}
