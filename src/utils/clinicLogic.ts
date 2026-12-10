import {
  Appointment,
  AppointmentStatus,
  AuthUser,
  CashCustodyAccount,
  ClinicSettings,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  RefundChannel,
  ScreenId,
  Therapist,
  TherapistStatus,
  TreatmentPackage,
  TreatmentPlan,
  TreatmentRoom,
  TreatmentSession,
  UserRole,
  VisitType,
} from '../types/clinic';
import { addCurrency, fromCents, roundCurrency, subtractCurrency, toCents } from './money';

export interface ConflictResult {
  hasConflict: boolean;
  therapistConflict: Appointment | null;
  roomConflict: Appointment | null;
  availabilityConflict: boolean;
  message: string | null;
}

export interface ReceptionSummary {
  todaysTotal: number;
  waitingCount: number;
  inSessionCount: number;
  completedCount: number;
  room1Busy: boolean;
  room2Busy: boolean;
  availableTherapistsCount: number;
}

export interface ValidationErrors {
  [field: string]: string;
}

// Strict RBAC Matrix across all Clinic OS roles
export function canAccessScreen(role: UserRole, screen: ScreenId): boolean {
  if (role === 'owner') return true;
  if (role === 'admin') {
    return screen !== 'users' || true; // Users screen itself enforces Owner/delegated authority
  }
  if (role === 'cashier') {
    // Dedicated Cashier: Cashier overview, checkout, own cash custody drawer, and personal display/language settings only
    return (
      screen === 'overview' ||
      screen === 'cashier' ||
      screen === 'custody' ||
      screen === 'settings'
    );
  }
  if (role === 'receptionist') {
    return (
      screen === 'overview' ||
      screen === 'reception' ||
      screen === 'appointments' ||
      screen === 'patients' ||
      screen === 'sessions' ||
      screen === 'cashier' ||
      screen === 'custody' ||
      screen === 'financials' ||
      screen === 'settings'
    );
  }
  if (role === 'hr') {
    return (
      screen === 'overview' ||
      screen === 'reception' ||
      screen === 'appointments' ||
      screen === 'patients' ||
      screen === 'users' ||
      screen === 'financials' ||
      screen === 'audit' ||
      screen === 'settings'
    );
  }
  if (role === 'it_support') {
    return (
      screen === 'overview' ||
      screen === 'monitoring' ||
      screen === 'audit' ||
      screen === 'settings'
    );
  }
  if (role === 'doctor' || role === 'doctor_assistant') {
    return (
      screen === 'overview' ||
      screen === 'reception' ||
      screen === 'appointments' ||
      screen === 'patients' ||
      screen === 'doctor-workspace' ||
      screen === 'sessions' ||
      (role === 'doctor' && screen === 'financials') ||
      screen === 'settings'
    );
  }
  if (role === 'accountant') {
    return (
      screen === 'overview' ||
      screen === 'cashier' ||
      screen === 'custody' ||
      screen === 'financials' ||
      screen === 'settings'
    );
  }
  // Therapist: clinical care + personal preferences only (no Cashier, Custody, Financials, Monitoring)
  return (
    screen === 'overview' ||
    screen === 'reception' ||
    screen === 'appointments' ||
    screen === 'patients' ||
    screen === 'doctor-workspace' ||
    screen === 'sessions' ||
    screen === 'settings'
  );
}

export function getDefaultScreenForRole(role: UserRole): ScreenId {
  if (role === 'cashier') return 'cashier';
  if (role === 'it_support') return 'monitoring';
  if (role === 'accountant') return 'financials';
  if (role === 'doctor' || role === 'doctor_assistant') return 'doctor-workspace';
  return 'reception';
}

export function canAccessCashier(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canAccessBillingData(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canAccessFinancials(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canAccessCustody(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canCloseCustody(role: UserRole): boolean {
  return role === 'owner' || role === 'admin';
}

export function canAccessAdminSettings(role: UserRole): boolean {
  return role === 'owner' || role === 'admin';
}

export function canManageSuperAdminBillingSettings(role: UserRole): boolean {
  return role === 'owner';
}

export function canAccessTechnicalMonitoring(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'it_support';
}

export function canManageClinicalRecords(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'receptionist' ||
    role === 'therapist' ||
    role === 'doctor' ||
    role === 'doctor_assistant'
  );
}

/** Strict clinical documentation write check (receptionists edit demographics only). */
export function canWriteClinicalRecords(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'therapist' ||
    role === 'doctor' ||
    role === 'doctor_assistant'
  );
}

/** Only therapist role accounts require a linked clinician profile id. */
export function requiresTherapistLink(role: UserRole): boolean {
  return role === 'therapist';
}

export function canViewPatientBilling(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canCollectPayments(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist'
  );
}

export function canUserCollectPayments(
  user: Pick<AuthUser, 'id' | 'role'> | null | undefined,
  settings?: Pick<ClinicSettings, 'paymentPermissions'> | null
): boolean {
  if (!user) return false;
  if (user.role === 'owner' || user.role === 'cashier' || user.role === 'receptionist') {
    return true;
  }
  if (user.role === 'admin') {
    const allowed = settings?.paymentPermissions?.adminPaymentCollectorUserIds ?? [];
    return allowed.includes(user.id);
  }
  return false;
}

export function canCreateInvoices(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'cashier' ||
    role === 'receptionist' ||
    role === 'accountant'
  );
}

export function canIssueRefunds(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
}

export function getTherapistAvailabilityConflictMessage(
  therapistStatus: TherapistStatus | undefined,
  visitType: VisitType,
  locale: 'en' | 'ar' = 'en'
): string | null {
  if (!therapistStatus) return null;
  if (therapistStatus === 'off-duty') {
    return locale === 'ar'
      ? 'الأخصائي في وضع تسجيل الملاحظات / خارج الدوام وغير متاح للحجز'
      : 'Therapist is Charting / Off-Duty and unavailable for booking';
  }
  if (therapistStatus === 'home-visit' && visitType === 'In-Clinic') {
    return locale === 'ar'
      ? 'الأخصائي في زيارة منزلية حالياً وغير متاح للحجز داخل العيادة'
      : 'Therapist is Out on Home Visit and unavailable for in-clinic booking';
  }
  return null;
}

export function formatHourTime(decimalHour: number): string {
  const wholeHours = Math.floor(decimalHour);
  const minutes = Math.round((decimalHour - wholeHours) * 60);
  return `${String(wholeHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function detectAppointmentConflict(
  appointments: Appointment[],
  candidate: {
    date: string;
    startHour: number;
    durationMinutes: number;
    therapistId: string;
    room: TreatmentRoom;
    visitType: VisitType;
  },
  excludeAppointmentId?: string,
  locale: 'en' | 'ar' = 'en',
  therapistStatus?: TherapistStatus
): ConflictResult {
  const candStart = candidate.startHour;
  const candEnd = candidate.startHour + candidate.durationMinutes / 60;

  let therapistConflict: Appointment | null = null;
  let roomConflict: Appointment | null = null;

  for (const existing of appointments) {
    if (existing.id === excludeAppointmentId) continue;
    if (existing.status === 'cancelled') continue;
    if (existing.date !== candidate.date) continue;

    const exStart = existing.startHour;
    const exEnd = existing.startHour + existing.durationMinutes / 60;
    const overlaps = candStart < exEnd && candEnd > exStart;

    if (!overlaps) continue;

    if (existing.therapistId === candidate.therapistId && !therapistConflict) {
      therapistConflict = existing;
    }

    if (
      candidate.visitType === 'In-Clinic' &&
      existing.visitType === 'In-Clinic' &&
      existing.room === candidate.room &&
      !roomConflict
    ) {
      roomConflict = existing;
    }
  }

  const availabilityMsg = getTherapistAvailabilityConflictMessage(
    therapistStatus,
    candidate.visitType,
    locale
  );

  const reasons: string[] = [];
  if (availabilityMsg) {
    reasons.push(availabilityMsg);
  }
  if (therapistConflict) {
    const timeStr = formatHourTime(therapistConflict.startHour);
    reasons.push(
      locale === 'ar'
        ? `الأخصائي محجوز مسبقاً الساعة ${timeStr}`
        : `Therapist is already booked at ${timeStr}`
    );
  }
  if (roomConflict) {
    const timeStr = formatHourTime(roomConflict.startHour);
    const roomLabel =
      locale === 'ar'
        ? candidate.room === 'Room 1'
          ? 'غرفة 1'
          : candidate.room === 'Room 2'
            ? 'غرفة 2'
            : candidate.room
        : candidate.room;
    reasons.push(
      locale === 'ar'
        ? `${roomLabel} مشغولة الساعة ${timeStr}`
        : `${roomLabel} is occupied at ${timeStr}`
    );
  }

  return {
    hasConflict: Boolean(availabilityMsg || therapistConflict || roomConflict),
    therapistConflict,
    roomConflict,
    availabilityConflict: Boolean(availabilityMsg),
    message: reasons.length > 0 ? reasons.join(' · ') : null,
  };
}

export function computeReceptionSummary(
  appointments: Appointment[],
  therapists: Therapist[],
  todayDate: string
): ReceptionSummary {
  const todays = appointments.filter(
    (a) => a.date === todayDate && a.status !== 'cancelled'
  );
  const waitingCount = todays.filter(
    (a) => a.status === 'waiting' || a.status === 'checked-in'
  ).length;
  const inSessionCount = todays.filter((a) => a.status === 'in-session').length;
  const completedCount = todays.filter((a) => a.status === 'completed').length;

  const room1Busy = todays.some(
    (a) => a.room === 'Room 1' && a.status === 'in-session'
  );
  const room2Busy = todays.some(
    (a) => a.room === 'Room 2' && a.status === 'in-session'
  );

  const availableTherapistsCount = therapists.filter(
    (t) => t.status === 'available'
  ).length;

  return {
    todaysTotal: todays.length,
    waitingCount,
    inSessionCount,
    completedCount,
    room1Busy,
    room2Busy,
    availableTherapistsCount,
  };
}

const APPOINTMENT_PRIORITY: Record<AppointmentStatus, number> = {
  waiting: 0,
  late: 1,
  'checked-in': 2,
  'in-session': 3,
  confirmed: 4,
  scheduled: 5,
  completed: 6,
  cancelled: 7,
};

export function filterAppointments(
  appointments: Appointment[],
  patientsById: Record<string, Patient>,
  therapistsById: Record<string, Therapist>,
  options: {
    date?: string;
    status: AppointmentStatus | 'all';
    query: string;
  }
): Appointment[] {
  const q = options.query.trim().toLowerCase();

  return appointments
    .filter((appt) => {
      if (options.date && appt.date !== options.date) return false;
      if (options.status !== 'all' && appt.status !== options.status) return false;
      if (!q) return true;

      const patient = patientsById[appt.patientId];
      const therapist = therapistsById[appt.therapistId];

      return (
        (patient?.name.toLowerCase().includes(q) ?? false) ||
        (patient?.patientCode.toLowerCase().includes(q) ?? false) ||
        (therapist?.name.toLowerCase().includes(q) ?? false) ||
        appt.room.toLowerCase().includes(q) ||
        appt.reason.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const pDiff = APPOINTMENT_PRIORITY[a.status] - APPOINTMENT_PRIORITY[b.status];
      if (pDiff !== 0) return pDiff;
      return a.startHour - b.startHour;
    });
}

export function getRemainingPlanSessions(
  plan: TreatmentPlan,
  sessions: TreatmentSession[]
): { completedCount: number; remainingCount: number } {
  const completedCount = sessions.filter(
    (s) => s.treatmentPlanId === plan.id && s.status === 'completed'
  ).length;
  const remainingCount = Math.max(0, plan.totalSessions - completedCount);
  return { completedCount, remainingCount };
}

export function computeCustodyReconciliation(account: {
  openingBalance: number;
  cashCollections: number;
  cashRefunds?: number;
  cashReceivedFromHandover?: number;
  cashDepositedToBank?: number;
  cashOtherOutflows?: number;
  cashHandedOver: number;
  actualCountedCash: number | null;
}): {
  expectedCash: number;
  variance: number;
  reconciliationState: 'Pending' | 'Balanced' | 'Surplus' | 'Shortage';
} {
  const expectedCents =
    toCents(account.openingBalance) +
    toCents(account.cashCollections) +
    toCents(account.cashReceivedFromHandover ?? 0) -
    toCents(account.cashRefunds ?? 0) -
    toCents(account.cashDepositedToBank ?? 0) -
    toCents(account.cashOtherOutflows ?? 0) -
    toCents(account.cashHandedOver);
  const expectedCash = fromCents(expectedCents);

  if (account.actualCountedCash === null) {
    return {
      expectedCash,
      variance: 0,
      reconciliationState: 'Pending',
    };
  }

  const varianceCents = toCents(account.actualCountedCash) - expectedCents;
  if (varianceCents === 0) {
    return { expectedCash, variance: 0, reconciliationState: 'Balanced' };
  }
  const variance = fromCents(varianceCents);
  return {
    expectedCash,
    variance,
    reconciliationState: varianceCents > 0 ? 'Surplus' : 'Shortage',
  };
}

export function computeTotalCustodyBalance(accounts: CashCustodyAccount[]): number {
  const totalCents = accounts.reduce(
    (sum, acc) =>
      sum +
      toCents(acc.openingBalance) +
      toCents(acc.cashCollections) +
      toCents(acc.cashReceivedFromHandover ?? 0) -
      toCents(acc.cashRefunds ?? 0) -
      toCents(acc.cashDepositedToBank ?? 0) -
      toCents(acc.cashOtherOutflows ?? 0) -
      toCents(acc.cashHandedOver),
    0
  );
  return fromCents(totalCents);
}

export function findActiveOpenCustodyAccount(
  accounts: CashCustodyAccount[],
  employeeId?: string,
  currency?: CurrencyCode
): CashCustodyAccount | null {
  if (employeeId) {
    const owned = accounts.find(
      (acc) =>
        acc.employeeId === employeeId &&
        acc.status === 'Open' &&
        (!currency || (acc.currency ?? 'USD') === currency)
    );
    if (owned) return owned;
  }
  return null;
}

export interface FinancialSummarySnapshot {
  invoicedRevenue: number;
  grossRevenue: number;
  refundsTotal: number;
  cashRefundsTotal: number;
  instaPayRefundsTotal: number;
  netRevenue: number;
  outstandingBalance: number;
  dailyRevenue: number;
  monthlyRevenue: number;
  byMethod: Record<string, number>;
}

export function computeFinancialSummary(
  invoices: Invoice[],
  transactions: PaymentTransaction[],
  targetDate: string,
  targetMonthPrefix: string
): FinancialSummarySnapshot {
  let grossCents = 0;
  let refundsCents = 0;
  let cashRefundsCents = 0;
  let instaPayRefundsCents = 0;
  let dailyCents = 0;
  let monthlyCents = 0;

  const byMethodCents: Record<string, number> = {
    Cash: 0,
    Card: 0,
    'Bank Transfer': 0,
    Insurance: 0,
  };

  for (const tx of transactions) {
    const amtCents = toCents(tx.amount);
    if (tx.type === 'Payment') {
      grossCents += amtCents;
      if (tx.allocations && tx.allocations.length > 0) {
        for (const alloc of tx.allocations) {
          const key = alloc.methodCode || alloc.methodNameEn;
          byMethodCents[key] = (byMethodCents[key] ?? 0) + toCents(alloc.amount);
        }
      } else {
        byMethodCents[tx.method] = (byMethodCents[tx.method] ?? 0) + amtCents;
      }
      if (tx.date === targetDate) dailyCents += amtCents;
      if (tx.date.startsWith(targetMonthPrefix)) monthlyCents += amtCents;
    } else {
      refundsCents += amtCents;
      const channel = tx.refundChannel;
      if (channel === 'Cash') {
        cashRefundsCents += amtCents;
        byMethodCents.Cash -= amtCents;
      } else if (channel === 'InstaPay') {
        instaPayRefundsCents += amtCents;
        byMethodCents['Bank Transfer'] -= amtCents;
      } else {
        byMethodCents[tx.method] = (byMethodCents[tx.method] ?? 0) - amtCents;
      }
      if (tx.date === targetDate) dailyCents -= amtCents;
      if (tx.date.startsWith(targetMonthPrefix)) monthlyCents -= amtCents;
    }
  }

  const invoicedCents = invoices
    .filter((inv) => inv.status !== 'Refunded')
    .reduce((sum, inv) => sum + Math.max(0, toCents(inv.totalAmount)), 0);

  const outstandingCents = invoices
    .filter((inv) => inv.status !== 'Refunded')
    .reduce(
      (sum, inv) => sum + Math.max(0, toCents(inv.totalAmount) - toCents(inv.paidAmount)),
      0
    );

  const byMethod: Record<string, number> = {};
  for (const [k, v] of Object.entries(byMethodCents)) {
    byMethod[k] = fromCents(v);
  }

  return {
    invoicedRevenue: fromCents(invoicedCents),
    grossRevenue: fromCents(grossCents),
    refundsTotal: fromCents(refundsCents),
    cashRefundsTotal: fromCents(cashRefundsCents),
    instaPayRefundsTotal: fromCents(instaPayRefundsCents),
    netRevenue: fromCents(grossCents - refundsCents),
    outstandingBalance: fromCents(outstandingCents),
    dailyRevenue: fromCents(dailyCents),
    monthlyRevenue: fromCents(monthlyCents),
    byMethod,
  };
}

export function computeFinancialSummaryByCurrency(
  invoices: Invoice[],
  transactions: PaymentTransaction[],
  targetDate: string,
  targetMonthPrefix: string
): Record<CurrencyCode, FinancialSummarySnapshot> {
  const invoiceCurrencyById = new Map<string, CurrencyCode>();
  for (const inv of invoices) {
    invoiceCurrencyById.set(inv.id, inv.currency ?? 'USD');
  }

  const egpInvoices = invoices.filter((i) => (i.currency ?? 'USD') === 'EGP');
  const usdInvoices = invoices.filter((i) => (i.currency ?? 'USD') === 'USD');

  const egpTxs = transactions.filter(
    (t) => (t.currency ?? invoiceCurrencyById.get(t.invoiceId) ?? 'USD') === 'EGP'
  );
  const usdTxs = transactions.filter(
    (t) => (t.currency ?? invoiceCurrencyById.get(t.invoiceId) ?? 'USD') === 'USD'
  );

  return {
    EGP: computeFinancialSummary(egpInvoices, egpTxs, targetDate, targetMonthPrefix),
    USD: computeFinancialSummary(usdInvoices, usdTxs, targetDate, targetMonthPrefix),
  };
}

export function calculateAgeFromDob(
  dobStr: string,
  referenceDateStr = '2026-11-14'
): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr.trim())) return null;
  const [y, m, d] = dobStr.split('-').map(Number);
  const [ry, rm, rd] = referenceDateStr.split('-').map(Number);
  if (!y || !m || !d || !ry || !rm || !rd) return null;
  if (y < 1900 || y > ry) return null;
  let age = ry - y;
  if (rm < m || (rm === m && rd < d)) {
    age -= 1;
  }
  if (age < 0 || age > 125) return null;
  return age;
}

export function computeInvoiceDiscount(params: {
  subtotal: number;
  discountType: 'fixed' | 'percent';
  discountValue: number;
}): { discountAmount: number; finalTotal: number } {
  const subtotalCents = Math.max(0, toCents(params.subtotal));
  const rawVal = Number(params.discountValue);
  if (!Number.isFinite(rawVal) || rawVal <= 0 || subtotalCents === 0) {
    return { discountAmount: 0, finalTotal: fromCents(subtotalCents) };
  }
  let discountCents = 0;
  if (params.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, rawVal));
    discountCents = Math.round((subtotalCents * pct) / 100);
  } else {
    discountCents = toCents(rawVal);
  }
  discountCents = Math.min(subtotalCents, Math.max(0, discountCents));
  const finalCents = Math.max(0, subtotalCents - discountCents);
  return {
    discountAmount: fromCents(discountCents),
    finalTotal: fromCents(finalCents),
  };
}

export function computeCustodyDeltaFromAllocations(
  allocations: PaymentAllocation[]
): number {
  const cashCents = allocations
    .filter((a) => a.isCash)
    .reduce((sum, a) => sum + Math.max(0, toCents(a.amount)), 0);
  return fromCents(cashCents);
}

export function validateSplitPayment(params: {
  allocations: PaymentAllocation[];
  remainingDue: number;
  hasOpenCashDrawer: boolean;
  locale?: 'en' | 'ar';
}): string | null {
  const locale = params.locale ?? 'en';
  if (!params.allocations || params.allocations.length === 0) {
    return locale === 'ar'
      ? 'أضف طريقة دفع واحدة على الأقل.'
      : 'Add at least one payment allocation row.';
  }
  let totalCents = 0;
  let hasCash = false;
  for (const alloc of params.allocations) {
    const cents = toCents(alloc.amount);
    if (!Number.isFinite(alloc.amount) || cents <= 0) {
      return locale === 'ar'
        ? 'يجب أن يكون مبلغ كل سطر دفع أكبر من الصفر.'
        : 'Each payment split row must be greater than zero.';
    }
    totalCents += cents;
    if (alloc.isCash) hasCash = true;
  }
  const remainingCents = toCents(params.remainingDue);
  if (totalCents <= 0) {
    return locale === 'ar'
      ? 'أدخل مبلغ سداد صالح.'
      : 'Enter a valid payment total.';
  }
  if (totalCents > remainingCents) {
    return locale === 'ar'
      ? 'إجمالي الدفعة المقسمة يتجاوز الرصيد المتبقي على الفاتورة.'
      : 'Split payment total exceeds remaining invoice balance.';
  }
  if (hasCash && !params.hasOpenCashDrawer) {
    return locale === 'ar'
      ? 'افتح درج العهدة النقدية للمناوبة قبل تحصيل جزء نقدي.'
      : 'Open your shift Cash Custody drawer before accepting a Cash portion.';
  }
  return null;
}

export function validatePatientRegistration(
  input: {
    name: string;
    age: string;
    phone: string;
    diagnosis: string;
  },
  locale: 'en' | 'ar' = 'en'
): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.name.trim() || input.name.trim().length < 2) {
    errors.name =
      locale === 'ar'
        ? 'أدخل الاسم الكامل للمريض (حرفان على الأقل).'
        : 'Enter patient full name (at least 2 characters).';
  }
  const parsedAge = Number(input.age);
  if (
    !input.age.trim() ||
    Number.isNaN(parsedAge) ||
    parsedAge < 1 ||
    parsedAge > 120
  ) {
    errors.age =
      locale === 'ar'
        ? 'أدخل عمراً صحيحاً بين 1 و 120 سنة.'
        : 'Enter a valid age between 1 and 120.';
  }
  if (!input.phone.trim() || input.phone.trim().length < 6) {
    errors.phone =
      locale === 'ar'
        ? 'أدخل رقم هاتف تواصل صحيح.'
        : 'Enter a valid contact phone number.';
  }
  if (!input.diagnosis.trim() || input.diagnosis.trim().length < 3) {
    errors.diagnosis =
      locale === 'ar'
        ? 'أدخل التشخيص الأساسي للعلاج الطبيعي أو الشكوى الرئيسية.'
        : 'Enter primary physiotherapy diagnosis or chief complaint.';
  }
  return errors;
}

export function validatePaymentInput(
  input: {
    invoiceId: string;
    amount: string;
    maxAmount?: number;
  },
  locale: 'en' | 'ar' = 'en'
): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.invoiceId) {
    errors.invoiceId = locale === 'ar' ? 'اختر الفاتورة.' : 'Select an invoice.';
  }
  const num = Number(input.amount);
  const cents = toCents(num);
  if (!input.amount.trim() || !Number.isFinite(num) || cents <= 0) {
    errors.amount =
      locale === 'ar'
        ? 'أدخل مبلغ دفع صحيح أكبر من الصفر.'
        : 'Enter a valid positive payment amount.';
  } else if (
    input.maxAmount !== undefined &&
    cents > toCents(input.maxAmount)
  ) {
    errors.amount =
      locale === 'ar'
        ? `المبلغ يتجاوز الرصيد المتبقي ($${roundCurrency(input.maxAmount).toFixed(2)}).`
        : `Amount exceeds remaining balance ($${roundCurrency(input.maxAmount).toFixed(2)}).`;
  }
  return errors;
}

export function validateRefundInput(
  input: {
    invoiceId: string;
    amount: string;
    refundableBalance: number;
    refundChannel: RefundChannel;
    hasInstaPayProof: boolean;
    activeOpenDrawerExpectedCash?: number | null;
    notes: string;
  },
  locale: 'en' | 'ar' = 'en'
): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.invoiceId) {
    errors.invoiceId = locale === 'ar' ? 'اختر الفاتورة.' : 'Select an invoice.';
  }
  const num = Number(input.amount);
  const cents = toCents(num);
  const refundableCents = toCents(input.refundableBalance);

  if (!input.amount.trim() || !Number.isFinite(num) || cents <= 0) {
    errors.amount =
      locale === 'ar'
        ? 'أدخل مبلغ استرداد صحيح أكبر من الصفر.'
        : 'Enter a valid positive refund amount.';
  } else if (cents > refundableCents) {
    errors.amount =
      locale === 'ar'
        ? `مبلغ الاسترداد يتجاوز الرصيد المدفوع القابل للاسترداد ($${roundCurrency(
            input.refundableBalance
          ).toFixed(2)}).`
        : `Refund amount exceeds refundable paid balance ($${roundCurrency(
            input.refundableBalance
          ).toFixed(2)}).`;
  } else if (input.refundChannel === 'Cash') {
    if (
      input.activeOpenDrawerExpectedCash === null ||
      input.activeOpenDrawerExpectedCash === undefined
    ) {
      errors.channel =
        locale === 'ar'
          ? 'لا يوجد درج عهدة نقدية مفتوح ومصرح به للموظف لتنفيذ الاسترداد النقدي.'
          : 'No open Cash Custody drawer is active for the authenticated employee to issue a Cash refund.';
    } else if (cents > toCents(input.activeOpenDrawerExpectedCash)) {
      errors.amount =
        locale === 'ar'
          ? `الرصيد النقدي المتاح في الدرج ($${roundCurrency(
              input.activeOpenDrawerExpectedCash
            ).toFixed(2)}) غير كافٍ لتغطية هذا الاسترداد النقدي.`
          : `Active Cash Custody drawer balance ($${roundCurrency(
              input.activeOpenDrawerExpectedCash
            ).toFixed(2)}) is insufficient for this Cash refund.`;
    }
  }

  if (input.refundChannel === 'InstaPay' && !input.hasInstaPayProof) {
    errors.proof =
      locale === 'ar'
        ? 'يجب إرفاق صورة إثبات التحويل عبر InstaPay قبل تأكيد الاسترداد.'
        : 'An InstaPay transfer confirmation screenshot image is required before confirming an InstaPay refund.';
  }

  if (!input.notes.trim() || input.notes.trim().length < 3) {
    errors.notes =
      locale === 'ar'
        ? 'أدخل سبب الاسترداد بشكل واضح.'
        : 'Enter a clear reason for issuing the refund.';
  }

  return errors;
}

export function validateHandoverInput(
  input: {
    fromEmployeeId: string;
    toEmployeeId: string;
    amount: string;
    actualAmount: string;
    availableExpectedCash?: number;
  },
  locale: 'en' | 'ar' = 'en'
): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.fromEmployeeId) {
    errors.fromEmployeeId =
      locale === 'ar'
        ? 'اختر الموظف المسلّم للعهدة.'
        : 'Select handing-over employee.';
  }
  if (!input.toEmployeeId) {
    errors.toEmployeeId =
      locale === 'ar'
        ? 'اختر الموظف المستلم للعهدة.'
        : 'Select receiving employee.';
  } else if (input.fromEmployeeId === input.toEmployeeId) {
    errors.toEmployeeId =
      locale === 'ar'
        ? 'يجب أن يكون الموظف المستلم مختلفاً عن الموظف المسلّم.'
        : 'Receiving employee must be different from handing-over employee.';
  }
  const amt = Number(input.amount);
  if (!input.amount.trim() || !Number.isFinite(amt) || toCents(amt) <= 0) {
    errors.amount =
      locale === 'ar'
        ? 'أدخل مبلغ التسليم المتوقع بشكل صحيح.'
        : 'Enter a valid handover amount.';
  }
  const actual = Number(input.actualAmount);
  if (!input.actualAmount.trim() || !Number.isFinite(actual) || toCents(actual) < 0) {
    errors.actualAmount =
      locale === 'ar'
        ? 'أدخل المبلغ النقدي الفعلي المعدود.'
        : 'Enter actual counted cash amount.';
  } else if (
    input.availableExpectedCash !== undefined &&
    toCents(actual) > toCents(input.availableExpectedCash)
  ) {
    errors.actualAmount =
      locale === 'ar'
        ? `مبلغ التسليم يتجاوز الرصيد النقدي المتاح في الدرج ($${roundCurrency(
            input.availableExpectedCash
          ).toFixed(2)}).`
        : `Handover exceeds drawer expected cash ($${roundCurrency(
            input.availableExpectedCash
          ).toFixed(2)}).`;
  }
  return errors;
}

export function computeUpdatedInvoiceTotals(
  invoice: Invoice,
  deltaAmount: number,
  kind: 'Payment' | 'Refund'
): Invoice {
  const nextPaid =
    kind === 'Payment'
      ? addCurrency(invoice.paidAmount, deltaAmount)
      : Math.max(0, subtractCurrency(invoice.paidAmount, deltaAmount));
  const nextPaidCents = toCents(nextPaid);
  const totalCents = toCents(invoice.totalAmount);

  let status: Invoice['status'];
  if (kind === 'Refund' && nextPaidCents === 0) {
    status = 'Refunded';
  } else if (nextPaidCents >= totalCents) {
    status = 'Paid';
  } else if (nextPaidCents > 0) {
    status = 'Partial';
  } else {
    status = 'Unpaid';
  }

  return {
    ...invoice,
    paidAmount: nextPaid,
    status,
  };
}

export function resolveSessionInvoice(
  session: TreatmentSession,
  invoices: Invoice[],
  plans: TreatmentPlan[],
  packages: TreatmentPackage[]
): Invoice | null {
  const direct = invoices.find((inv) => inv.sessionId === session.id);
  if (direct) return direct;

  if (session.treatmentPlanId) {
    const plan = plans.find((pl) => pl.id === session.treatmentPlanId);
    if (plan) {
      const matchedPkg = packages.find((pkg) => pkg.name === plan.packageName);
      const planInvoices = invoices.filter(
        (inv) =>
          inv.patientId === session.patientId &&
          (inv.description === plan.packageName ||
            (matchedPkg ? inv.packageId === matchedPkg.id : false))
      );
      if (planInvoices.length > 0) {
        return (
          planInvoices.find(
            (inv) => inv.status === 'Unpaid' || inv.status === 'Partial'
          ) ?? planInvoices[0]
        );
      }
    }
  }

  const singlePkg = packages.find((pkg) => pkg.sessionsIncluded === 1);
  const patientInvoices = invoices.filter(
    (inv) => inv.patientId === session.patientId && !inv.sessionId
  );

  if (singlePkg) {
    const singleInvoice = patientInvoices.find(
      (inv) =>
        inv.packageId === singlePkg.id || inv.description === singlePkg.name
    );
    if (singleInvoice) return singleInvoice;
  }

  return (
    patientInvoices.find(
      (inv) => inv.status === 'Unpaid' || inv.status === 'Partial'
    ) ??
    patientInvoices[0] ??
    null
  );
}

/**
 * Computes deduplicated Today's Treatment Sessions for a specific patient,
 * ordered most recent first (Part 5).
 */
export function getPatientTodaysSessions(
  sessions: TreatmentSession[],
  patientId: string,
  todayDate: string
): TreatmentSession[] {
  const seenIds = new Set<string>();
  const matches: TreatmentSession[] = [];
  for (const s of sessions) {
    if (s.patientId !== patientId) continue;
    if (s.date !== todayDate) continue;
    if (seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    matches.push(s);
  }
  return matches.sort((a, b) => {
    const timeA = a.endTime ?? a.startTime;
    const timeB = b.endTime ?? b.startTime;
    return timeB.localeCompare(timeA);
  });
}

/** Resolves an invoice currency with EGP fallback without mutating stored records. */
export function resolveInvoiceCurrency(
  invoice: Pick<Invoice, 'currency'> | null | undefined
): CurrencyCode {
  return invoice?.currency === 'USD' ? 'USD' : 'EGP';
}

/** Resolves a cash custody drawer currency with EGP fallback for legacy drawers. */
export function resolveCustodyCurrency(
  currencyOrAccount: CurrencyCode | Pick<CashCustodyAccount, 'currency'> | null | undefined
): CurrencyCode {
  const code =
    typeof currencyOrAccount === 'string'
      ? currencyOrAccount
      : currencyOrAccount?.currency;
  return code === 'USD' ? 'USD' : 'EGP';
}

export function methodRequiresCashDrawer(
  methodCode: string,
  methods: readonly Pick<PaymentMethodConfig, 'code' | 'isCash'>[]
): boolean {
  const normalized = methodCode.trim().toLowerCase();
  const matched = methods.find((m) => m.code.trim().toLowerCase() === normalized);
  if (matched) return Boolean(matched.isCash);
  return false;
}

export function planSplitRowAddition(
  rows: ReadonlyArray<{ amount: string }>,
  remainingDue: number
): { amounts: string[]; newAmount: string } | null {
  const remainingCents = toCents(remainingDue);
  if (remainingCents <= 0) return null;

  const rowCents = rows.map((r) => Math.max(0, toCents(Number(r.amount || 0))));
  const allocatedCents = rowCents.reduce((sum, c) => sum + c, 0);

  if (allocatedCents < remainingCents) {
    const delta = remainingCents - allocatedCents;
    return {
      amounts: rows.map((r, idx) =>
        r.amount.trim() ? r.amount : fromCents(rowCents[idx]).toFixed(2)
      ),
      newAmount: fromCents(delta).toFixed(2),
    };
  }

  // Already fully allocated: split the largest row in half so no empty/negative row is created.
  let maxIdx = 0;
  for (let i = 1; i < rowCents.length; i += 1) {
    if (rowCents[i] > rowCents[maxIdx]) maxIdx = i;
  }
  const sourceCents = rowCents[maxIdx] ?? 0;
  if (sourceCents < 2) return null;
  const newCents = Math.floor(sourceCents / 2);
  const keptCents = sourceCents - newCents;
  const nextAmounts = rows.map((r, idx) =>
    idx === maxIdx ? fromCents(keptCents).toFixed(2) : r.amount
  );
  return {
    amounts: nextAmounts,
    newAmount: fromCents(newCents).toFixed(2),
  };
}

export function listInvoiceTransactions(
  transactions: readonly PaymentTransaction[],
  invoiceId: string
): PaymentTransaction[] {
  return transactions
    .filter((tx) => tx.invoiceId === invoiceId)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function getLatestInvoicePaymentReceipt(
  transactions: readonly PaymentTransaction[],
  invoiceId: string
): PaymentTransaction | null {
  return (
    listInvoiceTransactions(transactions, invoiceId).find(
      (tx) => tx.type === 'Payment'
    ) ?? null
  );
}

export interface InvoiceCollectionUiState {
  canCollect: boolean;
  isSettled: boolean;
  remainingCents: number;
  blockedReason: 'paid' | 'refunded' | 'permission' | null;
  blockedErrorCode: string | null;
  canViewReceipt: boolean;
  canViewHistory: boolean;
}

export function getInvoiceCollectionUiState(
  invoice: Invoice,
  options: {
    canCollect: boolean;
    hasPaymentHistory: boolean;
  }
): InvoiceCollectionUiState {
  const remainingCents = Math.max(
    0,
    toCents(invoice.totalAmount) - toCents(invoice.paidAmount)
  );
  const isRefunded = invoice.status === 'Refunded';
  const isPaid = invoice.status === 'Paid' || (!isRefunded && remainingCents === 0);
  const isSettled = isPaid || isRefunded;

  let blockedReason: InvoiceCollectionUiState['blockedReason'] = null;
  let blockedErrorCode: string | null = null;

  if (isRefunded) {
    blockedReason = 'refunded';
    blockedErrorCode = 'ERR_INVOICE_REFUNDED';
  } else if (isPaid) {
    blockedReason = 'paid';
    blockedErrorCode = 'ERR_INVOICE_ALREADY_PAID';
  } else if (!options.canCollect) {
    blockedReason = 'permission';
    blockedErrorCode = 'ERR_FORBIDDEN_PAYMENT';
  }

  return {
    canCollect: !isSettled && options.canCollect,
    isSettled,
    remainingCents,
    blockedReason,
    blockedErrorCode,
    canViewReceipt: options.hasPaymentHistory && (invoice.paidAmount > 0 || isPaid),
    canViewHistory: options.hasPaymentHistory,
  };
}

export function getPaymentErrorMessage(
  errorCode: string,
  options: { locale?: 'en' | 'ar'; currency?: CurrencyCode } = {}
): string {
  const locale = options.locale ?? 'en';
  const currency = options.currency ?? 'EGP';

  const enMap: Record<string, string> = {
    ERR_NO_OPEN_CUSTODY_DRAWER: `Open a Cash Custody drawer (${currency}) for your shift before accepting a cash payment.`,
    ERR_OVERPAYMENT_REJECTED: 'The entered amount exceeds the remaining invoice balance.',
    ERR_INVALID_PAYMENT_AMOUNT: 'Enter a valid payment amount greater than zero.',
    ERR_INVOICE_NOT_FOUND: 'The selected invoice could not be found.',
    ERR_INVOICE_ALREADY_PAID: 'This invoice is already fully paid.',
    ERR_INVOICE_REFUNDED: 'This invoice has been refunded and cannot be collected.',
    ERR_PAYMENT_METHOD_INACTIVE: 'The selected payment method is inactive. Choose an enabled payment method.',
    ERR_FORBIDDEN_PAYMENT: 'You do not have permission to collect payments.',
    ERR_FORBIDDEN_PAYMENT_PERMISSION: 'Payment collection requires an explicit Owner grant for this account.',
    ERR_FORBIDDEN_ROLE: 'Your role is not authorized to perform this payment action.',
    ERR_INSUFFICIENT_DRAWER_CASH: `Available Cash Custody drawer balance (${currency}) is insufficient for this refund.`,
    ERR_INSTAPAY_PROOF_REQUIRED: 'Attach an InstaPay transfer confirmation screenshot before issuing this refund.',
  };

  const arMap: Record<string, string> = {
    ERR_NO_OPEN_CUSTODY_DRAWER: `يرجى فتح درج العهدة النقدية (${currency}) لمناوبتك قبل تحصيل دفعة نقدية.`,
    ERR_OVERPAYMENT_REJECTED: 'المبلغ المدخل يتجاوز الرصيد المتبقي على الفاتورة.',
    ERR_INVALID_PAYMENT_AMOUNT: 'أدخل مبلغ دفع صالحاً أكبر من الصفر.',
    ERR_INVOICE_NOT_FOUND: 'تعذر العثور على الفاتورة المحددة.',
    ERR_INVOICE_ALREADY_PAID: 'تم سداد هذه الفاتورة بالكامل بالفعل.',
    ERR_INVOICE_REFUNDED: 'تم استرداد هذه الفاتورة ولا يمكن تحصيلها.',
    ERR_PAYMENT_METHOD_INACTIVE: 'طريقة الدفع المحددة غير مفعّلة. اختر طريقة دفع مفعّلة.',
    ERR_FORBIDDEN_PAYMENT: 'ليست لديك صلاحية تحصيل المدفوعات.',
    ERR_FORBIDDEN_PAYMENT_PERMISSION: 'يتطلب تحصيل المدفوعات تفويضاً صريحاً من المالك لهذا الحساب.',
    ERR_FORBIDDEN_ROLE: 'دورك الحالي غير مخوّل لتنفيذ هذه العملية المالية.',
    ERR_INSUFFICIENT_DRAWER_CASH: `الرصيد المتاح في درج العهدة النقدية (${currency}) غير كافٍ لهذا الاسترداد.`,
    ERR_INSTAPAY_PROOF_REQUIRED: 'يرجى إرفاق صورة إثبات تحويل InstaPay قبل تنفيذ الاسترداد.',
  };

  if (locale === 'ar') {
    return (
      arMap[errorCode] ??
      'تعذر تسجيل الدفعة المالية. يرجى مراجعة البيانات والمحاولة مرة أخرى.'
    );
  }
  return (
    enMap[errorCode] ??
    'Payment could not be recorded. Please verify the invoice and payment details and try again.'
  );
}

