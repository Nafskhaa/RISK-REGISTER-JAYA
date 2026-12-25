import React from 'react';
import { RiskGrading, EvaluationStatus } from '../../types/risk';

/**
 * Risk Level Indicator Badges:
 * - LOW (1–4): Hijau
 * - MODERATE (5–11): Kuning
 * - HIGH (12–25): Merah
 */
export const GradingBadge: React.FC<{
  grading: RiskGrading;
  size?: 'sm' | 'md';
}> = ({ grading, size = 'sm' }) => {
  const styles: Record<RiskGrading, string> = {
    HIGH: 'bg-red-50 text-red-700 border border-red-200',
    MODERATE: 'bg-yellow-100 text-yellow-900 border border-yellow-300',
    LOW: 'bg-green-50 text-green-700 border border-green-200',
  };

  const sizeClass =
    size === 'md'
      ? 'px-2.5 py-1 text-xs font-semibold'
      : 'px-2 py-0.5 text-[11px] font-semibold';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-md tracking-wide whitespace-nowrap ${sizeClass} ${styles[grading]}`}
    >
      {grading}
    </span>
  );
};

export const StatusLabel: React.FC<{ status: EvaluationStatus }> = ({ status }) => {
  if (status === 'Closed') {
    return (
      <span className="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-[#00529B] border border-sky-200 whitespace-nowrap">
        Closed
      </span>
    );
  }
  if (status === 'Done') {
    return (
      <span className="inline-flex items-center rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 border border-green-200 whitespace-nowrap">
        Done
      </span>
    );
  }
  if (status === 'On Progress') {
    return (
      <span className="inline-flex items-center rounded-md bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-900 border border-yellow-300 whitespace-nowrap">
        On Progress
      </span>
    );
  }
  if (status === 'Not Yet') {
    return (
      <span className="inline-flex items-center rounded-md bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 border border-rose-300 whitespace-nowrap">
        Not Yet
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 border border-slate-200 whitespace-nowrap">
      Belum Dievaluasi
    </span>
  );
};

export const ScorePill: React.FC<{ score: number | null }> = ({ score }) => {
  if (score === null) {
    return <span className="font-mono text-xs text-slate-400 tabular-nums">—</span>;
  }
  const color =
    score >= 12
      ? 'text-red-700 font-semibold'
      : score >= 5
      ? 'text-yellow-800 font-semibold'
      : 'text-green-700 font-semibold';

  return <span className={`font-mono text-sm tabular-nums ${color}`}>{score}</span>;
};
