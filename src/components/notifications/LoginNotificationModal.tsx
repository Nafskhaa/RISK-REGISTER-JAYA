import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Star,
  CalendarClock,
  Clock,
  TrendingUp,
  X,
  ArrowLeft,
  ChevronRight,
  ShieldCheck,
  Eye,
  Bell,
} from 'lucide-react';
import { RiskItem } from '../../types/risk';
import {
  NotificationCategoryKey,
  RiskNotificationsSummary,
} from '../../utils/riskNotifications';
import { GradingBadge } from '../ui/RiskBadges';

interface NotificationActionCard {
  key: NotificationCategoryKey;
  title: string;
  count: number;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  containerClass: string;
  iconWrapClass: string;
  countClass: string;
  actionLabel: string;
}

export function buildNotificationCards(
  summary: RiskNotificationsSummary
): NotificationActionCard[] {
  return [
    {
      key: 'high',
      title: 'Risiko Kategori HIGH',
      count: summary.high.length,
      description: `Skor tinggi (12–25) pada ${summary.periodLabel} perlu pemantauan ketat.`,
      icon: AlertTriangle,
      containerClass:
        'border-red-200/80 bg-red-50/70 hover:bg-red-50 hover:border-red-300',
      iconWrapClass: 'bg-red-100 text-red-600',
      countClass: 'text-red-700',
      actionLabel: 'Lihat Detail',
    },
    {
      key: 'unevaluated',
      title: 'Risiko Belum Dievaluasi',
      count: summary.unevaluated.length,
      description: `Menunggu pengisian evaluasi pada ${summary.periodLabel}.`,
      icon: ClipboardCheck,
      containerClass:
        'border-amber-200/90 bg-amber-50/75 hover:bg-amber-50 hover:border-amber-300',
      iconWrapClass: 'bg-amber-100 text-amber-700',
      countClass: 'text-amber-800',
      actionLabel: 'Lihat Detail',
    },
    {
      key: 'priority',
      title: 'Priority Aktif',
      count: summary.priority.length,
      description: `Risiko prioritas aktif tahun berjalan (${summary.periodLabel}).`,
      icon: Star,
      containerClass:
        'border-yellow-200/90 bg-yellow-50/70 hover:bg-yellow-50 hover:border-yellow-300',
      iconWrapClass: 'bg-yellow-100 text-yellow-600',
      countClass: 'text-yellow-800',
      actionLabel: 'Lihat Detail',
    },
    {
      key: 'overdue',
      title: 'Mitigasi Melewati Due Date',
      count: summary.overdue.length,
      description: 'Target selesai terlewat & status mitigasi belum Done/Closed.',
      icon: CalendarClock,
      containerClass:
        'border-rose-200/90 bg-rose-50/70 hover:bg-rose-50 hover:border-rose-300',
      iconWrapClass: 'bg-rose-100 text-rose-600',
      countClass: 'text-rose-700',
      actionLabel: 'Lihat Detail',
    },
    {
      key: 'dueSoon',
      title: 'Mitigasi Mendekati Due Date',
      count: summary.dueSoon.length,
      description: 'Jatuh tempo dalam 0–7 hari ke depan (WIB) & belum selesai.',
      icon: Clock,
      containerClass:
        'border-orange-200/90 bg-orange-50/70 hover:bg-orange-50 hover:border-orange-300',
      iconWrapClass: 'bg-orange-100 text-orange-600',
      countClass: 'text-orange-700',
      actionLabel: 'Lihat Detail',
    },
    {
      key: 'escalated',
      title: 'Perubahan Grading Risiko',
      count: summary.escalated.length,
      description: 'Risiko mengalami kenaikan level grading setelah evaluasi.',
      icon: TrendingUp,
      containerClass:
        'border-purple-200/90 bg-purple-50/70 hover:bg-purple-50 hover:border-purple-300',
      iconWrapClass: 'bg-purple-100 text-purple-600',
      countClass: 'text-purple-700',
      actionLabel: 'Lihat Detail',
    },
  ];
}

interface LoginNotificationModalProps {
  open: boolean;
  summary: RiskNotificationsSummary;
  selectedYear: number;
  selectedUnitLabel: string;
  initialCategory?: NotificationCategoryKey | null;
  onClose: () => void;
  onNavigateCategory: (category: NotificationCategoryKey) => void;
  onViewRiskDetail: (risk: RiskItem) => void;
}

export const LoginNotificationModal: React.FC<LoginNotificationModalProps> = ({
  open,
  summary,
  selectedYear,
  selectedUnitLabel,
  initialCategory = null,
  onClose,
  onNavigateCategory,
  onViewRiskDetail,
}) => {
  const [detailCategory, setDetailCategory] = useState<'overdue' | 'dueSoon' | 'escalated' | null>(
    null
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (open) {
      if (
        initialCategory === 'overdue' ||
        initialCategory === 'dueSoon' ||
        initialCategory === 'escalated'
      ) {
        setDetailCategory(initialCategory);
      } else {
        setDetailCategory(null);
      }
      const raf = window.requestAnimationFrame(() => setMounted(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setMounted(false);
    setDetailCategory(null);
    return undefined;
  }, [open, initialCategory]);

  if (!open) return null;

  const cards = buildNotificationCards(summary);

  const handleCardClick = (key: NotificationCategoryKey) => {
    if (key === 'overdue' || key === 'dueSoon' || key === 'escalated') {
      setDetailCategory(key);
      return;
    }
    onClose();
    onNavigateCategory(key);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-opacity duration-200 ${
        mounted ? 'bg-slate-900/45 backdrop-blur-[2px] opacity-100' : 'bg-slate-900/0 opacity-0'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-notif-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full max-w-2xl max-h-[88vh] overflow-hidden rounded-3xl bg-white shadow-2xl border border-slate-200/80 flex flex-col transition-all duration-200 ${
          mounted ? 'scale-100 translate-y-0 opacity-100' : 'scale-95 translate-y-2 opacity-0'
        }`}
      >
        {/* Mayapada Blue-Green Gradient Header */}
        <div className="bg-gradient-to-r from-[#00529B] via-[#007791] to-[#009E60] px-5 sm:px-6 py-4 text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15 border border-white/25">
              <Bell className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 id="login-notif-title" className="text-base font-extrabold leading-snug">
                {detailCategory === 'overdue'
                  ? 'Detail Mitigasi Melewati Due Date'
                  : detailCategory === 'dueSoon'
                  ? 'Detail Mitigasi Mendekati Due Date'
                  : detailCategory === 'escalated'
                  ? 'Detail Perubahan Grading Risiko'
                  : 'Ringkasan Notifikasi Risiko'}
              </h2>
              <p className="mt-0.5 text-xs text-white/85 truncate">
                Tahun {selectedYear} · {summary.periodLabel} · {selectedUnitLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            className="rounded-xl p-1.5 text-white/90 hover:bg-white/15 transition-colors shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {detailCategory ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setDetailCategory(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00529B] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Ringkasan Notifikasi</span>
              </button>

              {detailCategory === 'overdue' &&
                (summary.overdue.length === 0 ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-6 text-center text-xs text-emerald-800">
                    Tidak ada mitigasi yang melewati Due Date.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {summary.overdue.map((entry) => (
                      <div
                        key={entry.risk.id}
                        className="rounded-2xl border border-rose-200/80 bg-rose-50/50 px-3.5 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold text-[#00529B]">
                              {entry.risk.riskCodeMhg}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {entry.risk.riskCodeUnit}
                            </span>
                            <span className="font-semibold text-slate-800">
                              {entry.risk.ownerPrimary}
                            </span>
                          </div>
                          <div className="text-[11px] text-rose-700 font-medium">
                            Due Date: <strong>{entry.dueDate}</strong> · Terlambat{' '}
                            <strong>{Math.abs(entry.daysDiff)} hari</strong> · Status:{' '}
                            {entry.statusLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onViewRiskDetail(entry.risk);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}

              {detailCategory === 'dueSoon' &&
                (summary.dueSoon.length === 0 ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-6 text-center text-xs text-emerald-800">
                    Tidak ada mitigasi yang mendekati Due Date (7 hari ke depan).
                  </div>
                ) : (
                  <div className="space-y-2">
                    {summary.dueSoon.map((entry) => (
                      <div
                        key={entry.risk.id}
                        className="rounded-2xl border border-orange-200/80 bg-orange-50/50 px-3.5 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold text-[#00529B]">
                              {entry.risk.riskCodeMhg}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {entry.risk.riskCodeUnit}
                            </span>
                            <span className="font-semibold text-slate-800">
                              {entry.risk.ownerPrimary}
                            </span>
                          </div>
                          <div className="text-[11px] text-orange-800 font-medium">
                            Due Date: <strong>{entry.dueDate}</strong> ·{' '}
                            {entry.daysDiff === 0
                              ? 'Jatuh tempo hari ini'
                              : `${entry.daysDiff} hari lagi`}{' '}
                            · Status: {entry.statusLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onViewRiskDetail(entry.risk);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-orange-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}

              {detailCategory === 'escalated' &&
                (summary.escalated.length === 0 ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-6 text-center text-xs text-emerald-800">
                    Tidak ada risiko yang mengalami kenaikan level grading.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {summary.escalated.map((entry) => (
                      <div
                        key={entry.risk.id}
                        className="rounded-2xl border border-purple-200/80 bg-purple-50/50 px-3.5 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold text-[#00529B]">
                              {entry.risk.riskCodeMhg}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {entry.risk.riskCodeUnit}
                            </span>
                            <span className="font-semibold text-slate-800">
                              {entry.risk.ownerPrimary}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <GradingBadge grading={entry.fromGrading} />
                            <span className="font-bold text-purple-700">→</span>
                            <GradingBadge grading={entry.toGrading} />
                            <span className="text-slate-500 font-mono">
                              ({entry.fromScore} → {entry.toScore}) · {entry.sourceLabel}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onViewRiskDetail(entry.risk);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-purple-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-purple-700 hover:bg-purple-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
            </div>
          ) : !summary.hasAnyNotification ? (
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 px-5 py-8 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div className="text-sm font-bold text-emerald-900">
                Kondisi Risiko Saat Ini Aman
              </div>
              <p className="text-xs text-emerald-800/85 max-w-md mx-auto leading-relaxed">
                Tidak ada notifikasi risiko baru yang memerlukan tindak lanjut untuk Tahun{' '}
                {selectedYear} ({summary.periodLabel}).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {cards.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => handleCardClick(card.key)}
                    className={`rounded-2xl border p-3.5 text-left transition-all flex flex-col justify-between gap-2.5 ${card.containerClass}`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.iconWrapClass}`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 leading-snug">
                            {card.title}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed">
                            {card.description}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-2xl font-extrabold tabular-nums shrink-0 leading-none ${card.countClass}`}
                      >
                        {card.count}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-1 text-[11px] font-bold text-[#00529B]">
                      <span>{card.actionLabel}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <p className="text-[11px] text-slate-400 text-center">
            Menutup jendela ini tidak menghapus notifikasi atau mengubah status risiko. Anda dapat
            membukanya kembali kapan saja melalui ikon lonceng di bagian atas.
          </p>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-slate-50/70 px-5 sm:px-6 py-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigateCategory('high');
            }}
            className="rounded-xl border border-[#00529B]/25 bg-white px-4 py-2 text-xs font-bold text-[#00529B] hover:bg-sky-50 transition-colors"
          >
            Lihat Detail
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-mayapada-btn px-5 py-2 text-xs font-bold text-white shadow-xs"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
