import React from 'react';
import { X, Pencil, Star } from 'lucide-react';
import {
  RiskItem,
  calculateRpnPercentage,
  formatOwnerAdditionalUnitsOnly,
  getInherentScore,
  getResidualScore,
  getRiskGrading,
  getSemesterRelation,
  isEvaluated,
  isNewSemester2Risk,
  normalizeDueMonthName,
} from '../../types/risk';
import { GradingBadge, StatusLabel } from '../ui/RiskBadges';
import { RichListRenderer } from '../ui/RichListRenderer';

interface RiskDetailModalProps {
  risk: RiskItem | null;
  onClose: () => void;
  onEdit: (risk: RiskItem) => void;
  onTogglePriority: (riskId: string) => void;
  isReadOnly?: boolean;
}

export const RiskDetailModal: React.FC<RiskDetailModalProps> = ({
  risk,
  onClose,
  onEdit,
  onTogglePriority,
  isReadOnly = false,
}) => {
  if (!risk) return null;

  const isNewS2 = isNewSemester2Risk(risk);
  const relation = getSemesterRelation(risk);

  const inherent = getInherentScore(risk);
  const inherentGrading = inherent !== null ? getRiskGrading(inherent) : null;

  const res1 = isNewS2 ? null : getResidualScore(risk.semester1);
  const grad1 = res1 !== null ? getRiskGrading(res1) : null;
  const rpn1 = !isNewS2 && isEvaluated(risk.semester1)
    ? calculateRpnPercentage(inherent, res1)
    : null;

  const res2 = getResidualScore(risk.semester2);
  const grad2 = res2 !== null ? getRiskGrading(res2) : null;
  const rpn2 = isEvaluated(risk.semester2)
    ? calculateRpnPercentage(inherent, res2)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-detail-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-slate-200 flex flex-col">
        {/* Header */}
        <div className="bg-mayapada-gradient px-6 py-4 text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/85 font-mono">
              <span className="font-bold text-white">{risk.riskCodeMhg}</span>
              <span>·</span>
              <span>{risk.riskCodeUnit}</span>
              <span>·</span>
              <span>{risk.year}</span>
              {relation === 'new_s2' && (
                <span className="font-sans rounded-md bg-emerald-500/90 border border-white/30 px-2 py-0.5 text-[10px] font-bold text-white">
                  New Risk - Semester 2
                </span>
              )}
              {relation === 's1_only' && (
                <span className="font-sans rounded-md bg-amber-500/90 border border-white/30 px-2 py-0.5 text-[10px] font-bold text-white">
                  Hanya Semester 1
                </span>
              )}
              {relation === 'continuing' && (
                <span className="font-sans rounded-md bg-white/15 border border-white/25 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Berlanjut S1 → S2
                </span>
              )}
            </div>
            <h2 id="risk-detail-title" className="mt-1 text-base font-bold text-white leading-snug">
              Detail Risiko
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 shrink-0"
            aria-label="Tutup detail"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="space-y-1">
              <div className="text-slate-500">
                Kategori: <strong className="text-slate-900">{risk.category}</strong> · Unit:{' '}
                <strong className="text-[#00529B]">{risk.ownerPrimary}</strong>
                {formatOwnerAdditionalUnitsOnly(risk.ownerAdditional)
                  ? ` (+ ${formatOwnerAdditionalUnitsOnly(risk.ownerAdditional)})`
                  : ''}
              </div>
              <div className="text-slate-500">
                Pelapor: <strong className="text-slate-800">{risk.reporter}</strong> · Target:{' '}
                <strong className="text-slate-800">
                  {risk.dueDate
                    ? `${risk.dueDate} (${normalizeDueMonthName(risk.dueDateMonth)})`
                    : `${normalizeDueMonthName(risk.dueDateMonth)} ${risk.year}`}
                </strong>
                {risk.isPriority ? ' · Priority Risk' : ''}
              </div>
            </div>
            {inherentGrading ? (
              <GradingBadge grading={inherentGrading} size="md" />
            ) : grad2 ? (
              <GradingBadge grading={grad2} size="md" />
            ) : null}
          </div>

          <div>
            <h3 className="font-bold text-slate-800 mb-1.5">Risk Description</h3>
            <div className="text-sm font-medium text-slate-900 leading-relaxed">
              <RichListRenderer value={risk.description} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Inherent Awal</div>
              {inherent !== null && inherentGrading ? (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {inherent}
                    </span>
                    <GradingBadge grading={inherentGrading} />
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 font-mono">
                    S:{risk.severity} × L:{risk.likelihood}
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-400">N/A</span>
                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-[#00864C]">
                      Baru Sem 2
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    Dinilai langsung di Semester 2
                  </div>
                </>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Residual Sem 1</div>
              {isNewS2 ? (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-400">N/A</span>
                    <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      Baru Sem 2
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    Tidak berlaku di Semester 1
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {res1 ?? '—'}
                    </span>
                    {grad1 ? <GradingBadge grading={grad1} /> : <span className="text-slate-400">—</span>}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <StatusLabel status={risk.semester1.status} />
                    {rpn1 !== null && (
                      <span className="font-mono font-bold text-green-700">RPN {rpn1}%</span>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Residual Sem 2</div>
              {relation === 's1_only' ? (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-400">—</span>
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Hanya S1
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    Tidak berlanjut ke Semester 2
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {res2 ?? '—'}
                    </span>
                    {grad2 ? <GradingBadge grading={grad2} /> : <span className="text-slate-400">—</span>}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <StatusLabel status={risk.semester2.status} />
                    {rpn2 !== null && (
                      <span className="font-mono font-bold text-green-700">RPN {rpn2}%</span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {risk.semester2.notes && (
            <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-3.5 py-2.5 text-xs text-slate-700">
              <span className="font-bold text-[#00864C]">Catatan Semester 2: </span>
              <span>{risk.semester2.notes}</span>
            </div>
          )}

          <div>
            <h3 className="font-bold text-slate-800 mb-1.5">Impact Description</h3>
            <RichListRenderer
              value={risk.impactDescription}
              defaultNumberedArray
              className="text-slate-700 leading-relaxed"
            />
          </div>

          <div>
            <h3 className="font-bold text-slate-800 mb-1.5">Mitigation Plan or Measurement</h3>
            <RichListRenderer
              value={risk.mitigationPlan}
              defaultNumberedArray
              className="text-slate-700 leading-relaxed"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          {!isReadOnly ? (
            <button
              type="button"
              onClick={() => onTogglePriority(risk.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                risk.isPriority
                  ? 'border-yellow-300 bg-yellow-100 text-yellow-900 hover:bg-yellow-200/80'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${risk.isPriority ? 'text-yellow-500' : 'text-slate-400'}`}
                fill={risk.isPriority ? 'currentColor' : 'none'}
              />
              <span>{risk.isPriority ? 'Priority Risk Aktif' : 'Tandai Priority Risk'}</span>
            </button>
          ) : (
            <span className="text-[11px] font-medium text-slate-500">
              Mode Hanya Baca — Perubahan dinonaktifkan
            </span>
          )}

          <div className="flex items-center gap-2">
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(risk);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-semibold text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

