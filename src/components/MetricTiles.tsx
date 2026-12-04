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
      className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4"
    >
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.id}
            className="group relative overflow-hidden rounded-card border border-line bg-surface p-3.5 shadow-card transition-[border-color,box-shadow,transform] duration-150 hover:border-line-strong hover:shadow-[var(--shadow-card)] sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="typo-label truncate text-ink-muted">
                {tile.label}
              </span>
              <Icon
                className="h-8 w-8 rounded-control bg-selected p-1.5 text-primary shrink-0"
                aria-hidden="true"
              />
            </div>

            <div className="mt-1.5 typo-kpi text-ink">
              {tile.value}
            </div>

            <div className="mt-2 sm:mt-3">
              <span
                className={`inline-flex items-center rounded px-1.5 py-0.5 typo-label font-semibold ${
                  tile.trendTone === 'positive'
                    ? 'bg-success-bg text-success'
                    : 'bg-warning-bg text-warning'
                }`}
              >
                {tile.trend}
              </span>
            </div>
          </div>
        );
      })}
    </section>
  );
}
