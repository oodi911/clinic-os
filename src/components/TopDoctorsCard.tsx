import { useId, useMemo, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import type { CurrencyCode, Therapist } from '../types/clinic';
import type { DoctorPerformanceEntry } from '../utils/dashboardRanges';
import {
  buildTopDoctorsChartEntries,
  TOP_DOCTORS_COLORS,
  type TopDoctorsMetric,
} from '../utils/topDoctorsChart';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Money,
} from './ui';

/**
 * Owner-only Top Doctors analytics card.
 *
 * All figures come from `DoctorPerformanceEntry` records produced by the
 * existing `buildDoctorPerformanceSummary` selector. This component only
 * ranks, colours and presents those already-calculated values; it never
 * re-attributes revenue, invents performance, or changes financial data.
 */

export interface TopDoctorsCardProps {
  /** Doctor performance entries for the active dashboard range. */
  entries: DoctorPerformanceEntry[];
  /** Full therapist roster, used only for stable legend colours. */
  therapists: Therapist[];
  currency: CurrencyCode;
  rangeLabel: string;
}

const PIE_CENTER = 100;
const PIE_RADIUS = 84;

function formatPercentage(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
}

export function TopDoctorsCard({
  entries,
  therapists,
  currency,
  rangeLabel,
}: TopDoctorsCardProps) {
  const { locale, tx } = useI18n();
  const [metric, setMetric] = useState<TopDoctorsMetric>('revenue');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const colorByTherapist = useMemo(() => {
    const sorted = [...therapists].sort((a, b) => a.id.localeCompare(b.id));
    return new Map(
      sorted.map((therapist, index) => [
        therapist.id,
        TOP_DOCTORS_COLORS[index % TOP_DOCTORS_COLORS.length],
      ])
    );
  }, [therapists]);

  const chartEntries = useMemo(
    () => buildTopDoctorsChartEntries(entries, metric, colorByTherapist),
    [entries, metric, colorByTherapist]
  );

  const activeId = hoveredId ?? pinnedId;
  const activeEntry = chartEntries.find((entry) => entry.id === activeId) ?? null;

  const metricLabel =
    metric === 'revenue'
      ? tx('Revenue', 'الإيرادات')
      : tx('Completed Sessions', 'الجلسات المكتملة');

  const formatValue = (value: number): string =>
    metric === 'revenue'
      ? formatCurrency(value, currency, locale)
      : `${value} ${tx('sessions', 'جلسات')}`;

  const chartDescription = chartEntries.length
    ? chartEntries
        .map(
          (entry) =>
            `${entry.name}: ${formatValue(entry.value)}, ${formatPercentage(entry.percentage)}%`
        )
        .join('; ')
    : tx('No recorded values in the selected range.', 'لا توجد قيم مسجلة في الفترة المحددة.');

  const switchMetric = (next: TopDoctorsMetric) => {
    setMetric(next);
    setHoveredId(null);
    setPinnedId(null);
  };

  const toggleSlice = (id: string) => {
    setHoveredId(null);
    setPinnedId((current) => (current === id ? null : id));
  };

  return (
    <Card className="h-full">
      <CardHeader className="gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="min-w-0">
          <CardTitle>{tx('Top Doctors', 'أفضل الأخصائيين')}</CardTitle>
          <CardDescription>
            {tx(`${metricLabel} · ${rangeLabel}`, `${metricLabel} · ${rangeLabel}`)}
          </CardDescription>
        </div>
        <div
          role="group"
          aria-label={tx('Top Doctors metric', 'مقياس أفضل الأخصائيين')}
          className="flex shrink-0 items-center gap-1 rounded-control border border-line bg-canvas p-1"
        >
          <button
            type="button"
            aria-pressed={metric === 'revenue'}
            data-active={metric === 'revenue' ? 'true' : undefined}
            onClick={() => switchMetric('revenue')}
            className={`typo-btn typo-label rounded-[6px] px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
              metric === 'revenue'
                ? 'bg-primary text-white'
                : 'text-ink-muted hover:bg-surface hover:text-ink'
            }`}
          >
            {tx('Revenue', 'الإيرادات')}
          </button>
          <button
            type="button"
            aria-pressed={metric === 'sessions'}
            data-active={metric === 'sessions' ? 'true' : undefined}
            onClick={() => switchMetric('sessions')}
            className={`typo-btn typo-label rounded-[6px] px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
              metric === 'sessions'
                ? 'bg-primary text-white'
                : 'text-ink-muted hover:bg-surface hover:text-ink'
            }`}
          >
            {tx('Completed Sessions', 'الجلسات المكتملة')}
          </button>
        </div>
      </CardHeader>

      <CardContent className="px-3 py-3 sm:px-4">
        {chartEntries.length === 0 ? (
          <EmptyState
            icon={<Stethoscope className="h-5 w-5" />}
            title={tx('No doctor data in this range', 'لا توجد بيانات أخصائيين في هذه الفترة')}
            description={
              metric === 'revenue'
                ? tx(
                    'No collected, session-linked payments were recorded in this range. Uncollected balances are never estimated.',
                    'لا توجد مدفوعات محصلة مرتبطة بجلسات في هذه الفترة. لا تُقدَّر الأرصدة غير المحصلة.'
                  )
                : tx(
                    'No completed sessions were recorded in this range. Cancelled sessions are excluded.',
                    'لا توجد جلسات مكتملة مسجلة في هذه الفترة. تُستبعد الجلسات الملغية.'
                  )
            }
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            <div className="w-[112px] shrink-0 px-1 py-1 sm:w-[124px]">
              <svg
                viewBox="0 0 200 200"
                className="h-auto w-full overflow-visible"
                role="img"
                aria-labelledby={`${titleId} ${descriptionId}`}
                onMouseLeave={() => setHoveredId(null)}
              >
                <title id={titleId}>
                  {tx(`Top Doctors by ${metricLabel}`, `أفضل الأخصائيين حسب ${metricLabel}`)}
                </title>
                <desc id={descriptionId}>{chartDescription}</desc>
                <circle
                  cx={PIE_CENTER}
                  cy={PIE_CENTER}
                  r={PIE_RADIUS}
                  fill="none"
                  stroke="var(--color-line)"
                  strokeWidth="1"
                />
                {chartEntries.map((entry) => {
                  const valueLabel = formatValue(entry.value);
                  const percentageLabel = formatPercentage(entry.percentage);
                  return (
                    <path
                      key={entry.id}
                      d={entry.path}
                      fill={entry.color}
                      className="top-doctors-slice"
                      data-active={activeId === entry.id ? 'true' : undefined}
                      data-dimmed={activeId && activeId !== entry.id ? 'true' : undefined}
                      role="button"
                      tabIndex={0}
                      aria-label={`${entry.name}: ${valueLabel}, ${percentageLabel}%`}
                      onMouseEnter={() => setHoveredId(entry.id)}
                      onFocus={() => setHoveredId(entry.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={() => toggleSlice(entry.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          toggleSlice(entry.id);
                        }
                      }}
                    />
                  );
                })}
              </svg>
            </div>

            <div
              className="flex h-[40px] w-full max-w-[260px] items-center justify-center"
              aria-live="polite"
            >
              {activeEntry ? (
                <div
                  className="glass-floating chart-tooltip flex w-full items-center justify-between gap-2 px-2 py-1.5"
                  role="status"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-[3px] ring-1 ring-line"
                      style={{ backgroundColor: activeEntry.color }}
                    />
                    <span className="typo-label truncate text-ink">{activeEntry.name}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="typo-label font-mono-data ltr-isolate text-ink">
                      {metric === 'revenue' ? (
                        <Money
                          amount={activeEntry.value}
                          currency={currency}
                          locale={locale}
                        />
                      ) : (
                        `${activeEntry.value} ${tx('sessions', 'جلسات')}`
                      )}
                    </span>
                    <span className="typo-helper font-mono-data ltr-isolate text-ink-muted">
                      {formatPercentage(activeEntry.percentage)}%
                    </span>
                  </span>
                </div>
              ) : (
                <p className="typo-helper text-center text-ink-faint">
                  {tx(
                    'Hover or tap a slice for details',
                    'مرّر المؤشر أو اضغط على جزء لعرض التفاصيل'
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
