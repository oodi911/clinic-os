import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Wallet,
} from 'lucide-react';
import type {
  Appointment,
  CurrencyCode,
  Invoice,
  PaymentMethod,
  PaymentTransaction,
  ScreenId,
  Therapist,
  TherapistStatus,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canAccessFinancials,
  canAccessScreen,
} from '../utils/clinicLogic';
import {
  computeOverviewDoctorLoad,
  computeOverviewKpis,
  computeOverviewRevenueSummary,
  resolveInitialOverviewCurrency,
  type OverviewPeriod,
} from '../utils/overviewAnalytics';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import {
  translatePaymentMethod,
  translateTherapistLiveStatus,
} from '../i18n/translations';
import { PractitionerAvatar } from './PractitionerAvatar';

export interface OverviewPremiumHeroProps {
  role: UserRole;
  referenceDate: string;
  onChangeReferenceDate: (nextDate: string) => void;
  /** Optional controlled reporting period synchronized across all Overview sections. */
  period?: OverviewPeriod;
  onChangePeriod?: (nextPeriod: OverviewPeriod) => void;
  /** Optional controlled display currency synchronized across all financial sections. */
  selectedCurrency?: CurrencyCode;
  onChangeSelectedCurrency?: (nextCurrency: CurrencyCode) => void;
  /** Optional explicit permission override (e.g. delegated Admin financial access). */
  showFinancialSummaryOverride?: boolean;
  /** Optional quick actions rendered cleanly in the dashboard header. */
  quickActions?: ReactNode;
  /** Optional override for header title/subtitle (defaults to Clinic Overview). */
  title?: string;
  subtitle?: string;
  /** Clearly marks Overview dashboard data as DEMO when isolated demo mode is active. */
  demoMode?: boolean;
  /** Hide KPI strip or Top Doctors panel for specialized roles (e.g. Accountant). */
  hideKpiRow?: boolean;
  hideTopDoctors?: boolean;
  appointments: Appointment[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  activeCurrency: CurrencyCode;
  onNavigate: (screen: ScreenId) => void;
}

const KNOWN_PAYMENT_METHODS = new Set<string>([
  'Cash',
  'Card',
  'Bank Transfer',
  'Insurance',
  'InstaPay',
  'Vodafone Cash',
  'Split',
]);

function getMethodColor(methodKey: string, index: number): string {
  const normalized = methodKey.toLowerCase();
  if (normalized === 'cash') return '#1B355B';
  if (normalized === 'card') return '#168C83';
  if (normalized === 'instapay') return '#C9A85C';
  if (normalized === 'bank transfer' || normalized === 'bank_transfer') return '#3B6FA8';
  if (normalized === 'insurance') return '#64748B';
  if (normalized === 'vodafone cash' || normalized === 'vodafone_cash') return '#B45309';
  const fallback = ['#1B355B', '#168C83', '#C9A85C', '#3B6FA8', '#64748B'];
  return fallback[index % fallback.length];
}

function getTherapistStatusDotClass(status: TherapistStatus): string {
  switch (status) {
    case 'available':
      return 'bg-[#168C83]';
    case 'in-session':
      return 'bg-[#2563EB]';
    case 'home-visit':
      return 'bg-[#D6A63E]';
    default:
      return 'bg-[#94A3B8]';
  }
}

function formatCompactBarValue(value: number): string {
  const abs = Math.abs(value);
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: Number.isInteger(abs) ? 0 : 1,
  }).format(value);
}

export function OverviewPremiumHero({
  role,
  referenceDate,
  onChangeReferenceDate,
  period: controlledPeriod,
  onChangePeriod,
  selectedCurrency: controlledCurrency,
  onChangeSelectedCurrency,
  showFinancialSummaryOverride,
  quickActions,
  title,
  subtitle,
  demoMode = false,
  hideKpiRow = false,
  hideTopDoctors = false,
  appointments,
  sessions,
  therapists,
  invoices,
  transactions,
  activeCurrency,
  onNavigate,
}: OverviewPremiumHeroProps) {
  const { locale, tx } = useI18n();
  const [internalPeriod, setInternalPeriod] = useState<OverviewPeriod>('today');
  const period = controlledPeriod ?? internalPeriod;
  const setPeriod = (next: OverviewPeriod) => {
    setInternalPeriod(next);
    onChangePeriod?.(next);
  };

  const manualCurrencySelectionRef = useRef(false);
  const [internalCurrency, setInternalCurrency] = useState<CurrencyCode>(() =>
    resolveInitialOverviewCurrency(activeCurrency, invoices, transactions)
  );
  const selectedCurrency = controlledCurrency ?? internalCurrency;
  const setSelectedCurrency = (next: CurrencyCode) => {
    setInternalCurrency(next);
    onChangeSelectedCurrency?.(next);
  };

  useEffect(() => {
    if (controlledCurrency !== undefined) return;
    if (manualCurrencySelectionRef.current) return;
    const resolved = resolveInitialOverviewCurrency(activeCurrency, invoices, transactions);
    setInternalCurrency(resolved);
  }, [controlledCurrency, activeCurrency, invoices, transactions]);

  // Strict RBAC gate: therapists and non-financial roles never see clinic revenue
  const showFinancialSummary =
    showFinancialSummaryOverride !== undefined
      ? showFinancialSummaryOverride && canAccessFinancials(role)
      : canAccessFinancials(role);
  const canOpenLedger = canAccessScreen(role, 'financials');

  const kpis = useMemo(
    () =>
      computeOverviewKpis({
        appointments,
        sessions,
        therapists,
        period,
        referenceDate,
      }),
    [appointments, sessions, therapists, period, referenceDate]
  );

  const revenue = useMemo(
    () =>
      showFinancialSummary
        ? computeOverviewRevenueSummary({
            invoices,
            transactions,
            period,
            referenceDate,
            currency: selectedCurrency,
          })
        : null,
    [showFinancialSummary, invoices, transactions, period, referenceDate, selectedCurrency]
  );

  const doctorLoad = useMemo(
    () =>
      computeOverviewDoctorLoad({
        therapists,
        sessions,
        appointments,
        period,
        referenceDate,
      }),
    [therapists, sessions, appointments, period, referenceDate]
  );

  const periodLabel =
    period === 'today'
      ? tx('Today', 'اليوم')
      : period === 'month'
        ? tx('This Month', 'هذا الشهر')
        : tx('All Data', 'كل البيانات');

  const appointmentsCardTitle =
    period === 'today'
      ? tx("Today's Appointments", 'مواعيد اليوم')
      : period === 'month'
        ? tx("Month's Appointments", 'مواعيد الشهر')
        : tx('All Appointments', 'جميع المواعيد');

  const periodOptions: Array<{ key: OverviewPeriod; label: string }> = [
    { key: 'today', label: tx('Today', 'اليوم') },
    { key: 'month', label: tx('This Month', 'هذا الشهر') },
    { key: 'all', label: tx('All Data', 'كل البيانات') },
  ];

  const maxDailyValue = useMemo(() => {
    if (!revenue || revenue.dailySeries.length === 0) return 1;
    return Math.max(
      ...revenue.dailySeries.map((pt) => Math.max(0, pt.netAmount)),
      1
    );
  }, [revenue]);

  const handleDoctorRowClick = () => {
    if (role === 'therapist' || role === 'doctor' || role === 'doctor_assistant') {
      onNavigate(canAccessScreen(role, 'doctor-workspace') ? 'doctor-workspace' : 'appointments');
      return;
    }
    if (canAccessScreen(role, 'appointments')) {
      onNavigate('appointments');
    }
  };

  return (
    <section
      aria-label={tx('Clinic Overview Dashboard', 'لوحة النظرة العامة للعيادة')}
      className="space-y-5"
    >
      {/* Top Page Title & Period / Date Controls + Quick Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.02em] text-[#101D31] dark:text-[#F4F6FA]">
              {title ?? tx('Clinic Overview', 'النظرة العامة للعيادة')}
            </h1>
            {demoMode && (
              <span
                data-testid="overview-demo-badge"
                className="inline-flex items-center gap-1.5 rounded-lg border border-warning-line bg-warning-bg px-2 py-0.5 text-[11px] font-semibold tracking-wide text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
                {tx('DEMO DATA', 'بيانات تجريبية')}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13.5px] leading-relaxed text-[#5D6E85] dark:text-[#A9B7C9]">
            {subtitle ??
              tx(
                'Complete clinic operations, clinical workload, treatment room utilization, and financial performance',
                'العمليات التشغيلية الشاملة، الحمل السريري، إشغال غرف العلاج، والأداء المالي للعيادة'
              )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label={tx('Reporting period', 'فترة التقرير')}
            className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(16,29,49,0.04)] dark:border-white/12 dark:bg-[#122036]"
          >
            {periodOptions.map((opt) => {
              const active = period === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(opt.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#E7EEF7] dark:text-[#0B1524]'
                      : 'text-[#52637A] hover:text-[#101D31] dark:text-[#A9B7C9] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 shadow-[0_1px_2px_rgba(16,29,49,0.04)] dark:border-white/12 dark:bg-[#122036]">
            <span className="sr-only">
              {tx('Reference date', 'التاريخ المرجعي')}
            </span>
            <input
              type="date"
              value={referenceDate}
              onChange={(e) => {
                if (e.target.value) onChangeReferenceDate(e.target.value);
              }}
              aria-label={tx('Reference date', 'التاريخ المرجعي')}
              className="bg-transparent font-mono-data ltr-isolate text-xs font-medium text-[#334155] focus:outline-none dark:text-[#DCE5F2]"
            />
          </label>

          {quickActions}
        </div>
      </div>

      {/* 4 Horizontally Aligned KPI Cards */}
      {!hideKpiRow && (
      <div
        aria-label={tx('Key performance indicators', 'مؤشرات الأداء الرئيسية')}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* Card 1: Appointments */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2.5px] bg-[#1B355B] dark:bg-[#5E93DD]"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                {appointmentsCardTitle}
              </p>
              <p className="mt-2 font-mono-data ltr-isolate text-[1.75rem] leading-none font-bold tracking-tight text-[#101D31] dark:text-[#F4F6FA]">
                {kpis.appointmentsCount}
              </p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FA] text-[#1B355B] dark:bg-[#1B355B]/35 dark:text-[#8FB7F0]"
            >
              <Calendar className="h-[18px] w-[18px]" />
            </div>
          </div>
          <div className="mt-4">
            <span className="inline-flex items-center rounded-lg bg-[#EEF3FA] px-2.5 py-1 text-[11.5px] font-medium text-[#2A4C7D] dark:bg-[#1B355B]/35 dark:text-[#A4C5F5]">
              {tx(
                `${kpis.availableTherapistsCount} ${
                  kpis.availableTherapistsCount === 1 ? 'therapist' : 'therapists'
                } available now`,
                `${kpis.availableTherapistsCount} أخصائيين متاحين الآن`
              )}
            </span>
          </div>
        </article>

        {/* Card 2: Waiting Queue */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2.5px] bg-[#C9A85C]"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                {tx('Waiting Queue', 'قائمة الانتظار')}
              </p>
              <p className="mt-2 font-mono-data ltr-isolate text-[1.75rem] leading-none font-bold tracking-tight text-[#101D31] dark:text-[#F4F6FA]">
                {kpis.waitingQueueCount}
              </p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FBF6E9] text-[#A47D27] dark:bg-[#C9A85C]/20 dark:text-[#E7CA7E]"
            >
              <Clock className="h-[18px] w-[18px]" />
            </div>
          </div>
          <div className="mt-4">
            <span className="inline-flex items-center rounded-lg bg-[#FBF6E9] px-2.5 py-1 text-[11.5px] font-medium text-[#9A7422] dark:bg-[#C9A85C]/20 dark:text-[#E7CA7E]">
              {kpis.waitingQueueCount > 0
                ? tx('Patients awaiting therapist', 'مرضى بانتظار الأخصائي')
                : tx('No patients waiting', 'لا يوجد مرضى بالانتظار')}
            </span>
          </div>
        </article>

        {/* Card 3: Active Sessions */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2.5px] bg-[#168C83]"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                {tx('Active Sessions', 'الجلسات النشطة')}
              </p>
              <p className="mt-2 font-mono-data ltr-isolate text-[1.75rem] leading-none font-bold tracking-tight text-[#101D31] dark:text-[#F4F6FA]">
                {kpis.activeSessionsCount}
              </p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E7F5F3] text-[#168C83] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]"
            >
              <Activity className="h-[18px] w-[18px]" />
            </div>
          </div>
          <div className="mt-4">
            <span className="inline-flex items-center rounded-lg bg-[#E7F5F3] px-2.5 py-1 text-[11.5px] font-medium text-[#11746C] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]">
              {tx(
                `${kpis.occupiedRoomsCount}/${kpis.totalTreatmentRooms} treatment rooms occupied`,
                `${kpis.occupiedRoomsCount}/${kpis.totalTreatmentRooms} غرف علاج مشغولة`
              )}
            </span>
          </div>
        </article>

        {/* Card 4: Completed Sessions */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2.5px] bg-[#1E293B] dark:bg-[#64748B]"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                {tx('Completed Sessions', 'الجلسات المكتملة')}
              </p>
              <p className="mt-2 font-mono-data ltr-isolate text-[1.75rem] leading-none font-bold tracking-tight text-[#101D31] dark:text-[#F4F6FA]">
                {kpis.completedSessionsCount}
              </p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#334155] dark:bg-white/10 dark:text-[#CBD5E1]"
            >
              <CheckCircle2 className="h-[18px] w-[18px]" />
            </div>
          </div>
          <div className="mt-4">
            <span className="inline-flex items-center rounded-lg bg-[#F1F5F9] px-2.5 py-1 text-[11.5px] font-medium text-[#475569] dark:bg-white/10 dark:text-[#CBD5E1]">
              {tx(
                `${kpis.completionRate}% completion rate (excl. cancelled)`,
                `نسبة الإنجاز ${kpis.completionRate}% (باستثناء الملغية)`
              )}
            </span>
          </div>
        </article>
      </div>
      )}

      {/* Main 2-Column Analytics Split (~60% Revenue / ~40% Top Doctors) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Revenue & Collection Summary (strictly RBAC-gated) */}
        {showFinancialSummary && revenue ? (
          <section
            aria-label={tx('Revenue & Collection Summary', 'ملخص الإيرادات والتحصيل')}
            className={`${
              hideTopDoctors ? 'xl:col-span-12' : 'xl:col-span-7'
            } flex flex-col justify-between rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]`}
          >
            {/* Card Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  aria-hidden="true"
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FA] text-[#1B355B] dark:bg-[#1B355B]/35 dark:text-[#8FB7F0]"
                >
                  <BarChart2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Revenue & Collection Summary', 'ملخص الإيرادات والتحصيل')}
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#9AA9BE]">
                    {tx(
                      `Verified collected revenue (${periodLabel}) · Excludes uncollected balances`,
                      `الإيرادات المحصلة المؤكدة (${periodLabel}) · تستثني الأرصدة غير المحصلة`
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="group"
                  aria-label={tx('Display currency', 'عملة العرض')}
                  className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-white/12 dark:bg-[#0D1A2D]"
                >
                  {(['EGP', 'USD'] as CurrencyCode[]).map((code) => {
                    const active = selectedCurrency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          manualCurrencySelectionRef.current = true;
                          setSelectedCurrency(code);
                        }}
                        className={`rounded-md px-2.5 py-1 font-mono-data text-[11.5px] font-semibold transition-colors ${
                          active
                            ? 'bg-[#101D31] text-white dark:bg-[#E7EEF7] dark:text-[#0B1524]'
                            : 'text-[#52637A] hover:text-[#101D31] dark:text-[#A9B7C9] dark:hover:text-white'
                        }`}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>

                {canOpenLedger ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('financials')}
                    className="rounded-lg border border-[#DDE4EE] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] transition-colors hover:bg-[#F8FAFC] dark:border-white/12 dark:bg-[#0F1C30] dark:text-[#E2E8F0] dark:hover:bg-[#172844]"
                  >
                    {tx('Open Ledger', 'فتح السجل المالي')}
                  </button>
                ) : null}
              </div>
            </div>

            {/* 3 Mini Financial Metric Cards */}
            <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {/* Net Collected */}
              <div className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-4 dark:border-white/8 dark:bg-[#0E1A2D]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#9AA9BE]">
                    {tx('Net Collected', 'صافي المحصل')}
                  </span>
                  <Wallet
                    aria-hidden="true"
                    className="h-4 w-4 text-[#168C83] dark:text-[#5CD3C9]"
                  />
                </div>
                <p className="mt-2 font-mono-data ltr-isolate text-[1.2rem] font-bold tracking-tight text-[#101D31] dark:text-[#F4F6FA]">
                  {formatCurrency(revenue.netCollected, selectedCurrency, locale)}
                </p>
                <p className="mt-1.5 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                  {tx('After refunds:', 'بعد المستردات:')}{' '}
                  <span
                    className={`font-mono-data ltr-isolate font-medium ${
                      revenue.refundsTotal > 0
                        ? 'text-[#C24141] dark:text-[#F87171]'
                        : 'text-[#64748B] dark:text-[#9AA9BE]'
                    }`}
                  >
                    {revenue.refundsTotal > 0 ? '-' : ''}
                    {formatCurrency(revenue.refundsTotal, selectedCurrency, locale)}
                  </span>
                </p>
              </div>

              {/* Collection Rate */}
              <div className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-4 dark:border-white/8 dark:bg-[#0E1A2D]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#9AA9BE]">
                    {tx('Collection Rate', 'معدل التحصيل')}
                  </span>
                  <span className="font-mono-data ltr-isolate text-[12.5px] font-bold text-[#168C83] dark:text-[#5CD3C9]">
                    {revenue.collectionRate}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={revenue.collectionRate}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={tx('Collection rate', 'معدل التحصيل')}
                  className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-[#E6ECF3] dark:bg-white/10"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${revenue.collectionRate}%`,
                      background:
                        'linear-gradient(90deg, #1B355B 0%, #168C83 100%)',
                    }}
                  />
                </div>
                <p className="mt-3 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                  {tx('Billed:', 'المفوتر:')}{' '}
                  <span className="font-mono-data ltr-isolate font-semibold text-[#1E293B] dark:text-[#E2E8F0]">
                    {formatCurrency(revenue.billedAmount, selectedCurrency, locale)}
                  </span>
                </p>
              </div>

              {/* Uncollected Balance */}
              <div className="rounded-xl border border-[#ECEFF4] bg-[#FAFAF8] p-4 dark:border-white/8 dark:bg-[#0E1A2D]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#5D6E85] dark:text-[#9AA9BE]">
                    {tx('Uncollected Balance', 'الرصيد غير المحصل')}
                  </span>
                  <CreditCard
                    aria-hidden="true"
                    className="h-4 w-4 text-[#C9A85C]"
                  />
                </div>
                <p className="mt-2 font-mono-data ltr-isolate text-[1.2rem] font-bold tracking-tight text-[#A47D27] dark:text-[#E7CA7E]">
                  {formatCurrency(revenue.uncollectedBalance, selectedCurrency, locale)}
                </p>
                <p className="mt-1.5 text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                  {tx(
                    `Across ${revenue.invoiceCount} invoice(s) in range`,
                    `عبر ${revenue.invoiceCount} فاتورة في الفترة`
                  )}
                </p>
              </div>
            </div>

            {/* Bottom 2 Analytics Sub-Cards */}
            <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {/* Daily Collected Revenue */}
              <div className="flex flex-col justify-between rounded-xl border border-[#ECEFF4] bg-white p-4 dark:border-white/8 dark:bg-[#0E1A2D]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-bold text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Daily Collected Revenue', 'الإيراد المحصل يومياً')}
                  </h3>
                  <span className="font-mono-data text-[11.5px] font-medium text-[#64748B] dark:text-[#9AA9BE]">
                    {selectedCurrency}
                  </span>
                </div>

                {revenue.dailySeries.length === 0 ? (
                  <div className="flex h-36 items-center justify-center text-center text-xs text-[#64748B] dark:text-[#9AA9BE]">
                    {tx(
                      `No ${selectedCurrency} collections recorded in this range.`,
                      `لا توجد تحصيلات مسجلة بعملة ${selectedCurrency} في هذه الفترة.`
                    )}
                  </div>
                ) : (() => {
                  const visibleDailySeries = revenue.dailySeries.slice(-7);
                  const visibleMax = visibleDailySeries.reduce(
                    (max, pt) => Math.max(max, pt.netAmount),
                    0
                  );
                  const isDenseSeries = visibleDailySeries.length >= 6;
                  return (
                    <div
                      role="img"
                      aria-label={tx(
                        'Daily collected revenue chart',
                        'مخطط الإيرادات المحصلة يومياً'
                      )}
                      className={`mt-4 flex h-36 items-end pb-1 ${
                        isDenseSeries ? 'gap-1.5' : 'gap-2.5'
                      } ${
                        visibleDailySeries.length <= 3 ? 'justify-center' : 'justify-between'
                      }`}
                    >
                      {visibleDailySeries.map((pt) => {
                        const ratio =
                          pt.netAmount > 0 && visibleMax > 0
                            ? Math.max(0.14, pt.netAmount / visibleMax)
                            : 0.04;
                        const heightPct = Math.round(ratio * 100);
                        return (
                          <div
                            key={pt.date}
                            title={`${pt.date}: ${formatCurrency(pt.netAmount, selectedCurrency, locale)}`}
                            className={`flex min-w-0 flex-1 flex-col items-center gap-1.5 ${
                              visibleDailySeries.length <= 3 ? 'max-w-[54px]' : ''
                            }`}
                          >
                            <span className="font-mono-data ltr-isolate text-[10.5px] font-medium text-[#475569] dark:text-[#CBD5E1] truncate max-w-full">
                              {formatCompactBarValue(pt.netAmount)}
                            </span>
                            <div className="flex h-20 w-full items-end justify-center">
                              <div
                                className={`${isDenseSeries ? 'w-6' : 'w-8'} rounded-t-md transition-[height] duration-300`}
                                style={{
                                  height: `${heightPct}%`,
                                  background:
                                    'linear-gradient(180deg, #168C83 0%, #1B355B 100%)',
                                }}
                              />
                            </div>
                            <span className="font-mono-data ltr-isolate text-[10.5px] text-[#64748B] dark:text-[#9AA9BE]">
                              {pt.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Payment Method Mix */}
              <div className="flex flex-col rounded-xl border border-[#ECEFF4] bg-white p-4 dark:border-white/8 dark:bg-[#0E1A2D]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-bold text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Payment Method Mix', 'توزيع وسائل الدفع')}
                  </h3>
                  <span className="font-mono-data ltr-isolate text-[12px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                    {formatCurrency(revenue.grossCollected, selectedCurrency, locale)}
                  </span>
                </div>

                {revenue.paymentMethodMix.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center py-10 text-center text-xs text-[#64748B] dark:text-[#9AA9BE]">
                    {tx(
                      'No payments recorded in this range.',
                      'لا توجد مدفوعات مسجلة في هذه الفترة.'
                    )}
                  </div>
                ) : (
                  <div className="mt-4 flex flex-1 flex-col gap-3.5">
                    {/* Segmented Horizontal Bar */}
                    <div
                      role="img"
                      aria-label={tx(
                        'Payment method breakdown bar',
                        'شريط توزيع وسائل الدفع'
                      )}
                      className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E6ECF3] dark:bg-white/10"
                    >
                      {revenue.paymentMethodMix.map((item, idx) => (
                        <div
                          key={item.methodKey}
                          style={{
                            width: `${Math.max(item.percentage, 2)}%`,
                            backgroundColor: getMethodColor(item.methodKey, idx),
                          }}
                          title={`${item.label}: ${item.percentage}%`}
                        />
                      ))}
                    </div>

                    {/* Itemized Method Breakdown */}
                    <ul className="space-y-2">
                      {revenue.paymentMethodMix.map((item, idx) => {
                        const displayLabel = KNOWN_PAYMENT_METHODS.has(item.label)
                          ? translatePaymentMethod(item.label as PaymentMethod, locale)
                          : item.label;
                        return (
                          <li
                            key={item.methodKey}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                                style={{
                                  backgroundColor: getMethodColor(item.methodKey, idx),
                                }}
                              />
                              <span className="truncate font-medium text-[#1E293B] dark:text-[#E2E8F0]">
                                {displayLabel}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono-data ltr-isolate">
                              <span className="font-bold text-[#101D31] dark:text-[#F4F6FA]">
                                {formatCurrency(item.amount, selectedCurrency, locale)}
                              </span>
                              <span className="text-[#64748B] dark:text-[#9AA9BE]">
                                {item.percentage}%
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : null}

        {/* Right: Top Doctors & Clinical Load */}
        {!hideTopDoctors ? (
        <section
          aria-label={tx('Top Doctors & Clinical Load', 'أبرز الأخصائيين والحمل السريري')}
          className={`${
            showFinancialSummary && revenue ? 'xl:col-span-5' : 'xl:col-span-12'
          } flex flex-col rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_3px_rgba(16,29,49,0.04)] dark:border-white/10 dark:bg-[#122036]`}
        >
          {/* Card Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                aria-hidden="true"
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FBF6E9] text-[#A47D27] dark:bg-[#C9A85C]/20 dark:text-[#E7CA7E]"
              >
                <Award className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Top Doctors & Clinical Load', 'أبرز الأخصائيين والحمل السريري')}
                </h2>
                <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#9AA9BE]">
                  {tx(
                    `Ranked by verified completed sessions (${periodLabel})`,
                    `مرتبون حسب الجلسات المكتملة المؤكدة (${periodLabel})`
                  )}
                </p>
              </div>
            </div>

            <span className="shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-mono-data ltr-isolate text-[11.5px] font-semibold text-[#475569] dark:border-white/12 dark:bg-[#0D1A2D] dark:text-[#CBD5E1]">
              {doctorLoad.readyCount}/{doctorLoad.totalTherapists}{' '}
              {tx('Ready', 'جاهز')}
            </span>
          </div>

          {/* Ranked Doctor Rows */}
          <div className="mt-4 space-y-3">
            {doctorLoad.doctors.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DDE4EE] p-6 text-center text-xs text-[#64748B] dark:border-white/10 dark:text-[#9AA9BE]">
                {tx(
                  'No practitioner profiles available for your scope.',
                  'لا توجد ملفات أخصائيين متاحة ضمن نطاق صلاحياتك.'
                )}
              </div>
            ) : (
              doctorLoad.doctors.map((item) => {
                const isTopRank = item.rank === 1;
                const statusLabel = translateTherapistLiveStatus(
                  item.therapist.status,
                  locale
                );
                const progressWidth =
                  item.completionRate > 0 ? Math.max(item.completionRate, 6) : 0;

                return (
                  <button
                    key={item.therapist.id}
                    type="button"
                    onClick={handleDoctorRowClick}
                    className={`w-full rounded-xl border p-3.5 text-start transition-colors ${
                      isTopRank
                        ? 'border-[#E6D5A7] bg-[#FDFBF4] hover:border-[#D6B978] dark:border-[#C9A85C]/40 dark:bg-[#C9A85C]/10'
                        : 'border-[#E8EDF4] bg-white hover:border-[#CBD5E1] dark:border-white/10 dark:bg-[#0F1C30] dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono-data text-[11.5px] font-bold ${
                            isTopRank
                              ? 'bg-[#F5E9C8] text-[#8E6819] dark:bg-[#C9A85C]/25 dark:text-[#F0D58C]'
                              : 'bg-[#F1F5F9] text-[#64748B] dark:bg-white/10 dark:text-[#9AA9BE]'
                          }`}
                        >
                          {item.rank}
                        </span>

                        <PractitionerAvatar
                          name={item.therapist.name}
                          initials={item.therapist.initials}
                          avatarUrl={item.therapist.avatarUrl}
                          size="md"
                        />

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13.5px] font-bold text-[#101D31] dark:text-[#F4F6FA]">
                              {item.therapist.name}
                            </span>
                            <span
                              title={statusLabel}
                              aria-label={statusLabel}
                              className={`h-2 w-2 shrink-0 rounded-full ${getTherapistStatusDotClass(
                                item.therapist.status
                              )}`}
                            />
                          </div>
                          <p className="truncate text-[11.5px] text-[#64748B] dark:text-[#9AA9BE]">
                            {item.therapist.specialty}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {item.avgPainDelta !== null ? (
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono-data ltr-isolate text-[11px] font-semibold ${
                              item.avgPainDelta <= 0
                                ? 'bg-[#E7F5F3] text-[#11746C] dark:bg-[#168C83]/20 dark:text-[#5CD3C9]'
                                : 'bg-[#FBF6E9] text-[#9A7422] dark:bg-[#C9A85C]/20 dark:text-[#E7CA7E]'
                            }`}
                          >
                            {item.avgPainDelta > 0 ? '+' : ''}
                            {item.avgPainDelta.toFixed(1)} VAS
                          </span>
                        ) : null}

                        <div className="text-end leading-tight">
                          <p className="text-[12.5px] text-[#101D31] dark:text-[#F4F6FA]">
                            <span className="font-mono-data ltr-isolate font-bold">
                              {item.completedCount}
                            </span>{' '}
                            <span className="font-normal text-[#5D6E85] dark:text-[#A9B7C9]">
                              {tx('done', 'منجز')}
                            </span>
                          </p>
                          <p className="mt-0.5 font-mono-data ltr-isolate text-[11px] text-[#64748B] dark:text-[#9AA9BE]">
                            {item.totalCount} {tx('total', 'إجمالي')}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Completion Progress Bar */}
                    <div className="mt-3 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E9EEF5] dark:bg-white/10">
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{
                            width: `${progressWidth}%`,
                            background: isTopRank
                              ? 'linear-gradient(90deg, #C9A85C 0%, #274B7A 100%)'
                              : '#274B7A',
                          }}
                        />
                      </div>
                      <span className="min-w-[34px] text-end font-mono-data ltr-isolate text-[11.5px] font-medium text-[#5D6E85] dark:text-[#A9B7C9]">
                        {item.completionRate}%
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
        ) : null}
      </div>
    </section>
  );
}
