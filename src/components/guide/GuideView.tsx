import React, { useEffect, useMemo, useState } from 'react';
import { Search, Database, Loader2 } from 'lucide-react';
import {
  AuthUser,
  HospitalUnit,
  RISK_CATEGORIES,
  RiskCategoryName,
  RiskItem,
  RiskYear,
  generateNextRiskCodes,
  getRiskGrading,
} from '../../types/risk';
import { previewAtomicRiskCodes } from '../../services/firestoreService';

interface GuideViewProps {
  allRisks: RiskItem[];
  units: HospitalUnit[];
  selectedYear: RiskYear;
  user: AuthUser;
  seedingSample: boolean;
  onSeedInitialData: () => void;
}

const SEVERITY_LABELS = [
  { val: 5, label: '5 — Katastrofik' },
  { val: 4, label: '4 — Mayor' },
  { val: 3, label: '3 — Moderat' },
  { val: 2, label: '2 — Minor' },
  { val: 1, label: '1 — Sangat Ringan' },
];

const LIKELIHOOD_LABELS = [
  { val: 1, label: 'L:1' },
  { val: 2, label: 'L:2' },
  { val: 3, label: 'L:3' },
  { val: 4, label: 'L:4' },
  { val: 5, label: 'L:5' },
];

const SEVERITY_SCALE = [
  {
    level: 1,
    title: '1 - Very Low (Tidak Signifikan)',
    description:
      'Potensi ketidakpatuhan. (Tidak ada cedera atau hanya P3K; tidak mengganggu layanan; kerugian minimal).',
    badgeClass: 'bg-green-100 text-green-800 border-green-200',
  },
  {
    level: 2,
    title: '2 - Minor (Ringan)',
    description:
      'Ketidakpatuhan kecil secara terpisah tanpa dampak pada proses lain. Tidak ada kerusakan, tidak ada kehilangan citra.',
    badgeClass: 'bg-lime-100 text-lime-800 border-lime-200',
  },
  {
    level: 3,
    title: '3 - Moderate (Sedang)',
    description:
      'Ketidakpatuhan yang berdampak pada operasi departemen, gangguan layanan dalam waktu singkat, dapat dikelola secara internal.',
    badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-300',
  },
  {
    level: 4,
    title: '4 - Significant (Berat)',
    description:
      'Ketidakpatuhan besar dengan dampak manajemen dan keuangan yang serius tetapi dikelola secara internal, cedera, kerusakan, keuangan, reputasi, gangguan layanan.',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  {
    level: 5,
    title: '5 - Very High / Catastrophic (Sangat Berat / Katastropik)',
    description:
      'Ketidakpatuhan berat yang berdampak serius pada organisasi, melibatkan kerugian finansial besar, kematian, kerusakan, penghentian layanan.',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
];

const LIKELIHOOD_SCALE = [
  {
    level: 1,
    title: '1 - Very Low (Sangat Jarang)',
    description: 'Potensi terjadinya.',
    badgeClass: 'bg-green-100 text-green-800 border-green-200',
  },
  {
    level: 2,
    title: '2 - Low (Jarang)',
    description: 'Kemungkinan terjadinya dalam kurun waktu >10 tahun.',
    badgeClass: 'bg-lime-100 text-lime-800 border-lime-200',
  },
  {
    level: 3,
    title: '3 - Medium (Kadang-kadang)',
    description: 'Riwayat/kemungkinan terjadinya dalam jangka waktu <10 tahun.',
    badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-300',
  },
  {
    level: 4,
    title: '4 - High (Sering)',
    description: 'Catatan kejadian <5 tahun.',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  {
    level: 5,
    title: '5 - Very High (Hampir Pasti)',
    description: 'Sering terjadi <1 tahun.',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
];

const ERM_RISK_DOMAINS = [
  {
    id: 1,
    name: 'Operational',
    description:
      'Risiko yang diakibatkan oleh tidak memadai atau gagalnya proses internal, orang, atau sistem yang mempengaruhi operasi bisnis layanan kesehatan yang aman, tepat waktu, efektif, efisien, dan berpusat pada pasien. Termasuk manajemen kejadian buruk, kredensial dan penempatan staf, dokumentasi, rantai komando, dan penyimpangan dari praktik.',
  },
  {
    id: 2,
    name: 'Clinical/Patient Safety',
    description:
      'Risiko yang terkait dengan pemberian layanan kepada penghuni, pasien, dan pelanggan layanan kesehatan lainnya. Meliputi kegagalan mengikuti praktik berbasis bukti, kesalahan pengobatan, kondisi yang didapat di rumah sakit (HAC), kejadian keselamatan serius (SSE), dan lain-lain.',
  },
  {
    id: 3,
    name: 'Strategic',
    description:
      'Risiko terkait fokus dan arah organisasi, merek, reputasi, persaingan, kegagalan beradaptasi terhadap perubahan zaman, reformasi kesehatan, atau prioritas pelanggan. Termasuk kemitraan, konflik kepentingan, pemasaran/penjualan, hubungan media, merger/akuisisi, afiliasi, administrasi kontrak, dan periklanan.',
  },
  {
    id: 4,
    name: 'Financial',
    description:
      'Keputusan yang mempengaruhi keberlanjutan keuangan organisasi, akses modal, atau peringkat keuangan. Meliputi biaya malpraktik, litigasi, asuransi, struktur permodalan, fluktuasi kredit/suku bunga, nilai tukar, pertumbuhan fasilitas, kepatuhan perusahaan, piutang, kontrak kapitasi, dan penagihan.',
  },
  {
    id: 5,
    name: 'Human Capital',
    description:
      'Risiko terkait tenaga kerja organisasi, termasuk seleksi karyawan, retensi, pergantian, penempatan staf, ketidakhadiran, cedera kerja (kompensasi pekerja), jadwal dan kelelahan kerja, produktivitas, kompensasi, serta perekrutan/retensi/pemberhentian staf medis dan sekutunya.',
  },
  {
    id: 6,
    name: 'Legal/Regulatory',
    description:
      'Kegagalan mengidentifikasi, mengelola, dan memantau mandat hukum, peraturan, dan undang-undang. Terkait penipuan dan penyalahgunaan, lisensi, akreditasi, tanggung jawab produk, tanggung jawab manajemen, ketentuan partisipasi dan cakupan layanan, serta kekayaan intelektual.',
  },
  {
    id: 7,
    name: 'Technology',
    description:
      'Risiko terkait mesin, perangkat keras, peralatan, perangkat, perkakas, serta teknik, sistem, dan metode organisasi untuk diagnosis/pengobatan klinis, pelatihan, penyimpanan informasi, dan pelestarian aset. Termasuk RMIS, Catatan Kesehatan Elektronik (EHR), jejaring sosial, dan tanggung jawab dunia maya.',
  },
  {
    id: 8,
    name: 'Hazard',
    description:
      'Risiko terkait bahaya fisik, keselamatan fasilitas, bencana, lingkungan, maupun gangguan operasional eksternal/internal yang mengancam keselamatan pasien, staf, dan aset rumah sakit.',
  },
];

export const GuideView: React.FC<GuideViewProps> = ({
  allRisks,
  units,
  selectedYear,
  user,
  seedingSample,
  onSeedInitialData,
}) => {
  const isAdmin = user.role === 'admin_qr';
  const [simUnit, setSimUnit] = useState<string>(
    isAdmin ? 'FARMASI' : user.unitName ?? 'IT'
  );
  const [simCategory, setSimCategory] = useState<RiskCategoryName>('Operational');
  const [unitSearch, setUnitSearch] = useState('');
  const [confirmSeed, setConfirmSeed] = useState(false);
  const [serverCodes, setServerCodes] = useState<{
    riskCodeMhg: string;
    riskCodeUnit: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    previewAtomicRiskCodes(selectedYear, simUnit, simCategory, units)
      .then((codes) => {
        if (!cancelled) setServerCodes(codes);
      })
      .catch(() => {
        if (!cancelled) setServerCodes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedYear, simUnit, simCategory, units, allRisks.length]);

  const previewCodes = useMemo(
    () =>
      serverCodes ??
      generateNextRiskCodes(allRisks, selectedYear, simUnit, simCategory, units),
    [serverCodes, allRisks, selectedYear, simUnit, simCategory, units]
  );

  const filteredUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return units.filter(
      (u) =>
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.code.toLowerCase().includes(q) ||
        String(u.order) === q
    );
  }, [units, unitSearch]);

  const unitCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of allRisks) {
      if (r.year === selectedYear) {
        map[r.ownerPrimary] = (map[r.ownerPrimary] ?? 0) + 1;
      }
    }
    return map;
  }, [allRisks, selectedYear]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Panduan &amp; Kamus Kode Risk Register
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Aturan penomoran Risk Code atomik, batas Risk Level (1–27), daftar 8 kategori, dan{' '}
            {units.length} unit MHKN.
          </p>
        </div>

        {isAdmin && (
          <div className="shrink-0">
            {confirmSeed ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-600 font-medium">Muat data awal 2026–2027?</span>
                <button
                  type="button"
                  disabled={seedingSample}
                  onClick={() => {
                    onSeedInitialData();
                    setConfirmSeed(false);
                  }}
                  className="rounded-lg bg-mayapada-btn px-3 py-1.5 font-semibold text-white disabled:opacity-60"
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSeed(false)}
                  className="rounded-lg bg-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-300"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={seedingSample}
                onClick={() => setConfirmSeed(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-[#00529B] hover:border-[#00529B]/40 hover:bg-white transition-colors disabled:opacity-60"
              >
                {seedingSample ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Database className="h-3.5 w-3.5" />
                )}
                <span>Muat Data Contoh 2026–2027</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Section 1 & 2 */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              1. Format Penomoran Dual Risk Code (Firestore Atomic)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tiap risiko mendapat dua kode atomik yang terkunci permanen dan tidak reset saat data
              dihapus.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200/80 space-y-2">
              <div className="text-xs font-bold text-[#00529B]">
                RISK CODE (Grand Master / MHG)
              </div>
              <div className="rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-[#00529B] border border-slate-200">
                MHG/KN.[KODE_MHG].[NNN]
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Nomor urut 3 digit berlanjut per kategori untuk seluruh rumah sakit.
              </p>
              <div className="text-[11px] font-mono text-slate-500">
                Contoh: MHG/KN.O.001, MHG/KN.F.001
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200/80 space-y-2">
              <div className="text-xs font-bold text-[#009E60]">RISK CODE UNIT</div>
              <div className="rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-[#00529B] border border-slate-200">
                [UNIT].KN.[KODE_UNIT].[NNN]
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Nomor urut 3 digit mulai dari 001 untuk tiap kombinasi unit dan kategori.
              </p>
              <div className="text-[11px] font-mono text-slate-500">
                Contoh: IT.KN.FIN.001, LDR.KN.O.001
              </div>
            </div>
          </div>

          {/* Simulator */}
          <div className="rounded-xl bg-sky-50/60 border border-[#00529B]/15 p-4 space-y-3">
            <div className="text-xs font-bold text-[#00529B]">
              Pratinjau Kode Berikutnya ({selectedYear})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Unit MHKN
                </label>
                <select
                  value={simUnit}
                  disabled={!isAdmin}
                  onChange={(e) => setSimUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 focus:border-[#00529B] focus:outline-none"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.name}>
                      {u.name} ({u.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Risk Category
                </label>
                <select
                  value={simCategory}
                  onChange={(e) => setSimCategory(e.target.value as RiskCategoryName)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#00529B] focus:outline-none"
                >
                  {RISK_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} ({c.mhgCode} / {c.unitCode})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg bg-white px-3.5 py-2.5 border border-slate-200">
                <div className="text-[11px] text-slate-500">RISK CODE MHG</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#00529B]">
                  {previewCodes.riskCodeMhg}
                </div>
              </div>
              <div className="rounded-lg bg-white px-3.5 py-2.5 border border-slate-200">
                <div className="text-[11px] text-slate-500">RISK CODE UNIT</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#009E60]">
                  {previewCodes.riskCodeUnit}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Matriks & Rentang Risk Level (Max 25) */}
        <div className="xl:col-span-5 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              2. Klasifikasi &amp; Matriks Risiko
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Low 1–4 (Hijau) · Moderate 5–11 (Kuning) · High 12–25 (Merah)
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-xs">
              <thead>
                <tr>
                  <th className="p-2 text-left text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200">
                    Severity \ Likelihood
                  </th>
                  {LIKELIHOOD_LABELS.map((l) => (
                    <th
                      key={l.val}
                      className="p-2 font-semibold text-slate-700 bg-slate-50 border border-slate-200 whitespace-nowrap"
                    >
                      {l.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SEVERITY_LABELS.map((s) => (
                  <tr key={s.val}>
                    <td className="p-2 text-left text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 whitespace-nowrap">
                      {s.label}
                    </td>
                    {LIKELIHOOD_LABELS.map((l) => {
                      const score = s.val * l.val;
                      const grading = getRiskGrading(score);
                      const cellStyle =
                        grading === 'HIGH'
                          ? 'bg-[#DC2626] text-white'
                          : grading === 'MODERATE'
                          ? 'bg-[#EAB308] text-slate-900'
                          : 'bg-[#16A34A] text-white';
                      return (
                        <td
                          key={l.val}
                          className={`p-2.5 font-mono font-bold border border-white/80 tabular-nums ${cellStyle}`}
                          title={`Severity ${s.val} × Likelihood ${l.val} = ${score} (${grading})`}
                        >
                          {score}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
            <div className="rounded-xl bg-green-50 border border-green-200 p-2.5">
              <div className="font-bold text-green-700">LOW (1–4)</div>
              <div className="text-[11px] text-slate-600 mt-0.5">Kontrol rutin</div>
            </div>
            <div className="rounded-xl bg-yellow-100 border border-yellow-300 p-2.5">
              <div className="font-bold text-yellow-900">MODERATE (5–11)</div>
              <div className="text-[11px] text-slate-700 mt-0.5">Mitigasi unit</div>
            </div>
            <div className="rounded-xl bg-red-50 border border-red-200 p-2.5">
              <div className="font-bold text-red-700">HIGH (12–25)</div>
              <div className="text-[11px] text-slate-600 mt-0.5">Prioritas RS</div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-600">
            <strong className="text-slate-800">Rumus RPN:</strong>{' '}
            <code className="font-mono text-[#00529B]">
              ((Inherent − Residual) / Inherent) × 100%
            </code>
          </div>
        </div>
      </section>

      {/* Severity & Likelihood Reference Scales */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              SKALA SEVERITY (TINGKAT KEPARAHAN DAMPAK 1–5)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Acuan penilaian tingkat keparahan dampak risiko sesuai standar manajemen risiko rumah sakit.
            </p>
          </div>
          <div className="space-y-2.5">
            {SEVERITY_SCALE.map((item) => (
              <div
                key={item.level}
                className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 flex items-start gap-3"
              >
                <span
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${item.badgeClass}`}
                >
                  {item.level}
                </span>
                <div className="min-w-0 text-xs">
                  <div className="font-bold text-slate-900">{item.title}</div>
                  <p className="mt-0.5 text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              SKALA LIKELIHOOD (TINGKAT KEMUNGKINAN KEJADIAN 1–5)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Acuan kriteria frekuensi kemungkinan terjadinya risiko di rumah sakit.
            </p>
          </div>
          <div className="space-y-2.5">
            {LIKELIHOOD_SCALE.map((item) => (
              <div
                key={item.level}
                className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 flex items-start gap-3"
              >
                <span
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${item.badgeClass}`}
                >
                  {item.level}
                </span>
                <div className="min-w-0 text-xs">
                  <div className="font-bold text-slate-900">{item.title}</div>
                  <p className="mt-0.5 text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="rounded-xl bg-sky-50/60 border border-[#00529B]/15 px-3.5 py-2.5 text-[11px] text-slate-600 italic leading-relaxed">
            Catatan: Riwayat sebelumnya, observasi, pengalaman, potensi risiko, jenis fungsi, dan
            tingkat keparahan (severity) juga dapat dipertimbangkan.
          </p>
        </div>
      </section>

      {/* Section 3: 8 Risk Categories */}
      <section className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">3. Daftar 8 Risk Category</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kategori Financial menggunakan kode MHG{' '}
            <code className="font-mono font-semibold text-[#00529B]">F</code> dan kode Unit{' '}
            <code className="font-mono font-semibold text-[#009E60]">FIN</code>.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-mayapada-gradient-soft text-white">
                <th className="px-3 py-3 font-semibold text-center w-12">No</th>
                <th className="px-3 py-3 font-semibold w-52">Risk Category</th>
                <th className="px-3 py-3 font-semibold text-center w-28">Kode MHG</th>
                <th className="px-3 py-3 font-semibold text-center w-28">Kode Unit</th>
                <th className="px-3 py-3 font-semibold">Ruang Lingkup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {RISK_CATEGORIES.map((cat) => (
                <tr key={cat.id} className="hover:bg-slate-50/90">
                  <td className="px-3 py-2.5 text-center font-mono text-slate-500 tabular-nums">
                    {cat.id}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{cat.name}</td>
                  <td className="px-3 py-2.5 text-center font-mono font-bold text-[#00529B]">
                    {cat.mhgCode}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono font-bold text-[#009E60]">
                    {cat.unitCode}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{cat.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ERM Risk Domains */}
      <section className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">ERM RISK DOMAINS</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Penjelasan ruang lingkup 8 domain risiko Enterprise Risk Management (ERM) rumah sakit.
          </p>
        </div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          {ERM_RISK_DOMAINS.map((domain) => (
            <div
              key={domain.id}
              className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 space-y-1.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white border border-slate-200 font-mono text-[11px] font-bold text-[#00529B]">
                  {domain.id}
                </span>
                <h3 className="font-bold text-slate-900">{domain.name}</h3>
              </div>
              <p className="text-slate-600 leading-relaxed">{domain.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 4: Units MHKN */}
      <section className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              4. Daftar {units.length} Unit MHKN &amp; Kode Resmi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kode unit dipakai sebagai awalan Risk Code Unit.
            </p>
          </div>
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={unitSearch}
              onChange={(e) => setUnitSearch(e.target.value)}
              placeholder="Cari unit atau kode..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {filteredUnits.map((unit) => {
            const count = unitCounts[unit.name] ?? 0;
            return (
              <div
                key={unit.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-[11px] text-slate-400 w-5 tabular-nums">
                    {String(unit.order).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{unit.name}</div>
                    {isAdmin && (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {count} risiko ({selectedYear})
                      </div>
                    )}
                  </div>
                </div>
                <span className="font-mono font-bold text-[#00529B] bg-white border border-slate-200 rounded-md px-2 py-0.5 shrink-0">
                  {unit.code}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
