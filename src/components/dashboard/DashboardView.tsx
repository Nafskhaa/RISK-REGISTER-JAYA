import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts';
import {
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  Minus,
  Eye,
  Star,
  Database,
  Loader2,
  Grid3X3,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Flame,
  Filter,
  RotateCcw,
} from 'lucide-react';
import {
  AuthUser,
  DEFAULT_RISK_YEARS,
  DUE_MONTHS,
  EvaluationStatus,
  HospitalUnit,
  MIN_RISK_YEAR,
  MatrixLegendLevel,
  NavigationPage,
  RISK_CATEGORIES,
  RiskGrading,
  RiskItem,
  RiskYear,
  getInherentScore,
  getMatrixCellLegendLevel,
  getRiskGrading,
  getSemesterRelation,
  isNewSemester2Risk,
  isSameUnitName,
  isVisibleInSemester,
  normalizeDueMonthName,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
  resolveMatrixCoordinates,
} from '../../types/risk';
import {
  NotificationCategoryKey,
  RiskNotificationsSummary,
} from '../../utils/riskNotifications';
import { stripFormattingForSearch } from '../../utils/richList';
import { RichListRenderer } from '../ui/RichListRenderer';
import { GradingBadge } from '../ui/RiskBadges';
import { DashboardHeroBanner } from './DashboardHeroBanner';
import { DashboardNotificationSummary } from '../notifications/DashboardNotificationSummary';

interface DashboardViewProps {
  allRisks: RiskItem[];
  filteredRisks: RiskItem[];
  units: HospitalUnit[];
  availableYears?: number[];
  selectedYear: RiskYear;
  selectedSemester: 'ALL' | 'S1' | 'S2';
  selectedUnit: string;
  user: AuthUser;
  notifications: RiskNotificationsSummary;
  seedingSample: boolean;
  onSelectYear?: (year: RiskYear) => void;
  onSelectSemester: (sem: 'ALL' | 'S1' | 'S2') => void;
  onSelectUnit: (unit: string) => void;
  onNavigate: (page: NavigationPage) => void;
  onOpenNotificationCategory: (category: NotificationCategoryKey) => void;
  onOpenNotificationSummary: () => void;
  onViewDetail: (risk: RiskItem) => void;
  onAddRisk: () => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onSeedInitialData: () => void;
  isReadOnly?: boolean;
}

const LEVEL_COLORS = {
  HIGH: '#DC2626',     // Merah (12–25)
  MODERATE: '#EAB308', // Kuning (5–11)
  LOW: '#16A34A',      // Hijau (1–4)
};

const MATRIX_SEVERITY_ROWS = [
  { val: 5, label: 'Catastrophic', short: '5' },
  { val: 4, label: 'Significant', short: '4' },
  { val: 3, label: 'Moderate', short: '3' },
  { val: 2, label: 'Low', short: '2' },
  { val: 1, label: 'Negligible', short: '1' },
];

const MATRIX_LIKELIHOOD_COLS = [
  { val: 1, label: 'Improbable' },
  { val: 2, label: 'Remote' },
  { val: 3, label: 'Occasional' },
  { val: 4, label: 'Probable' },
  { val: 5, label: 'Frequent' },
];

const MATRIX_LEVEL_STYLE: Record<
  MatrixLegendLevel,
  { bg: string; bgActive: string; text: string; action: string; swatch: string }
> = {
  Catastrophic: {
    bg: 'bg-[#DC2626] hover:bg-[#B91C1C]',
    bgActive: 'bg-[#B91C1C]',
    text: 'text-white',
    action: 'Stop',
    swatch: 'bg-[#DC2626]',
  },
  Unacceptable: {
    bg: 'bg-[#F97316] hover:bg-[#EA580C]',
    bgActive: 'bg-[#EA580C]',
    text: 'text-white',
    action: 'Urgent Action',
    swatch: 'bg-[#F97316]',
  },
  Undesirable: {
    bg: 'bg-[#FACC15] hover:bg-[#EAB308]',
    bgActive: 'bg-[#EAB308]',
    text: 'text-slate-900',
    action: 'Action',
    swatch: 'bg-[#FACC15]',
  },
  Acceptable: {
    bg: 'bg-[#84CC16] hover:bg-[#65A30D]',
    bgActive: 'bg-[#65A30D]',
    text: 'text-slate-900',
    action: 'Monitor',
    swatch: 'bg-[#84CC16]',
  },
  Desirable: {
    bg: 'bg-[#22C55E] hover:bg-[#16A34A]',
    bgActive: 'bg-[#16A34A]',
    text: 'text-white',
    action: 'No Action',
    swatch: 'bg-[#22C55E]',
  },
};

const MATRIX_LEGEND_ITEMS: Array<{ level: MatrixLegendLevel; action: string; swatch: string }> = [
  { level: 'Catastrophic', action: 'Stop', swatch: 'bg-[#DC2626]' },
  { level: 'Unacceptable', action: 'Urgent Action', swatch: 'bg-[#F97316]' },
  { level: 'Undesirable', action: 'Action', swatch: 'bg-[#FACC15]' },
  { level: 'Acceptable', action: 'Monitor', swatch: 'bg-[#84CC16]' },
  { level: 'Desirable', action: 'No Action', swatch: 'bg-[#22C55E]' },
];

const STATUS_OPTIONS: EvaluationStatus[] = ['Done', 'On Progress', 'Not Yet', 'Belum Dievaluasi', 'Closed'];

export const DashboardView: React.FC<DashboardViewProps> = ({
  allRisks,
  filteredRisks,
  units,
  availableYears = DEFAULT_RISK_YEARS,
  selectedYear,
  selectedSemester,
  selectedUnit,
  user,
  notifications,
  seedingSample,
  onSelectYear,
  onSelectSemester,
  onSelectUnit,
  onNavigate,
  onOpenNotificationCategory,
  onOpenNotificationSummary,
  onViewDetail,
  onAddRisk,
  onExportExcel,
  onExportPdf,
  onSeedInitialData,
  isReadOnly = false,
}) => {
  const [selectedCell, setSelectedCell] = useState<{ s: number; l: number } | null>(null);
  const [matrixTab, setMatrixTab] = useState<'S1' | 'S2' | 'ALL'>(selectedSemester);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<'ALL' | RiskGrading>('ALL');
  const semesterFilter = selectedSemester;
  const [statusFilter, setStatusFilter] = useState<'ALL' | EvaluationStatus>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');

  useEffect(() => {
    setMatrixTab(selectedSemester);
    setSelectedCell(null);
  }, [selectedSemester]);

  const isAdmin = user.role === 'admin_qr';
  const canSwitchUnit = isAdmin || units.length > 1;

  const hasExtraFilters =
    categoryFilter !== 'ALL' ||
    levelFilter !== 'ALL' ||
    semesterFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    monthFilter !== 'ALL' ||
    (canSwitchUnit && selectedUnit !== 'ALL');

  // Helper to evaluate if a risk matches the current filters, optionally ignoring one dimension (for slicer lists)
  const matchesFilters = (
    r: RiskItem,
    ignore?: 'category' | 'level' | 'status' | 'month'
  ): boolean => {
    if (semesterFilter !== 'ALL' && !isVisibleInSemester(r, semesterFilter)) return false;
    if (ignore !== 'category' && categoryFilter !== 'ALL' && r.category !== categoryFilter) {
      return false;
    }
    if (ignore !== 'level' && levelFilter !== 'ALL') {
      const eff = resolveEffectiveRiskGrading(r, semesterFilter);
      if (eff.isNa || eff.grading !== levelFilter) return false;
    }
    if (ignore !== 'status' && statusFilter !== 'ALL') {
      const evalView = resolveActiveEvaluation(r, semesterFilter);
      if (evalView.isNa || evalView.status !== statusFilter) return false;
    }
    if (ignore !== 'month' && monthFilter !== 'ALL') {
      if (normalizeDueMonthName(r.dueDateMonth) !== monthFilter) return false;
    }
    return true;
  };

  // All risks matching active year + unit + all dashboard slicers
  const dashboardRisks = useMemo(
    () => filteredRisks.filter((r) => matchesFilters(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredRisks, categoryFilter, levelFilter, semesterFilter, statusFilter, monthFilter]
  );

  // Scoped year risks (across all allowed units) for the Risk Owner slicer
  const yearScopedRisks = useMemo(
    () => allRisks.filter((r) => r.year === selectedYear && matchesFilters(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRisks, selectedYear, categoryFilter, levelFilter, semesterFilter, statusFilter, monthFilter]
  );

  const handleSemesterChange = (next: 'ALL' | 'S1' | 'S2') => {
    onSelectSemester(next);
    setMatrixTab(next);
    setSelectedCell(null);
  };

  const handleResetFilters = () => {
    setCategoryFilter('ALL');
    setLevelFilter('ALL');
    onSelectSemester('ALL');
    setMatrixTab('ALL');
    setStatusFilter('ALL');
    setMonthFilter('ALL');
    setSelectedCell(null);
    if (canSwitchUnit) onSelectUnit('ALL');
  };

  // Dynamic KPIs synced with active semesterFilter & slicers
  const kpi = useMemo(() => {
    const total = dashboardRisks.length;
    let sumInherent = 0;
    let inherentCount = 0;
    let priorityCount = 0;
    let highCount = 0;
    let modCount = 0;
    let lowCount = 0;

    let resHigh = 0;
    let resMod = 0;
    let resLow = 0;

    let eligibleEvalCount = 0;
    let evaluatedCount = 0;
    let sumRpn = 0;
    let rpnValidCount = 0;

    for (const r of dashboardRisks) {
      const inherent = getInherentScore(r);
      if (r.isPriority) priorityCount++;

      if (inherent !== null) {
        sumInherent += inherent;
        inherentCount++;
      }
      const eff = resolveEffectiveRiskGrading(r, semesterFilter);
      if (!eff.isNa) {
        if (eff.grading === 'HIGH') highCount++;
        else if (eff.grading === 'MODERATE') modCount++;
        else lowCount++;
      }

      const evalView = resolveActiveEvaluation(r, semesterFilter);
      if (!evalView.isNa) {
        eligibleEvalCount++;
        if (evalView.inherentRisk4 !== null) {
          evaluatedCount++;
          const rg = getRiskGrading(evalView.inherentRisk4);
          if (rg === 'HIGH') resHigh++;
          else if (rg === 'MODERATE') resMod++;
          else resLow++;

          if (evalView.rpn !== null) {
            sumRpn += evalView.rpn;
            rpnValidCount++;
          }
        }
      }
    }

    const avgInherent = inherentCount > 0 ? (sumInherent / inherentCount).toFixed(1) : '0.0';
    const evalPct =
      eligibleEvalCount > 0 ? Math.round((evaluatedCount / eligibleEvalCount) * 100) : 0;
    const avgRpn = rpnValidCount > 0 ? Math.round(sumRpn / rpnValidCount) : 0;

    return {
      total,
      eligibleEvalCount,
      avgInherent,
      priorityCount,
      highCount,
      modCount,
      lowCount,
      resHigh,
      resMod,
      resLow,
      evaluatedCount,
      evalPct,
      avgRpn,
    };
  }, [dashboardRisks, semesterFilter]);

  const activePeriodShort =
    semesterFilter === 'S1' ? 'S1' : semesterFilter === 'S2' ? 'S2' : 'S1 & S2';

  // Live 3-Tab 5x5 Risk Matrix cell counts & items
  const matrixData = useMemo(() => {
    const map = new Map<string, RiskItem[]>();
    let residualCount = 0;
    let inherentFallbackCount = 0;
    let totalPlotted = 0;
    let unplottedCount = 0;

    for (const r of dashboardRisks) {
      const point = resolveMatrixCoordinates(r, matrixTab);
      if (!point) {
        if (matrixTab === 'ALL' || isVisibleInSemester(r, matrixTab)) {
          unplottedCount++;
        }
        continue;
      }
      totalPlotted++;
      if (point.source === 'inherent') inherentFallbackCount++;
      else residualCount++;
      const key = `${point.severity}_${point.likelihood}`;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    return { map, totalPlotted, residualCount, inherentFallbackCount, unplottedCount };
  }, [dashboardRisks, matrixTab]);

  const selectedCellRisks = useMemo(() => {
    if (!selectedCell) return [];
    return matrixData.map.get(`${selectedCell.s}_${selectedCell.l}`) ?? [];
  }, [selectedCell, matrixData.map]);

  // Distribution charts from active dashboardRisks
  const gradingChartData = useMemo(() => {
    let high = 0;
    let moderate = 0;
    let low = 0;
    for (const r of dashboardRisks) {
      const eff = resolveEffectiveRiskGrading(r, semesterFilter);
      if (eff.isNa) continue;
      if (eff.grading === 'HIGH') high++;
      else if (eff.grading === 'MODERATE') moderate++;
      else low++;
    }
    return [
      { name: 'HIGH (12–25)', count: high, fill: LEVEL_COLORS.HIGH },
      { name: 'MODERATE (5–11)', count: moderate, fill: LEVEL_COLORS.MODERATE },
      { name: 'LOW (1–4)', count: low, fill: LEVEL_COLORS.LOW },
    ];
  }, [dashboardRisks, semesterFilter]);

  const statusChartData = useMemo(() => {
    const palette: Record<EvaluationStatus, string> = {
      Done: '#16A34A',
      'On Progress': '#F59E0B',
      'Not Yet': '#E11D48',
      'Belum Dievaluasi': '#94A3B8',
      Closed: '#00529B',
    };
    return STATUS_OPTIONS.map((st) => ({
      name: st,
      count: dashboardRisks.filter((r) => {
        const evalView = resolveActiveEvaluation(r, semesterFilter);
        return !evalView.isNa && evalView.status === st;
      }).length,
      fill: palette[st],
    }));
  }, [dashboardRisks, semesterFilter]);

  const monthChartData = useMemo(() => {
    return DUE_MONTHS.map((m) => ({
      month: m,
      shortMonth: m.slice(0, 3),
      count: dashboardRisks.filter((r) => normalizeDueMonthName(r.dueDateMonth) === m).length,
    }));
  }, [dashboardRisks]);

  const semesterDonuts = useMemo(() => {
    const buildProfile = (targetPeriod: 'S1' | 'S2') => {
      let high = 0;
      let moderate = 0;
      let low = 0;
      let sum = 0;
      let count = 0;

      for (const r of filteredRisks) {
        if (!isVisibleInSemester(r, targetPeriod)) continue;
        if (categoryFilter !== 'ALL' && r.category !== categoryFilter) continue;
        if (monthFilter !== 'ALL' && normalizeDueMonthName(r.dueDateMonth) !== monthFilter) continue;
        if (statusFilter !== 'ALL') {
          const ev = resolveActiveEvaluation(r, targetPeriod);
          if (ev.isNa || ev.status !== statusFilter) continue;
        }
        const effSem = resolveEffectiveRiskGrading(r, targetPeriod);
        if (effSem.isNa) continue;
        if (levelFilter !== 'ALL' && effSem.grading !== levelFilter) continue;

        sum += effSem.score;
        count++;
        if (effSem.grading === 'HIGH') high++;
        else if (effSem.grading === 'MODERATE') moderate++;
        else low++;
      }

      const avg = count > 0 ? (sum / count).toFixed(1) : '0.0';
      return {
        avg,
        count,
        data: [
          { name: 'High (12–25)', value: high, color: LEVEL_COLORS.HIGH },
          { name: 'Moderate (5–11)', value: moderate, color: LEVEL_COLORS.MODERATE },
          { name: 'Low (1–4)', value: low, color: LEVEL_COLORS.LOW },
        ],
      };
    };

    return {
      sem1: buildProfile('S1'),
      sem2: buildProfile('S2'),
    };
  }, [filteredRisks, categoryFilter, monthFilter, statusFilter, levelFilter]);

  const activeGradingSummary = useMemo(() => {
    const scoredTotal = kpi.lowCount + kpi.modCount + kpi.highCount;
    const formatPct = (count: number) => {
      if (scoredTotal === 0 || count === 0) return '0%';
      const raw = (count / scoredTotal) * 100;
      return Number.isInteger(raw) ? `${raw}%` : `${raw.toFixed(1)}%`;
    };
    const rawPct = (count: number) => (scoredTotal > 0 ? (count / scoredTotal) * 100 : 0);

    const periodLabel =
      semesterFilter === 'S1'
        ? 'Semester 1'
        : semesterFilter === 'S2'
        ? 'Semester 2'
        : 'Semua Periode (S1 & S2)';
    const unitLabel =
      selectedUnit === 'ALL'
        ? user.role === 'admin_qr'
          ? 'Semua Unit'
          : user.unitName || 'Unit Saya'
        : selectedUnit;

    return {
      scoredTotal,
      unscoredCount: Math.max(0, kpi.total - scoredTotal),
      periodLabel,
      unitLabel,
      rows: [
        {
          key: 'LOW',
          label: 'LOW',
          range: '1–4',
          count: kpi.lowCount,
          pctLabel: formatPct(kpi.lowCount),
          widthPct: rawPct(kpi.lowCount),
          barColor: LEVEL_COLORS.LOW,
          textColor: 'text-green-700',
        },
        {
          key: 'MODERATE',
          label: 'MODERATE',
          range: '5–11',
          count: kpi.modCount,
          pctLabel: formatPct(kpi.modCount),
          widthPct: rawPct(kpi.modCount),
          barColor: LEVEL_COLORS.MODERATE,
          textColor: 'text-yellow-700',
        },
        {
          key: 'HIGH',
          label: 'HIGH',
          range: '12–25',
          count: kpi.highCount,
          pctLabel: formatPct(kpi.highCount),
          widthPct: rawPct(kpi.highCount),
          barColor: LEVEL_COLORS.HIGH,
          textColor: 'text-red-700',
        },
      ],
    };
  }, [kpi, semesterFilter, selectedUnit, user.role, user.unitName]);

  const categoryStackedData = useMemo(() => {
    return RISK_CATEGORIES.map((cat) => {
      let low = 0;
      let moderate = 0;
      let high = 0;
      let priority = 0;

      for (const r of dashboardRisks) {
        if (r.category !== cat.name) continue;
        if (r.isPriority) priority++;
        const eff = resolveEffectiveRiskGrading(r, semesterFilter);
        if (eff.isNa) continue;
        if (eff.grading === 'HIGH') high++;
        else if (eff.grading === 'MODERATE') moderate++;
        else low++;
      }

      return {
        category: cat.shortLabel,
        fullName: cat.name,
        code: cat.mhgCode,
        Low: low,
        Moderate: moderate,
        High: high,
        Total: low + moderate + high,
        Priority: priority,
      };
    });
  }, [dashboardRisks, semesterFilter]);

  const yearTrend = useMemo(() => {
    const baseYear = selectedYear <= MIN_RISK_YEAR ? MIN_RISK_YEAR : selectedYear - 1;
    const compareYear = selectedYear <= MIN_RISK_YEAR ? MIN_RISK_YEAR + 1 : selectedYear;
    const baseKey = String(baseYear);
    const compareKey = String(compareYear);

    const calcYear = (year: RiskYear) => {
      const subset = allRisks.filter(
        (r) =>
          r.year === year &&
          (selectedUnit === 'ALL' || isSameUnitName(r.ownerPrimary, selectedUnit)) &&
          (semesterFilter === 'ALL' || isVisibleInSemester(r, semesterFilter))
      );
      let high = 0;
      let moderate = 0;
      let low = 0;
      let sum = 0;
      let scoredCount = 0;
      for (const r of subset) {
        const eff = resolveEffectiveRiskGrading(r, semesterFilter);
        if (eff.isNa) continue;
        sum += eff.score;
        scoredCount++;
        if (eff.grading === 'HIGH') high++;
        else if (eff.grading === 'MODERATE') moderate++;
        else low++;
      }
      const avg = scoredCount > 0 ? Number((sum / scoredCount).toFixed(1)) : 0;
      return { high, moderate, low, avg, total: subset.length };
    };

    const yBase = calcYear(baseYear);
    const yCompare = calcYear(compareYear);

    const chartData = [
      { level: 'High (12–25)', [baseKey]: yBase.high, [compareKey]: yCompare.high },
      { level: 'Moderate (5–11)', [baseKey]: yBase.moderate, [compareKey]: yCompare.moderate },
      { level: 'Low (1–4)', [baseKey]: yBase.low, [compareKey]: yCompare.low },
    ];

    return {
      baseYear,
      compareYear,
      baseKey,
      compareKey,
      chartData,
      yBase,
      yCompare,
      diffHigh: yCompare.high - yBase.high,
      diffMod: yCompare.moderate - yBase.moderate,
      diffLow: yCompare.low - yBase.low,
      diffAvg: Number((yCompare.avg - yBase.avg).toFixed(1)),
    };
  }, [allRisks, selectedUnit, selectedYear, semesterFilter]);

  const topRisks = useMemo(() => {
    return [...dashboardRisks]
      .sort((a, b) => {
        const ea = resolveEffectiveRiskGrading(a, semesterFilter);
        const eb = resolveEffectiveRiskGrading(b, semesterFilter);
        const scoreDiff = (eb.isNa ? -1 : eb.score) - (ea.isNa ? -1 : ea.score);
        if (scoreDiff !== 0) return scoreDiff;
        return Number(b.isPriority) - Number(a.isPriority);
      })
      .slice(0, 5);
  }, [dashboardRisks, semesterFilter]);

  const unitDistribution = useMemo(() => {
    const visibleUnits = isAdmin
      ? units
      : units.filter((u) => {
          const allowed = user.allowedUnitNames ?? [];
          if (allowed.length > 0) return allowed.some((name) => isSameUnitName(name, u.name));
          return isSameUnitName(u.name, user.unitName);
        });

    const maxCount = Math.max(
      1,
      ...visibleUnits.map((u) => yearScopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, u.name)).length)
    );

    const rows = visibleUnits
      .map((unit) => {
        const unitRisks = yearScopedRisks.filter((r) => isSameUnitName(r.ownerPrimary, unit.name));
        const evaluatedCount = unitRisks.filter(
          (r) => resolveActiveEvaluation(r, semesterFilter).evaluated
        ).length;
        return {
          ...unit,
          total: unitRisks.length,
          evaluatedCount,
          widthPct: Math.round((unitRisks.length / maxCount) * 100),
        };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

    const totalEligible = dashboardRisks.filter(
      (r) => !resolveActiveEvaluation(r, semesterFilter).isNa
    ).length;
    const totalEval = dashboardRisks.filter(
      (r) => resolveActiveEvaluation(r, semesterFilter).evaluated
    ).length;

    return {
      rows,
      totalAll: totalEligible,
      totalEval,
      totalUneval: Math.max(0, totalEligible - totalEval),
    };
  }, [yearScopedRisks, dashboardRisks, isAdmin, units, user.allowedUnitNames, user.unitName, semesterFilter]);

  const renderTrendDelta = (diff: number, inverseGood: boolean) => {
    if (diff === 0) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
          <Minus className="h-3.5 w-3.5" /> Stabil
        </span>
      );
    }
    const isGood = inverseGood ? diff < 0 : diff > 0;
    const colorClass = isGood ? 'text-green-700' : 'text-red-600';
    return (
      <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${colorClass}`}>
        {diff > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
        {diff > 0 ? `+${diff}` : diff}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Dynamic Pagi / Siang / Sore / Malam Hero Banner with Mayapada Hospital Building */}
      <DashboardHeroBanner
        user={user}
        selectedYear={selectedYear}
        selectedUnit={selectedUnit}
        unitCount={units.length}
        totalRisks={kpi.total}
        evalPct={kpi.evalPct}
        priorityCount={kpi.priorityCount}
        onNavigate={onNavigate}
        onAddRisk={onAddRisk}
        onExportPdf={onExportPdf}
        onExportExcel={onExportExcel}
        isReadOnly={isReadOnly}
      />

      {/* Unified Live Filter Bar (Admin & Unit — drives ALL KPIs, Slicers, Matrix & Charts) */}
      <section className="rounded-2xl bg-white px-4 py-3 shadow-sm border border-slate-200/80 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="inline-flex items-center gap-1.5 font-bold text-[#00529B] mr-1">
          <Filter className="h-3.5 w-3.5" />
          <span>Filter Dashboard:</span>
        </div>

        {/* Semester Filter Tabs */}
        <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5">
          {(
            [
              { id: 'ALL', label: 'Keseluruhan' },
              { id: 'S1', label: 'Semester 1' },
              { id: 'S2', label: 'Semester 2' },
            ] as const
          ).map((sem) => (
            <button
              key={sem.id}
              type="button"
              onClick={() => handleSemesterChange(sem.id)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
                semesterFilter === sem.id
                  ? 'bg-mayapada-gradient text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {sem.label}
            </button>
          ))}
        </div>

        {onSelectYear && (
          <select
            value={selectedYear}
            onChange={(e) => onSelectYear(Number(e.target.value) as RiskYear)}
            aria-label="Filter Tahun Dashboard"
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
          >
            {Array.from(new Set([...availableYears, selectedYear]))
              .sort((a, b) => a - b)
              .map((y) => (
                <option key={y} value={y}>
                  Tahun {y}
                </option>
              ))}
          </select>
        )}

        {canSwitchUnit && (
          <select
            value={selectedUnit}
            onChange={(e) => onSelectUnit(e.target.value)}
            aria-label="Filter Unit Dashboard"
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none max-w-[190px]"
          >
            <option value="ALL">Semua Unit ({units.length})</option>
            {units.map((u) => (
              <option key={u.id} value={u.name}>
                {u.name} ({u.code})
              </option>
            ))}
          </select>
        )}

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter Kategori Risiko"
          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
        >
          <option value="ALL">Semua Kategori</option>
          {RISK_CATEGORIES.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value as 'ALL' | RiskGrading)}
          aria-label="Filter Grading Risiko"
          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
        >
          <option value="ALL">Semua Grading</option>
          <option value="HIGH">HIGH (12–25)</option>
          <option value="MODERATE">MODERATE (5–11)</option>
          <option value="LOW">LOW (1–4)</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EvaluationStatus)}
          aria-label="Filter Status Risiko"
          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
        >
          <option value="ALL">Semua Status</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          aria-label="Filter Due Date Month"
          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 focus:border-[#00529B] focus:bg-white focus:outline-none"
        >
          <option value="ALL">Semua Bulan</option>
          {DUE_MONTHS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        {hasExtraFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:border-[#00529B] hover:text-[#00529B]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filter</span>
          </button>
        )}
      </section>

      {/* Empty Database Helper Banner for Admin QR */}
      {isAdmin && allRisks.length === 0 && (
        <section className="rounded-2xl bg-white p-5 shadow-sm border border-[#00529B]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              Database Risk Register Belum Memiliki Data Risiko
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              Anda dapat langsung menambahkan risiko baru melalui tombol <strong>Tambah Risiko</strong> atau memuat data awal contoh periode 2027–2028 ke Firestore.
            </p>
          </div>
          <button
            type="button"
            disabled={seedingSample}
            onClick={onSeedInitialData}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mayapada-btn px-4 py-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {seedingSample ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Database className="h-4 w-4" />
            )}
            <span>{seedingSample ? 'Memuat Data...' : 'Muat Data Contoh 2027–2028'}</span>
          </button>
        </section>
      )}

      {/* Clean Empty State for Future Years (e.g. 2028+) with No Data Yet */}
      {allRisks.length > 0 && filteredRisks.length === 0 && (
        <section className="rounded-2xl bg-sky-50/70 border border-sky-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-700">
          <span>
            Belum ada data Risk Register untuk <strong>Tahun {selectedYear}</strong>
            {selectedUnit !== 'ALL' ? ` pada unit ${selectedUnit}` : ''}. Tidak ada data dummy yang
            disalin otomatis.
          </span>
          {!isReadOnly && (
            <button
              type="button"
              onClick={onAddRisk}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#004C97] via-[#007B83] to-[#00A859] hover:from-[#003F7D] hover:via-[#006B72] hover:to-[#00944E] px-5 py-2.5 text-xs font-extrabold tracking-wide text-white ring-2 ring-[#00A859]/25 shadow-[0_6px_16px_rgba(0,123,131,0.3)] hover:shadow-[0_10px_22px_rgba(0,168,89,0.4)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
            >
              <span>+ Tambah Risiko {selectedYear}</span>
            </button>
          )}
        </section>
      )}

      {/* 4 Vibrant Solid Colored KPI Cards (Driven by active semesterFilter & slicers) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Total Risiko & Evaluasi (leftmost) */}
        <button
          type="button"
          onClick={() => onNavigate('evaluation')}
          className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0EA5E9] via-[#0284C7] to-[#00529B] p-6 text-left text-white shadow-[0_10px_26px_rgba(2,132,199,0.28)] hover:shadow-[0_14px_32px_rgba(2,132,199,0.36)] hover:-translate-y-0.5 transition-all"
        >
          <Clock
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 text-white/15 group-hover:scale-105 transition-transform"
            strokeWidth={1.6}
          />
          <div className="relative z-10 flex flex-col justify-between h-full min-h-[126px]">
            <div>
              <div className="text-xs font-bold tracking-wide text-white/95">
                Total Risiko &amp; Evaluasi ({activePeriodShort})
              </div>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums">
                  {kpi.total}
                </span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-bold text-white tabular-nums">
                  {kpi.evalPct}% Dievaluasi
                </span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-white/25 flex items-center justify-between gap-2 text-xs font-medium text-white/95">
              <span className="tabular-nums">
                Selesai {kpi.evaluatedCount}/{kpi.eligibleEvalCount} · Rata-rata RPN{' '}
                <strong>{kpi.avgRpn}%</strong>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 2: Low (1–4) */}
        <button
          type="button"
          onClick={() => onNavigate('assessment-all')}
          className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#16A34A] via-[#0FA958] to-[#00B86B] p-6 text-left text-white shadow-[0_10px_26px_rgba(16,185,129,0.28)] hover:shadow-[0_14px_32px_rgba(16,185,129,0.36)] hover:-translate-y-0.5 transition-all"
        >
          <CheckCircle2
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 text-white/15 group-hover:scale-105 transition-transform"
            strokeWidth={1.6}
          />
          <div className="relative z-10 flex flex-col justify-between h-full min-h-[126px]">
            <div>
              <div className="text-xs font-bold tracking-wide text-white/95">
                Risiko Low (1–4)
              </div>
              <div className="mt-2 text-4xl font-extrabold tracking-tight text-white tabular-nums">
                {kpi.lowCount}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-white/25 flex items-center justify-between gap-2 text-xs font-medium text-white/95">
              <span className="tabular-nums">
                Residual ({activePeriodShort}): <strong>{kpi.resLow}</strong>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 3: Moderate (5–11) — Solid Vivid Amber/Orange */}
        <button
          type="button"
          onClick={() => onNavigate('assessment-all')}
          className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#F59E0B] via-[#F97316] to-[#EA580C] p-6 text-left text-white shadow-[0_10px_26px_rgba(249,115,22,0.3)] hover:shadow-[0_14px_32px_rgba(249,115,22,0.38)] hover:-translate-y-0.5 transition-all"
        >
          <AlertTriangle
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 text-white/15 group-hover:scale-105 transition-transform"
            strokeWidth={1.6}
          />
          <div className="relative z-10 flex flex-col justify-between h-full min-h-[126px]">
            <div>
              <div className="text-xs font-bold tracking-wide text-white/95">
                Risiko Moderate (5–11)
              </div>
              <div className="mt-2 text-4xl font-extrabold tracking-tight text-white tabular-nums">
                {kpi.modCount}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-white/25 flex items-center justify-between gap-2 text-xs font-medium text-white/95">
              <span className="tabular-nums">
                Residual ({activePeriodShort}): <strong>{kpi.resMod}</strong>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 4: High (12–25) & Priority */}
        <button
          type="button"
          onClick={() => onNavigate('assessment-priority')}
          className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#F43F5E] via-[#EF4444] to-[#DC2626] p-6 text-left text-white shadow-[0_10px_26px_rgba(239,68,68,0.3)] hover:shadow-[0_14px_32px_rgba(239,68,68,0.38)] hover:-translate-y-0.5 transition-all"
        >
          <Flame
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 text-white/15 group-hover:scale-105 transition-transform"
            strokeWidth={1.6}
          />
          <div className="relative z-10 flex flex-col justify-between h-full min-h-[126px]">
            <div>
              <div className="text-xs font-bold tracking-wide text-white/95">
                Risiko High (12–25)
              </div>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums">
                  {kpi.highCount}
                </span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-bold text-white tabular-nums">
                  {kpi.priorityCount} Priority
                </span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-white/25 flex items-center justify-between gap-2 text-xs font-medium text-white/95">
              <span className="tabular-nums">
                Residual ({activePeriodShort}): <strong>{kpi.resHigh}</strong>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>
      </section>

      {/* Permanent Live Notification Summary Section (6 categories synced with year, semester & RBAC) */}
      <DashboardNotificationSummary
        summary={notifications}
        onOpenCategory={onOpenNotificationCategory}
        onOpenModal={onOpenNotificationSummary}
      />

      {/* 3-Tab 5x5 Risk Matrix Heat Map (S1, S2, Keseluruhan S1 & S2) + Residual Donuts */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Grid3X3 className="h-4 w-4 text-[#00529B]" />
                <span>Heat Map — Matriks Risiko 5×5 (Live)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {matrixTab === 'S1' ? (
                  <>
                    {matrixData.totalPlotted} risiko Semester 1 terpetakan (penilaian awal Semester 1).
                    Klik sel untuk detail.
                  </>
                ) : matrixTab === 'S2' ? (
                  <>
                    {matrixData.totalPlotted} risiko terevaluasi Semester 2
                    {matrixData.unplottedCount > 0
                      ? ` · ${matrixData.unplottedCount} belum dievaluasi (tidak dihitung ke grading S2)`
                      : ''}
                    . Klik sel untuk detail.
                  </>
                ) : (
                  <>
                    {matrixData.totalPlotted} risiko terpetakan ({matrixData.residualCount} skor residual ·{' '}
                    {matrixData.inherentFallbackCount} skor inherent awal
                    {matrixData.unplottedCount > 0 ? ` · ${matrixData.unplottedCount} belum dinilai` : ''}).
                    Klik sel untuk detail.
                  </>
                )}
              </p>
            </div>
            {selectedCell && (
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="text-[11px] font-semibold text-[#00529B] hover:underline shrink-0"
              >
                Reset Pilihan
              </button>
            )}
          </div>

          {/* 3-Tab Matrix Switcher */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: 'S1', label: 'Matriks Risiko Semester 1' },
                { id: 'S2', label: 'Matriks Risiko Semester 2' },
                { id: 'ALL', label: 'Matriks Risiko Keseluruhan (S1 & S2)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSemesterChange(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-all whitespace-nowrap ${
                  matrixTab === tab.id
                    ? 'bg-mayapada-gradient text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-4">
            <div className="w-full min-w-0 overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-xs min-w-[420px]">
                <thead>
                  <tr>
                    <th className="text-left text-[10px] font-bold text-slate-500 pb-1 pr-2">
                      Severity \ Likelihood
                    </th>
                    {MATRIX_LIKELIHOOD_COLS.map((col) => (
                      <th
                        key={col.val}
                        className="text-center text-[10px] font-bold text-slate-700 pb-1 px-1"
                      >
                        <div className="font-mono text-[11px] text-slate-900">{col.val}</div>
                        <div className="font-medium text-slate-500">{col.label}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MATRIX_SEVERITY_ROWS.map((row) => (
                    <tr key={row.val}>
                      <td className="text-[11px] font-semibold text-slate-700 pr-2 whitespace-nowrap">
                        <span className="inline-flex items-center justify-between gap-2 w-full">
                          <span>{row.label}</span>
                          <span className="font-mono text-slate-500">{row.short}</span>
                        </span>
                      </td>
                      {MATRIX_LIKELIHOOD_COLS.map((col) => {
                        const score = row.val * col.val;
                        const legendLevel = getMatrixCellLegendLevel(row.val, col.val);
                        const style = MATRIX_LEVEL_STYLE[legendLevel];
                        const cellItems = matrixData.map.get(`${row.val}_${col.val}`) ?? [];
                        const count = cellItems.length;
                        const isSelected =
                          selectedCell?.s === row.val && selectedCell?.l === col.val;

                        return (
                          <td key={col.val} className="p-0">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCell(
                                  isSelected ? null : { s: row.val, l: col.val }
                                )
                              }
                              title={`Severity ${row.val} × Likelihood ${col.val} = ${score} (${legendLevel} — ${style.action}) · ${count} risiko`}
                              className={`w-full h-12 rounded-lg flex flex-col items-center justify-center transition-all tabular-nums ${
                                isSelected ? style.bgActive : style.bg
                              } ${style.text} ${
                                isSelected ? 'ring-2 ring-offset-1 ring-[#00529B] scale-[1.03]' : ''
                              }`}
                            >
                              <span className="text-[9px] font-mono opacity-80 leading-none">
                                {score}
                              </span>
                              <span className="text-sm font-extrabold leading-none mt-0.5">
                                {count}
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Excel Legend Panel */}
            <div className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 pb-1.5 border-b border-slate-200">
                Keterangan Level
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                {MATRIX_LEGEND_ITEMS.map((item) => (
                  <div key={item.level} className="flex items-center justify-between gap-3 text-[11px] min-w-0">
                    <span className="font-semibold text-slate-800 whitespace-nowrap">{item.level}</span>
                    <span className="inline-flex items-center gap-1.5 text-slate-600 whitespace-nowrap shrink-0">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-xs ${item.swatch}`} />
                      <span>{item.action}</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-200 text-[10px] text-slate-500 leading-relaxed">
                Angka kecil = skor S×L · Angka besar = jumlah risiko
              </div>
            </div>
          </div>

          {selectedCell && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-slate-800">
                  Skor {selectedCell.s * selectedCell.l} (Severity: {selectedCell.s} × Likelihood: {selectedCell.l}) —{' '}
                  {selectedCellRisks.length} risiko
                </span>
                <GradingBadge grading={getRiskGrading(selectedCell.s * selectedCell.l)} />
              </div>
              {selectedCellRisks.length === 0 ? (
                <div className="text-xs text-slate-500">
                  Tidak ada risiko pada koordinat ini untuk tab{' '}
                  {matrixTab === 'S1' ? 'Semester 1' : matrixTab === 'S2' ? 'Semester 2' : 'Keseluruhan'}.
                </div>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {selectedCellRisks.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onViewDetail(r)}
                      className="w-full text-left rounded-lg bg-white border border-slate-200/80 px-2.5 py-1.5 hover:border-[#00529B] transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-semibold text-[#00529B] mr-1.5">
                          {selectedUnit === 'ALL' ? r.riskCodeMhg : r.riskCodeUnit}
                        </span>
                        <span className="text-xs text-slate-700 truncate">
                          {stripFormattingForSearch(r.description)}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                        {r.ownerPrimary}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Semester 1 vs Semester 2 Residual Donuts + Active Grading Summary */}
        <div className="xl:col-span-5 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Residual Semester 1 vs Semester 2
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan profil level dan rata-rata skor residual setelah mitigasi
              </p>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-[#00529B] tabular-nums">
              {activePeriodShort}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { id: 'S1' as const, title: 'Semester 1', profile: semesterDonuts.sem1 },
              { id: 'S2' as const, title: 'Semester 2', profile: semesterDonuts.sem2 },
            ].map(({ id, title, profile }) => {
              const isHighlighted = semesterFilter === id;
              return (
                <div key={title} className="flex flex-col items-center">
                  <div
                    className={`text-xs font-semibold mb-1 ${
                      isHighlighted ? 'text-[#009E60]' : 'text-[#00529B]'
                    }`}
                  >
                    {title}
                  </div>
                  <div className="h-[168px] w-full relative">
                    {profile.count > 0 ? (
                      <>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                          <PieChart>
                            <Pie
                              data={profile.data}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              innerRadius={48}
                              outerRadius={70}
                              paddingAngle={2}
                            >
                              {profile.data.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip
                              formatter={(val) => [`${val ?? 0} risiko`, 'Jumlah']}
                              contentStyle={{
                                borderRadius: '10px',
                                border: '1px solid #E2E8F0',
                                fontSize: '12px',
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-lg font-bold text-slate-900 tabular-nums leading-tight">
                            {profile.avg}
                          </span>
                          <span className="text-[10px] text-slate-500">Rata-rata</span>
                          <span className="text-[10px] font-medium text-slate-400 tabular-nums mt-0.5">
                            {profile.count} risiko
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center">
                        <div className="h-[118px] w-[118px] rounded-full border-[14px] border-slate-100 flex flex-col items-center justify-center text-center px-2">
                          <span className="text-[11px] font-medium text-slate-400">
                            Belum dievaluasi
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-center gap-2.5 text-[11px] text-slate-600 tabular-nums">
                    <span>
                      L: <strong className="text-green-600">{profile.data[2].value}</strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      M: <strong className="text-yellow-600">{profile.data[1].value}</strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      H: <strong className="text-red-600">{profile.data[0].value}</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Filter Grading Summary — eliminates empty whitespace & tracks active filters */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">
                  Ringkasan Distribusi Grading
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {activeGradingSummary.periodLabel} · {activeGradingSummary.unitLabel}
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <span className="text-base font-extrabold text-slate-900">
                  {activeGradingSummary.scoredTotal}
                </span>
                <span className="text-[11px] font-medium text-slate-500 ml-1">
                  risiko
                  {activeGradingSummary.unscoredCount > 0
                    ? ` / ${kpi.total} total`
                    : ''}
                </span>
              </div>
            </div>

            {/* Proportional stacked horizontal bar */}
            <div
              className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex"
              role="img"
              aria-label={`Distribusi grading: Low ${kpi.lowCount}, Moderate ${kpi.modCount}, High ${kpi.highCount}`}
            >
              {activeGradingSummary.rows.map((row) =>
                row.widthPct > 0 ? (
                  <div
                    key={row.key}
                    style={{ width: `${row.widthPct}%`, backgroundColor: row.barColor }}
                    className="h-full transition-all duration-300"
                    title={`${row.label} (${row.range}): ${row.count} risiko (${row.pctLabel})`}
                  />
                ) : null
              )}
            </div>

            {/* Structured LOW / MODERATE / HIGH counts & percentages (serves as clean inline legend) */}
            <div className="divide-y divide-slate-100">
              {activeGradingSummary.rows.map((row) => (
                <div
                  key={row.key}
                  className="py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: row.barColor }}
                    />
                    <span className="font-semibold text-slate-800">{row.label}</span>
                    <span className="text-[11px] text-slate-400">({row.range})</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span className={`font-bold ${row.textColor}`}>
                      {row.count} <span className="font-normal text-slate-500">risiko</span>
                    </span>
                    <span className="w-12 text-right font-semibold text-slate-700">
                      {row.pctLabel}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
              <span>
                Terevaluasi ({activePeriodShort}):{' '}
                <strong className="text-slate-700">
                  {kpi.evaluatedCount}/{kpi.eligibleEvalCount}
                </strong>{' '}
                ({kpi.evalPct}%)
              </span>
              <span>
                S1: <strong className="text-slate-700">{semesterDonuts.sem1.count}</strong> · S2:{' '}
                <strong className="text-slate-700">{semesterDonuts.sem2.count}</strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Chart Row 2: Distribution by Status, Grading & Due Date Month (12 full Indonesian months) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-3 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">
              Distribusi Grading ({activePeriodShort})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Jumlah risiko per level aktif</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={gradingChartData} margin={{ top: 6, right: 8, left: -18, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val) => [`${val ?? 0} risiko`, 'Jumlah']}
                  contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={38}>
                  {gradingChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">Distribusi Status ({activePeriodShort})</h2>
            <p className="text-xs text-slate-500 mt-0.5">Status tindak lanjut evaluasi</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={statusChartData} margin={{ top: 6, right: 8, left: -18, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val) => [`${val ?? 0} risiko`, 'Jumlah']}
                  contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={36}>
                  {statusChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">Distribusi Due Date Month</h2>
            <p className="text-xs text-slate-500 mt-0.5">Sebaran target penyelesaian Januari–Desember</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={monthChartData} margin={{ top: 6, right: 8, left: -18, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 9, fill: '#334155' }}
                  angle={-30}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val) => [`${val ?? 0} risiko`, 'Jumlah']}
                  contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Bar dataKey="count" name="Risiko" fill="#00529B" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Chart Row 3: 8 Categories Stacked Bar + Year-over-Year Trend */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">
              Distribusi 8 Risk Category ({activePeriodShort})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Jumlah risiko Low, Moderate, dan High di tiap kategori pada periode aktif
            </p>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart
                data={categoryStackedData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={105}
                  tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Low" stackId="a" fill={LEVEL_COLORS.LOW} />
                <Bar dataKey="Moderate" stackId="a" fill={LEVEL_COLORS.MODERATE} />
                <Bar dataKey="High" stackId="a" fill={LEVEL_COLORS.HIGH} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col justify-between">
          <div>
            <div className="mb-4">
              <h2 className="text-sm font-bold text-slate-900">
                Tren Tingkat Risiko ({yearTrend.baseYear} vs {yearTrend.compareYear})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan skor aktif ({activePeriodShort}) antar periode{' '}
                {selectedUnit === 'ALL' ? 'seluruh unit' : `Unit ${selectedUnit}`}
              </p>
            </div>

            <div className="h-[175px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart
                  data={yearTrend.chartData}
                  margin={{ top: 4, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="level" tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey={yearTrend.baseKey}
                    name={yearTrend.baseKey}
                    fill="#00529B"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey={yearTrend.compareKey}
                    name={yearTrend.compareKey}
                    fill="#009E3D"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-[11px] text-slate-500">
                High ({yearTrend.baseYear}→{yearTrend.compareYear})
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  {yearTrend.yBase.high} → {yearTrend.yCompare.high}
                </span>
                {renderTrendDelta(yearTrend.diffHigh, true)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-[11px] text-slate-500">Rata-rata Skor</div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-[#00529B] tabular-nums">
                  {yearTrend.yBase.avg} → {yearTrend.yCompare.avg}
                </span>
                {renderTrendDelta(yearTrend.diffAvg, true)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Section: Radar 8 Kategori + Top 5 Risks + Unit Distribution */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-4 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">
              Radar 8 Kategori: Total vs Priority
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sebaran total risiko dan risiko prioritas per kategori
            </p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <RadarChart cx="50%" cy="50%" outerRadius="68%" data={categoryStackedData}>
                <PolarGrid stroke="#CBD5E1" />
                <PolarAngleAxis dataKey="category" tick={{ fontSize: 10, fill: '#334155' }} />
                <PolarRadiusAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <Radar
                  name="Total Risiko"
                  dataKey="Total"
                  stroke="#00529B"
                  fill="#00529B"
                  fillOpacity={0.22}
                />
                <Radar
                  name="Risk Priority"
                  dataKey="Priority"
                  stroke="#009E3D"
                  fill="#009E3D"
                  fillOpacity={0.26}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">
              Risiko Skor Tertinggi (Top 5)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Risiko dengan skor tertinggi pada periode aktif ({activePeriodShort})
            </p>
          </div>

          {topRisks.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada risiko tercatat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topRisks.map((risk) => {
                const eff = resolveEffectiveRiskGrading(risk, semesterFilter);
                const evalView = resolveActiveEvaluation(risk, semesterFilter);
                const relation = getSemesterRelation(risk);
                const sourceTag =
                  eff.source === 'residual_s2'
                    ? 'Residual S2'
                    : eff.source === 'residual_s1'
                    ? 'Residual S1'
                    : 'Inherent';

                return (
                  <div
                    key={risk.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
                        {risk.isPriority && (
                          <Star className="h-3 w-3 text-yellow-500 shrink-0" fill="currentColor" />
                        )}
                        <span className="font-mono font-semibold text-[#00529B]">
                          {selectedUnit === 'ALL' ? risk.riskCodeMhg : risk.riskCodeUnit}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-700">{risk.ownerPrimary}</span>
                        {relation === 'new_s2' && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 border border-emerald-200">
                            New Risk (S2)
                          </span>
                        )}
                        {relation === 'continuing' && semesterFilter === 'S2' && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold text-blue-700 border border-blue-200">
                            Carry Forward
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-slate-900 leading-snug line-clamp-2 overflow-hidden">
                        <RichListRenderer value={risk.description} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                        <span>
                          {eff.isNa ? (
                            <span className="text-slate-400">Belum dinilai pada {activePeriodShort}</span>
                          ) : (
                            <>
                              Skor ({sourceTag}): <strong className="text-slate-800">{eff.score}</strong>
                            </>
                          )}
                        </span>
                        {evalView.rpn !== null && (
                          <>
                            <span>·</span>
                            <span className="text-green-700 font-medium">
                              RPN: {evalView.rpn}%
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {eff.isNa ? (
                        <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                          N/A
                        </span>
                      ) : (
                        <GradingBadge grading={eff.grading} />
                      )}
                      <button
                        type="button"
                        onClick={() => onViewDetail(risk)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Detail</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-4 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">
              {isAdmin ? `Distribusi Unit & Evaluasi (${units.length} Unit)` : 'Ringkasan Unit Anda'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {canSwitchUnit
                ? 'Klik unit untuk memfokuskan dashboard'
                : 'Status evaluasi risiko pada unit Anda'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-xl bg-green-50/70 border border-green-200/70 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-green-800">Sudah Dievaluasi</div>
              <div className="mt-0.5 text-lg font-bold text-green-700 tabular-nums">
                {unitDistribution.totalEval}{' '}
                <span className="text-xs font-normal text-green-700/80">
                  / {unitDistribution.totalAll}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-yellow-50/90 border border-yellow-200 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-yellow-900">Belum Dievaluasi</div>
              <div className="mt-0.5 text-lg font-bold text-yellow-800 tabular-nums">
                {unitDistribution.totalUneval}{' '}
                <span className="text-xs font-normal text-yellow-800/80">risiko</span>
              </div>
            </div>
          </div>

          <div className="flex-1 max-h-[260px] overflow-y-auto pr-1 space-y-2">
            {unitDistribution.rows.map((u) => {
              const isSelected = isSameUnitName(selectedUnit, u.name);
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={!canSwitchUnit}
                  onClick={() => canSwitchUnit && onSelectUnit(isSelected ? 'ALL' : u.name)}
                  className={`w-full text-left rounded-xl px-3 py-2 transition-colors border ${
                    isSelected
                      ? 'bg-[#00529B]/8 border-[#00529B]/40'
                      : 'bg-slate-50/60 border-transparent hover:bg-slate-100/80'
                  } disabled:cursor-default`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="font-semibold text-slate-800 truncate">
                      {u.name}{' '}
                      <span className="font-mono font-normal text-slate-400">({u.code})</span>
                    </span>
                    <span className="font-mono text-xs text-slate-700 tabular-nums shrink-0">
                      <strong>{u.total}</strong> risiko
                      {u.total > 0 && (
                        <span className="text-slate-400"> · {u.evaluatedCount} dievaluasi</span>
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-mayapada-gradient transition-all"
                      style={{ width: `${u.total > 0 ? Math.max(u.widthPct, 8) : 0}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
