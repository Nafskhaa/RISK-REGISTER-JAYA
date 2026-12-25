import React, { useEffect, useState } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { AuthUser, NavigationPage, RiskYear } from '../../types/risk';

export type DayPhase = 'pagi' | 'siang' | 'sore' | 'malam';

const MAYAPADA_BUILDING_IMG = '/assets/aistudio/image_5e40b40f.png';

interface DashboardHeroBannerProps {
  user: AuthUser;
  selectedYear: RiskYear;
  selectedUnit: string;
  unitCount: number;
  totalRisks: number;
  evalPct: number;
  priorityCount: number;
  onNavigate: (page: NavigationPage) => void;
  onAddRisk: () => void;
  onExportPdf: () => void;
  onExportExcel: () => void;
  isReadOnly?: boolean;
}

function getWibHour(date: Date): number {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    hour12: false,
  }).format(date);
  return Number.parseInt(hourStr, 10) % 24;
}

/**
 * Exact WIB schedule (Asia/Jakarta, UTC+7):
 * - Pagi  : 04.00 – 10.59 WIB
 * - Siang : 11.00 – 14.59 WIB
 * - Sore  : 15.00 – 17.59 WIB
 * - Malam : 18.00 – 03.59 WIB
 */
function resolveDayPhase(hour: number): DayPhase {
  if (hour >= 4 && hour <= 10) return 'pagi';
  if (hour >= 11 && hour <= 14) return 'siang';
  if (hour >= 15 && hour <= 17) return 'sore';
  return 'malam';
}

const PHASE_CONFIG: Record<
  DayPhase,
  {
    greeting: string;
    subGreeting: string;
    ariaLabel: string;
    baseGradient: string;
    atmosphereOverlay: string;
    sunbeamOpacity: number;
    buildingFilter: string;
    buildingOpacity: number;
    showBirds: boolean;
    showStars: boolean;
  }
> = {
  pagi: {
    greeting: 'Selamat pagi',
    subGreeting: 'Semoga hari ini berjalan dengan baik',
    ariaLabel: 'Ilustrasi matahari terbit kuning dengan awan putih di pagi hari',
    baseGradient:
      'linear-gradient(102deg, #073882 0%, #0A4EA6 22%, #0E6BC4 46%, #148BD9 70%, #24B0E6 88%, #3AC7EE 100%)',
    atmosphereOverlay:
      'radial-gradient(ellipse 60% 90% at 8% 18%, rgba(254, 240, 138, 0.22) 0%, rgba(254, 240, 138, 0.06) 42%, transparent 74%)',
    sunbeamOpacity: 0.9,
    buildingFilter: 'brightness(1.03) saturate(1.06)',
    buildingOpacity: 0.94,
    showBirds: true,
    showStars: false,
  },
  siang: {
    greeting: 'Selamat siang',
    subGreeting: 'Tetap semangat, jangan lupa istirahat',
    ariaLabel: 'Ilustrasi matahari terang bersinar di posisi tinggi pada siang hari',
    baseGradient:
      'linear-gradient(102deg, #063C8C 0%, #0855B0 24%, #0E74CE 48%, #1896DF 72%, #2BB7EA 88%, #47CEF2 100%)',
    atmosphereOverlay:
      'radial-gradient(ellipse 58% 85% at 10% 14%, rgba(255, 251, 214, 0.24) 0%, rgba(186, 230, 253, 0.08) 45%, transparent 75%)',
    sunbeamOpacity: 1,
    buildingFilter: 'brightness(1.05) saturate(1.08)',
    buildingOpacity: 0.95,
    showBirds: true,
    showStars: false,
  },
  sore: {
    greeting: 'Selamat sore',
    subGreeting: 'Terima kasih atas kerja keras hari ini',
    ariaLabel: 'Ilustrasi matahari terbenam oranye di atas garis horizon pada sore hari',
    baseGradient:
      'linear-gradient(104deg, #162E5C 0%, #154383 24%, #1460A8 48%, #1C82C9 72%, #2FA4DE 88%, #4DBCE8 100%)',
    atmosphereOverlay:
      'linear-gradient(112deg, rgba(234, 88, 12, 0.16) 0%, rgba(245, 158, 11, 0.1) 34%, rgba(251, 146, 60, 0.04) 64%, transparent 100%)',
    sunbeamOpacity: 0.72,
    buildingFilter: 'brightness(0.96) sepia(0.12) saturate(1.04)',
    buildingOpacity: 0.88,
    showBirds: true,
    showStars: false,
  },
  malam: {
    greeting: 'Selamat malam',
    subGreeting: 'Selamat beristirahat, semoga lancar',
    ariaLabel: 'Ilustrasi bulan sabit krem dengan bintang kecil berkelip di malam hari',
    baseGradient:
      'linear-gradient(104deg, #061A40 0%, #092C66 26%, #0D428C 52%, #1562B5 76%, #2689D4 100%)',
    atmosphereOverlay:
      'linear-gradient(110deg, rgba(4, 14, 36, 0.36) 0%, rgba(10, 28, 64, 0.18) 52%, rgba(12, 36, 74, 0.1) 100%)',
    sunbeamOpacity: 0.22,
    buildingFilter: 'brightness(0.84) contrast(1.06) saturate(0.92)',
    buildingOpacity: 0.86,
    showBirds: false,
    showStars: true,
  },
};

const CelestialIllustration: React.FC<{ phase: DayPhase }> = ({ phase }) => {
  const ariaLabel = PHASE_CONFIG[phase].ariaLabel;

  if (phase === 'pagi') {
    return (
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox="0 0 104 96"
        className="h-[56px] w-[62px] sm:h-[64px] sm:w-[70px] shrink-0 drop-shadow-[0_6px_14px_rgba(255,193,7,0.35)]"
      >
        <defs>
          <radialGradient id="pagiHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF7B2" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#FACC15" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="pagiSunBody" cx="38%" cy="34%" r="65%">
            <stop offset="0%" stopColor="#FFFDE0" />
            <stop offset="48%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#F59E0B" />
          </radialGradient>
          <linearGradient id="pagiCloudGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#DCE8F5" />
          </linearGradient>
        </defs>
        <circle cx="52" cy="46" r="42" fill="url(#pagiHalo)" />
        <g className="hero-sun-spin" stroke="#FDE047" strokeWidth="2.8" strokeLinecap="round" opacity="0.9">
          <line x1="52" y1="10" x2="52" y2="19" />
          <line x1="52" y1="73" x2="52" y2="82" />
          <line x1="16" y1="46" x2="25" y2="46" />
          <line x1="79" y1="46" x2="88" y2="46" />
          <line x1="26.5" y1="20.5" x2="32.5" y2="26.5" />
          <line x1="71.5" y1="65.5" x2="77.5" y2="71.5" />
          <line x1="77.5" y1="20.5" x2="71.5" y2="26.5" />
          <line x1="32.5" y1="65.5" x2="26.5" y2="71.5" />
        </g>
        <circle cx="52" cy="46" r="20" fill="url(#pagiSunBody)" />
        <g className="hero-cloud-drift">
          <path
            d="M16 74 C16 66 23 61 31 62 C34 53 46 52 52 58 C56 56 63 58 65 64 C71 64 75 68 75 74 C75 78 71 80 66 80 L23 80 C19 80 16 77.5 16 74 Z"
            fill="url(#pagiCloudGrad)"
          />
          <path
            d="M58 76 C58 70.5 63 67 69 68 C71.5 62.5 80 62 84 67 C89 67.5 92 71 92 75.5 C92 78.5 89 80 85 80 L63 80 C60 80 58 78.5 58 76 Z"
            fill="#F1F5F9"
            opacity="0.92"
          />
        </g>
      </svg>
    );
  }

  if (phase === 'siang') {
    return (
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox="0 0 104 96"
        className="h-[56px] w-[62px] sm:h-[64px] sm:w-[70px] shrink-0 drop-shadow-[0_6px_16px_rgba(250,204,21,0.45)]"
      >
        <defs>
          <radialGradient id="siangHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFDE4" stopOpacity="0.95" />
            <stop offset="52%" stopColor="#FDE047" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FACC15" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="siangSunBody" cx="38%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="35%" stopColor="#FEF08A" />
            <stop offset="100%" stopColor="#F59E0B" />
          </radialGradient>
        </defs>
        <circle cx="52" cy="40" r="38" fill="url(#siangHalo)" />
        <g className="hero-sun-spin" stroke="#FEF08A" strokeWidth="3" strokeLinecap="round">
          <line x1="52" y1="6" x2="52" y2="16" />
          <line x1="52" y1="64" x2="52" y2="74" />
          <line x1="18" y1="40" x2="28" y2="40" />
          <line x1="76" y1="40" x2="86" y2="40" />
          <line x1="28" y1="16" x2="35" y2="23" />
          <line x1="69" y1="57" x2="76" y2="64" />
          <line x1="76" y1="16" x2="69" y2="23" />
          <line x1="35" y1="57" x2="28" y2="64" />
        </g>
        <circle cx="52" cy="40" r="19" fill="url(#siangSunBody)" />
        <g className="hero-cloud-drift" opacity="0.92">
          <path
            d="M44 76 C44 71 48.5 67.5 54 68 C57 62 66 61.5 70 67 C75.5 67 79 70.5 79 75.5 C79 78.5 76.5 80 73 80 L50 80 C46.5 80 44 78.5 44 76 Z"
            fill="#FFFFFF"
          />
        </g>
      </svg>
    );
  }

  if (phase === 'sore') {
    return (
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox="0 0 104 96"
        className="h-[56px] w-[62px] sm:h-[64px] sm:w-[70px] shrink-0 drop-shadow-[0_6px_14px_rgba(249,115,22,0.4)]"
      >
        <defs>
          <radialGradient id="soreHalo" cx="50%" cy="62%" r="55%">
            <stop offset="0%" stopColor="#FDE047" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#F97316" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="soreDisk" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="55%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <circle cx="52" cy="58" r="38" fill="url(#soreHalo)" />
        <g stroke="#FDBA74" strokeWidth="2.4" strokeLinecap="round" opacity="0.85">
          <line x1="52" y1="18" x2="52" y2="27" />
          <line x1="28" y1="30" x2="34" y2="36" />
          <line x1="76" y1="30" x2="70" y2="36" />
          <line x1="18" y1="52" x2="26" y2="52" />
          <line x1="78" y1="52" x2="86" y2="52" />
        </g>
        <path d="M30 62 A22 22 0 0 1 74 62 Z" fill="url(#soreDisk)" />
        <g className="hero-cloud-drift" opacity="0.86">
          <path
            d="M14 44 C14 39.5 18 37 22.5 37.5 C25 33 32.5 33 35.5 37.5 C39.5 37.5 42.5 40.5 42.5 44 C42.5 46.5 40 48 37 48 L19 48 C16 48 14 46.5 14 44 Z"
            fill="#F1F5F9"
          />
        </g>
        <line x1="16" y1="64" x2="88" y2="64" stroke="#FDBA74" strokeWidth="2.6" strokeLinecap="round" />
        <line x1="26" y1="71" x2="78" y2="71" stroke="#FDBA74" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
        <line x1="38" y1="78" x2="66" y2="78" stroke="#FDBA74" strokeWidth="1.6" strokeLinecap="round" opacity="0.4" />
      </svg>
    );
  }

  // Malam: Cream crescent moon + twinkling stars
  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox="0 0 104 96"
      className="h-[56px] w-[62px] sm:h-[64px] sm:w-[70px] shrink-0 drop-shadow-[0_6px_16px_rgba(254,243,199,0.3)]"
    >
      <defs>
        <radialGradient id="malamHalo" cx="48%" cy="48%" r="52%">
          <stop offset="0%" stopColor="#FEF3C7" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="malamMoon" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="60%" stopColor="#FEF3C7" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="48" r="38" fill="url(#malamHalo)" />
      <path d="M58 20 A24 24 0 1 0 76 62 A19.5 19.5 0 1 1 58 20 Z" fill="url(#malamMoon)" />
      <g className="hero-star-twinkle" fill="#FEF9C3">
        <path d="M78 22 L80 27 L85 29 L80 31 L78 36 L76 31 L71 29 L76 27 Z" />
        <circle cx="24" cy="28" r="2.2" />
      </g>
      <g className="hero-star-twinkle-delayed" fill="#E0F2FE">
        <path d="M84 44 L85.5 47.5 L89 49 L85.5 50.5 L84 54 L82.5 50.5 L79 49 L82.5 47.5 Z" />
        <circle cx="20" cy="56" r="1.8" />
        <circle cx="64" cy="74" r="1.7" />
      </g>
    </svg>
  );
};

export const DashboardHeroBanner: React.FC<DashboardHeroBannerProps> = ({
  user,
  selectedYear,
  selectedUnit,
  unitCount,
  totalRisks,
  evalPct,
  priorityCount,
  onNavigate,
  onAddRisk,
  onExportPdf,
  isReadOnly = false,
}) => {
  const [activePhase, setActivePhase] = useState<DayPhase>(() =>
    resolveDayPhase(getWibHour(new Date()))
  );

  // Strictly automatic WIB (Asia/Jakarta, UTC+7) check every 1 minute
  useEffect(() => {
    const updatePhase = () => setActivePhase(resolveDayPhase(getWibHour(new Date())));
    const timer = window.setInterval(updatePhase, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const cfg = PHASE_CONFIG[activePhase];

  return (
    <section
      aria-label="Banner Sambutan Dashboard Risk Register MHKN"
      className="relative overflow-hidden rounded-3xl px-5 py-4 sm:px-7 sm:py-5 text-white shadow-[0_14px_38px_rgba(7,56,130,0.22)] transition-all duration-700"
      style={{ background: cfg.baseGradient }}
    >
      {/* Soft Sunbeam / Lens Flare radiating from the celestial icon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: cfg.sunbeamOpacity,
          background:
            'radial-gradient(ellipse 46% 72% at 7% 20%, rgba(255, 249, 196, 0.28) 0%, rgba(255, 243, 176, 0.08) 40%, transparent 72%), conic-gradient(from 105deg at 8% 18%, transparent 0deg, rgba(255,255,255,0.12) 14deg, transparent 28deg, rgba(255,248,200,0.1) 44deg, transparent 62deg)',
        }}
      />

      {/* Delicate Flowing White Tech Wave Lines */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 340"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="techWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="72%" stopColor="#E0F7FF" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.72" />
          </linearGradient>
        </defs>
        <path
          d="M 240 278 C 460 198, 690 210, 895 245 C 1015 266, 1110 192, 1205 64"
          fill="none"
          stroke="url(#techWaveGrad)"
          strokeWidth="2"
        />
        <path
          d="M 190 315 C 440 232, 690 250, 915 278 C 1040 294, 1125 232, 1210 124"
          fill="none"
          stroke="url(#techWaveGrad)"
          strokeWidth="1.2"
          opacity="0.6"
        />
      </svg>

      {/* Photorealistic Mayapada Hospital Building (Right Side, Seamless Edge Feather) */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden md:block absolute inset-y-0 right-0 w-[44%] lg:w-[40%] xl:w-[36%] overflow-hidden hero-building-mask"
      >
        <img
          src={MAYAPADA_BUILDING_IMG}
          alt=""
          className="absolute right-[-6px] top-[-6%] h-[142%] w-auto max-w-none object-cover object-right select-none transition-all duration-700"
          style={{
            opacity: cfg.buildingOpacity,
            filter: cfg.buildingFilter,
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-16"
          style={{
            background:
              activePhase === 'malam'
                ? 'linear-gradient(to top, rgba(10,36,84,0.8) 0%, rgba(10,36,84,0.3) 55%, transparent 100%)'
                : 'linear-gradient(to top, rgba(14,107,196,0.68) 0%, rgba(14,107,196,0.18) 58%, transparent 100%)',
          }}
        />
      </div>

      {/* Soaring White Birds (Pagi/Siang/Sore) or Twinkling Stars (Malam) in Upper Right Sky */}
      <svg
        aria-hidden="true"
        viewBox="0 0 260 120"
        className="pointer-events-none hidden sm:block absolute top-1.5 right-3 w-44 sm:w-52 h-20 z-[5]"
      >
        {cfg.showBirds && (
          <g
            className="hero-bird-glide"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.88"
          >
            <path d="M188 30 Q194 23 200 29 Q206 23 212 30" />
            <path d="M214 21 Q218 16 222 20 Q226 16 230 21" strokeWidth="1.6" />
            <path d="M226 35 Q231 29 236 34 Q241 29 246 35" strokeWidth="1.6" />
            <path d="M170 43 Q174 38 178 42 Q182 38 186 43" strokeWidth="1.4" opacity="0.72" />
            <path d="M206 47 Q210 43 213 46 Q216 43 220 47" strokeWidth="1.3" opacity="0.65" />
          </g>
        )}
        {cfg.showStars && (
          <g fill="#FEF9C3">
            <circle cx="192" cy="24" r="1.8" className="hero-star-twinkle" />
            <circle cx="222" cy="18" r="1.4" className="hero-star-twinkle-delayed" />
            <circle cx="238" cy="36" r="2" className="hero-star-twinkle" />
            <circle cx="166" cy="40" r="1.3" className="hero-star-twinkle-delayed" />
            <circle cx="208" cy="48" r="1.5" className="hero-star-twinkle" />
          </g>
        )}
      </svg>

      {/* Atmospheric Time-of-Day Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-all duration-700"
        style={{ background: cfg.atmosphereOverlay }}
      />

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col gap-2.5 sm:gap-3">
        {/* Top Row: Celestial Illustration + Greeting (NO Auto WIB switcher) */}
        <div className="flex items-center gap-3">
          <CelestialIllustration phase={activePhase} />
          <div className="leading-tight">
            <div className="text-base sm:text-[19px] font-bold tracking-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.22)]">
              {cfg.greeting}, {user.name}
            </div>
            <div className="mt-0.5 text-xs sm:text-[13px] italic text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.18)]">
              {cfg.subGreeting}
            </div>
          </div>
        </div>

        {/* Thin Semi-Transparent Divider Line */}
        <div className="h-px w-full max-w-xl bg-white/30" />

        {/* Title + Description */}
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-xl sm:text-[28px] lg:text-[31px] font-extrabold tracking-tight text-white leading-[1.12] drop-shadow-[0_2px_10px_rgba(0,0,0,0.18)]">
            Dashboard Manajemen Risiko Terintegrasi
          </h1>
          <p className="text-xs sm:text-[13px] text-white/92 leading-snug max-w-xl drop-shadow-[0_1px_4px_rgba(0,0,0,0.16)]">
            {selectedUnit === 'ALL'
              ? `Pantau profil 8 kategori risiko, matriks inherent & residual, mitigasi, dan evaluasi ${unitCount} unit MHKN periode ${selectedYear} secara real-time.`
              : `Pantau profil risiko, matriks inherent & residual, mitigasi, dan evaluasi khusus Unit ${selectedUnit} periode ${selectedYear} secara real-time.`}
          </p>
        </div>

        {/* Bottom Row: Compact White Elevated Pill Buttons */}
        <div className="pt-0.5 flex flex-wrap xl:flex-nowrap items-center justify-start xl:justify-end gap-2 no-print">
          <button
            type="button"
            onClick={() => onNavigate('assessment-all')}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-[0_4px_14px_rgba(6,28,70,0.2)] hover:shadow-[0_6px_18px_rgba(6,28,70,0.28)] hover:-translate-y-0.5 transition-all whitespace-nowrap"
          >
            <span>Total Risiko</span>
            <strong className="font-extrabold text-[#004B87] tabular-nums">{totalRisks}</strong>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('evaluation')}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-[0_4px_14px_rgba(6,28,70,0.2)] hover:shadow-[0_6px_18px_rgba(6,28,70,0.28)] hover:-translate-y-0.5 transition-all whitespace-nowrap"
          >
            <span>Evaluasi Semester 1</span>
            <strong className="font-extrabold text-[#004B87] tabular-nums">{evalPct}%</strong>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('assessment-priority')}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-[0_4px_14px_rgba(6,28,70,0.2)] hover:shadow-[0_6px_18px_rgba(6,28,70,0.28)] hover:-translate-y-0.5 transition-all whitespace-nowrap"
          >
            <span>Risk Priority</span>
            <strong className="font-extrabold text-[#004B87] tabular-nums">{priorityCount}</strong>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={onAddRisk}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 via-orange-600 to-orange-500 hover:from-red-700 hover:via-orange-700 hover:to-orange-600 px-6 py-3 text-sm font-extrabold tracking-wide text-white border border-white/25 shadow-[0_8px_22px_rgba(220,38,38,0.34)] hover:shadow-[0_12px_26px_rgba(234,88,12,0.44)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 whitespace-nowrap"
            >
              <Plus className="h-4.5 w-4.5 stroke-[2.8] text-white" />
              <span>Tambah Risiko</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-[0_4px_14px_rgba(6,28,70,0.22)] hover:shadow-[0_6px_18px_rgba(6,28,70,0.3)] hover:text-[#004B87] hover:-translate-y-0.5 transition-all whitespace-nowrap"
          >
            <FileDown className="h-3.5 w-3.5 text-[#00529B]" />
            <span>Download Laporan</span>
          </button>
        </div>
      </div>
    </section>
  );
};
