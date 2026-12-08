import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Building2,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  FileWarning,
  HeartPulse,
  Info,
  Layers,
  Receipt,
  Stethoscope,
  TrendingUp,
  UserCheck,
  UserPlus,
  UserX,
  Wallet,
} from 'lucide-react';
import type {
  Appointment,
  CurrencyCode,
  ScreenId,
  Therapist,
} from '../types/clinic';
import type {
  OverviewClinicOperationsSummary,
  OverviewClinicalPerformanceSummary,
  OverviewFinancialInsights,
  OverviewPeriod,
} from '../utils/overviewAnalytics';
import {
  APPOINTMENT_TONE_CLASSES,
  getAppointmentPresentationLabel,
  getAppointmentTone,
  getOperationalNow,
} from '../utils/appointmentStatus';
import { formatHourTime } from '../utils/clinicLogic';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import {
  translateRoom,
  translateTherapistLiveStatus,
} from '../i18n/translations';
import { PractitionerAvatar } from './PractitionerAvatar';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from './ui';

function getPeriodLabel(
  period: OverviewPeriod,
  tx: (en: string, ar: string) => string
): string {
  if (period === 'today') return tx('Today', 'اليوم');
  if (period === 'month') return tx('This Month', 'هذا الشهر');
  return tx('All Data', 'كل البيانات');
}

// ============================================================================
// 1. CLINIC OPERATIONS SECTION
//    New Patients, Cancelled, No-Show, Upcoming, Room Utilization,
//    Active Treatment Plans & Plans Near Completion / Requiring Follow-up
// ============================================================================

export interface ClinicOperationsSectionProps {
  operations: OverviewClinicOperationsSummary;
  period: OverviewPeriod;
  onNavigate: (screen: ScreenId) => void;
  onJumpToPatient: (patientId: string) => void;
  /** Optional flag for receptionists who do not view clinical treatment plans. */
  showTreatmentPlans?: boolean;
}

export function ClinicOperationsSection({
  operations,
  period,
  onNavigate,
  onJumpToPatient,
  showTreatmentPlans = true,
}: ClinicOperationsSectionProps) {
  const { locale, tx } = useI18n();
  const periodLabel = getPeriodLabel(period, tx);

  return (
    <section
      aria-label={tx('Clinic Operations Overview', 'نظرة عامة على عمليات العيادة')}
      data-testid="overview-clinic-operations"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#101D31] dark:text-[#F4F6FA]">
            {tx('Clinic Operations', 'عمليات العيادة')}
          </h2>
          <p className="text-[12px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `Patient intake, appointment reliability, room utilization, and rehabilitation plan continuity (${periodLabel})`,
              `تسجيل المرضى، التزام المواعيد، استغلال الغرف، واستمرارية خطط التأهيل (${periodLabel})`
            )}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onNavigate('appointments')}>
          {tx('Open Schedule', 'فتح الجدول')}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </Button>
      </div>

      {/* Compact 4-Metric Operational Strip */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('New Patients', 'مرضى جدد')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E7F5F3] text-[#168C83] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]">
              <UserPlus className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono-data ltr-isolate text-2xl font-bold text-[#101D31] dark:text-[#F4F6FA]">
            {operations.newPatientsCount}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `${operations.totalPatientsCount} total registered · ${periodLabel}`,
              `${operations.totalPatientsCount} إجمالي المسجلين · ${periodLabel}`
            )}
          </p>
        </article>

        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Cancelled Appointments', 'مواعيد ملغية')}
            </span>
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                operations.cancelledAppointmentsCount > 0
                  ? 'bg-[#FEF2F2] text-[#C24141] dark:bg-[#C24141]/20 dark:text-[#FCA5A5]'
                  : 'bg-[#F1F5F9] text-[#64748B] dark:bg-white/10 dark:text-[#CBD5E1]'
              }`}
            >
              <Ban className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-2 font-mono-data ltr-isolate text-2xl font-bold ${
              operations.cancelledAppointmentsCount > 0
                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                : 'text-[#101D31] dark:text-[#F4F6FA]'
            }`}
          >
            {operations.cancelledAppointmentsCount}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(`Cancelled in ${periodLabel}`, `ملغية خلال ${periodLabel}`)}
          </p>
        </article>

        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('No-Show Patients', 'حالات عدم الحضور')}
            </span>
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                operations.noShowAppointmentsCount > 0
                  ? 'bg-[#FEF2F2] text-[#C24141] dark:bg-[#C24141]/20 dark:text-[#FCA5A5]'
                  : 'bg-[#E7F5F3] text-[#168C83] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]'
              }`}
            >
              <UserX className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-2 font-mono-data ltr-isolate text-2xl font-bold ${
              operations.noShowAppointmentsCount > 0
                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                : 'text-[#101D31] dark:text-[#F4F6FA]'
            }`}
          >
            {operations.noShowAppointmentsCount}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {operations.noShowAppointmentsCount > 0
              ? tx('Past appointment window without arrival', 'تجاوز وقت الموعد دون حضور')
              : tx('Zero missed arrivals in range', 'لا توجد حالات غياب في الفترة')}
          </p>
        </article>

        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Upcoming Appointments', 'المواعيد القادمة')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF3FA] text-[#1B355B] dark:bg-[#1B355B]/35 dark:text-[#8FB7F0]">
              <CalendarClock className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono-data ltr-isolate text-2xl font-bold text-[#101D31] dark:text-[#F4F6FA]">
            {operations.upcomingAppointmentsCount}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx('Scheduled & confirmed slots ahead', 'مواعيد مجدولة ومؤكدة قادمة')}
          </p>
        </article>
      </div>

      {/* Room Utilization + Active & Near-Completion Treatment Plans */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className={showTreatmentPlans ? 'lg:col-span-5' : 'lg:col-span-12'}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-4 w-4 text-[#168C83]" />
                  {tx('Treatment Rooms Utilization', 'استغلال غرف العلاج')}
                </CardTitle>
                <CardDescription>
                  {tx(
                    `Booked clinical capacity and live room status (${periodLabel})`,
                    `السعة المحجوزة وحالة الغرف المباشرة (${periodLabel})`
                  )}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {operations.roomUtilization.map((room) => (
              <div
                key={room.room}
                className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-3.5 dark:border-white/8 dark:bg-[#0E1A2D]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[13px] font-bold text-[#101D31] dark:text-[#F4F6FA]">
                      {translateRoom(room.room, locale)}
                    </span>
                    <StatusPill
                      tone={room.isOccupiedNow ? 'info' : 'success'}
                      label={
                        room.isOccupiedNow
                          ? tx('In Session', 'قيد الجلسة')
                          : tx('Available', 'متاحة')
                      }
                    />
                  </div>
                  <span className="font-mono-data ltr-isolate text-xs font-bold text-[#101D31] dark:text-[#F4F6FA]">
                    {room.utilizationRate}%
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E6ECF3] dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.max(room.utilizationRate, room.appointmentsCount > 0 ? 4 : 0)}%`,
                      background:
                        room.utilizationRate >= 80
                          ? '#C9A85C'
                          : 'linear-gradient(90deg, #1B355B 0%, #168C83 100%)',
                    }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                  <span>
                    {tx(
                      `${room.appointmentsCount} booked visit(s)`,
                      `${room.appointmentsCount} زيارة محجوزة`
                    )}
                  </span>
                  <span className="font-mono-data ltr-isolate">
                    {room.bookedMinutes} {tx('min', 'دقيقة')}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {showTreatmentPlans && (
          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Layers className="h-4 w-4 text-[#1B355B] dark:text-[#8FB7F0]" />
                    {tx(
                      'Active Treatment Plans & Renewals',
                      'خطط العلاج النشطة والمتابعة'
                    )}
                  </CardTitle>
                  <CardDescription>
                    {tx(
                      'Plans nearing completion or requiring follow-up scheduling',
                      'الخطط القريبة من الاكتمال أو التي تتطلب جدولة متابعة'
                    )}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-[#E7F5F3] px-2.5 py-1 font-mono-data ltr-isolate text-[11.5px] font-semibold text-[#11746C] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]">
                    {operations.activePlansCount} {tx('Active', 'نشطة')}
                  </span>
                  <span className="rounded-lg bg-[#F1F5F9] px-2.5 py-1 font-mono-data ltr-isolate text-[11.5px] font-semibold text-[#475569] dark:bg-white/10 dark:text-[#CBD5E1]">
                    {operations.completedPlansCount} {tx('Completed', 'مكتملة')}
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {operations.plansNearCompletion.length === 0 ? (
                <EmptyState
                  title={tx('All active plans are on track', 'جميع الخطط النشطة تسير بانتظام')}
                  description={tx(
                    'No treatment plans are near completion or missing follow-up bookings.',
                    'لا توجد خطط علاج قريبة من الانتهاء أو بدون مواعيد متابعة.'
                  )}
                />
              ) : (
                <div className="space-y-2.5">
                  {operations.plansNearCompletion.slice(0, 5).map((item) => (
                    <button
                      key={item.plan.id}
                      type="button"
                      onClick={() => onJumpToPatient(item.plan.patientId)}
                      className="w-full rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-3 text-start transition-colors hover:border-[#294F7F]/40 dark:border-white/8 dark:bg-[#0E1A2D] dark:hover:border-[#5E93DD]/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                            {item.patientName}
                          </p>
                          <p className="text-[11.5px] text-[#64748B] dark:text-[#9AA9BE] truncate">
                            {item.plan.title}
                            {item.therapistName ? ` · ${item.therapistName}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.remaining <= 2 ? (
                            <StatusPill
                              tone="warning"
                              label={tx(
                                `${item.remaining} left`,
                                `متبقي ${item.remaining}`
                              )}
                            />
                          ) : !item.hasUpcomingAppointment ? (
                            <StatusPill
                              tone="danger"
                              label={tx('Needs booking', 'تحتاج حجز')}
                            />
                          ) : null}
                          <span className="font-mono-data ltr-isolate text-xs font-bold text-[#101D31] dark:text-[#F4F6FA]">
                            {item.completedCount}/{item.totalSessions}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E6ECF3] dark:bg-white/10">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${item.completionRate}%`,
                            background:
                              item.remaining <= 2
                                ? '#C9A85C'
                                : 'linear-gradient(90deg, #1B355B 0%, #168C83 100%)',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </section>
  );
}

// ============================================================================
// 2. FINANCIAL POSITION & CASH MOVEMENT SECTION
//    Strictly separates Collected Today, Collected This Month, Total Outstanding
//    Patient Balances, Verified Net Cash Movement, and honest unconfigured status
//    for Expenses/Withdrawals and Payroll Due.
// ============================================================================

export interface FinancialPositionSectionProps {
  insights: OverviewFinancialInsights;
  period: OverviewPeriod;
  referenceDate: string;
  onNavigate?: (screen: ScreenId) => void;
  canOpenFinancials?: boolean;
}

export function FinancialPositionSection({
  insights,
  period,
  referenceDate,
  onNavigate,
  canOpenFinancials = false,
}: FinancialPositionSectionProps) {
  const { locale, tx } = useI18n();
  const periodLabel = getPeriodLabel(period, tx);
  const currency = insights.currency;

  return (
    <section
      aria-label={tx('Financial Position & Cash Flow', 'الموقف المالي وحركة النقدية')}
      data-testid="overview-financial-insights"
      className="space-y-3.5"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#101D31] dark:text-[#F4F6FA]">
            {tx('Financial Overview & Cash Movement', 'الملخص المالي وحركة النقدية')}
          </h2>
          <p className="text-[12px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `Verified ${currency} collections vs. open patient balances and cash-only net movement (${referenceDate})`,
              `التحصيلات المؤكدة بعملة ${currency} مقابل أرصدة المرضى المفتوحة وصافي حركة النقد (${referenceDate})`
            )}
          </p>
        </div>
        {canOpenFinancials && onNavigate && (
          <Button size="sm" variant="ghost" onClick={() => onNavigate('financials')}>
            {tx('Financials & Reports', 'المالية والتقارير')}
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </Button>
        )}
      </div>

      {/* 4 Verified Financial Figures */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {/* Collected Today */}
        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Revenue Collected Today', 'المحصل اليوم')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E7F5F3] text-[#168C83] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]">
              <Receipt className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono-data ltr-isolate text-xl font-bold text-[#101D31] dark:text-[#F4F6FA]">
            {formatCurrency(insights.collectedTodayNet, currency, locale)}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {insights.refundsToday > 0
              ? tx(
                  `Gross ${formatCurrency(insights.collectedTodayGross, currency, locale)} · Refunds -${formatCurrency(insights.refundsToday, currency, locale)}`,
                  `إجمالي ${formatCurrency(insights.collectedTodayGross, currency, locale)} · مستردات -${formatCurrency(insights.refundsToday, currency, locale)}`
                )
              : tx(`Verified receipts on ${referenceDate}`, `إيصالات مؤكدة بتاريخ ${referenceDate}`)}
          </p>
        </article>

        {/* Collected This Month */}
        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Revenue Collected This Month', 'المحصل هذا الشهر')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF3FA] text-[#1B355B] dark:bg-[#1B355B]/35 dark:text-[#8FB7F0]">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono-data ltr-isolate text-xl font-bold text-[#101D31] dark:text-[#F4F6FA]">
            {formatCurrency(insights.collectedMonthNet, currency, locale)}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `Month ${referenceDate.slice(0, 7)} · Gross ${formatCurrency(insights.collectedMonthGross, currency, locale)}`,
              `شهر ${referenceDate.slice(0, 7)} · إجمالي ${formatCurrency(insights.collectedMonthGross, currency, locale)}`
            )}
          </p>
        </article>

        {/* Total Outstanding Patient Balances */}
        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Outstanding Patient Balances', 'أرصدة المرضى المستحقة')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FBF6E9] text-[#A47D27] dark:bg-[#C9A85C]/20 dark:text-[#E7CA7E]">
              <CreditCard className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono-data ltr-isolate text-xl font-bold text-[#A47D27] dark:text-[#E7CA7E]">
            {formatCurrency(insights.outstandingTotalBalance, currency, locale)}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `${insights.outstandingInvoiceCount} open invoice(s) · Range billed ${formatCurrency(insights.rangeInvoicedAmount, currency, locale)}`,
              `${insights.outstandingInvoiceCount} فاتورة مفتوحة · مفوتر الفترة ${formatCurrency(insights.rangeInvoicedAmount, currency, locale)}`
            )}
          </p>
        </article>

        {/* Verified Net Cash Movement */}
        <article className="rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(16,29,49,0.03)] dark:border-white/10 dark:bg-[#122036]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
              {tx('Net Cash Movement', 'صافي حركة النقدية')}
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E7F5F3] text-[#168C83] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-2 font-mono-data ltr-isolate text-xl font-bold ${
              insights.netCashMovement < 0
                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                : 'text-[#11746C] dark:text-[#5CD3C9]'
            }`}
          >
            {formatCurrency(insights.netCashMovement, currency, locale)}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
            {tx(
              `Cash in ${formatCurrency(insights.cashInflow, currency, locale)} − refunds ${formatCurrency(insights.cashOutflowRefunds, currency, locale)} (${periodLabel})`,
              `نقد وارد ${formatCurrency(insights.cashInflow, currency, locale)} − مستردات ${formatCurrency(insights.cashOutflowRefunds, currency, locale)} (${periodLabel})`
            )}
          </p>
          {insights.cashHandoversCount > 0 && (
            <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9AA9BE]">
              {tx(
                `Internal handovers: ${formatCurrency(insights.cashHandoversTotal, currency, locale)} (${insights.cashHandoversCount})`,
                `تسليمات عهدة داخلية: ${formatCurrency(insights.cashHandoversTotal, currency, locale)} (${insights.cashHandoversCount})`
              )}
            </p>
          )}
        </article>
      </div>

      {/* Transparent Ledger Status for Expenses/Withdrawals & Payroll Due */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="flex items-start justify-between gap-3 rounded-xl border border-dashed border-[#D6DFEA] bg-white/80 px-4 py-3 dark:border-white/12 dark:bg-[#122036]/75">
          <div className="flex items-start gap-2.5 min-w-0">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#5D6E85] dark:text-[#9AA9BE]" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                {tx('Expenses & Withdrawals', 'المصروفات والمسحوبات')}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                {tx(
                  'No expense or withdrawal ledger records exist in this database yet. Net cash movement reflects verified patient cash inflows and cash refunds only.',
                  'لا توجد سجلات مصروفات أو مسحوبات مفعّلة في قاعدة البيانات حالياً. يعكس صافي الحركة النقدية التحصيلات والمستردات النقدية المؤكدة فقط.'
                )}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono-data text-[11px] font-semibold text-[#64748B] dark:bg-white/10 dark:text-[#CBD5E1]">
            {tx('Not Configured', 'غير مفعل')}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3 rounded-xl border border-dashed border-[#D6DFEA] bg-white/80 px-4 py-3 dark:border-white/12 dark:bg-[#122036]/75">
          <div className="flex items-start gap-2.5 min-w-0">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#5D6E85] dark:text-[#9AA9BE]" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                {tx('Payroll Due', 'الرواتب المستحقة')}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                {tx(
                  'Payroll ledger is not configured in Clinic OS yet. No estimated payroll liabilities are fabricated or deducted from clinic cash flow.',
                  'سجل الرواتب غير مفعّل في النظام حالياً. لا يتم احتساب أو خصم أي مبالغ تقديرية غير موثقة من التدفق النقدي.'
                )}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono-data text-[11px] font-semibold text-[#64748B] dark:bg-white/10 dark:text-[#CBD5E1]">
            {tx('Not Configured', 'غير مفعل')}
          </span>
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// 3. CLINICAL PERFORMANCE & DOCTORS' WORKLOAD SECTION
// ============================================================================

export interface ClinicalPerformanceSectionProps {
  performance: OverviewClinicalPerformanceSummary;
  period: OverviewPeriod;
  onNavigate: (screen: ScreenId) => void;
  title?: string;
  subtitle?: string;
}

export function ClinicalPerformanceSection({
  performance,
  period,
  onNavigate,
  title,
  subtitle,
}: ClinicalPerformanceSectionProps) {
  const { locale, tx } = useI18n();
  const periodLabel = getPeriodLabel(period, tx);
  const { progressBreakdown } = performance;
  const totalEval = progressBreakdown.totalEvaluated;
  const improvedPct =
    totalEval > 0 ? Math.round((progressBreakdown.improved / totalEval) * 100) : 0;
  const unchangedPct =
    totalEval > 0 ? Math.round((progressBreakdown.unchanged / totalEval) * 100) : 0;
  const worsenedPct =
    totalEval > 0 ? Math.max(0, 100 - improvedPct - unchangedPct) : 0;

  return (
    <section
      aria-label={tx('Clinical Performance', 'الأداء السريري')}
      data-testid="overview-clinical-performance"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#101D31] dark:text-[#F4F6FA]">
            {title ?? tx("Clinical Performance & Doctors' Workload", 'الأداء السريري وحمل العمل للأخصائيين')}
          </h2>
          <p className="text-[12px] text-[#64748B] dark:text-[#9AA9BE]">
            {subtitle ??
              tx(
                `Completed sessions, upcoming caseloads, patient recovery outcomes, and live room occupancy (${periodLabel})`,
                `الجلسات المنجزة، الحمل القادم، مؤشرات تحسن المرضى، وإشغال غرف العلاج (${periodLabel})`
              )}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onNavigate('sessions')}>
          {tx('Treatment Sessions', 'جلسات العلاج')}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Doctors' Completed & Upcoming Workload Table */}
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Stethoscope className="h-4 w-4 text-[#1B355B] dark:text-[#8FB7F0]" />
              {tx("Doctors' Completed & Upcoming Workload", 'حمل العمل المنجز والقادم للأخصائيين')}
            </CardTitle>
            <CardDescription>
              {tx(
                `Session delivery and upcoming schedule pressure (${periodLabel})`,
                `إنجاز الجلسات وضغط الجدول القادم (${periodLabel})`
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tx('Practitioner', 'الأخصائي')}</TableHead>
                  <TableHead className="text-center">{tx('Completed', 'منجزة')}</TableHead>
                  <TableHead className="text-center">{tx('Upcoming', 'قادمة')}</TableHead>
                  <TableHead className="text-center">{tx('Patients', 'المرضى')}</TableHead>
                  <TableHead className="text-end">{tx('Status', 'الحالة')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {performance.doctorWorkload.length === 0 ? (
                  <TableEmpty colSpan={5}>
                    {tx('No practitioner workload records found.', 'لا توجد سجلات حمل عمل للأخصائيين.')}
                  </TableEmpty>
                ) : (
                  performance.doctorWorkload.map((row) => (
                    <TableRow key={row.therapist.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PractitionerAvatar
                            name={row.therapist.name}
                            initials={row.therapist.initials}
                            avatarUrl={row.therapist.avatarUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                              {row.therapist.name}
                            </p>
                            <p className="text-[11px] text-[#64748B] dark:text-[#9AA9BE] truncate">
                              {row.therapist.specialty}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center font-mono-data font-bold text-[#11746C] dark:text-[#5CD3C9]">
                        {row.completedSessions}
                      </TableCell>
                      <TableCell className="text-center font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        {row.upcomingAppointments}
                      </TableCell>
                      <TableCell className="text-center font-mono-data text-[#5D6E85] dark:text-[#A9B7C9]">
                        {row.assignedPatients}
                      </TableCell>
                      <TableCell className="text-end">
                        <StatusPill
                          tone={
                            row.therapist.status === 'available'
                              ? 'success'
                              : row.therapist.status === 'in-session'
                                ? 'info'
                                : row.therapist.status === 'home-visit'
                                  ? 'warning'
                                  : 'neutral'
                          }
                          label={translateTherapistLiveStatus(row.therapist.status, locale)}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Right: Patient Treatment Progress & Room Occupancy */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <HeartPulse className="h-4 w-4 text-[#168C83]" />
              {tx('Patient Progress & Occupancy', 'تقدم المرضى وإشغال الغرف')}
            </CardTitle>
            <CardDescription>
              {tx(
                `Verified clinical outcomes and active therapy bays (${periodLabel})`,
                `النتائج السريرية المؤكدة وإشغال غرف العلاج (${periodLabel})`
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Live Room Occupancy Summary */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-3 dark:border-white/8 dark:bg-[#0E1A2D]">
                <p className="text-[11.5px] text-[#5D6E85] dark:text-[#A9B7C9]">
                  {tx('In-Clinic Occupancy', 'إشغال غرف العيادة')}
                </p>
                <p className="mt-1 font-mono-data ltr-isolate text-lg font-bold text-[#101D31] dark:text-[#F4F6FA]">
                  {performance.occupiedRoomsCount}/{performance.totalClinicRooms}
                </p>
              </div>
              <div className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-3 dark:border-white/8 dark:bg-[#0E1A2D]">
                <p className="text-[11.5px] text-[#5D6E85] dark:text-[#A9B7C9]">
                  {tx('Avg VAS Pain Delta', 'متوسط تغير الألم VAS')}
                </p>
                <p
                  className={`mt-1 font-mono-data ltr-isolate text-lg font-bold ${
                    progressBreakdown.avgPainDelta !== null &&
                    progressBreakdown.avgPainDelta <= 0
                      ? 'text-[#11746C] dark:text-[#5CD3C9]'
                      : 'text-[#101D31] dark:text-[#F4F6FA]'
                  }`}
                >
                  {progressBreakdown.avgPainDelta !== null
                    ? `${progressBreakdown.avgPainDelta > 0 ? '+' : ''}${progressBreakdown.avgPainDelta.toFixed(1)}`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Patient Outcomes Distribution */}
            <div className="rounded-xl border border-[#ECEFF4] bg-white p-3.5 dark:border-white/8 dark:bg-[#0E1A2D]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12.5px] font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Recorded Session Outcomes', 'نتائج الجلسات الموثقة')}
                </p>
                <span className="font-mono-data ltr-isolate text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                  {totalEval} {tx('evaluated', 'مقيّمة')}
                </span>
              </div>

              {totalEval === 0 ? (
                <p className="mt-3 text-xs text-[#64748B] dark:text-[#9AA9BE]">
                  {tx(
                    'No completed session outcomes recorded in this date range.',
                    'لا توجد نتائج جلسات مكتملة مسجلة في هذه الفترة.'
                  )}
                </p>
              ) : (
                <>
                  <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[#E6ECF3] dark:bg-white/10">
                    {improvedPct > 0 && (
                      <div
                        style={{ width: `${improvedPct}%`, backgroundColor: '#168C83' }}
                        title={`${tx('Improved', 'تحسن')}: ${improvedPct}%`}
                      />
                    )}
                    {unchangedPct > 0 && (
                      <div
                        style={{ width: `${unchangedPct}%`, backgroundColor: '#C9A85C' }}
                        title={`${tx('Unchanged', 'مستقر')}: ${unchangedPct}%`}
                      />
                    )}
                    {worsenedPct > 0 && (
                      <div
                        style={{ width: `${worsenedPct}%`, backgroundColor: '#C24141' }}
                        title={`${tx('Worsened', 'تراجع')}: ${worsenedPct}%`}
                      />
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#E7F5F3]/70 py-1.5 dark:bg-[#168C83]/15">
                      <p className="font-mono-data text-sm font-bold text-[#11746C] dark:text-[#5CD3C9]">
                        {progressBreakdown.improved}
                      </p>
                      <p className="text-[11px] text-[#5D6E85] dark:text-[#A9B7C9]">
                        {tx('Improved', 'تحسن')}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#FBF6E9]/80 py-1.5 dark:bg-[#C9A85C]/15">
                      <p className="font-mono-data text-sm font-bold text-[#9A7422] dark:text-[#E7CA7E]">
                        {progressBreakdown.unchanged}
                      </p>
                      <p className="text-[11px] text-[#5D6E85] dark:text-[#A9B7C9]">
                        {tx('Unchanged', 'مستقر')}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#FEF2F2]/80 py-1.5 dark:bg-[#C24141]/15">
                      <p className="font-mono-data text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                        {progressBreakdown.worsened}
                      </p>
                      <p className="text-[11px] text-[#5D6E85] dark:text-[#A9B7C9]">
                        {tx('Worsened', 'تراجع')}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>

            {performance.pendingDocumentationCount > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E6D5A7] bg-[#FDFBF4] px-3.5 py-2.5 dark:border-[#C9A85C]/35 dark:bg-[#C9A85C]/10">
                <div className="flex items-center gap-2 min-w-0">
                  <FileWarning className="h-4 w-4 shrink-0 text-[#9A7422] dark:text-[#E7CA7E]" />
                  <span className="text-xs font-medium text-[#101D31] dark:text-[#F4F6FA] truncate">
                    {tx(
                      `${performance.pendingDocumentationCount} session(s) pending clinical notes`,
                      `${performance.pendingDocumentationCount} جلسة بانتظار استكمال التوثيق`
                    )}
                  </span>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('sessions')}>
                  {tx('Review', 'مراجعة')}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

// ============================================================================
// 4. APPOINTMENTS & PATIENT FOLLOW-UP SECTION
// ============================================================================

export interface AppointmentsFollowUpSectionProps {
  upcomingAppointments: Appointment[];
  followUpRequirements: OverviewClinicalPerformanceSummary['followUpRequirements'];
  patientsById: Map<string, { id: string; name: string; patientCode?: string }>;
  therapistsById: Map<string, Therapist>;
  referenceDate: string;
  onJumpToPatient: (patientId: string) => void;
  onOpenAppointment: (appointmentId: string) => void;
  onOpenSession: (sessionId: string) => void;
  onNavigate: (screen: ScreenId) => void;
  showClinicalFollowUps?: boolean;
}

export function AppointmentsFollowUpSection({
  upcomingAppointments,
  followUpRequirements,
  patientsById,
  therapistsById,
  referenceDate,
  onJumpToPatient,
  onOpenAppointment,
  onOpenSession,
  onNavigate,
  showClinicalFollowUps = true,
}: AppointmentsFollowUpSectionProps) {
  const { locale, tx } = useI18n();
  const operationalNow = getOperationalNow(referenceDate);

  return (
    <section
      aria-label={tx('Appointments & Patient Follow-Up', 'المواعيد ومتابعة المرضى')}
      data-testid="overview-appointments-followup"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      {/* Left: Upcoming Appointments */}
      <Card className={showClinicalFollowUps ? 'lg:col-span-6' : 'lg:col-span-12'}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarCheck className="h-4 w-4 text-[#1B355B] dark:text-[#8FB7F0]" />
                {tx('Upcoming Appointments', 'المواعيد القادمة')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Next scheduled and confirmed clinic visits',
                  'الزيارات المجدولة والمؤكدة القادمة'
                )}
              </CardDescription>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('appointments')}>
              {tx('Calendar', 'التقويم')}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {upcomingAppointments.length === 0 ? (
            <EmptyState
              title={tx('No upcoming appointments', 'لا توجد مواعيد قادمة')}
              description={tx(
                'Schedule new visits from Appointments or Reception.',
                'يمكنك حجز مواعيد جديدة من شاشة المواعيد أو الاستقبال.'
              )}
            />
          ) : (
            <div className="divide-y divide-line">
              {upcomingAppointments.slice(0, 6).map((appt) => {
                const patient = patientsById.get(appt.patientId);
                const therapist = therapistsById.get(appt.therapistId);
                const tone = getAppointmentTone(appt, operationalNow);
                return (
                  <div
                    key={appt.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onJumpToPatient(appt.patientId)}
                        className="text-start hover:underline"
                      >
                        <p className="text-[13px] font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                          {patient?.name ?? appt.patientId}
                        </p>
                      </button>
                      <p className="text-[11.5px] text-[#64748B] dark:text-[#9AA9BE] truncate">
                        <span className="font-mono-data ltr-isolate">
                          {appt.date} · {formatHourTime(appt.startHour)}
                        </span>
                        {therapist ? ` · ${therapist.name}` : ''} · {translateRoom(appt.room, locale)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${APPOINTMENT_TONE_CLASSES[tone]}`}
                      >
                        {getAppointmentPresentationLabel(appt, operationalNow, locale)}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onOpenAppointment(appt.id)}
                      >
                        {tx('Open', 'فتح')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Right: Clinical Follow-Up Requirements */}
      {showClinicalFollowUps && (
        <Card className="lg:col-span-6">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ClipboardList className="h-4 w-4 text-[#168C83]" />
                  {tx('Patient Follow-Up Requirements', 'متطلبات متابعة المرضى')}
                </CardTitle>
                <CardDescription>
                  {tx(
                    'Follow-up recommendations, plans near completion, and pending notes',
                    'توصيات المتابعة، الخطط القريبة من الاكتمال، والتوثيق المعلق'
                  )}
                </CardDescription>
              </div>
              <span className="rounded-lg bg-[#EEF3FA] px-2 py-0.5 font-mono-data text-xs font-semibold text-[#1B355B] dark:bg-[#1B355B]/35 dark:text-[#8FB7F0]">
                {followUpRequirements.length}
              </span>
            </div>
          </CardHeader>
          <CardContent>
            {followUpRequirements.length === 0 ? (
              <EmptyState
                title={tx('No pending follow-ups', 'لا توجد متابعات معلقة')}
                description={tx(
                  'All clinical notes and rehabilitation follow-ups are up to date.',
                  'جميع الملاحظات السريرية ومتابعات خطط العلاج محدثة.'
                )}
              />
            ) : (
              <div className="divide-y divide-line">
                {followUpRequirements.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-[13px] font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                          {item.patientName}
                        </p>
                        <StatusPill
                          tone={
                            item.reason === 'documentation_pending'
                              ? 'warning'
                              : item.reason === 'plan_near_completion'
                                ? 'info'
                                : 'success'
                          }
                          label={
                            item.reason === 'documentation_pending'
                              ? tx('Draft / Notes', 'مسودة / توثيق')
                              : item.reason === 'plan_near_completion'
                                ? tx('Plan Renewal', 'تجديد خطة')
                                : tx('Follow-Up', 'متابعة')
                          }
                        />
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE] line-clamp-1">
                        {item.detail}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.sessionId ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onOpenSession(item.sessionId!)}
                        >
                          {tx('Note', 'توثيق')}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onJumpToPatient(item.patientId)}
                      >
                        {tx('EMR', 'السجل')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}

// Re-export unused icons check clean
export { Activity, AlertTriangle, CheckCircle2, Clock, UserCheck };
