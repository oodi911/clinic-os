import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  CreditCard,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { CurrencyCode } from '../types/clinic';
import { DashboardAnalyticsSnapshot } from '../utils/dashboardMetrics';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import { PractitionerAvatar } from './PractitionerAvatar';
import { translateTherapistLiveStatus } from '../i18n/translations';

interface DashboardAnalyticsProps {
  analytics: DashboardAnalyticsSnapshot;
  canViewFinancials: boolean;
  activeCurrency: CurrencyCode;
  onOpenFinancials?: () => void;
  onOpenSessions?: () => void;
}

const METHOD_BAR_COLORS = [
  'bg-[#294F7F]',
  'bg-[#168C83]',
  'bg-[#D6B978]',
  'bg-[#5279A8]',
  'bg-[#176B67]',
];

export function DashboardAnalytics({
  analytics,
  canViewFinancials,
  activeCurrency,
  onOpenFinancials,
  onOpenSessions,
}: DashboardAnalyticsProps) {
  const { locale, tx } = useI18n();
  const [userSelectedCurrency, setUserSelectedCurrency] =
    useState<CurrencyCode | null>(null);

  const egp = analytics.financials.EGP;
  const usd = analytics.financials.USD;

  const hasUsdData =
    usd.grossPayments > 0 || usd.billedTotal > 0 || usd.refundsTotal > 0;
  const hasEgpData =
    egp.grossPayments > 0 || egp.billedTotal > 0 || egp.refundsTotal > 0;

  // Smart default: prefer clinic activeCurrency if it has data, else show the populated ledger (never mix currencies)
  const selectedCurrency: CurrencyCode =
    userSelectedCurrency ??
    (activeCurrency === 'EGP'
      ? hasEgpData || !hasUsdData
        ? 'EGP'
        : 'USD'
      : hasUsdData || !hasEgpData
        ? 'USD'
        : 'EGP');
  const setSelectedCurrency = (curr: CurrencyCode) => setUserSelectedCurrency(curr);

  const currentFin = selectedCurrency === 'USD' ? usd : egp;

  const maxDailyNet = useMemo(() => {
    const vals = currentFin.dailySeries.map((d) => Math.max(0, d.net));
    return Math.max(1, ...vals);
  }, [currentFin.dailySeries]);

  const maxDoctorHandled = useMemo(() => {
    return Math.max(1, ...analytics.topDoctors.map((d) => d.totalHandled));
  }, [analytics.topDoctors]);

  const rangeBadgeLabel =
    analytics.range === 'today'
      ? tx('Today', 'اليوم')
      : analytics.range === 'month'
        ? tx('This Month', 'هذا الشهر')
        : tx('All Recorded Data', 'كل البيانات المسجلة');

  return (
    <section
      aria-label={tx('Executive Clinic Analytics', 'تحليلات أداء العيادة')}
      className="grid grid-cols-1 gap-5 xl:grid-cols-12"
    >
      {/* Left Analytical Column: Revenue Summary (Financial Roles) OR Clinical Outcomes (Therapist Role) */}
      {canViewFinancials ? (
        <div className="glass-surface rounded-2xl p-5 xl:col-span-7 flex flex-col justify-between gap-5">
          {/* Card Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#294F7F]/12 text-[#294F7F] dark:bg-[#294F7F]/28 dark:text-[#C5D8F2]">
                  <BarChart3 className="h-4 w-4" />
                </div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Revenue & Collection Summary', 'ملخص الإيرادات والتحصيل الفعلي')}
                </h2>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  `Verified collected revenue (${rangeBadgeLabel}) · Excludes uncollected balances`,
                  `إيرادات محصّلة فعلياً (${rangeBadgeLabel}) · لا تشمل الأرصدة غير المحصّلة`
                )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {/* Currency Segmented Toggle (Segregated ledgers) */}
              <div
                role="group"
                aria-label={tx('Ledger currency', 'عملة التقرير')}
                className="inline-flex rounded-lg border border-[#DDE4EE] bg-[#F4F6FA] p-0.5 dark:border-white/10 dark:bg-[#0D1A2D]"
              >
                {(['EGP', 'USD'] as CurrencyCode[]).map((curr) => {
                  const isActive = selectedCurrency === curr;
                  const hasData = curr === 'EGP' ? hasEgpData : hasUsdData;
                  return (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setSelectedCurrency(curr)}
                      className={`typo-helper font-mono-data rounded-md px-2.5 py-1 font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                          : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                      }`}
                    >
                      {curr}
                      {hasData && !isActive ? ' •' : ''}
                    </button>
                  );
                })}
              </div>

              {onOpenFinancials && (
                <button
                  type="button"
                  onClick={onOpenFinancials}
                  className="typo-helper typo-btn rounded-lg border border-[#DDE4EE] bg-white px-2.5 py-1.5 font-semibold text-[#294F7F] hover:bg-[#F4F7FB] dark:border-white/10 dark:bg-white/5 dark:text-[#C5D8F2] dark:hover:bg-white/10"
                >
                  {tx('Open Ledger', 'السجل المالي')}
                </button>
              )}
            </div>
          </div>

          {/* 3 Reconciled Financial KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="flex items-center justify-between gap-2">
                <span className="typo-helper font-medium text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('Net Collected', 'صافي المحصّل')}
                </span>
                <Wallet className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
              </div>
              <div className="mt-1.5 text-xl font-bold font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                <span className="ltr-isolate">
                  {formatCurrency(currentFin.netCollectedRevenue, currentFin.currency, locale)}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#94A3B8]">
                {currentFin.refundsTotal > 0 ? (
                  <>
                    {tx('After refunds:', 'بعد الاسترداد:')}{' '}
                    <span className="font-mono-data ltr-isolate text-[#B91C1C] dark:text-[#FCA5A5]">
                      -{formatCurrency(currentFin.refundsTotal, currentFin.currency, locale)}
                    </span>
                  </>
                ) : (
                  tx(
                    `${currentFin.paymentCount} verified receipt(s)`,
                    `${currentFin.paymentCount} إيصال تحصيل موثّق`
                  )
                )}
              </p>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="flex items-center justify-between gap-2">
                <span className="typo-helper font-medium text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('Collection Rate', 'نسبة التحصيل')}
                </span>
                <span className="typo-helper font-mono-data font-semibold text-[#294F7F] dark:text-[#C5D8F2]">
                  {currentFin.collectionRatePct}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#294F7F] to-[#168C83] transition-all duration-300"
                  style={{ width: `${currentFin.collectionRatePct}%` }}
                />
              </div>
              <p className="typo-helper mt-2 text-[#52637A] dark:text-[#94A3B8]">
                {tx('Billed:', 'الفواتير:')}{' '}
                <span className="font-mono-data ltr-isolate font-medium text-[#101D31] dark:text-[#E2E8F0]">
                  {formatCurrency(currentFin.billedTotal, currentFin.currency, locale)}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="flex items-center justify-between gap-2">
                <span className="typo-helper font-medium text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('Uncollected Balance', 'الذمم غير المحصّلة')}
                </span>
                <CreditCard className="h-3.5 w-3.5 text-[#A17C2E] dark:text-[#D6B978]" />
              </div>
              <div className="mt-1.5 text-xl font-bold font-mono-data text-[#8A6920] dark:text-[#E8CF96]">
                <span className="ltr-isolate">
                  {formatCurrency(currentFin.outstandingBalance, currentFin.currency, locale)}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#94A3B8]">
                {tx(
                  `Across ${currentFin.invoiceCount} invoice(s) in range`,
                  `ضمن ${currentFin.invoiceCount} فاتورة في الفترة`
                )}
              </p>
            </div>
          </div>

          {/* Real Payment Mix & Daily Trend */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Daily Net Collected Trend (real dates only) */}
            <div className="rounded-xl border border-[#E4EAF2] bg-white/75 p-4 dark:border-white/8 dark:bg-[#0E1B2F]/60">
              <div className="flex items-center justify-between mb-3">
                <span className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Daily Collected Revenue', 'التحصيل اليومي الفعلي')}
                </span>
                <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#94A3B8]">
                  {currentFin.currency}
                </span>
              </div>

              {currentFin.dailySeries.length === 0 ? (
                <div className="flex h-28 flex-col items-center justify-center rounded-lg border border-dashed border-[#DDE4EE] text-center px-3 dark:border-white/10">
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx(
                      `No ${currentFin.currency} receipts recorded for ${rangeBadgeLabel.toLowerCase()}.`,
                      `لا توجد تحصيلات بعملة ${currentFin.currency} خلال هذه الفترة.`
                    )}
                  </p>
                </div>
              ) : (
                <div className="flex h-28 items-end gap-2.5 pt-2">
                  {currentFin.dailySeries.slice(-7).map((pt) => {
                    const heightPct = Math.max(
                      12,
                      Math.round((Math.max(0, pt.net) / maxDailyNet) * 100)
                    );
                    return (
                      <div
                        key={pt.date}
                        className="flex flex-1 flex-col items-center justify-end gap-1.5 h-full min-w-0"
                      >
                        <span className="typo-helper font-mono-data ltr-isolate text-[11px] font-semibold text-[#101D31] dark:text-[#E2E8F0] truncate max-w-full">
                          {pt.net >= 1000
                            ? `${(pt.net / 1000).toFixed(1)}k`
                            : Math.round(pt.net)}
                        </span>
                        <div className="w-full max-w-[34px] flex-1 flex items-end">
                          <div
                            title={`${pt.date}: ${formatCurrency(pt.net, currentFin.currency, locale)}`}
                            className="w-full rounded-t-md bg-gradient-to-t from-[#294F7F] to-[#168C83] transition-all duration-300"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="typo-helper font-mono-data ltr-isolate text-[11px] text-[#52637A] dark:text-[#94A3B8]">
                          {pt.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Payment Method Breakdown (reconciles to grossPayments) */}
            <div className="rounded-xl border border-[#E4EAF2] bg-white/75 p-4 dark:border-white/8 dark:bg-[#0E1B2F]/60">
              <div className="flex items-center justify-between mb-3">
                <span className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Payment Method Mix', 'توزيع طرق الدفع')}
                </span>
                <span className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#94A3B8]">
                  {formatCurrency(currentFin.grossPayments, currentFin.currency, locale)}
                </span>
              </div>

              {currentFin.paymentMethodMix.length === 0 ? (
                <div className="flex h-28 flex-col items-center justify-center rounded-lg border border-dashed border-[#DDE4EE] text-center px-3 dark:border-white/10">
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx(
                      'Method breakdown appears once payments are collected.',
                      'يظهر توزيع طرق الدفع عند تسجيل عمليات تحصيل.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {/* Stacked proportional bar */}
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E8EDF4] dark:bg-white/10">
                    {currentFin.paymentMethodMix.map((entry, idx) => (
                      <div
                        key={entry.methodKey}
                        className={`${METHOD_BAR_COLORS[idx % METHOD_BAR_COLORS.length]} h-full transition-all`}
                        style={{ width: `${Math.max(4, entry.percentage)}%` }}
                        title={`${locale === 'ar' ? entry.labelAr : entry.labelEn}: ${entry.percentage}%`}
                      />
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    {currentFin.paymentMethodMix.slice(0, 4).map((entry, idx) => (
                      <div
                        key={entry.methodKey}
                        className="flex items-center justify-between gap-2 typo-helper"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-xs ${METHOD_BAR_COLORS[idx % METHOD_BAR_COLORS.length]}`}
                          />
                          <span className="truncate font-medium text-[#101D31] dark:text-[#E2E8F0]">
                            {locale === 'ar' ? entry.labelAr : entry.labelEn}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono-data ltr-isolate">
                          <span className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                            {formatCurrency(entry.amount, currentFin.currency, locale)}
                          </span>
                          <span className="text-[#52637A] dark:text-[#94A3B8] w-8 text-end">
                            {entry.percentage}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Therapist Role (RBAC-isolated: Zero financial figures rendered) */
        <div className="glass-surface rounded-2xl p-5 xl:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#168C83]/14 text-[#168C83] dark:bg-[#168C83]/25 dark:text-[#75C5B4]">
                  <Activity className="h-4 w-4" />
                </div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Clinical Outcomes & Throughput', 'المؤشرات السريرية والأداء')}
                </h2>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  `Verified session metrics (${rangeBadgeLabel}) · Cancelled excluded`,
                  `مؤشرات الجلسات الموثّقة (${rangeBadgeLabel}) · باستثناء الملغاة`
                )}
              </p>
            </div>
            {onOpenSessions && (
              <button
                type="button"
                onClick={onOpenSessions}
                className="typo-helper typo-btn rounded-lg border border-[#DDE4EE] bg-white px-2.5 py-1.5 font-semibold text-[#176B67] hover:bg-[#EBF6F4] dark:border-white/10 dark:bg-white/5 dark:text-[#75C5B4]"
              >
                {tx('Sessions', 'الجلسات')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="flex items-center gap-1.5 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#168C83]" />
                <span>{tx('Completion Rate', 'نسبة الإنجاز')}</span>
              </div>
              <div className="mt-2 text-2xl font-bold font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                {analytics.clinical.completionRatePct}%
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-[#168C83]"
                  style={{ width: `${analytics.clinical.completionRatePct}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="flex items-center gap-1.5 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                <TrendingDown className="h-3.5 w-3.5 text-[#294F7F] dark:text-[#93B8E8]" />
                <span>{tx('Avg. Pain Delta', 'تحسن الألم (VAS)')}</span>
              </div>
              <div className="mt-2 text-2xl font-bold font-mono-data text-[#176B67] dark:text-[#75C5B4]">
                <span className="ltr-isolate">
                  {analytics.clinical.avgPainReduction !== null
                    ? `${analytics.clinical.avgPainReduction > 0 ? '-' : ''}${Math.abs(analytics.clinical.avgPainReduction).toFixed(1)}`
                    : '—'}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#94A3B8]">
                {analytics.clinical.painSampleCount > 0
                  ? tx(
                      `From ${analytics.clinical.painSampleCount} documented session(s)`,
                      `من ${analytics.clinical.painSampleCount} جلسة موثّقة`
                    )
                  : tx('No completed VAS pairs yet', 'لا توجد قياسات ألم مكتملة بعد')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[#DDE4EE] bg-[#F4F7FB] px-3.5 py-2.5 typo-helper text-[#294F7F] dark:border-white/10 dark:bg-[#162740] dark:text-[#C5D8F2]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {tx(
                'Clinical Workspace Mode — Financial ledgers are isolated to Owner, Admin, and Front Desk roles.',
                'وضع العمل السريري — السجلات المالية معزولة لصلاحيات المالك والإدارة والاستقبال فقط.'
              )}
            </span>
          </div>
        </div>
      )}

      {/* Right Analytical Column: Top Doctors / Practitioners Performance Card */}
      <div
        className={`glass-surface rounded-2xl p-5 flex flex-col justify-between gap-4 ${
          canViewFinancials ? 'xl:col-span-5' : 'xl:col-span-7'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D6B978]/20 text-[#8A6920] dark:bg-[#D6B978]/20 dark:text-[#E8CF96]">
                <Award className="h-4 w-4" />
              </div>
              <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {tx('Top Doctors & Clinical Load', 'أبرز الأطباء والأخصائيين')}
              </h2>
            </div>
            <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                `Ranked by verified completed sessions (${rangeBadgeLabel})`,
                `مرتبون حسب الجلسات المكتملة الموثّقة (${rangeBadgeLabel})`
              )}
            </p>
          </div>
          <span className="typo-helper rounded-lg border border-[#DDE4EE] bg-[#F8F7F4] px-2.5 py-1 font-medium text-[#52637A] dark:border-white/10 dark:bg-[#0E1B2F] dark:text-[#B8C4D5]">
            {tx(
              `${analytics.clinical.availableTherapistsCount}/${analytics.clinical.totalTherapistsCount} Ready`,
              `${analytics.clinical.availableTherapistsCount}/${analytics.clinical.totalTherapistsCount} متاح`
            )}
          </span>
        </div>

        {analytics.topDoctors.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-[#DDE4EE] p-6 text-center dark:border-white/10">
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx('No practitioner records found.', 'لا توجد بيانات أخصائيين مسجلة.')}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {analytics.topDoctors.map((doc, index) => {
              const isTopRanked = index === 0 && doc.completedSessions > 0;
              const workloadPct = Math.max(
                doc.totalHandled > 0 ? 10 : 0,
                Math.round((doc.totalHandled / maxDoctorHandled) * 100)
              );
              const statusDotColor =
                doc.status === 'available'
                  ? 'bg-[#168C83]'
                  : doc.status === 'in-session'
                    ? 'bg-[#294F7F]'
                    : doc.status === 'home-visit'
                      ? 'bg-[#D6B978]'
                      : 'bg-[#94A3B8]';

              return (
                <div
                  key={doc.therapistId}
                  className={`rounded-xl border px-3.5 py-3 transition-colors ${
                    isTopRanked
                      ? 'border-[#D6B978]/55 bg-[#FDFBF5] dark:border-[#D6B978]/35 dark:bg-[#19283F]'
                      : 'border-[#E6ECF4] bg-white/75 dark:border-white/8 dark:bg-[#0E1B2F]/65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`typo-helper font-mono-data flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-bold ${
                          isTopRanked
                            ? 'bg-[#D6B978]/25 text-[#7A5B14] dark:bg-[#D6B978]/25 dark:text-[#F0D99F]'
                            : 'bg-[#EEF2F7] text-[#52637A] dark:bg-white/10 dark:text-[#B8C4D5]'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <PractitionerAvatar
                        name={doc.name}
                        initials={doc.initials}
                        avatarUrl={doc.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                            {doc.name}
                          </span>
                          <span
                            title={translateTherapistLiveStatus(doc.status, locale)}
                            className={`h-2 w-2 shrink-0 rounded-full ${statusDotColor}`}
                          />
                        </div>
                        <p className="typo-helper text-[#52637A] dark:text-[#94A3B8] truncate">
                          {doc.specialty}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-end">
                      {doc.avgPainReduction !== null && (
                        <span
                          title={tx('Average VAS pain reduction', 'متوسط تحسن درجة الألم')}
                          className="typo-helper font-mono-data ltr-isolate hidden sm:inline-flex items-center rounded-md bg-[#E9F5F2] px-2 py-0.5 font-semibold text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
                        >
                          -{doc.avgPainReduction.toFixed(1)} VAS
                        </span>
                      )}
                      <div className="text-end">
                        <div className="typo-label font-mono-data font-bold text-[#101D31] dark:text-[#F4F6FA]">
                          <span className="ltr-isolate">{doc.completedSessions}</span>{' '}
                          <span className="typo-helper font-normal text-[#52637A] dark:text-[#94A3B8]">
                            {tx('done', 'مكتملة')}
                          </span>
                        </div>
                        <div className="typo-helper font-mono-data text-[#52637A] dark:text-[#94A3B8]">
                          {tx(
                            `${doc.totalHandled} total`,
                            `${doc.totalHandled} إجمالي`
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Proportional Clinical Load Bar */}
                  <div className="mt-2.5 flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EDF4] dark:bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isTopRanked
                            ? 'bg-gradient-to-r from-[#D6B978] to-[#294F7F]'
                            : 'bg-[#294F7F]'
                        }`}
                        style={{ width: `${workloadPct}%` }}
                      />
                    </div>
                    <span className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#94A3B8] w-9 text-end">
                      {doc.completionRatePct}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
