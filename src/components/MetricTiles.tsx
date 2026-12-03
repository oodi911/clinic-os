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
      className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
    >
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.id}
            className="group relative overflow-hidden rounded-2xl border border-[#DCE4EF] bg-[linear-gradient(145deg,rgba(255,255,255,0.98),rgba(241,246,252,0.94))] p-3.5 shadow-[0_8px_24px_rgba(25,48,78,0.055)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(25,48,78,0.10)] sm:p-5 dark:border-[#34445B] dark:bg-[linear-gradient(145deg,#1B2A40,#152338)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="typo-label text-[#65748A] dark:text-[#B8C5D6] truncate">
                {tile.label}
              </span>
              <Icon
                className="h-9 w-9 rounded-xl bg-[#E8EEF7] p-2 text-[#294F7F] ring-1 ring-[#D7E1EF] shrink-0 dark:bg-[#263A56] dark:text-[#E0C889] dark:ring-white/10"
                aria-hidden="true"
              />
            </div>

            <div className="mt-1.5 sm:mt-2 typo-kpi text-[#17263D] dark:text-[#F5F3EE]">
              {tile.value}
            </div>

            <div className="mt-2 sm:mt-3">
              <span
                className={`inline-flex items-center rounded px-2 py-0.5 typo-label font-semibold ${
                  tile.trendTone === 'positive'
                    ? 'bg-[#E4F3EB] text-[#176B4B] dark:bg-[#183A35] dark:text-[#8FD2B5]'
                    : 'bg-[#F8F0DE] text-[#8A641F] dark:bg-[#3B321F] dark:text-[#E8CF91]'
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
