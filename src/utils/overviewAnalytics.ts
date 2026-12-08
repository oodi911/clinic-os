import type {
  Appointment,
  CashCustodyAccount,
  CashHandover,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentTransaction,
  StaffUser,
  Therapist,
  TreatmentPlan,
  TreatmentRoom,
  TreatmentSession,
} from '../types/clinic';
import {
  getAppointmentPresentation,
  getOperationalNow,
} from './appointmentStatus';
import { fromCents, toCents } from './money';

export type OverviewPeriod = 'today' | 'month' | 'all';

export interface OverviewKpiSummary {
  appointmentsCount: number;
  availableTherapistsCount: number;
  waitingQueueCount: number;
  activeSessionsCount: number;
  occupiedRoomsCount: number;
  totalTreatmentRooms: number;
  completedSessionsCount: number;
  nonCancelledCount: number;
  completionRate: number;
}

export interface OverviewDailyRevenuePoint {
  date: string;
  label: string;
  netAmount: number;
  grossAmount: number;
  refundAmount: number;
}

export interface OverviewPaymentMixItem {
  methodKey: string;
  label: string;
  amount: number;
  percentage: number;
}

export interface OverviewRevenueSummary {
  currency: CurrencyCode;
  grossCollected: number;
  refundsTotal: number;
  netCollected: number;
  billedAmount: number;
  paidOnRangeInvoices: number;
  uncollectedBalance: number;
  collectionRate: number;
  invoiceCount: number;
  dailySeries: OverviewDailyRevenuePoint[];
  paymentMethodMix: OverviewPaymentMixItem[];
}

export interface OverviewDoctorLoadItem {
  therapist: Therapist;
  rank: number;
  completedCount: number;
  totalCount: number;
  completionRate: number;
  avgPainDelta: number | null;
}

export interface OverviewDoctorLoadSummary {
  readyCount: number;
  totalTherapists: number;
  doctors: OverviewDoctorLoadItem[];
}

const TOTAL_TREATMENT_ROOMS = 2;

/**
 * Returns the actual local system date formatted as YYYY-MM-DD.
 * Uses local calendar components rather than UTC to stay aligned with the
 * clinic's system clock around midnight.
 */
export function getCurrentSystemIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDateInOverviewPeriod(
  dateStr: string | undefined,
  period: OverviewPeriod,
  referenceDate: string
): boolean {
  if (!dateStr) return false;
  if (period === 'all') return true;
  if (period === 'today') return dateStr === referenceDate;
  const monthPrefix = referenceDate.slice(0, 7);
  return dateStr.startsWith(monthPrefix);
}

function resolveCurrencyForInvoice(invoice: Pick<Invoice, 'currency'>): CurrencyCode {
  return invoice.currency ?? 'USD';
}

function resolveCurrencyForTransaction(
  tx: Pick<PaymentTransaction, 'currency' | 'invoiceId'>,
  invoiceCurrencyById: Map<string, CurrencyCode>
): CurrencyCode {
  return tx.currency ?? invoiceCurrencyById.get(tx.invoiceId) ?? 'USD';
}

/**
 * Picks the initial currency for the Overview revenue panel: prefers the clinic's
 * activeCurrency when it has any recorded activity (invoices or transactions),
 * falling back to the alternate currency only when activeCurrency has zero records
 * and the alternate has real recorded records.
 */
export function resolveInitialOverviewCurrency(
  activeCurrency: CurrencyCode,
  invoices: Invoice[],
  transactions: PaymentTransaction[]
): CurrencyCode {
  const invoiceCurrencyById = new Map<string, CurrencyCode>();
  for (const inv of invoices) {
    invoiceCurrencyById.set(inv.id, resolveCurrencyForInvoice(inv));
  }

  const hasActivity = (code: CurrencyCode) =>
    invoices.some((inv) => resolveCurrencyForInvoice(inv) === code) ||
    transactions.some((tx) => resolveCurrencyForTransaction(tx, invoiceCurrencyById) === code);

  if (hasActivity(activeCurrency)) return activeCurrency;
  const alternate: CurrencyCode = activeCurrency === 'EGP' ? 'USD' : 'EGP';
  if (hasActivity(alternate)) return alternate;
  return activeCurrency;
}

/**
 * Computes the 4 top-row KPI cards from live appointments, sessions, and therapists
 * for the selected reporting period and reference date.
 */
export function computeOverviewKpis(params: {
  appointments: Appointment[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  period: OverviewPeriod;
  referenceDate: string;
}): OverviewKpiSummary {
  const { appointments, sessions, therapists, period, referenceDate } = params;

  const periodAppointments = appointments.filter((appt) =>
    isDateInOverviewPeriod(appt.date, period, referenceDate)
  );
  const periodSessions = sessions.filter((sess) =>
    isDateInOverviewPeriod(sess.date, period, referenceDate)
  );

  // Deduplicate visits linked between appointments and sessions by appointmentId/sessionId
  const linkedSessionIds = new Set<string>();
  const linkedAppointmentIds = new Set<string>();
  for (const appt of periodAppointments) {
    if (appt.sessionId) linkedSessionIds.add(appt.sessionId);
    linkedAppointmentIds.add(appt.id);
  }
  const unlinkedSessions = periodSessions.filter(
    (sess) =>
      !linkedSessionIds.has(sess.id) &&
      (!sess.appointmentId || !linkedAppointmentIds.has(sess.appointmentId))
  );

  const nonCancelledAppointments = periodAppointments.filter(
    (appt) => appt.status !== 'cancelled'
  );
  const nonCancelledUnlinkedSessions = unlinkedSessions;

  const waitingQueueCount = periodAppointments.filter(
    (appt) => appt.status === 'waiting' || appt.status === 'checked-in'
  ).length;

  const activeAppointments = periodAppointments.filter(
    (appt) => appt.status === 'in-session'
  );
  const activeUnlinkedSessions = unlinkedSessions.filter(
    (sess) => sess.status === 'in-session'
  );
  const activeSessionsCount = activeAppointments.length + activeUnlinkedSessions.length;

  const occupiedRooms = new Set<string>();
  for (const appt of activeAppointments) {
    if (appt.room === 'Room 1' || appt.room === 'Room 2') {
      occupiedRooms.add(appt.room);
    }
  }
  for (const sess of activeUnlinkedSessions) {
    if (sess.room === 'Room 1' || sess.room === 'Room 2') {
      occupiedRooms.add(sess.room);
    }
  }

  const completedSessionsById = new Set(
    periodSessions.filter((s) => s.status === 'completed').map((s) => s.id)
  );
  const completedFromAppointments = nonCancelledAppointments.filter(
    (appt) =>
      appt.status === 'completed' ||
      (appt.sessionId ? completedSessionsById.has(appt.sessionId) : false)
  ).length;
  const completedFromUnlinked = nonCancelledUnlinkedSessions.filter(
    (sess) => sess.status === 'completed'
  ).length;

  const completedSessionsCount = completedFromAppointments + completedFromUnlinked;
  const nonCancelledCount =
    nonCancelledAppointments.length + nonCancelledUnlinkedSessions.length;
  const completionRate =
    nonCancelledCount > 0
      ? Math.min(100, Math.round((completedSessionsCount / nonCancelledCount) * 100))
      : 0;

  const availableTherapistsCount = therapists.filter(
    (t) => t.status === 'available'
  ).length;

  return {
    appointmentsCount: periodAppointments.length,
    availableTherapistsCount,
    waitingQueueCount,
    activeSessionsCount,
    occupiedRoomsCount: occupiedRooms.size,
    totalTreatmentRooms: TOTAL_TREATMENT_ROOMS,
    completedSessionsCount,
    nonCancelledCount,
    completionRate,
  };
}

/**
 * Computes single-currency revenue, refund, collection rate, daily collected chart,
 * and payment method mix strictly for the selected period & currency (never mixes currencies).
 */
export function computeOverviewRevenueSummary(params: {
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  period: OverviewPeriod;
  referenceDate: string;
  currency: CurrencyCode;
}): OverviewRevenueSummary {
  const { invoices, transactions, period, referenceDate, currency } = params;

  const invoiceCurrencyById = new Map<string, CurrencyCode>();
  for (const inv of invoices) {
    invoiceCurrencyById.set(inv.id, resolveCurrencyForInvoice(inv));
  }

  const scopedInvoices = invoices.filter(
    (inv) =>
      resolveCurrencyForInvoice(inv) === currency &&
      inv.status !== 'Refunded' &&
      isDateInOverviewPeriod(inv.issuedDate, period, referenceDate)
  );

  const scopedTransactions = transactions.filter(
    (tx) =>
      resolveCurrencyForTransaction(tx, invoiceCurrencyById) === currency &&
      isDateInOverviewPeriod(tx.date, period, referenceDate)
  );

  let grossCents = 0;
  let refundsCents = 0;

  const dailyBuckets = new Map<
    string,
    { grossCents: number; refundCents: number }
  >();
  const methodCentsMap = new Map<string, { label: string; cents: number }>();

  for (const tx of scopedTransactions) {
    const cents = Math.max(0, toCents(tx.amount));
    const bucket = dailyBuckets.get(tx.date) ?? { grossCents: 0, refundCents: 0 };

    if (tx.type === 'Payment') {
      grossCents += cents;
      bucket.grossCents += cents;

      if (tx.allocations && tx.allocations.length > 0) {
        for (const alloc of tx.allocations) {
          const allocCents = Math.max(0, toCents(alloc.amount));
          if (allocCents === 0) continue;
          const key = alloc.methodCode || alloc.methodNameEn || tx.method;
          const label = alloc.methodNameEn || tx.method;
          const existing = methodCentsMap.get(key) ?? { label, cents: 0 };
          existing.cents += allocCents;
          methodCentsMap.set(key, existing);
        }
      } else if (cents > 0) {
        const key = tx.method;
        const existing = methodCentsMap.get(key) ?? { label: tx.method, cents: 0 };
        existing.cents += cents;
        methodCentsMap.set(key, existing);
      }
    } else {
      refundsCents += cents;
      bucket.refundCents += cents;
    }

    dailyBuckets.set(tx.date, bucket);
  }

  let billedCents = 0;
  let paidOnRangeInvoicesCents = 0;
  let uncollectedCents = 0;

  for (const inv of scopedInvoices) {
    const totalCents = Math.max(0, toCents(inv.totalAmount));
    const paidCents = Math.max(0, Math.min(totalCents, toCents(inv.paidAmount)));
    billedCents += totalCents;
    paidOnRangeInvoicesCents += paidCents;
    uncollectedCents += Math.max(0, totalCents - paidCents);
  }

  const netCents = grossCents - refundsCents;
  const collectionRate =
    billedCents > 0
      ? Math.min(100, Math.round((paidOnRangeInvoicesCents / billedCents) * 100))
      : netCents > 0
        ? 100
        : 0;

  const dailySeries: OverviewDailyRevenuePoint[] = Array.from(dailyBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, bucket]) => ({
      date,
      label: date.length >= 10 ? date.slice(5, 10) : date,
      netAmount: fromCents(bucket.grossCents - bucket.refundCents),
      grossAmount: fromCents(bucket.grossCents),
      refundAmount: fromCents(bucket.refundCents),
    }));

  const paymentMethodMix: OverviewPaymentMixItem[] = Array.from(methodCentsMap.entries())
    .filter(([, entry]) => entry.cents > 0)
    .sort(([, a], [, b]) => b.cents - a.cents || a.label.localeCompare(b.label))
    .map(([methodKey, entry]) => ({
      methodKey,
      label: entry.label,
      amount: fromCents(entry.cents),
      percentage:
        grossCents > 0 ? Math.round((entry.cents / grossCents) * 100) : 0,
    }));

  return {
    currency,
    grossCollected: fromCents(grossCents),
    refundsTotal: fromCents(refundsCents),
    netCollected: fromCents(netCents),
    billedAmount: fromCents(billedCents),
    paidOnRangeInvoices: fromCents(paidOnRangeInvoicesCents),
    uncollectedBalance: fromCents(uncollectedCents),
    collectionRate,
    invoiceCount: scopedInvoices.length,
    dailySeries,
    paymentMethodMix,
  };
}

/**
 * Computes doctor clinical load & ranking by verified completed sessions in the
 * selected reporting period, including real VAS pain improvement when recorded.
 */
export function computeOverviewDoctorLoad(params: {
  therapists: Therapist[];
  sessions: TreatmentSession[];
  appointments: Appointment[];
  period: OverviewPeriod;
  referenceDate: string;
}): OverviewDoctorLoadSummary {
  const { therapists, sessions, appointments, period, referenceDate } = params;

  const periodAppointments = appointments.filter(
    (appt) =>
      appt.status !== 'cancelled' &&
      isDateInOverviewPeriod(appt.date, period, referenceDate)
  );
  const periodSessions = sessions.filter((sess) =>
    isDateInOverviewPeriod(sess.date, period, referenceDate)
  );

  const items: Omit<OverviewDoctorLoadItem, 'rank'>[] = therapists.map((therapist) => {
    const docAppts = periodAppointments.filter((a) => a.therapistId === therapist.id);
    const docSessions = periodSessions.filter((s) => s.therapistId === therapist.id);

    const linkedSessionIds = new Set<string>();
    const linkedApptIds = new Set<string>();
    for (const appt of docAppts) {
      if (appt.sessionId) linkedSessionIds.add(appt.sessionId);
      linkedApptIds.add(appt.id);
    }

    const sessionById = new Map(docSessions.map((s) => [s.id, s]));
    const unlinkedSessions = docSessions.filter(
      (sess) =>
        !linkedSessionIds.has(sess.id) &&
        (!sess.appointmentId || !linkedApptIds.has(sess.appointmentId))
    );

    let completedCount = 0;
    for (const appt of docAppts) {
      const linked = appt.sessionId ? sessionById.get(appt.sessionId) : undefined;
      if (appt.status === 'completed' || linked?.status === 'completed') {
        completedCount += 1;
      }
    }
    for (const sess of unlinkedSessions) {
      if (sess.status === 'completed') {
        completedCount += 1;
      }
    }

    const totalCount = docAppts.length + unlinkedSessions.length;
    const completionRate =
      totalCount > 0 ? Math.min(100, Math.round((completedCount / totalCount) * 100)) : 0;

    // Average VAS delta (after - before) strictly from completed sessions with both scores
    const painDeltas: number[] = [];
    for (const sess of docSessions) {
      if (
        sess.status === 'completed' &&
        typeof sess.painScoreBefore === 'number' &&
        typeof sess.painScoreAfter === 'number' &&
        Number.isFinite(sess.painScoreBefore) &&
        Number.isFinite(sess.painScoreAfter)
      ) {
        painDeltas.push(sess.painScoreAfter - sess.painScoreBefore);
      }
    }
    const avgPainDelta =
      painDeltas.length > 0
        ? Math.round((painDeltas.reduce((a, b) => a + b, 0) / painDeltas.length) * 10) / 10
        : null;

    return {
      therapist,
      completedCount,
      totalCount,
      completionRate,
      avgPainDelta,
    };
  });

  const sorted = items
    .sort(
      (a, b) =>
        b.completedCount - a.completedCount ||
        b.totalCount - a.totalCount ||
        b.completionRate - a.completionRate ||
        a.therapist.name.localeCompare(b.therapist.name)
    )
    .map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));

  const readyCount = therapists.filter((t) => t.status === 'available').length;

  return {
    readyCount,
    totalTherapists: therapists.length,
    doctors: sorted,
  };
}

// ============================================================================
// Extended Overview Analytics Selectors (Clinic Operations, Financial Position,
// Clinical Performance, and Staff Summary)
// ============================================================================

export interface OverviewRoomUtilizationItem {
  room: TreatmentRoom;
  appointmentsCount: number;
  bookedMinutes: number;
  isOccupiedNow: boolean;
  activeCount: number;
  utilizationRate: number;
}

export interface OverviewPlanAlertItem {
  plan: TreatmentPlan;
  patientName: string;
  therapistName: string;
  completedCount: number;
  totalSessions: number;
  remaining: number;
  completionRate: number;
  hasUpcomingAppointment: boolean;
}

export interface OverviewClinicOperationsSummary {
  newPatientsCount: number;
  totalPatientsCount: number;
  cancelledAppointmentsCount: number;
  noShowAppointmentsCount: number;
  upcomingAppointmentsCount: number;
  upcomingAppointments: Appointment[];
  roomUtilization: OverviewRoomUtilizationItem[];
  activePlansCount: number;
  completedPlansCount: number;
  plansNearCompletion: OverviewPlanAlertItem[];
}

export interface OverviewFinancialInsights {
  currency: CurrencyCode;
  collectedTodayGross: number;
  refundsToday: number;
  collectedTodayNet: number;
  collectedMonthGross: number;
  refundsMonth: number;
  collectedMonthNet: number;
  /** Total uncollected balance across all currently open (Unpaid/Partial) invoices in this currency. */
  outstandingTotalBalance: number;
  outstandingInvoiceCount: number;
  /** Total billed amount on non-refunded invoices issued within the selected period. */
  rangeInvoicedAmount: number;
  /** Verified cash-method payment inflows in the selected period & currency. */
  cashInflow: number;
  /** Verified cash-method refund outflows in the selected period & currency. */
  cashOutflowRefunds: number;
  /** Strictly cashInflow - cashOutflowRefunds (never subtracts unverified figures). */
  netCashMovement: number;
  /** Verified internal cash handovers in the selected period & currency. */
  cashHandoversTotal: number;
  cashHandoversCount: number;
  handoverVarianceCount: number;
  openCustodyAccountsCount: number;
  /** Explicit schema truth flags — Clinic OS does not yet store expense or payroll ledgers. */
  expensesConfigured: false;
  payrollConfigured: false;
}

export interface OverviewDoctorWorkloadRow {
  therapist: Therapist;
  completedSessions: number;
  upcomingAppointments: number;
  assignedPatients: number;
  completionRate: number;
  avgPainDelta: number | null;
}

export interface OverviewFollowUpItem {
  id: string;
  patientId: string;
  patientName: string;
  therapistName: string;
  reason: 'follow_up_note' | 'plan_near_completion' | 'documentation_pending';
  detail: string;
  date: string;
  sessionId?: string;
}

export interface OverviewClinicalPerformanceSummary {
  doctorWorkload: OverviewDoctorWorkloadRow[];
  occupiedRoomsCount: number;
  totalClinicRooms: number;
  activeHomeVisitsCount: number;
  progressBreakdown: {
    improved: number;
    unchanged: number;
    worsened: number;
    totalEvaluated: number;
    avgPainDelta: number | null;
  };
  followUpRequirements: OverviewFollowUpItem[];
  pendingDocumentationCount: number;
}

export interface OverviewStaffSummary {
  totalStaff: number;
  activeStaff: number;
  inactiveStaff: number;
  clinicalCount: number;
  adminOperationsCount: number;
  roleBreakdown: Array<{ role: string; count: number }>;
  payrollConfigured: false;
}

const OVERVIEW_ROOMS: TreatmentRoom[] = ['Room 1', 'Room 2', 'Home Visit'];
const DAILY_ROOM_CAPACITY_MINUTES = 480; // 8 clinical hours/day

function isCashPaymentMethod(methodCodeOrLabel: string | undefined): boolean {
  if (!methodCodeOrLabel) return false;
  return methodCodeOrLabel.trim().toLowerCase() === 'cash';
}

function getCashInflowCentsFromTransaction(tx: PaymentTransaction): number {
  if (tx.type !== 'Payment') return 0;
  if (tx.allocations && tx.allocations.length > 0) {
    let cashCents = 0;
    for (const alloc of tx.allocations) {
      if (alloc.isCash || isCashPaymentMethod(alloc.methodCode || alloc.methodNameEn)) {
        cashCents += Math.max(0, toCents(alloc.amount));
      }
    }
    return cashCents;
  }
  return isCashPaymentMethod(tx.method) ? Math.max(0, toCents(tx.amount)) : 0;
}

function getCashOutflowCentsFromRefund(tx: PaymentTransaction): number {
  if (tx.type !== 'Refund') return 0;
  const channel = tx.refundChannel ?? tx.method;
  return isCashPaymentMethod(channel) ? Math.max(0, toCents(tx.amount)) : 0;
}

/**
 * Computes Clinic Operations insights synchronized with the active reporting period
 * and reference date.
 */
export function computeOverviewClinicOperations(params: {
  patients: Patient[];
  appointments: Appointment[];
  sessions: TreatmentSession[];
  plans: TreatmentPlan[];
  therapists: Therapist[];
  period: OverviewPeriod;
  referenceDate: string;
  now?: Date;
}): OverviewClinicOperationsSummary {
  const {
    patients,
    appointments,
    sessions,
    plans,
    therapists,
    period,
    referenceDate,
    now,
  } = params;

  const patientsById = new Map(patients.map((p) => [p.id, p]));
  const therapistsById = new Map(therapists.map((t) => [t.id, t]));
  const operationalNow = getOperationalNow(referenceDate, now);

  const periodAppointments = appointments.filter((appt) =>
    isDateInOverviewPeriod(appt.date, period, referenceDate)
  );

  const newPatientsCount = patients.filter((p) =>
    isDateInOverviewPeriod(p.registeredAt, period, referenceDate)
  ).length;

  const cancelledAppointmentsCount = periodAppointments.filter(
    (appt) => appt.status === 'cancelled'
  ).length;

  const noShowAppointmentsCount = periodAppointments.filter((appt) => {
    if (appt.status === 'cancelled' || appt.status === 'completed') return false;
    return getAppointmentPresentation(appt, operationalNow) === 'missed';
  }).length;

  const upcomingAppointments = appointments
    .filter((appt) => {
      if (appt.status === 'cancelled' || appt.status === 'completed') return false;
      if (appt.date > referenceDate) return true;
      return (
        appt.date === referenceDate &&
        (appt.status === 'scheduled' || appt.status === 'confirmed')
      );
    })
    .sort((a, b) =>
      a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
    );

  // Room utilization in selected period (live occupancy reflects active in-session visits)
  const distinctDays = Math.max(
    1,
    new Set(periodAppointments.map((a) => a.date)).size
  );
  const capacityMinutes =
    period === 'today'
      ? DAILY_ROOM_CAPACITY_MINUTES
      : DAILY_ROOM_CAPACITY_MINUTES * distinctDays;

  const roomUtilization: OverviewRoomUtilizationItem[] = OVERVIEW_ROOMS.map((room) => {
    const roomAppts = periodAppointments.filter(
      (a) => a.room === room && a.status !== 'cancelled'
    );
    const bookedMinutes = roomAppts.reduce(
      (sum, a) => sum + Math.max(0, a.durationMinutes),
      0
    );
    const activeCount = appointments.filter(
      (a) => a.date === referenceDate && a.room === room && a.status === 'in-session'
    ).length;
    const utilizationRate =
      capacityMinutes > 0
        ? Math.min(100, Math.round((bookedMinutes / capacityMinutes) * 100))
        : 0;
    return {
      room,
      appointmentsCount: roomAppts.length,
      bookedMinutes,
      isOccupiedNow: activeCount > 0,
      activeCount,
      utilizationRate,
    };
  });

  const upcomingPatientIds = new Set(upcomingAppointments.map((a) => a.patientId));

  const activePlans = plans.filter((pl) => pl.status === 'Active');
  const completedPlansCount = plans.filter((pl) => pl.status === 'Completed').length;

  const completedByPlan = new Map<string, number>();
  for (const sess of sessions) {
    if (sess.treatmentPlanId && sess.status === 'completed') {
      completedByPlan.set(
        sess.treatmentPlanId,
        (completedByPlan.get(sess.treatmentPlanId) ?? 0) + 1
      );
    }
  }

  const plansNearCompletion: OverviewPlanAlertItem[] = activePlans
    .map((plan) => {
      const completedCount = completedByPlan.get(plan.id) ?? 0;
      const remaining = Math.max(0, plan.totalSessions - completedCount);
      const completionRate =
        plan.totalSessions > 0
          ? Math.min(100, Math.round((completedCount / plan.totalSessions) * 100))
          : 0;
      return {
        plan,
        patientName: patientsById.get(plan.patientId)?.name ?? plan.patientId,
        therapistName: therapistsById.get(plan.therapistId)?.name ?? '',
        completedCount,
        totalSessions: plan.totalSessions,
        remaining,
        completionRate,
        hasUpcomingAppointment: upcomingPatientIds.has(plan.patientId),
      };
    })
    .filter(
      (item) =>
        item.remaining <= 2 ||
        item.completionRate >= 75 ||
        !item.hasUpcomingAppointment
    )
    .sort(
      (a, b) =>
        a.remaining - b.remaining ||
        Number(a.hasUpcomingAppointment) - Number(b.hasUpcomingAppointment) ||
        b.completionRate - a.completionRate
    );

  return {
    newPatientsCount,
    totalPatientsCount: patients.length,
    cancelledAppointmentsCount,
    noShowAppointmentsCount,
    upcomingAppointmentsCount: upcomingAppointments.length,
    upcomingAppointments,
    roomUtilization,
    activePlansCount: activePlans.length,
    completedPlansCount,
    plansNearCompletion,
  };
}

/**
 * Computes strictly currency-isolated financial position and verified cash movement.
 * Distinguishes collected revenue, billed/invoiced totals, total outstanding patient
 * balances, and verified cash inflows/outflows without subtracting unrelated or
 * unverified figures.
 */
export function computeOverviewFinancialInsights(params: {
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  period: OverviewPeriod;
  referenceDate: string;
  currency: CurrencyCode;
}): OverviewFinancialInsights {
  const {
    invoices,
    transactions,
    custodyAccounts,
    handovers,
    period,
    referenceDate,
    currency,
  } = params;

  const invoiceCurrencyById = new Map<string, CurrencyCode>();
  for (const inv of invoices) {
    invoiceCurrencyById.set(inv.id, resolveCurrencyForInvoice(inv));
  }

  const monthPrefix = referenceDate.slice(0, 7);

  let todayGrossCents = 0;
  let todayRefundCents = 0;
  let monthGrossCents = 0;
  let monthRefundCents = 0;
  let cashInflowCents = 0;
  let cashOutflowRefundsCents = 0;

  for (const tx of transactions) {
    if (resolveCurrencyForTransaction(tx, invoiceCurrencyById) !== currency) continue;
    const cents = Math.max(0, toCents(tx.amount));

    if (tx.date === referenceDate) {
      if (tx.type === 'Payment') todayGrossCents += cents;
      else todayRefundCents += cents;
    }
    if (tx.date.startsWith(monthPrefix)) {
      if (tx.type === 'Payment') monthGrossCents += cents;
      else monthRefundCents += cents;
    }
    if (isDateInOverviewPeriod(tx.date, period, referenceDate)) {
      if (tx.type === 'Payment') {
        cashInflowCents += getCashInflowCentsFromTransaction(tx);
      } else {
        cashOutflowRefundsCents += getCashOutflowCentsFromRefund(tx);
      }
    }
  }

  let outstandingTotalCents = 0;
  let outstandingInvoiceCount = 0;
  let rangeInvoicedCents = 0;

  for (const inv of invoices) {
    if (resolveCurrencyForInvoice(inv) !== currency) continue;
    if (inv.status === 'Refunded') continue;

    const totalCents = Math.max(0, toCents(inv.totalAmount));
    const paidCents = Math.max(0, Math.min(totalCents, toCents(inv.paidAmount)));
    const remainingCents = Math.max(0, totalCents - paidCents);

    if ((inv.status === 'Unpaid' || inv.status === 'Partial') && remainingCents > 0) {
      outstandingTotalCents += remainingCents;
      outstandingInvoiceCount += 1;
    }

    if (isDateInOverviewPeriod(inv.issuedDate, period, referenceDate)) {
      rangeInvoicedCents += totalCents;
    }
  }

  let cashHandoversCents = 0;
  let cashHandoversCount = 0;
  let handoverVarianceCount = 0;

  for (const h of handovers) {
    const handoverCurrency = h.currency ?? 'USD';
    if (handoverCurrency !== currency) continue;
    if (!isDateInOverviewPeriod(h.date, period, referenceDate)) continue;
    cashHandoversCents += Math.max(0, toCents(h.amount));
    cashHandoversCount += 1;
    if (Math.abs(h.variance) >= 0.01) {
      handoverVarianceCount += 1;
    }
  }

  const openCustodyAccountsCount = custodyAccounts.filter(
    (c) => c.status === 'Open' && (c.currency ?? 'USD') === currency
  ).length;

  return {
    currency,
    collectedTodayGross: fromCents(todayGrossCents),
    refundsToday: fromCents(todayRefundCents),
    collectedTodayNet: fromCents(todayGrossCents - todayRefundCents),
    collectedMonthGross: fromCents(monthGrossCents),
    refundsMonth: fromCents(monthRefundCents),
    collectedMonthNet: fromCents(monthGrossCents - monthRefundCents),
    outstandingTotalBalance: fromCents(outstandingTotalCents),
    outstandingInvoiceCount,
    rangeInvoicedAmount: fromCents(rangeInvoicedCents),
    cashInflow: fromCents(cashInflowCents),
    cashOutflowRefunds: fromCents(cashOutflowRefundsCents),
    netCashMovement: fromCents(cashInflowCents - cashOutflowRefundsCents),
    cashHandoversTotal: fromCents(cashHandoversCents),
    cashHandoversCount,
    handoverVarianceCount,
    openCustodyAccountsCount,
    expensesConfigured: false,
    payrollConfigured: false,
  };
}

/**
 * Computes clinical performance metrics: doctors' completed + upcoming workload,
 * live treatment room occupancy, patient progress outcomes, and follow-up queue.
 */
export function computeOverviewClinicalPerformance(params: {
  therapists: Therapist[];
  patients: Patient[];
  appointments: Appointment[];
  sessions: TreatmentSession[];
  plans: TreatmentPlan[];
  period: OverviewPeriod;
  referenceDate: string;
  therapistScopeId?: string | null;
}): OverviewClinicalPerformanceSummary {
  const {
    therapists,
    patients,
    appointments,
    sessions,
    plans,
    period,
    referenceDate,
    therapistScopeId,
  } = params;

  const scopedTherapists = therapistScopeId
    ? therapists.filter((t) => t.id === therapistScopeId)
    : therapists;
  const scopedAppointments = therapistScopeId
    ? appointments.filter((a) => a.therapistId === therapistScopeId)
    : appointments;
  const scopedSessions = therapistScopeId
    ? sessions.filter((s) => s.therapistId === therapistScopeId)
    : sessions;
  const scopedPatients = therapistScopeId
    ? patients.filter((p) => p.treatingTherapistId === therapistScopeId)
    : patients;
  const scopedPatientIds = new Set(scopedPatients.map((p) => p.id));
  const scopedPlans = therapistScopeId
    ? plans.filter(
        (pl) =>
          pl.therapistId === therapistScopeId || scopedPatientIds.has(pl.patientId)
      )
    : plans;

  const patientsById = new Map(patients.map((p) => [p.id, p]));
  const therapistsById = new Map(therapists.map((t) => [t.id, t]));

  const doctorLoad = computeOverviewDoctorLoad({
    therapists: scopedTherapists,
    sessions: scopedSessions,
    appointments: scopedAppointments,
    period,
    referenceDate,
  });

  const doctorWorkload: OverviewDoctorWorkloadRow[] = doctorLoad.doctors.map((item) => {
    const upcomingAppointments = scopedAppointments.filter(
      (a) =>
        a.therapistId === item.therapist.id &&
        a.status !== 'cancelled' &&
        a.status !== 'completed' &&
        (a.date > referenceDate ||
          (a.date === referenceDate &&
            (a.status === 'scheduled' ||
              a.status === 'confirmed' ||
              a.status === 'checked-in' ||
              a.status === 'waiting')))
    ).length;

    const assignedPatients = patients.filter(
      (p) => p.treatingTherapistId === item.therapist.id
    ).length;

    return {
      therapist: item.therapist,
      completedSessions: item.completedCount,
      upcomingAppointments,
      assignedPatients,
      completionRate: item.completionRate,
      avgPainDelta: item.avgPainDelta,
    };
  });

  // Live room occupancy on referenceDate
  const activeToday = appointments.filter(
    (a) => a.date === referenceDate && a.status === 'in-session'
  );
  const occupiedClinicRooms = new Set<string>();
  let activeHomeVisitsCount = 0;
  for (const appt of activeToday) {
    if (appt.room === 'Room 1' || appt.room === 'Room 2') {
      occupiedClinicRooms.add(appt.room);
    } else if (appt.room === 'Home Visit') {
      activeHomeVisitsCount += 1;
    }
  }

  // Patient treatment progress in period
  const periodSessions = scopedSessions.filter((s) =>
    isDateInOverviewPeriod(s.date, period, referenceDate)
  );
  let improved = 0;
  let unchanged = 0;
  let worsened = 0;
  const painDeltas: number[] = [];

  for (const sess of periodSessions) {
    if (sess.status !== 'completed') continue;
    const hasPainScores =
      typeof sess.painScoreBefore === 'number' &&
      typeof sess.painScoreAfter === 'number' &&
      Number.isFinite(sess.painScoreBefore) &&
      Number.isFinite(sess.painScoreAfter);

    if (hasPainScores) {
      painDeltas.push(sess.painScoreAfter! - sess.painScoreBefore);
    }

    if (sess.progressStatus === 'improved') {
      improved += 1;
    } else if (sess.progressStatus === 'unchanged') {
      unchanged += 1;
    } else if (sess.progressStatus === 'worsened') {
      worsened += 1;
    } else if (hasPainScores) {
      const delta = sess.painScoreAfter! - sess.painScoreBefore;
      if (delta < 0) improved += 1;
      else if (delta > 0) worsened += 1;
      else unchanged += 1;
    }
  }

  const avgPainDelta =
    painDeltas.length > 0
      ? Math.round((painDeltas.reduce((a, b) => a + b, 0) / painDeltas.length) * 10) / 10
      : null;

  // Follow-up requirements queue (deduplicated per session/plan)
  const followUpRequirements: OverviewFollowUpItem[] = [];
  const seenKeys = new Set<string>();

  const pendingDocumentationSessions = scopedSessions.filter(
    (s) =>
      s.documentationStatus === 'draft' ||
      s.status === 'in-session' ||
      (s.status === 'completed' &&
        !s.treatmentDetails?.trim() &&
        (!s.treatmentEntries || s.treatmentEntries.length === 0))
  );

  for (const sess of pendingDocumentationSessions.slice(0, 6)) {
    const key = `doc:${sess.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    followUpRequirements.push({
      id: key,
      patientId: sess.patientId,
      patientName: patientsById.get(sess.patientId)?.name ?? sess.patientId,
      therapistName: therapistsById.get(sess.therapistId)?.name ?? '',
      reason: 'documentation_pending',
      detail:
        sess.documentationStatus === 'draft'
          ? 'Draft session documentation awaiting completion'
          : 'Session notes pending clinical entry',
      date: sess.date,
      sessionId: sess.id,
    });
  }

  const sessionsWithFollowUp = [...scopedSessions]
    .filter(
      (s) =>
        isDateInOverviewPeriod(s.date, period, referenceDate) &&
        Boolean(s.followUpRecommendation?.trim() || s.nextSessionPlan?.trim())
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  for (const sess of sessionsWithFollowUp.slice(0, 8)) {
    const key = `fu:${sess.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    followUpRequirements.push({
      id: key,
      patientId: sess.patientId,
      patientName: patientsById.get(sess.patientId)?.name ?? sess.patientId,
      therapistName: therapistsById.get(sess.therapistId)?.name ?? '',
      reason: 'follow_up_note',
      detail: (sess.followUpRecommendation || sess.nextSessionPlan || '').trim(),
      date: sess.date,
      sessionId: sess.id,
    });
  }

  // Active plans near completion without future appointment
  const upcomingPatientIds = new Set(
    scopedAppointments
      .filter((a) => a.date > referenceDate && a.status !== 'cancelled')
      .map((a) => a.patientId)
  );
  const completedByPlan = new Map<string, number>();
  for (const s of sessions) {
    if (s.treatmentPlanId && s.status === 'completed') {
      completedByPlan.set(
        s.treatmentPlanId,
        (completedByPlan.get(s.treatmentPlanId) ?? 0) + 1
      );
    }
  }
  for (const plan of scopedPlans.filter((pl) => pl.status === 'Active')) {
    const done = completedByPlan.get(plan.id) ?? 0;
    const remaining = Math.max(0, plan.totalSessions - done);
    if (remaining <= 2 || !upcomingPatientIds.has(plan.patientId)) {
      const key = `plan:${plan.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      followUpRequirements.push({
        id: key,
        patientId: plan.patientId,
        patientName: patientsById.get(plan.patientId)?.name ?? plan.patientId,
        therapistName: therapistsById.get(plan.therapistId)?.name ?? '',
        reason: 'plan_near_completion',
        detail: `${plan.title} (${done}/${plan.totalSessions} completed, ${remaining} left)`,
        date: plan.startDate,
      });
    }
  }

  return {
    doctorWorkload,
    occupiedRoomsCount: occupiedClinicRooms.size,
    totalClinicRooms: TOTAL_TREATMENT_ROOMS,
    activeHomeVisitsCount,
    progressBreakdown: {
      improved,
      unchanged,
      worsened,
      totalEvaluated: improved + unchanged + worsened,
      avgPainDelta,
    },
    followUpRequirements,
    pendingDocumentationCount: pendingDocumentationSessions.length,
  };
}

/**
 * Computes staff directory metrics for HR / Owner / delegated Admin views.
 */
export function computeOverviewStaffSummary(params: {
  staffUsers: StaffUser[];
  therapists: Therapist[];
}): OverviewStaffSummary {
  const { staffUsers, therapists } = params;
  const activeStaff = staffUsers.filter((u) => u.isActive !== false).length;
  const inactiveStaff = staffUsers.length - activeStaff;
  const clinicalRoles = new Set(['owner', 'therapist', 'doctor', 'doctor_assistant']);
  const clinicalCount =
    staffUsers.length > 0
      ? staffUsers.filter((u) => clinicalRoles.has(u.role)).length
      : therapists.length;
  const adminOperationsCount = Math.max(0, staffUsers.length - clinicalCount);

  const counts = new Map<string, number>();
  for (const u of staffUsers) {
    counts.set(u.role, (counts.get(u.role) ?? 0) + 1);
  }
  const roleBreakdown = Array.from(counts.entries())
    .map(([role, count]) => ({ role, count }))
    .sort((a, b) => b.count - a.count || a.role.localeCompare(b.role));

  return {
    totalStaff: staffUsers.length > 0 ? staffUsers.length : therapists.length,
    activeStaff: staffUsers.length > 0 ? activeStaff : therapists.length,
    inactiveStaff,
    clinicalCount,
    adminOperationsCount,
    roleBreakdown,
    payrollConfigured: false,
  };
}

