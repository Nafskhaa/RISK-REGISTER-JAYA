import React from 'react';
import { Bell, ChevronRight, ShieldCheck } from 'lucide-react';
import {
  NotificationCategoryKey,
  RiskNotificationsSummary,
} from '../../utils/riskNotifications';
import { buildNotificationCards } from './LoginNotificationModal';

interface DashboardNotificationSummaryProps {
  summary: RiskNotificationsSummary;
  onOpenCategory: (category: NotificationCategoryKey) => void;
  onOpenModal: () => void;
}

export const DashboardNotificationSummary: React.FC<DashboardNotificationSummaryProps> = ({
  summary,
  onOpenCategory,
  onOpenModal,
}) => {
  const cards = buildNotificationCards(summary);

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#00529B] to-[#009E60] text-white shadow-xs">
            <Bell className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Ringkasan Notifikasi ({summary.periodLabel})
            </h2>
            <p className="text-xs text-slate-500">
              {summary.hasAnyNotification
                ? `${summary.uniqueAlertCount} risiko aktif teridentifikasi pada 6 kategori pemantauan otomatis.`
                : 'Kondisi risiko saat ini aman dan tidak ada notifikasi yang memerlukan tindak lanjut.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenModal}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-[#00529B] hover:border-[#00529B]/40 hover:bg-sky-50 transition-colors"
        >
          <span>Lihat Ringkasan</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {!summary.hasAnyNotification ? (
        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-800">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            Kondisi risiko saat ini aman dan tidak ada notifikasi baru pada {summary.periodLabel}.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => onOpenCategory(card.key)}
                className={`rounded-2xl border p-3.5 text-left transition-all flex items-start justify-between gap-3 ${card.containerClass}`}
              >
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
                    <div className="mt-0.5 text-[11px] text-slate-600 line-clamp-2">
                      {card.description}
                    </div>
                    <div className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-bold text-[#00529B]">
                      <span>{card.actionLabel}</span>
                      <ChevronRight className="h-3 w-3" />
                    </div>
                  </div>
                </div>
                <span
                  className={`font-mono text-2xl font-extrabold tabular-nums shrink-0 leading-none ${card.countClass}`}
                >
                  {card.count}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
