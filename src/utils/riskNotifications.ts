import {
  RiskGrading,
  RiskItem,
  addDaysToIsoDate,
  getInherentScore,
  getResidualScore,
  getRiskGrading,
  getTodayWibIsoDate,
  hasEvalScores,
  isEvaluated,
  isNewSemester2Risk,
  isVisibleInSemester,
  resolveActiveEvaluation,
  resolveEffectiveRiskGrading,
} from '../types/risk';

export type NotificationCategoryKey =
  | 'high'
  | 'unevaluated'
  | 'priority'
  | 'overdue'
  | 'dueSoon'
  | 'escalated';

export interface NotificationDueEntry {
  risk: RiskItem;
  dueDate: string;
  daysDiff: number; // negative for overdue, 0..7 for dueSoon
  statusLabel: string;
}

export interface NotificationEscalationEntry {
  risk: RiskItem;
  fromGrading: RiskGrading;
  toGrading: RiskGrading;
  fromScore: number;
  toScore: number;
  sourceLabel: string;
}

export interface RiskNotificationsSummary {
  period: 'ALL' | 'S1' | 'S2';
  periodLabel: string;
  todayWib: string;
  dueSoonLimitWib: string;
  high: RiskItem[];
  unevaluated: RiskItem[];
  priority: RiskItem[];
  overdue: NotificationDueEntry[];
  dueSoon: NotificationDueEntry[];
  escalated: NotificationEscalationEntry[];
  uniqueAlertCount: number;
  attentionCount: number; // unique risks needing action (excludes informational priority if needed, or all)
  hasAnyNotification: boolean;
}

const GRADING_RANK: Record<RiskGrading, number> = {
  LOW: 1,
  MODERATE: 2,
  HIGH: 3,
};

function isValidIsoDate(val?: string | null): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function diffIsoDays(targetIso: string, baseIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map((n) => Number.parseInt(n, 10));
  const [by, bm, bd] = baseIso.split('-').map((n) => Number.parseInt(n, 10));
  const targetMs = Date.UTC(ty, tm - 1, td);
  const baseMs = Date.UTC(by, bm - 1, bd);
  return Math.round((targetMs - baseMs) / 86_400_000);
}

function detectEscalation(
  risk: RiskItem,
  period: 'ALL' | 'S1' | 'S2'
): NotificationEscalationEntry | null {
  const inherentScore = getInherentScore(risk);
  const inherentGrading = inherentScore !== null ? getRiskGrading(inherentScore) : null;
  const s1Visible = isVisibleInSemester(risk, 'S1');
  const s2Visible = isVisibleInSemester(risk, 'S2');
  const s1Scored = s1Visible && hasEvalScores(risk.semester1);
  const s2Scored = s2Visible && hasEvalScores(risk.semester2);
  const s1Score = s1Scored ? getResidualScore(risk.semester1) : null;
  const s2Score = s2Scored ? getResidualScore(risk.semester2) : null;

  const checkPair = (
    fromScore: number | null,
    toScore: number | null,
    sourceLabel: string
  ): NotificationEscalationEntry | null => {
    if (fromScore === null || toScore === null) return null;
    const fromGrading = getRiskGrading(fromScore);
    const toGrading = getRiskGrading(toScore);
    if (GRADING_RANK[toGrading] > GRADING_RANK[fromGrading]) {
      return {
        risk,
        fromGrading,
        toGrading,
        fromScore,
        toScore,
        sourceLabel,
      };
    }
    return null;
  };

  if (period === 'S1') {
    if (!s1Scored) return null;
    return checkPair(inherentScore, s1Score, 'Inherent → Residual S1');
  }

  if (period === 'S2') {
    if (s2Scored) {
      if (s1Scored) {
        return checkPair(s1Score, s2Score, 'Residual S1 → Residual S2');
      }
      return checkPair(inherentScore, s2Score, 'Inherent → Residual S2');
    }
    if (!isNewSemester2Risk(risk) && s1Scored) {
      return checkPair(inherentScore, s1Score, 'Inherent → Evaluasi');
    }
    return null;
  }

  // ALL: prefer S1->S2 if both scored, else Inherent->S2, else Inherent->S1
  if (s2Scored && s1Scored) {
    const s1ToS2 = checkPair(s1Score, s2Score, 'Residual S1 → Residual S2');
    if (s1ToS2) return s1ToS2;
  }
  if (s2Scored && !s1Scored && inherentGrading !== null) {
    const inhToS2 = checkPair(inherentScore, s2Score, 'Inherent → Residual S2');
    if (inhToS2) return inhToS2;
  }
  if (s1Scored) {
    return checkPair(inherentScore, s1Score, 'Inherent → Residual S1');
  }
  return null;
}

/**
 * Pure, live computation of all 6 Risk Register MHKN notification categories.
 * Strictly follows active period ('ALL' | 'S1' | 'S2'), WIB calendar dates,
 * and deduplicates Carry Forward risks so no risk is double-counted.
 */
export function computeRiskNotifications(
  risks: RiskItem[],
  period: 'ALL' | 'S1' | 'S2',
  now: Date = new Date()
): RiskNotificationsSummary {
  const todayWib = getTodayWibIsoDate(now);
  const dueSoonLimitWib = addDaysToIsoDate(todayWib, 7);
  const periodLabel =
    period === 'S1' ? 'Semester 1' : period === 'S2' ? 'Semester 2' : 'Semester 1 & 2';

  const high: RiskItem[] = [];
  const unevaluated: RiskItem[] = [];
  const priority: RiskItem[] = [];
  const overdue: NotificationDueEntry[] = [];
  const dueSoon: NotificationDueEntry[] = [];
  const escalated: NotificationEscalationEntry[] = [];

  const seenIds = new Set<string>();
  const uniqueAlertIds = new Set<string>();
  const attentionIds = new Set<string>();

  for (const risk of risks) {
    if (seenIds.has(risk.id)) continue;
    seenIds.add(risk.id);

    // Semester scope check (S1 excludes New Risk S2; S2 excludes S1 Only)
    if (period !== 'ALL' && !isVisibleInSemester(risk, period)) {
      continue;
    }

    // A. HIGH grading (effective grading for active semester)
    const eff = resolveEffectiveRiskGrading(risk, period);
    if (!eff.isNa && eff.grading === 'HIGH') {
      high.push(risk);
      uniqueAlertIds.add(risk.id);
      attentionIds.add(risk.id);
    }

    // B. Belum Dievaluasi (for active semester; in ALL deduplicated if any active sem is unevaluated)
    let isUneval = false;
    if (period === 'S1') {
      isUneval = !isEvaluated(risk.semester1);
    } else if (period === 'S2') {
      isUneval = !resolveActiveEvaluation(risk, 'S2').evaluated;
    } else {
      const needS1 = isVisibleInSemester(risk, 'S1') && !isEvaluated(risk.semester1);
      const needS2 = isVisibleInSemester(risk, 'S2') && !isEvaluated(risk.semester2);
      isUneval = needS1 || needS2;
    }
    if (isUneval) {
      unevaluated.push(risk);
      uniqueAlertIds.add(risk.id);
      attentionIds.add(risk.id);
    }

    // C. Priority Aktif
    if (risk.isPriority) {
      priority.push(risk);
      uniqueAlertIds.add(risk.id);
    }

    // D & E. Mitigasi Due Date (exclude Done & Closed!)
    const evalView = resolveActiveEvaluation(risk, period);
    const isCompleted = evalView.status === 'Done' || evalView.status === 'Closed';
    if (!isCompleted && isValidIsoDate(risk.dueDate)) {
      const dueDate = risk.dueDate.trim();
      const daysDiff = diffIsoDays(dueDate, todayWib);
      if (daysDiff < 0) {
        overdue.push({
          risk,
          dueDate,
          daysDiff,
          statusLabel: evalView.status,
        });
        uniqueAlertIds.add(risk.id);
        attentionIds.add(risk.id);
      } else if (daysDiff >= 0 && daysDiff <= 7) {
        dueSoon.push({
          risk,
          dueDate,
          daysDiff,
          statusLabel: evalView.status,
        });
        uniqueAlertIds.add(risk.id);
        attentionIds.add(risk.id);
      }
    }

    // F. Perubahan Grading Risiko (naik level)
    const esc = detectEscalation(risk, period);
    if (esc) {
      escalated.push(esc);
      uniqueAlertIds.add(risk.id);
      attentionIds.add(risk.id);
    }
  }

  // Sort overdue oldest first, dueSoon soonest first, escalated highest severity first
  overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  dueSoon.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  escalated.sort(
    (a, b) =>
      GRADING_RANK[b.toGrading] - GRADING_RANK[a.toGrading] || b.toScore - a.toScore
  );

  const hasAnyNotification =
    high.length > 0 ||
    unevaluated.length > 0 ||
    priority.length > 0 ||
    overdue.length > 0 ||
    dueSoon.length > 0 ||
    escalated.length > 0;

  return {
    period,
    periodLabel,
    todayWib,
    dueSoonLimitWib,
    high,
    unevaluated,
    priority,
    overdue,
    dueSoon,
    escalated,
    uniqueAlertCount: uniqueAlertIds.size,
    attentionCount: attentionIds.size,
    hasAnyNotification,
  };
}
