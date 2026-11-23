import type {
  Appointment,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentTransaction,
  TreatmentSession,
} from '../types/clinic';
import { resolveInvoiceCurrency } from './clinicLogic';
import { roundCurrency } from './money';

export type DashboardRangeKey = 'week' | 'month' | 'four-months' | 'custom';

export interface DashboardRangeWindow {
  key: DashboardRangeKey;
  startDate: string;
  endDate: string;
  bucket: 'day' | 'month';
}

export interface DashboardHistogramBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  value: number;
  count: number;
}

export interface DashboardRangeSummary {
  collected: number;
  paymentCount: number;
  appointments: number;
  completedSessions: number;
  newPatients: number;
  /** Patients with recorded activity in the range who registered before it. */
  returningPatients: number;
}

const MONTH_LABELS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_LABELS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function parseIsoDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)
  ).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function endOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
}

function daysInMonth(date: Date): number {
  return endOfMonth(date).getUTCDate();
}

/** Builds an inclusive UTC date window from the supplied reference date. */
export function buildDashboardRangeWindow(
  key: DashboardRangeKey,
  referenceDate: string
): DashboardRangeWindow {
  const end = parseIsoDate(referenceDate);

  if (key === 'custom') {
    return {
      key,
      startDate: toIsoDate(end),
      endDate: toIsoDate(end),
      bucket: 'day',
    };
  }

  if (key === 'week') {
    return {
      key,
      startDate: toIsoDate(addDays(end, -6)),
      endDate: toIsoDate(end),
      bucket: 'day',
    };
  }

  if (key === 'month') {
    return {
      key,
      startDate: toIsoDate(startOfMonth(end)),
      endDate: toIsoDate(endOfMonth(end)),
      bucket: 'day',
    };
  }

  const monthStart = startOfMonth(end);
  return {
    key,
    startDate: toIsoDate(addMonths(monthStart, -3)),
    endDate: toIsoDate(end),
    bucket: 'month',
  };
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Builds an inclusive custom window without changing any stored records. */
export function buildCustomDashboardRangeWindow(
  startDate: string,
  endDate: string
): DashboardRangeWindow | null {
  if (!ISO_DATE_PATTERN.test(startDate) || !ISO_DATE_PATTERN.test(endDate)) return null;

  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;

  const normalizedStart = toIsoDate(start);
  const normalizedEnd = toIsoDate(end);
  if (normalizedStart > normalizedEnd) return null;

  return { key: 'custom', startDate: normalizedStart, endDate: normalizedEnd, bucket: 'day' };
}

export function isDateInWindow(
  date: string | undefined,
  window: DashboardRangeWindow
): boolean {
  if (!date) return false;
  const normalized = date.slice(0, 10);
  return normalized >= window.startDate && normalized <= window.endDate;
}

function emptyBucket(
  key: string,
  label: string,
  startDate: string,
  endDate: string
): DashboardHistogramBucket {
  return { key, label, startDate, endDate, value: 0, count: 0 };
}

/** Returns every bucket in the window, including zero-value buckets. */
export function buildDashboardBuckets(
  window: DashboardRangeWindow,
  locale: 'en' | 'ar' = 'en'
): DashboardHistogramBucket[] {
  if (window.bucket === 'month') {
    const buckets: DashboardHistogramBucket[] = [];
    const cursor = parseIsoDate(window.startDate);
    for (let index = 0; index < 4; index += 1) {
      const monthStart = startOfMonth(cursor);
      const monthEnd = endOfMonth(cursor);
      const monthIndex = cursor.getUTCMonth();
      const monthName = (locale === 'ar' ? MONTH_LABELS_AR : MONTH_LABELS_EN)[monthIndex];
      const year = cursor.getUTCFullYear();
      buckets.push(
        emptyBucket(
          toIsoDate(monthStart).slice(0, 7),
          locale === 'ar' ? `${monthName} ${year}` : `${monthName} ${year}`,
          toIsoDate(monthStart),
          toIsoDate(monthEnd)
        )
      );
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return buckets;
  }

  const buckets: DashboardHistogramBucket[] = [];
  const cursor = parseIsoDate(window.startDate);
  const end = parseIsoDate(window.endDate);
  while (cursor.getTime() <= end.getTime()) {
    const date = toIsoDate(cursor);
    buckets.push(emptyBucket(date, date.slice(5), date, date));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return buckets;
}

function recordCurrency(
  transaction: PaymentTransaction,
  invoicesById: Record<string, Invoice>
): CurrencyCode {
  return resolveInvoiceCurrency(invoicesById[transaction.invoiceId]) ??
    transaction.currency ??
    'EGP';
}

function bucketKeyForDate(date: string, window: DashboardRangeWindow): string {
  return window.bucket === 'month' ? date.slice(0, 7) : date.slice(0, 10);
}

/**
 * Collected-revenue histogram. Refunds, inactive currencies, and records
 * outside the window are excluded. Currency is never mixed or converted.
 */
export function buildCollectionHistogram(
  transactions: PaymentTransaction[],
  invoices: Invoice[],
  window: DashboardRangeWindow,
  currency: CurrencyCode,
  locale: 'en' | 'ar' = 'en'
): DashboardHistogramBucket[] {
  const invoicesById = Object.fromEntries(invoices.map((invoice) => [invoice.id, invoice]));
  const buckets = buildDashboardBuckets(window, locale);

  for (const transaction of transactions) {
    if (transaction.type !== 'Payment') continue;
    if (!isDateInWindow(transaction.date, window)) continue;
    if (recordCurrency(transaction, invoicesById) !== currency) continue;

    const key = bucketKeyForDate(transaction.date, window);
    const bucket = buckets.find((entry) => entry.key === key);
    if (!bucket) continue;
    bucket.value = roundCurrency(bucket.value + transaction.amount);
    bucket.count += 1;
  }

  return buckets;
}

export function buildRecordCountHistogram<T extends { date?: string }>(
  records: T[],
  window: DashboardRangeWindow,
  locale: 'en' | 'ar' = 'en'
): DashboardHistogramBucket[] {
  const buckets = buildDashboardBuckets(window, locale);

  for (const record of records) {
    if (!isDateInWindow(record.date, window)) continue;
    const key = bucketKeyForDate(record.date ?? '', window);
    const bucket = buckets.find((entry) => entry.key === key);
    if (!bucket) continue;
    bucket.value += 1;
    bucket.count += 1;
  }

  return buckets;
}

export interface RangeSummaryInput {
  appointments: Appointment[];
  sessions: TreatmentSession[];
  patients: Patient[];
  transactions: PaymentTransaction[];
  invoices: Invoice[];
  window: DashboardRangeWindow;
  currency: CurrencyCode;
}

/** All values are counted from supplied records; no estimates are generated. */
export function buildDashboardRangeSummary({
  appointments,
  sessions,
  patients,
  transactions,
  invoices,
  window,
  currency,
}: RangeSummaryInput): DashboardRangeSummary {
  const invoicesById = Object.fromEntries(invoices.map((invoice) => [invoice.id, invoice]));
  const inRangePayments = transactions.filter(
    (tx) =>
      tx.type === 'Payment' &&
      isDateInWindow(tx.date, window) &&
      recordCurrency(tx, invoicesById) === currency
  );
  const patientsById = Object.fromEntries(patients.map((patient) => [patient.id, patient]));
  const activePatientIds = new Set<string>();
  for (const appointment of appointments) {
    if (appointment.status !== 'cancelled' && isDateInWindow(appointment.date, window)) {
      activePatientIds.add(appointment.patientId);
    }
  }
  for (const session of sessions) {
    if (isDateInWindow(session.date, window)) activePatientIds.add(session.patientId);
  }
  const returningPatients = Array.from(activePatientIds).filter((patientId) => {
    const patient = patientsById[patientId];
    return Boolean(patient && patient.registeredAt.slice(0, 10) < window.startDate);
  }).length;

  return {
    collected: roundCurrency(
      inRangePayments.reduce((total, tx) => total + tx.amount, 0)
    ),
    paymentCount: inRangePayments.length,
    appointments: appointments.filter((item) => isDateInWindow(item.date, window)).length,
    completedSessions: sessions.filter(
      (item) => item.status === 'completed' && isDateInWindow(item.date, window)
    ).length,
    newPatients: patients.filter((item) => isDateInWindow(item.registeredAt, window)).length,
    returningPatients,
  };
}

export function isHistogramEmpty(buckets: DashboardHistogramBucket[]): boolean {
  return buckets.every((bucket) => bucket.value === 0 && bucket.count === 0);
}

export function bucketCount(buckets: DashboardHistogramBucket[]): number {
  return buckets.reduce((total, bucket) => total + bucket.count, 0);
}

export function formatRangeLabel(
  window: DashboardRangeWindow,
  locale: 'en' | 'ar' = 'en'
): string {
  const label = locale === 'ar' ? 'من' : 'from';
  return `${window.startDate} ${label} ${window.endDate}`;
}

export function monthDayLabel(date: Date, locale: 'en' | 'ar' = 'en'): string {
  const month = (locale === 'ar' ? MONTH_LABELS_AR : MONTH_LABELS_EN)[date.getUTCMonth()];
  return `${date.getUTCDate()} ${month}`;
}

export function daysInMonthLabel(referenceDate: string): number {
  return daysInMonth(parseIsoDate(referenceDate));
}
