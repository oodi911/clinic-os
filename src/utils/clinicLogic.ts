import {
  Appointment,
  AppointmentStatus,
  CashCustodyAccount,
  ClinicSettings,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentPermissionState,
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

// Strict RBAC Matrix (Owner = Super Admin, Admin = Clinic Operations Admin, Receptionist, Therapist)
export function canAccessScreen(role: UserRole, screen: ScreenId): boolean {
  // The read-only Overview dashboard is available to every authenticated role.
  // This is an additive screen allowance; all existing screen rules below are unchanged.
  if (screen === 'overview') return true;
  // Admin: all clinic operations and monitoring, but not owner-only user management.
  if (role === 'admin') {
    return screen !== 'users';
  }
  // Owner: full access, including staff & role administration.
  if (role === 'owner') return true;
  if (role === 'receptionist') {
    return (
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
  // Additional approved roles are explicit allowlists. Any unlisted screen is
  // denied; no new role inherits another role's access by falling through.
  if (role === 'hr') {
    return screen === 'users' || screen === 'settings';
  }
  if (role === 'it_support') {
    return screen === 'monitoring' || screen === 'settings';
  }
  if (role === 'accountant') {
    // Read-only financial reporting; no cashier, custody or clinical access.
    return screen === 'financials' || screen === 'settings';
  }
  if (role === 'doctor' || role === 'doctor_assistant') {
    return (
      screen === 'reception' ||
      screen === 'appointments' ||
      screen === 'patients' ||
      screen === 'sessions' ||
      screen === 'doctor-workspace' ||
      screen === 'settings'
    );
  }
  // Therapist: clinical care + personal preferences only (no Cashier, Custody, Financials, Monitoring)
  return (
    screen === 'reception' ||
    screen === 'appointments' ||
    screen === 'patients' ||
    screen === 'sessions' ||
    screen === 'doctor-workspace' ||
    screen === 'settings'
  );
}

/** Read/write clinical workspace access; never includes financial operations. */
export function canAccessDoctorWorkspace(role: UserRole): boolean {
  return canWriteClinicalRecords(role);
}

export function canAccessCashier(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
}

export function canAccessFinancials(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist' || role === 'accountant';
}

/** Roles that may create or edit clinical patient records and session notes. */
export function canWriteClinicalRecords(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'therapist' ||
    role === 'doctor' ||
    role === 'doctor_assistant'
  );
}

export function canAccessCustody(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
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

/** User/role administration is an owner-only capability. */
export function canManageUsers(role: UserRole): boolean {
  return role === 'owner';
}

/**
 * Roles whose access is scoped to a clinician profile. This is the single
 * source of truth for therapist linkage on staff accounts: unrelated roles
 * must neither be blocked by, nor silently linked to, a therapist record.
 * New clinical roles can be added here only after the role schema is approved.
 */
const THERAPIST_LINKED_ROLES: UserRole[] = ['therapist'];

export function requiresTherapistLink(role: UserRole): boolean {
  return THERAPIST_LINKED_ROLES.includes(role);
}

/**
 * Snapshot projection for clinic settings. Owner/admin keep the full object
 * (the server still blocks them from editing fields they are not allowed to).
 * Receptionists and therapists never receive the admin collection-grant list;
 * operational fields needed for their approved screens are preserved so no
 * existing workflow breaks.
 */
export function projectClinicSettingsForRole(
  settings: ClinicSettings,
  role: UserRole
): ClinicSettings {
  if (role === 'owner' || role === 'admin') return settings;
  const { paymentPermissions: _withheld, ...safe } = settings;
  return safe;
}

export function canViewPatientBilling(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist' || role === 'accountant';
}

/**
 * Collection rights. Owners and receptionists are implicit; Admins require an
 * explicit, per-user grant. Callers must pass the persisted permission state
 * and the acting user id — omitting them fails closed for Admin.
 */
export function canCollectPayments(
  role: UserRole,
  permission?: PaymentPermissionState,
  userId?: string
): boolean {
  if (role === 'owner' || role === 'receptionist') return true;
  if (role !== 'admin' || !userId) return false;
  return (permission?.adminPaymentCollectorUserIds ?? []).includes(userId);
}

export function canCreateInvoices(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
}

export function canIssueRefunds(role: UserRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
}

/**
 * Legacy invoices were seeded without an explicit currency. Clinic policy for
 * those records is a read-only EGP fallback at the point of use. This must not
 * be used to rewrite stored invoice data.
 */
export const LEGACY_INVOICE_CURRENCY: CurrencyCode = 'EGP';

export function resolveInvoiceCurrency(
  invoice: Pick<Invoice, 'currency'> | null | undefined
): CurrencyCode {
  return invoice?.currency ?? LEGACY_INVOICE_CURRENCY;
}

/**
 * One read-only fallback policy for legacy cash custody records. All drawer
 * lookup, opening, handover and summary paths must use this so a legacy drawer
 * is never classified as EGP in one screen and USD in another. Stored records
 * are never rewritten.
 */
export function resolveCustodyCurrency(
  currency: CurrencyCode | null | undefined
): CurrencyCode {
  return currency ?? LEGACY_INVOICE_CURRENCY;
}

/** One attribution policy for legacy users without an employeeId. */
export const LEGACY_EMPLOYEE_ID = 'emp-1';

export function resolveEmployeeId(employeeId: string | null | undefined): string {
  return employeeId || LEGACY_EMPLOYEE_ID;
}

type PaymentErrorCode =
  | 'ERR_NO_OPEN_CUSTODY_DRAWER'
  | 'ERR_OVERPAYMENT_REJECTED'
  | 'ERR_INVALID_PAYMENT_AMOUNT'
  | 'ERR_INVOICE_NOT_FOUND'
  | 'ERR_INVOICE_ALREADY_PAID'
  | 'ERR_INVOICE_REFUNDED'
  | 'ERR_PAYMENT_METHOD_INACTIVE'
  | 'ERR_PAYMENT_METHOD_NOT_FOUND'
  | 'ERR_FORBIDDEN_PAYMENT'
  | 'ERR_FORBIDDEN_PAYMENT_PERMISSION';

const PAYMENT_ERROR_MESSAGES: Record<
  PaymentErrorCode,
  { en: string; ar: string }
> = {
  ERR_NO_OPEN_CUSTODY_DRAWER: {
    en: 'Open a Cash Custody drawer for your account before collecting Cash.',
    ar: 'افتح درج عهدة نقدية لحسابك قبل تحصيل الدفع النقدي.',
  },
  ERR_OVERPAYMENT_REJECTED: {
    en: 'The entered amount exceeds the remaining invoice balance.',
    ar: 'المبلغ المدخل يتجاوز الرصيد المتبقي على الفاتورة.',
  },
  ERR_INVALID_PAYMENT_AMOUNT: {
    en: 'Enter a payment amount greater than zero for every selected method.',
    ar: 'أدخل مبلغ دفع أكبر من الصفر لكل وسيلة محددة.',
  },
  ERR_INVOICE_NOT_FOUND: {
    en: 'The selected invoice could not be found. Refresh and select it again.',
    ar: 'تعذر العثور على الفاتورة المحددة. حدّث الصفحة ثم اخترها مرة أخرى.',
  },
  ERR_INVOICE_ALREADY_PAID: {
    en: 'This invoice is fully paid. View its receipt or payment history instead.',
    ar: 'هذه الفاتورة مدفوعة بالكامل. اعرض الإيصال أو سجل المدفوعات بدلاً من التحصيل.',
  },
  ERR_INVOICE_REFUNDED: {
    en: 'This invoice has been fully refunded and cannot receive payments.',
    ar: 'تم استرداد مبلغ هذه الفاتورة بالكامل ولا يمكن تحصيل مدفوعات عليها.',
  },
  ERR_PAYMENT_METHOD_INACTIVE: {
    en: 'One of the selected payment methods is inactive. Choose another method.',
    ar: 'إحدى وسائل الدفع المحددة غير مفعّلة. اختر وسيلة أخرى.',
  },
  ERR_PAYMENT_METHOD_NOT_FOUND: {
    en: 'One of the selected payment methods is not configured. Choose another method.',
    ar: 'إحدى وسائل الدفع المحددة غير معرّفة. اختر وسيلة أخرى.',
  },
  ERR_FORBIDDEN_PAYMENT: {
    en: 'Your role is not authorized to collect payments.',
    ar: 'دورك غير مخوّل بتحصيل المدفوعات.',
  },
  ERR_FORBIDDEN_PAYMENT_PERMISSION: {
    en: 'Your account does not have the explicit payment collection grant.',
    ar: 'حسابك لا يمتلك صلاحية التحصيل المباشرة المطلوبة.',
  },
};

/** Converts server error codes into safe, actionable collection messages. */
export function getPaymentErrorMessage(
  code: string,
  options: { locale?: 'en' | 'ar'; currency?: CurrencyCode } = {}
): string {
  const locale = options.locale ?? 'en';
  const fallback =
    locale === 'ar'
      ? 'تعذر تسجيل الدفعة. راجع الرصيد ووسيلة الدفع وحالة الدرج، ثم أعد المحاولة.'
      : 'Payment could not be recorded. Check the balance, payment method, and cash drawer status, then try again.';
  const known = PAYMENT_ERROR_MESSAGES[code as PaymentErrorCode];
  if (!known) return fallback;
  const message = locale === 'ar' ? known.ar : known.en;
  return code === 'ERR_NO_OPEN_CUSTODY_DRAWER'
    ? `${message} (${options.currency ?? LEGACY_INVOICE_CURRENCY})`
    : message;
}

export type InvoiceCollectionBlockReason =
  | 'permission'
  | 'refunded'
  | 'paid'
  | null;

export interface InvoiceCollectionUiState {
  remainingCents: number;
  remainingAmount: number;
  isSettled: boolean;
  canCollect: boolean;
  canViewReceipt: boolean;
  canViewHistory: boolean;
  blockedReason: InvoiceCollectionBlockReason;
  blockedErrorCode: string | null;
}

/**
 * Single source of truth for invoice-row and invoice-detail actions. It keeps
 * collection fail-closed while giving settled invoices a receipt/history path
 * instead of a misleading disabled Collect button.
 */
export function getInvoiceCollectionUiState(
  invoice: Invoice,
  options: { canCollect: boolean; hasPaymentHistory: boolean }
): InvoiceCollectionUiState {
  const remainingCents = Math.max(
    0,
    toCents(invoice.totalAmount) - toCents(invoice.paidAmount)
  );
  const isSettled = remainingCents === 0;
  const isRefunded = invoice.status === 'Refunded';

  let blockedReason: InvoiceCollectionBlockReason = null;
  if (!options.canCollect) blockedReason = 'permission';
  else if (isRefunded) blockedReason = 'refunded';
  else if (isSettled) blockedReason = 'paid';

  const blockedErrorCode =
    blockedReason === 'permission'
      ? 'ERR_FORBIDDEN_PAYMENT'
      : blockedReason === 'refunded'
        ? 'ERR_INVOICE_REFUNDED'
        : blockedReason === 'paid'
          ? 'ERR_INVOICE_ALREADY_PAID'
          : null;

  return {
    remainingCents,
    remainingAmount: fromCents(remainingCents),
    isSettled,
    canCollect: options.canCollect && !isRefunded && !isSettled,
    canViewReceipt: options.hasPaymentHistory,
    canViewHistory: options.hasPaymentHistory,
    blockedReason,
    blockedErrorCode,
  };
}

/** Returns payment/refund records for one invoice, newest first. */
export function listInvoiceTransactions(
  transactions: PaymentTransaction[],
  invoiceId: string
): PaymentTransaction[] {
  return transactions
    .filter((tx) => tx.invoiceId === invoiceId)
    .slice()
    .sort((a, b) => (b.timestamp || b.date).localeCompare(a.timestamp || a.date));
}

/** Receipt actions should never point at a refund record. */
export function getLatestInvoicePaymentReceipt(
  transactions: PaymentTransaction[],
  invoiceId: string
): PaymentTransaction | null {
  return (
    listInvoiceTransactions(transactions, invoiceId).find((tx) => tx.type === 'Payment') ?? null
  );
}

/** Cash is the only configured method that depends on an open cash drawer. */
export function methodRequiresCashDrawer(
  methodCode: string,
  methods: PaymentMethodConfig[]
): boolean {
  return methods.find((method) => method.code === methodCode)?.isCash ?? methodCode === 'Cash';
}

export interface SplitAdditionPlan {
  /** Existing row amounts, preserved in integer cents. */
  amounts: string[];
  /** Amount for the newly added method row. */
  newAmount: string;
}

/**
 * Adds a split row without creating an invalid zero-value row. When the invoice
 * is already fully tendered, half of the largest allocation is moved to the new
 * row so the total and validation remain stable.
 */
export function planSplitRowAddition(
  rows: Array<{ amount: string }>,
  remainingAmount: number
): SplitAdditionPlan | null {
  const amountsCents = rows.map((row) => Math.max(0, toCents(row.amount || 0)));
  const remainingCents = Math.max(0, toCents(remainingAmount));
  const enteredCents = amountsCents.reduce((sum, value) => sum + value, 0);
  const leftoverCents = Math.max(0, remainingCents - enteredCents);

  if (leftoverCents > 0) {
    return {
      amounts: amountsCents.map((value) => fromCents(value).toFixed(2)),
      newAmount: fromCents(leftoverCents).toFixed(2),
    };
  }

  let largestIndex = 0;
  for (let i = 1; i < amountsCents.length; i += 1) {
    if (amountsCents[i] > amountsCents[largestIndex]) largestIndex = i;
  }
  const movableCents = Math.floor(amountsCents[largestIndex] / 2);
  if (movableCents <= 0) return null;

  const nextAmounts = amountsCents.map((value, index) =>
    index === largestIndex ? value - movableCents : value
  );
  return {
    amounts: nextAmounts.map((value) => fromCents(value).toFixed(2)),
    newAmount: fromCents(movableCents).toFixed(2),
  };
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
  late: 0,
  waiting: 1,
  'checked-in': 2,
  'in-session': 3,
  scheduled: 4,
  confirmed: 5,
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
        (!currency || resolveCustodyCurrency(acc.currency) === currency)
    );
    if (owned) return owned;
  }
  return null;
}

export interface FinancialSummarySnapshot {
  /** Value invoiced to patients (sales) — distinct from cash actually collected. */
  invoicedRevenue: number;
  /** Gross cash received before refunds — distinct from invoiced revenue. */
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
  let invoicedCents = 0;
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

  const activeInvoices = invoices.filter((inv) => inv.status !== 'Refunded');
  invoicedCents = activeInvoices.reduce(
    (sum, inv) => sum + toCents(inv.totalAmount),
    0
  );
  const outstandingCents = activeInvoices.reduce(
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
    invoiceCurrencyById.set(inv.id, resolveInvoiceCurrency(inv));
  }

  const egpInvoices = invoices.filter((i) => resolveInvoiceCurrency(i) === 'EGP');
  const usdInvoices = invoices.filter((i) => resolveInvoiceCurrency(i) === 'USD');

  const egpTxs = transactions.filter(
    (t) =>
      (t.currency ?? invoiceCurrencyById.get(t.invoiceId) ?? LEGACY_INVOICE_CURRENCY) === 'EGP'
  );
  const usdTxs = transactions.filter(
    (t) =>
      (t.currency ?? invoiceCurrencyById.get(t.invoiceId) ?? LEGACY_INVOICE_CURRENCY) === 'USD'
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
