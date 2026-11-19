import { Activity, CalendarCheck, CheckCircle2, Clock } from 'lucide-react';
import { ReceptionSummary } from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';

interface MetricTilesProps {
  summary: ReceptionSummary;
}

export function MetricTiles({ summary }: MetricTilesProps) {
  const { tx } = useI18n();
  const occupiedRooms = [summary.room1Busy, summary.room2Busy].filter(Boolean).length;

  const tiles = [
    {
      id: 'appointments',
      label: tx("Today's Appointments", 'مواعيد اليوم'),
      value: String(summary.todaysTotal),
      icon: CalendarCheck,
      trend: tx(
        `${summary.availableTherapistsCount} therapists available`,
        `متاح ${summary.availableTherapistsCount} أخصائيين`
      ),
      trendTone: 'positive',
    },
    {
      id: 'waiting',
      label: tx('Waiting Queue', 'قائمة الانتظار'),
      value: String(summary.waitingCount),
      icon: Clock,
      trend:
        summary.waitingCount > 3
          ? tx('High reception wait', 'انتظار مرتفع بالاستقبال')
          : tx('Prompt intake flow', 'تدفق استقبال سريع'),
      trendTone: summary.waitingCount > 3 ? 'alert' : 'positive',
    },
    {
      id: 'active',
      label: tx('Active Sessions', 'الجلسات النشطة'),
      value: String(summary.inSessionCount),
      icon: Activity,
      trend: tx(
        `${occupiedRooms}/2 rooms occupied`,
        `${occupiedRooms}/2 غرف مشغولة`
      ),
      trendTone: 'positive',
    },
    {
      id: 'completed',
      label: tx('Completed Sessions', 'الجلسات المكتملة'),
      value: String(summary.completedCount),
      icon: CheckCircle2,
      trend: tx('Sessions documented', 'جلسات موثقة'),
      trendTone: 'positive',
    },
  ] as const;

  return (
    <section
      aria-label={tx('Reception summary metrics', 'مؤشرات ملخص الاستقبال')}
      className="grid grid-cols-2 gap-3 lg:gap-4 xl:grid-cols-4"
    >
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.id}
            className="flex min-h-[148px] flex-col rounded-lg border border-[#E4EAE6] bg-white p-3.5 shadow-[0_1px_2px_rgba(24,59,58,0.04)] sm:p-4 dark:border-[#36504A] dark:bg-[#213633]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="typo-label min-w-0 text-start leading-tight font-medium text-[#64748B] dark:text-[#B3C3BD]">
                {tile.label}
              </span>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>

            <div className="mt-2 typo-kpi text-[#202B2A] dark:text-[#F2F7F4]">
              {tile.value}
            </div>

            <div className="mt-auto flex min-h-6 items-end pt-2">
              <span
                className={`inline-flex items-center gap-1.5 typo-helper font-medium ${
                  tile.trendTone === 'positive'
                    ? 'text-[#176B67] dark:text-[#75C5B4]'
                    : 'text-[#92400E] dark:text-[#FCD34D]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    tile.trendTone === 'positive'
                      ? 'bg-[#168C83]'
                      : 'bg-[#D97706]'
                  }`}
                />
                {tile.trend}
              </span>
            </div>
          </div>
        );
      })}
    </section>
  );
}
