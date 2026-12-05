import { Activity, CalendarCheck2, CheckCircle2, Clock } from 'lucide-react';
import { ReceptionSummary } from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';
import { DashboardAnalyticsSnapshot } from '../utils/dashboardMetrics';

interface MetricTilesProps {
  summary: ReceptionSummary;
  analytics?: DashboardAnalyticsSnapshot;
}

export function MetricTiles({ summary, analytics }: MetricTilesProps) {
  const { tx } = useI18n();

  const clinical = analytics?.clinical;
  const range = analytics?.range ?? 'today';

  const appointmentsVal = clinical
    ? clinical.appointmentsCount
    : summary.todaysTotal;
  const waitingVal = clinical ? clinical.waitingCount : summary.waitingCount;
  const activeVal = clinical
    ? clinical.activeSessionsCount
    : summary.inSessionCount;
  const completedVal = clinical
    ? clinical.completedSessionsCount
    : summary.completedCount;
  const availTherapists = clinical
    ? clinical.availableTherapistsCount
    : summary.availableTherapistsCount;
  const occupiedRooms = clinical
    ? clinical.occupiedRoomsCount
    : (summary.room1Busy ? 1 : 0) + (summary.room2Busy ? 1 : 0);
  const totalRooms = clinical ? clinical.totalRoomsCount : 2;
  const completionPct = clinical ? clinical.completionRatePct : 0;
  const cancelledAppts = clinical ? clinical.cancelledAppointmentsCount : 0;

  const appointmentsLabel =
    range === 'today'
      ? tx("Today's Appointments", 'مواعيد اليوم')
      : range === 'month'
        ? tx('Monthly Appointments', 'مواعيد الشهر')
        : tx('Recorded Appointments', 'إجمالي المواعيد');

  const tiles = [
    {
      label: appointmentsLabel,
      value: appointmentsVal,
      sub:
        cancelledAppts > 0
          ? tx(
              `${availTherapists} therapists available · ${cancelledAppts} cancelled`,
              `${availTherapists} أخصائيين متاحين · ${cancelledAppts} ملغاة`
            )
          : tx(
              `${availTherapists} therapists available now`,
              `${availTherapists} أخصائيين متاحين الآن`
            ),
      icon: CalendarCheck2,
      iconBg:
        'bg-[#294F7F]/10 text-[#294F7F] border-[#294F7F]/20 dark:bg-[#294F7F]/25 dark:text-[#B8D2F4] dark:border-[#294F7F]/40',
      badgeBg:
        'bg-[#F1F5FA] text-[#294F7F] dark:bg-[#294F7F]/20 dark:text-[#C5D8F2]',
      topAccent: 'from-[#294F7F] to-[#4A78B0]',
    },
    {
      label: tx('Waiting Queue', 'قائمة الانتظار'),
      value: waitingVal,
      sub:
        waitingVal > 0
          ? tx('Patients awaiting therapist', 'مرضى بانتظار بدء الجلسة')
          : tx('Queue clear — prompt flow', 'لا يوجد انتظار — تدفق سلس'),
      icon: Clock,
      iconBg:
        waitingVal > 0
          ? 'bg-[#D6B978]/18 text-[#8A6920] border-[#D6B978]/40 dark:bg-[#D6B978]/20 dark:text-[#E8CF96] dark:border-[#D6B978]/35'
          : 'bg-[#168C83]/10 text-[#176B67] border-[#168C83]/20 dark:bg-[#168C83]/20 dark:text-[#75C5B4] dark:border-[#168C83]/30',
      badgeBg:
        waitingVal > 0
          ? 'bg-[#FDF8EC] text-[#8A6920] dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
          : 'bg-[#E9F5F2] text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]',
      topAccent:
        waitingVal > 0
          ? 'from-[#D6B978] to-[#B89242]'
          : 'from-[#168C83] to-[#2AA49B]',
    },
    {
      label: tx('Active Sessions', 'الجلسات الجارية'),
      value: activeVal,
      sub: tx(
        `${occupiedRooms}/${totalRooms} treatment rooms occupied`,
        `${occupiedRooms}/${totalRooms} غرف علاجية مشغولة`
      ),
      icon: Activity,
      iconBg:
        'bg-[#168C83]/12 text-[#168C83] border-[#168C83]/25 dark:bg-[#168C83]/22 dark:text-[#75C5B4] dark:border-[#168C83]/35',
      badgeBg:
        'bg-[#E9F5F2] text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]',
      topAccent: 'from-[#168C83] to-[#176B67]',
    },
    {
      label: tx('Completed Sessions', 'الجلسات المكتملة'),
      value: completedVal,
      sub:
        analytics && appointmentsVal > 0
          ? tx(
              `${completionPct}% completion rate (excl. cancelled)`,
              `نسبة الإنجاز ${completionPct}% (باستثناء الملغاة)`
            )
          : tx('Verified completed sessions', 'جلسات موثّقة ومكتملة'),
      icon: CheckCircle2,
      iconBg:
        'bg-[#101D31]/8 text-[#101D31] border-[#101D31]/15 dark:bg-white/10 dark:text-[#E2E8F0] dark:border-white/15',
      badgeBg:
        'bg-[#EEF2F7] text-[#101D31] dark:bg-white/10 dark:text-[#DCE5F2]',
      topAccent: 'from-[#101D31] to-[#294F7F]',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.label}
            className="glass-surface relative overflow-hidden rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-[1px] hover:border-[#C5D2E4] dark:hover:border-white/20"
          >
            {/* Subtle top hairline accent */}
            <div
              className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-75 ${tile.topAccent}`}
            />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="typo-label block truncate text-[#52637A] dark:text-[#B8C4D5]">
                  {tile.label}
                </span>
                <div className="typo-kpi font-mono-data mt-2 text-[#101D31] dark:text-[#F4F6FA]">
                  <span className="ltr-isolate">{tile.value}</span>
                </div>
              </div>

              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${tile.iconBg}`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[#E8EDF4] dark:border-white/8">
              <span
                className={`typo-helper inline-flex items-center rounded-lg px-2.5 py-1 font-medium ${tile.badgeBg}`}
              >
                {tile.sub}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
