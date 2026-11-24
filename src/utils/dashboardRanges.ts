import type {
  Appointment,
  AppointmentStatus,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentTransaction,
  Therapist,
  TreatmentRoom,
  TreatmentSession,
} from '../types/clinic';
import { formatHourTime, resolveInvoiceCurrency } from './clinicLogic';
import { CLINIC_DAY_END_HOUR, CLINIC_DAY_START_HOUR } from './calendar';
import { addCurrency, roundCurrency, subtractCurrency } from './money';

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

const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'scheduled',
  'confirmed',
  'late',
  'checked-in',
  'waiting',
  'in-session',
  'completed',
  'cancelled',
];

export interface AppointmentOutcomeSummary {
  total: number;
  byStatus: Record<AppointmentStatus, number>;
  /** Appointments that reached check-in or a later lifecycle stage. */
  attended: number;
  attendanceRate: number;
  cancellations: number;
  cancellationRate: number;
}

/** Counts recorded appointment outcomes in a range without deriving new states. */
export function buildAppointmentOutcomeSummary(
  appointments: Appointment[],
  window: DashboardRangeWindow
): AppointmentOutcomeSummary {
  const byStatus = Object.fromEntries(
    APPOINTMENT_STATUSES.map((status) => [status, 0])
  ) as Record<AppointmentStatus, number>;

  let total = 0;
  for (const appointment of appointments) {
    if (!isDateInWindow(appointment.date, window)) continue;
    byStatus[appointment.status] += 1;
    total += 1;
  }

  const attended =
    byStatus['checked-in'] +
    byStatus.waiting +
    byStatus['in-session'] +
    byStatus.completed;
  const scheduledTotal = total - byStatus.cancelled;

  return {
    total,
    byStatus,
    attended,
    attendanceRate: scheduledTotal ? Math.round((attended / scheduledTotal) * 100) : 0,
    cancellations: byStatus.cancelled,
    cancellationRate: total ? Math.round((byStatus.cancelled / total) * 100) : 0,
  };
}

/** Appointment counts by clinic opening hour, including empty hours. */
export function buildAppointmentHourHistogram(
  appointments: Appointment[],
  window: DashboardRangeWindow
): DashboardHistogramBucket[] {
  const buckets: DashboardHistogramBucket[] = [];
  for (let hour = CLINIC_DAY_START_HOUR; hour < CLINIC_DAY_END_HOUR; hour += 1) {
    buckets.push({
      key: `hour-${hour}`,
      label: formatHourTime(hour),
      startDate: window.startDate,
      endDate: window.endDate,
      value: 0,
      count: 0,
    });
  }

  for (const appointment of appointments) {
    if (appointment.status === 'cancelled' || !isDateInWindow(appointment.date, window)) {
      continue;
    }
    const key = `hour-${Math.floor(appointment.startHour)}`;
    const bucket = buckets.find((entry) => entry.key === key);
    if (!bucket) continue;
    bucket.value += 1;
    bucket.count += 1;
  }

  return buckets;
}

export interface RoomOpenCapacity {
  room: TreatmentRoom;
  capacityMinutes: number;
  bookedMinutes: number;
  freeMinutes: number;
  utilizationRate: number;
}

export interface OpenCapacitySummary {
  totalCapacityMinutes: number;
  bookedMinutes: number;
  freeMinutes: number;
  utilizationRate: number;
  byRoom: RoomOpenCapacity[];
}

function mergeMinutes(
  intervals: Array<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/**
 * Unbooked minutes on room-days that actually have recorded appointments.
 * Overlapping appointments are merged so the same minute is never counted
 * twice. This is schedule capacity, not staff availability or a booking offer.
 */
export function buildOpenCapacitySummary(
  appointments: Appointment[],
  window: DashboardRangeWindow
): OpenCapacitySummary {
  const dayStartMinutes = CLINIC_DAY_START_HOUR * 60;
  const dayEndMinutes = CLINIC_DAY_END_HOUR * 60;
  const dayMinutes = dayEndMinutes - dayStartMinutes;
  const roomDays = new Map<
    string,
    { room: TreatmentRoom; date: string; intervals: Array<{ start: number; end: number }> }
  >();

  for (const appointment of appointments) {
    if (appointment.status === 'cancelled' || !isDateInWindow(appointment.date, window)) {
      continue;
    }
    const rawStart = appointment.startHour * 60;
    const start = Math.max(dayStartMinutes, rawStart);
    const end = Math.min(dayEndMinutes, rawStart + appointment.durationMinutes);
    if (end <= start) continue;

    const key = `${appointment.date}|${appointment.room}`;
    const entry = roomDays.get(key) ?? {
      room: appointment.room,
      date: appointment.date,
      intervals: [],
    };
    entry.intervals.push({ start, end });
    roomDays.set(key, entry);
  }

  const byRoomMap = new Map<
    TreatmentRoom,
    { days: Set<string>; bookedMinutes: number }
  >();
  for (const entry of roomDays.values()) {
    const booked = mergeMinutes(entry.intervals).reduce(
      (total, interval) => total + (interval.end - interval.start),
      0
    );
    const room = byRoomMap.get(entry.room) ?? { days: new Set<string>(), bookedMinutes: 0 };
    room.days.add(entry.date);
    room.bookedMinutes += booked;
    byRoomMap.set(entry.room, room);
  }

  const byRoom = Array.from(byRoomMap.entries())
    .map(([room, data]) => {
      const capacity = data.days.size * dayMinutes;
      const freeMinutes = Math.max(0, capacity - data.bookedMinutes);
      return {
        room,
        capacityMinutes: capacity,
        bookedMinutes: data.bookedMinutes,
        freeMinutes,
        utilizationRate: capacity ? Math.round((data.bookedMinutes / capacity) * 100) : 0,
      };
    })
    .sort((a, b) => b.utilizationRate - a.utilizationRate);

  const totalCapacityMinutes = byRoom.reduce(
    (total, room) => total + room.capacityMinutes,
    0
  );

  return {
    totalCapacityMinutes,
    bookedMinutes: byRoom.reduce((total, room) => total + room.bookedMinutes, 0),
    freeMinutes: byRoom.reduce((total, room) => total + room.freeMinutes, 0),
    utilizationRate: totalCapacityMinutes
      ? Math.round(
          (byRoom.reduce((total, room) => total + room.bookedMinutes, 0) /
            totalCapacityMinutes) *
            100
        )
      : 0,
    byRoom,
  };
}

export interface DoctorPerformanceInput {
  therapists: Therapist[];
  sessions: TreatmentSession[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  window: DashboardRangeWindow;
  currency: CurrencyCode;
}

export interface DoctorPerformanceEntry {
  therapistId: string;
  name: string;
  completedSessions: number;
  invoicedSales: number;
  collected: number;
  refunds: number;
  netRecorded: number;
  outstanding: number;
  hasLinkedFinancialData: boolean;
}

export interface DoctorPerformanceSummary {
  entries: DoctorPerformanceEntry[];
  /** In-range invoices that cannot be attributed without inventing a link. */
  excludedInvoiceCount: number;
}

/**
 * Per-doctor figures are attributed only through recorded session links.
 * Invoices without a linked session are counted as excluded, never reassigned.
 */
export function buildDoctorPerformanceSummary({
  therapists,
  sessions,
  invoices,
  transactions,
  window,
  currency,
}: DoctorPerformanceInput): DoctorPerformanceSummary {
  const therapistIds = new Set(therapists.map((therapist) => therapist.id));
  const sessionsById = new Map(sessions.map((session) => [session.id, session]));
  const invoicesById = Object.fromEntries(invoices.map((invoice) => [invoice.id, invoice]));
  const inRangeInvoices = invoices.filter(
    (invoice) =>
      isDateInWindow(invoice.issuedDate, window) && resolveInvoiceCurrency(invoice) === currency
  );

  const therapistByInvoice = new Map<string, string>();
  let excludedInvoiceCount = 0;
  for (const invoice of inRangeInvoices) {
    const therapistId = invoice.sessionId
      ? sessionsById.get(invoice.sessionId)?.therapistId
      : undefined;
    if (!therapistId || !therapistIds.has(therapistId)) {
      excludedInvoiceCount += 1;
      continue;
    }
    therapistByInvoice.set(invoice.id, therapistId);
  }

  const invoiceIdsByTherapist = new Map<string, Set<string>>();
  for (const [invoiceId, therapistId] of therapistByInvoice) {
    const ids = invoiceIdsByTherapist.get(therapistId) ?? new Set<string>();
    ids.add(invoiceId);
    invoiceIdsByTherapist.set(therapistId, ids);
  }

  const entries = therapists.map((therapist) => {
    const invoiceIds = invoiceIdsByTherapist.get(therapist.id) ?? new Set<string>();
    const attributedInvoices = inRangeInvoices.filter((invoice) => invoiceIds.has(invoice.id));
    const activeInvoices = attributedInvoices.filter((invoice) => invoice.status !== 'Refunded');
    const attributedTransactions = transactions.filter(
      (transaction) =>
        invoiceIds.has(transaction.invoiceId) &&
        isDateInWindow(transaction.date, window) &&
        recordCurrency(transaction, invoicesById) === currency
    );

    const invoicedSales = activeInvoices.reduce(
      (total, invoice) => addCurrency(total, invoice.totalAmount),
      0
    );
    const outstanding = activeInvoices.reduce(
      (total, invoice) =>
        addCurrency(total, Math.max(0, invoice.totalAmount - invoice.paidAmount)),
      0
    );
    const collected = attributedTransactions
      .filter((transaction) => transaction.type === 'Payment')
      .reduce((total, transaction) => addCurrency(total, transaction.amount), 0);
    const refunds = attributedTransactions
      .filter((transaction) => transaction.type === 'Refund')
      .reduce((total, transaction) => addCurrency(total, transaction.amount), 0);

    return {
      therapistId: therapist.id,
      name: therapist.name,
      completedSessions: sessions.filter(
        (session) =>
          session.therapistId === therapist.id &&
          session.status === 'completed' &&
          isDateInWindow(session.date, window)
      ).length,
      invoicedSales: roundCurrency(invoicedSales),
      collected: roundCurrency(collected),
      refunds: roundCurrency(refunds),
      netRecorded: roundCurrency(subtractCurrency(collected, refunds)),
      outstanding: roundCurrency(outstanding),
      hasLinkedFinancialData:
        invoicedSales > 0 || collected > 0 || refunds > 0 || outstanding > 0,
    };
  });

  entries.sort(
    (a, b) =>
      b.collected - a.collected ||
      b.invoicedSales - a.invoicedSales ||
      a.name.localeCompare(b.name)
  );

  return { entries, excludedInvoiceCount };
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
