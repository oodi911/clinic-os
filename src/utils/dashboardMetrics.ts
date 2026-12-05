import {
  Appointment,
  CurrencyCode,
  Invoice,
  PaymentTransaction,
  Therapist,
  TherapistStatus,
  TreatmentSession,
} from '../types/clinic';
import { addCurrency, fromCents, subtractCurrency, toCents } from './money';

export type DashboardDateRange = 'today' | 'month' | 'all';

export interface PaymentMethodMixEntry {
  methodKey: string;
  labelEn: string;
  labelAr: string;
  amount: number;
  percentage: number;
  count: number;
}

export interface DailyRevenuePoint {
  date: string;
  payments: number;
  refunds: number;
  net: number;
}

export interface DashboardCurrencyFinancials {
  currency: CurrencyCode;
  netCollectedRevenue: number;
  grossPayments: number;
  refundsTotal: number;
  billedTotal: number;
  outstandingBalance: number;
  collectionRatePct: number;
  invoiceCount: number;
  paymentCount: number;
  refundCount: number;
  paymentMethodMix: PaymentMethodMixEntry[];
  dailySeries: DailyRevenuePoint[];
}

export interface TopDoctorMetric {
  therapistId: string;
  name: string;
  initials: string;
  specialty: string;
  avatarUrl?: string;
  status: TherapistStatus;
  completedSessions: number;
  activeSessions: number;
  scheduledAppointments: number;
  totalHandled: number;
  completionRatePct: number;
  avgPainReduction: number | null;
  painSampleCount: number;
}

export interface DashboardAnalyticsSnapshot {
  range: DashboardDateRange;
  referenceDate: string;
  clinical: {
    appointmentsCount: number;
    cancelledAppointmentsCount: number;
    waitingCount: number;
    checkedInCount: number;
    activeSessionsCount: number;
    completedSessionsCount: number;
    completionRatePct: number;
    availableTherapistsCount: number;
    totalTherapistsCount: number;
    occupiedRoomsCount: number;
    totalRoomsCount: number;
    avgPainReduction: number | null;
    painSampleCount: number;
  };
  topDoctors: TopDoctorMetric[];
  financials: Record<CurrencyCode, DashboardCurrencyFinancials>;
}

export function isDateInRange(
  dateStr: string | undefined,
  range: DashboardDateRange,
  referenceDate: string
): boolean {
  if (!dateStr) return false;
  const isoDay = dateStr.slice(0, 10);
  if (range === 'all') return true;
  if (range === 'today') return isoDay === referenceDate.slice(0, 10);
  return isoDay.slice(0, 7) === referenceDate.slice(0, 7);
}

function getMethodLabels(methodKey: string): { en: string; ar: string } {
  const norm = methodKey.trim().toLowerCase();
  if (norm === 'cash') return { en: 'Cash', ar: 'نقدي' };
  if (norm === 'card') return { en: 'Bank Card', ar: 'بطاقة بنكية' };
  if (norm === 'instapay') return { en: 'InstaPay', ar: 'إنستاباي' };
  if (norm === 'wallet' || norm === 'e-wallet') {
    return { en: 'E-Wallet', ar: 'محفظة إلكترونية' };
  }
  if (norm === 'bank transfer' || norm === 'bank_transfer') {
    return { en: 'Bank Transfer', ar: 'تحويل بنكي' };
  }
  if (norm === 'insurance') return { en: 'Insurance', ar: 'تأمين طبي' };
  return { en: methodKey, ar: methodKey };
}

function computeCurrencyFinancials(
  currency: CurrencyCode,
  invoices: Invoice[],
  transactions: PaymentTransaction[]
): DashboardCurrencyFinancials {
  const curInvoices = invoices.filter((inv) => (inv.currency ?? 'USD') === currency);
  const curTx = transactions.filter((t) => (t.currency ?? 'USD') === currency);

  let grossPaymentsCents = 0;
  let refundsTotalCents = 0;
  let paymentCount = 0;
  let refundCount = 0;

  const methodTotals = new Map<
    string,
    { labelEn: string; labelAr: string; cents: number; count: number }
  >();
  const dailyMap = new Map<string, { payCents: number; refCents: number }>();

  for (const tx of curTx) {
    const day = (tx.date || '').slice(0, 10);
    const dayEntry = dailyMap.get(day) ?? { payCents: 0, refCents: 0 };
    const amountCents = Math.max(0, toCents(tx.amount));

    if (tx.type === 'Payment') {
      grossPaymentsCents += amountCents;
      paymentCount += 1;
      dayEntry.payCents += amountCents;

      if (tx.allocations && tx.allocations.length > 0) {
        for (const alloc of tx.allocations) {
          const allocCents = Math.max(0, toCents(alloc.amount));
          if (allocCents === 0) continue;
          const key = (alloc.methodCode || alloc.methodNameEn || 'other').toLowerCase();
          const prev = methodTotals.get(key) ?? {
            labelEn: alloc.methodNameEn || getMethodLabels(key).en,
            labelAr: alloc.methodNameAr || getMethodLabels(key).ar,
            cents: 0,
            count: 0,
          };
          prev.cents += allocCents;
          prev.count += 1;
          methodTotals.set(key, prev);
        }
      } else {
        const key = (tx.method || 'other').toLowerCase();
        const labels = getMethodLabels(tx.method || 'Other');
        const prev = methodTotals.get(key) ?? {
          labelEn: labels.en,
          labelAr: labels.ar,
          cents: 0,
          count: 0,
        };
        prev.cents += amountCents;
        prev.count += 1;
        methodTotals.set(key, prev);
      }
    } else if (tx.type === 'Refund') {
      refundsTotalCents += amountCents;
      refundCount += 1;
      dayEntry.refCents += amountCents;
    }

    if (day) {
      dailyMap.set(day, dayEntry);
    }
  }

  let billedCents = 0;
  let outstandingCents = 0;
  let paidOnInvoicesCents = 0;

  for (const inv of curInvoices) {
    const totalCents = Math.max(0, toCents(inv.totalAmount));
    const paidCents = Math.max(0, toCents(inv.paidAmount));
    billedCents += totalCents;
    paidOnInvoicesCents += Math.min(totalCents, paidCents);
    outstandingCents += Math.max(0, totalCents - paidCents);
  }

  const grossPayments = fromCents(grossPaymentsCents);
  const refundsTotal = fromCents(refundsTotalCents);
  const netCollectedRevenue = subtractCurrency(grossPayments, refundsTotal);
  const billedTotal = fromCents(billedCents);
  const outstandingBalance = fromCents(outstandingCents);

  const collectionRatePct =
    billedCents > 0
      ? Math.min(100, Math.round((paidOnInvoicesCents / billedCents) * 100))
      : 0;

  const paymentMethodMix: PaymentMethodMixEntry[] = Array.from(methodTotals.entries())
    .map(([methodKey, info]) => ({
      methodKey,
      labelEn: info.labelEn,
      labelAr: info.labelAr,
      amount: fromCents(info.cents),
      percentage:
        grossPaymentsCents > 0
          ? Math.round((info.cents / grossPaymentsCents) * 100)
          : 0,
      count: info.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  const dailySeries: DailyRevenuePoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => {
      const payments = fromCents(vals.payCents);
      const refunds = fromCents(vals.refCents);
      return {
        date,
        payments,
        refunds,
        net: addCurrency(payments, -refunds),
      };
    });

  return {
    currency,
    netCollectedRevenue,
    grossPayments,
    refundsTotal,
    billedTotal,
    outstandingBalance,
    collectionRatePct,
    invoiceCount: curInvoices.length,
    paymentCount,
    refundCount,
    paymentMethodMix,
    dailySeries,
  };
}

export function computeDashboardAnalytics(params: {
  appointments: Appointment[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  range: DashboardDateRange;
  referenceDate: string;
}): DashboardAnalyticsSnapshot {
  const {
    appointments,
    sessions,
    therapists,
    invoices,
    transactions,
    range,
    referenceDate,
  } = params;

  const filteredAppointments = appointments.filter((a) =>
    isDateInRange(a.date, range, referenceDate)
  );
  const cancelledAppointmentIds = new Set(
    appointments
      .filter((a) => a.status === 'cancelled')
      .map((a) => a.id)
  );

  // Strictly exclude sessions whose linked appointment is cancelled
  const filteredSessions = sessions.filter(
    (s) =>
      isDateInRange(s.date, range, referenceDate) &&
      !cancelledAppointmentIds.has(s.appointmentId) &&
      (s.status as string) !== 'cancelled'
  );

  const filteredInvoices = invoices.filter((inv) =>
    isDateInRange(inv.issuedDate, range, referenceDate)
  );
  const filteredTransactions = transactions.filter((t) =>
    isDateInRange(t.date, range, referenceDate)
  );

  const nonCancelledAppointments = filteredAppointments.filter(
    (a) => a.status !== 'cancelled'
  );
  const cancelledAppointmentsCount =
    filteredAppointments.length - nonCancelledAppointments.length;

  const waitingCount = nonCancelledAppointments.filter(
    (a) => a.status === 'waiting' || a.status === 'checked-in'
  ).length;
  const checkedInCount = nonCancelledAppointments.filter(
    (a) => a.status === 'checked-in'
  ).length;

  const completedSessionRecords = filteredSessions.filter(
    (s) => s.status === 'completed'
  );
  const activeSessionRecords = filteredSessions.filter(
    (s) => s.status === 'in-session'
  );

  const sessionAppointmentIds = new Set(
    filteredSessions
      .map((s) => s.appointmentId)
      .filter((id): id is string => Boolean(id))
  );

  const unlinkedCompletedAppointments = nonCancelledAppointments.filter(
    (a) => a.status === 'completed' && !sessionAppointmentIds.has(a.id)
  ).length;
  const unlinkedActiveAppointments = nonCancelledAppointments.filter(
    (a) => a.status === 'in-session' && !sessionAppointmentIds.has(a.id)
  ).length;

  const completedSessionsCount =
    completedSessionRecords.length + unlinkedCompletedAppointments;
  const activeSessionsCount =
    activeSessionRecords.length + unlinkedActiveAppointments;

  const totalNonCancelledVisits = Math.max(
    nonCancelledAppointments.length,
    completedSessionsCount + activeSessionsCount
  );
  const completionRatePct =
    totalNonCancelledVisits > 0
      ? Math.min(
          100,
          Math.round((completedSessionsCount / totalNonCancelledVisits) * 100)
        )
      : 0;

  let totalPainDelta = 0;
  let painSampleCount = 0;
  for (const s of completedSessionRecords) {
    if (
      typeof s.painScoreBefore === 'number' &&
      typeof s.painScoreAfter === 'number' &&
      Number.isFinite(s.painScoreBefore) &&
      Number.isFinite(s.painScoreAfter)
    ) {
      totalPainDelta += s.painScoreBefore - s.painScoreAfter;
      painSampleCount += 1;
    }
  }
  const avgPainReduction =
    painSampleCount > 0
      ? Math.round((totalPainDelta / painSampleCount) * 10) / 10
      : null;

  const availableTherapistsCount = therapists.filter(
    (t) => t.status === 'available'
  ).length;

  // Reconcile occupied rooms with the exact same active session truth (today's active sessions or unlinked in-session appointments)
  const todaySessionApptIds = new Set(
    sessions
      .filter(
        (s) =>
          s.date.slice(0, 10) === referenceDate.slice(0, 10) &&
          !cancelledAppointmentIds.has(s.appointmentId)
      )
      .map((s) => s.appointmentId)
  );
  const todaysInSessionRooms = new Set<string>();
  for (const s of sessions) {
    if (
      s.date.slice(0, 10) === referenceDate.slice(0, 10) &&
      s.status === 'in-session' &&
      !cancelledAppointmentIds.has(s.appointmentId) &&
      s.room !== 'Home Visit'
    ) {
      todaysInSessionRooms.add(s.room);
    }
  }
  for (const a of appointments) {
    if (
      a.date.slice(0, 10) === referenceDate.slice(0, 10) &&
      a.status === 'in-session' &&
      !todaySessionApptIds.has(a.id) &&
      a.room !== 'Home Visit'
    ) {
      todaysInSessionRooms.add(a.room);
    }
  }

  const topDoctors: TopDoctorMetric[] = therapists
    .map((therapist) => {
      const docSessions = filteredSessions.filter(
        (s) => s.therapistId === therapist.id
      );
      const docAppointments = nonCancelledAppointments.filter(
        (a) => a.therapistId === therapist.id
      );

      const docSessionApptIds = new Set(
        docSessions
          .map((s) => s.appointmentId)
          .filter((id): id is string => Boolean(id))
      );

      const docCompletedSessions = docSessions.filter(
        (s) => s.status === 'completed'
      );
      const docActiveSessions = docSessions.filter(
        (s) => s.status === 'in-session'
      );

      const completed =
        docCompletedSessions.length +
        docAppointments.filter(
          (a) => a.status === 'completed' && !docSessionApptIds.has(a.id)
        ).length;

      const active =
        docActiveSessions.length +
        docAppointments.filter(
          (a) => a.status === 'in-session' && !docSessionApptIds.has(a.id)
        ).length;

      const scheduled = docAppointments.filter(
        (a) =>
          a.status === 'scheduled' ||
          a.status === 'waiting' ||
          a.status === 'checked-in'
      ).length;

      const totalHandled = completed + active + scheduled;
      const docCompletionRate =
        totalHandled > 0
          ? Math.min(100, Math.round((completed / totalHandled) * 100))
          : 0;

      let docPainSum = 0;
      let docPainCount = 0;
      for (const s of docCompletedSessions) {
        if (
          typeof s.painScoreBefore === 'number' &&
          typeof s.painScoreAfter === 'number' &&
          Number.isFinite(s.painScoreBefore) &&
          Number.isFinite(s.painScoreAfter)
        ) {
          docPainSum += s.painScoreBefore - s.painScoreAfter;
          docPainCount += 1;
        }
      }

      return {
        therapistId: therapist.id,
        name: therapist.name,
        initials: therapist.initials,
        specialty: therapist.specialty,
        avatarUrl: therapist.avatarUrl,
        status: therapist.status,
        completedSessions: completed,
        activeSessions: active,
        scheduledAppointments: scheduled,
        totalHandled,
        completionRatePct: docCompletionRate,
        avgPainReduction:
          docPainCount > 0
            ? Math.round((docPainSum / docPainCount) * 10) / 10
            : null,
        painSampleCount: docPainCount,
      };
    })
    .sort((a, b) => {
      if (b.completedSessions !== a.completedSessions) {
        return b.completedSessions - a.completedSessions;
      }
      if (b.totalHandled !== a.totalHandled) {
        return b.totalHandled - a.totalHandled;
      }
      return a.name.localeCompare(b.name);
    });

  return {
    range,
    referenceDate,
    clinical: {
      appointmentsCount: nonCancelledAppointments.length,
      cancelledAppointmentsCount,
      waitingCount,
      checkedInCount,
      activeSessionsCount,
      completedSessionsCount,
      completionRatePct,
      availableTherapistsCount,
      totalTherapistsCount: therapists.length,
      occupiedRoomsCount: todaysInSessionRooms.size,
      totalRoomsCount: 2,
      avgPainReduction,
      painSampleCount,
    },
    topDoctors,
    financials: {
      EGP: computeCurrencyFinancials('EGP', filteredInvoices, filteredTransactions),
      USD: computeCurrencyFinancials('USD', filteredInvoices, filteredTransactions),
    },
  };
}
