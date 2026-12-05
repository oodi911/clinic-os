import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  Lock,
  Percent,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  CashCustodyAccount,
  CurrencyCode,
  DiscountPolicy,
  Invoice,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  Therapist,
  TreatmentPackage,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canAccessCashier,
  canCollectPayments,
  canCreateInvoices,
  computeCustodyDeltaFromAllocations,
  computeCustodyReconciliation,
  computeInvoiceDiscount,
  findActiveOpenCustodyAccount,
  getRemainingPlanSessions,
  resolveSessionInvoice,
  validateSplitPayment,
  ValidationErrors,
} from '../utils/clinicLogic';
import {
  formatCurrency,
  fromCents,
  generateInvoiceNumber,
  subtractCurrency,
  toCents,
} from '../utils/money';
import { createEntityId } from '../utils/syncEngine';
import { DEFAULT_PAYMENT_METHODS, TODAY_DATE } from '../data/clinicSeed';
import { useI18n } from '../i18n/I18nContext';
import {
  translateInvoiceStatus,
  translatePackageName,
  translatePaymentMethod,
  translateRoom,
  translateVisitType,
} from '../i18n/translations';

const FALLBACK_DISCOUNT_POLICY: DiscountPolicy = {
  maxFixedDiscountEgp: 500,
  maxPercentDiscount: 25,
  requireReason: true,
  allowCashierDiscount: true,
};

interface CashierViewProps {
  currentRole: UserRole;
  currentUserEmployeeId?: string;
  sessions: TreatmentSession[];
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  packages: TreatmentPackage[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods?: PaymentMethodConfig[];
  discountPolicy?: DiscountPolicy;
  activeCurrency?: CurrencyCode;
  custodyAccounts: CashCustodyAccount[];
  selectedSessionId: string;
  onSelectSession: (sessionId: string) => void;
  onRecordPayment: (payload: {
    invoiceId: string;
    patientId: string;
    amount: number;
    method: PaymentMethod;
    notes: string;
    idempotencyKey?: string;
  }) => Promise<PaymentTransaction | null>;
  onRecordSplitPayment?: (payload: {
    invoiceId: string;
    patientId: string;
    allocations: PaymentAllocation[];
    notes: string;
    idempotencyKey?: string;
  }) => Promise<PaymentTransaction | null>;
  onApplyDiscount?: (payload: {
    invoiceId: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    reason: string;
  }) => Promise<Invoice | null>;
  onCreateInvoice: (invoice: Invoice) => Promise<void> | void;
  onOpenCustodyDrawer?: (openingBalance: number, currency?: CurrencyCode) => Promise<void>;
  onPrintReceipt?: (transaction: PaymentTransaction) => void;
  onReturnToReception: () => void;
}

interface AllocationRowDraft {
  rowKey: string;
  methodCode: string;
  amount: string;
  reference: string;
}

export function CashierView({
  currentRole,
  currentUserEmployeeId,
  sessions,
  patients,
  therapists,
  plans,
  packages,
  invoices,
  transactions,
  paymentMethods = DEFAULT_PAYMENT_METHODS,
  discountPolicy = FALLBACK_DISCOUNT_POLICY,
  activeCurrency = 'EGP',
  custodyAccounts,
  selectedSessionId,
  onSelectSession,
  onRecordPayment,
  onRecordSplitPayment,
  onApplyDiscount,
  onCreateInvoice,
  onOpenCustodyDrawer,
  onPrintReceipt,
  onReturnToReception,
}: CashierViewProps) {
  const { locale, tx } = useI18n();
  const [filterMode, setFilterMode] = useState<'all' | 'due'>('all');
  const [splitRows, setSplitRows] = useState<AllocationRowDraft[]>([]);
  const [payNotes, setPayNotes] = useState('');
  const [payErrors, setPayErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [latestReceipt, setLatestReceipt] = useState<PaymentTransaction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [openingDrawer, setOpeningDrawer] = useState(false);

  // Discount state
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [applyingDiscount, setApplyingDiscount] = useState(false);

  const submittingRef = useRef(false);
  const attemptIdemKeyRef = useRef<string>('');

  const authorized = canAccessCashier(currentRole);
  const allowDiscount =
    canCollectPayments(currentRole) &&
    (discountPolicy.allowCashierDiscount || currentRole === 'owner');

  const activeMethods = useMemo(
    () =>
      paymentMethods
        .filter((m) => m.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [paymentMethods]
  );

  const paymentMethodsByCode = useMemo(
    () => Object.fromEntries(paymentMethods.map((m) => [m.code, m])),
    [paymentMethods]
  );

  const patientsById = useMemo(
    () => Object.fromEntries(patients.map((p) => [p.id, p])),
    [patients]
  );
  const therapistsById = useMemo(
    () => Object.fromEntries(therapists.map((t) => [t.id, t])),
    [therapists]
  );
  const plansById = useMemo(
    () => Object.fromEntries(plans.map((pl) => [pl.id, pl])),
    [plans]
  );

  const completedSessions = useMemo(() => {
    return sessions
      .filter((s) => s.status === 'completed')
      .sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.startTime.localeCompare(a.startTime);
      });
  }, [sessions]);

  const queueItems = useMemo(() => {
    return completedSessions
      .map((sess) => {
        const inv = resolveSessionInvoice(sess, invoices, plans, packages);
        const remainingDue = inv
          ? Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount))
          : null;
        return { session: sess, invoice: inv, remainingDue };
      })
      .filter((item) => {
        if (filterMode === 'due') {
          return item.invoice === null || toCents(item.remainingDue ?? 0) > 0;
        }
        return true;
      });
  }, [completedSessions, invoices, plans, packages, filterMode]);

  const selectedItem =
    queueItems.find((i) => i.session.id === selectedSessionId) ??
    completedSessions
      .map((sess) => {
        const inv = resolveSessionInvoice(sess, invoices, plans, packages);
        const remainingDue = inv
          ? Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount))
          : null;
        return { session: sess, invoice: inv, remainingDue };
      })
      .find((i) => i.session.id === selectedSessionId) ??
    queueItems[0] ??
    null;

  const selectedSession = selectedItem?.session ?? null;
  const linkedInvoice = selectedItem?.invoice ?? null;
  const remainingDue = selectedItem?.remainingDue ?? 0;
  const invoiceCurrency: CurrencyCode = linkedInvoice?.currency ?? activeCurrency;

  const activeEmployeeDrawer = useMemo(
    () =>
      findActiveOpenCustodyAccount(
        custodyAccounts,
        currentUserEmployeeId,
        invoiceCurrency
      ),
    [custodyAccounts, currentUserEmployeeId, invoiceCurrency]
  );

  const activeDrawerExpectedCash = activeEmployeeDrawer
    ? computeCustodyReconciliation(activeEmployeeDrawer).expectedCash
    : null;

  useEffect(() => {
    const defaultMethodCode = activeMethods[0]?.code ?? 'Cash';
    if (linkedInvoice && toCents(remainingDue) > 0) {
      setSplitRows([
        {
          rowKey: createEntityId('row'),
          methodCode: defaultMethodCode,
          amount: remainingDue.toFixed(2),
          reference: '',
        },
      ]);
      attemptIdemKeyRef.current = createEntityId(`idem-cashier-${linkedInvoice.id}`);
    } else {
      setSplitRows([]);
      attemptIdemKeyRef.current = '';
    }
    setPayErrors({});
    setSubmitError(null);
    setPayNotes('');
    setDiscountOpen(false);
    setDiscountError(null);
  }, [selectedSession?.id, linkedInvoice?.id, remainingDue, activeMethods]);

  useEffect(() => {
    setLatestReceipt(null);
  }, [selectedSession?.id]);

  if (!authorized) {
    return (
      <div
        role="alert"
        className="glass-surface rounded-2xl border-[#F87171]/50 p-8 text-center dark:border-[#F87171]/35"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#F87171]/30 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="typo-section-title mt-4 text-[#101D31] dark:text-[#F4F6FA]">
          {tx('Cashier Access Restricted', 'الوصول إلى الكاشير مقيد')}
        </h2>
        <p className="typo-body mx-auto mt-1.5 max-w-md text-[#52637A] dark:text-[#B8C4D5]">
          {tx(
            'Payment collection and invoice settlement are restricted to Receptionist, Admin, and Owner roles. Therapists may complete sessions and document clinical notes only.',
            'تحصيل المدفوعات وتسوية الفواتير مقتصر على موظف الاستقبال والمدير والمالك. يمكن للأخصائي إتمام الجلسات وتوثيق الملاحظات السريرية فقط.'
          )}
        </p>
        <button
          type="button"
          onClick={onReturnToReception}
          className="typo-btn typo-control mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-[#101D31] px-4 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          <span>{tx('Return to Reception', 'العودة إلى لوحة الاستقبال')}</span>
        </button>
      </div>
    );
  }

  // Prefer active currency single-session package (EGP 950.00) for new invoices
  const singlePackage =
    packages.find(
      (pkg) => pkg.sessionsIncluded === 1 && (pkg.currency ?? 'USD') === activeCurrency
    ) ??
    packages.find((pkg) => pkg.sessionsIncluded === 1) ??
    packages[0];

  const handleCreateStandaloneInvoice = () => {
    if (!selectedSession || linkedInvoice || !singlePackage) return;
    if (!canCreateInvoices(currentRole)) return;
    const invNum = generateInvoiceNumber(TODAY_DATE);
    const invCurr: CurrencyCode = singlePackage.currency ?? activeCurrency;
    const newInvoice: Invoice = {
      id: createEntityId('inv'),
      invoiceNumber: invNum,
      patientId: selectedSession.patientId,
      packageId: singlePackage.id,
      sessionId: selectedSession.id,
      description: singlePackage.name,
      currency: invCurr,
      subtotalAmount: singlePackage.price,
      totalAmount: singlePackage.price,
      paidAmount: 0,
      status: 'Unpaid',
      issuedDate: TODAY_DATE,
    };
    void onCreateInvoice(newInvoice);
  };

  const handleOpenMyDrawer = async () => {
    if (!onOpenCustodyDrawer || openingDrawer) return;
    setOpeningDrawer(true);
    setSubmitError(null);
    try {
      await onOpenCustodyDrawer(0, invoiceCurrency);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : tx('Failed to open cash custody drawer.', 'تعذر فتح درج العهدة النقدية.')
      );
    } finally {
      setOpeningDrawer(false);
    }
  };

  const addSplitRow = () => {
    const usedCodes = new Set(splitRows.map((r) => r.methodCode));
    const nextMethod =
      activeMethods.find((m) => !usedCodes.has(m.code)) ?? activeMethods[0];
    if (!nextMethod) return;
    const currentlyEntered = splitRows.reduce((s, r) => s + toCents(r.amount || 0), 0);
    const leftover = Math.max(0, toCents(remainingDue) - currentlyEntered);
    setSplitRows((prev) => [
      ...prev,
      {
        rowKey: createEntityId('row'),
        methodCode: nextMethod.code,
        amount: leftover > 0 ? fromCents(leftover).toFixed(2) : '',
        reference: '',
      },
    ]);
    setPayErrors({});
  };

  const removeSplitRow = (rowKey: string) => {
    setSplitRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowKey !== rowKey) : prev));
    setPayErrors({});
  };

  const draftAllocations: PaymentAllocation[] = splitRows.map((r) => {
    const cfg = paymentMethodsByCode[r.methodCode];
    return {
      methodCode: cfg?.code ?? r.methodCode,
      methodNameEn: cfg?.nameEn ?? r.methodCode,
      methodNameAr: cfg?.nameAr ?? r.methodCode,
      isCash: cfg ? cfg.isCash : r.methodCode === 'Cash',
      amount: Math.max(0, fromCents(toCents(r.amount || 0))),
      reference: r.reference?.trim() || undefined,
    };
  });

  const liveTotalTendered = fromCents(
    splitRows.reduce((s, r) => s + Math.max(0, toCents(r.amount || 0)), 0)
  );
  const liveCashPortion = computeCustodyDeltaFromAllocations(draftAllocations);
  const needsCashDrawer = toCents(liveCashPortion) > 0;

  const discountPreview = useMemo(() => {
    if (!linkedInvoice) return null;
    const subtotal =
      linkedInvoice.subtotalAmount ??
      linkedInvoice.totalAmount + (linkedInvoice.discountAmount ?? 0);
    const valNum = Number(discountValue);
    if (!discountValue.trim() || !Number.isFinite(valNum) || valNum < 0) {
      return {
        valid: false,
        discountAmount: 0,
        finalTotal: subtotal,
        effectivePercent: 0,
        error: tx('Enter a valid non-negative discount value.', 'أدخل قيمة خصم صالحة.'),
      };
    }

    const { discountAmount, finalTotal } = computeInvoiceDiscount({
      subtotal,
      discountType,
      discountValue: valNum,
    });
    const effectivePercent =
      subtotal > 0 ? Math.round((discountAmount / subtotal) * 1000) / 10 : 0;

    if (currentRole !== 'owner') {
      if (discountType === 'percent' && valNum > discountPolicy.maxPercentDiscount) {
        return {
          valid: false,
          discountAmount,
          finalTotal,
          effectivePercent,
          error: tx(
            `Discount exceeds clinic policy limit (${discountPolicy.maxPercentDiscount}%).`,
            `الخصم يتجاوز الحد الأقصى المسموح (${discountPolicy.maxPercentDiscount}%).`
          ),
        };
      }
      if (discountType === 'fixed' && valNum > discountPolicy.maxFixedDiscountEgp) {
        return {
          valid: false,
          discountAmount,
          finalTotal,
          effectivePercent,
          error: tx(
            `Fixed discount exceeds clinic policy limit (${discountPolicy.maxFixedDiscountEgp} EGP).`,
            `الخصم الثابت يتجاوز الحد الأقصى المسموح (${discountPolicy.maxFixedDiscountEgp} ج.م).`
          ),
        };
      }
    }

    if (toCents(finalTotal) < toCents(linkedInvoice.paidAmount)) {
      return {
        valid: false,
        discountAmount,
        finalTotal,
        effectivePercent,
        error: tx(
          'Discount cannot reduce final total below already paid amount.',
          'لا يمكن أن يقل الصافي بعد الخصم عن المبلغ المدفوع مسبقاً.'
        ),
      };
    }

    return {
      valid: true,
      discountAmount,
      finalTotal,
      effectivePercent,
      error: null as string | null,
    };
  }, [linkedInvoice, discountType, discountValue, currentRole, discountPolicy, tx]);

  const handleApplyDiscountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedInvoice || !onApplyDiscount || applyingDiscount) return;
    if (discountPolicy.requireReason && (!discountReason.trim() || discountReason.trim().length < 3)) {
      setDiscountError(
        tx(
          'Enter a clear reason for applying this manual discount.',
          'أدخل سبب الخصم اليدوي بشكل واضح.'
        )
      );
      return;
    }
    if (!discountPreview || !discountPreview.valid) {
      setDiscountError(
        discountPreview?.error ||
          tx('Enter a valid discount amount within policy limits.', 'أدخل قيمة خصم صالحة ضمن الحدود المسموحة.')
      );
      return;
    }
    setApplyingDiscount(true);
    setDiscountError(null);
    try {
      await onApplyDiscount({
        invoiceId: linkedInvoice.id,
        discountType,
        discountValue: Number(discountValue),
        reason: discountReason.trim(),
      });
      setDiscountOpen(false);
      setDiscountValue('');
      setDiscountReason('');
    } catch (err) {
      setDiscountError(
        err instanceof Error
          ? err.message
          : tx('Unable to apply discount.', 'تعذر تطبيق الخصم.')
      );
    } finally {
      setApplyingDiscount(false);
    }
  };

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !linkedInvoice || submittingRef.current) return;
    if (!canCollectPayments(currentRole)) return;

    const validationError = validateSplitPayment({
      allocations: draftAllocations,
      remainingDue,
      hasOpenCashDrawer: Boolean(activeEmployeeDrawer),
      locale,
    });

    if (validationError) {
      setPayErrors({ total: validationError });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      if (!attemptIdemKeyRef.current) {
        attemptIdemKeyRef.current = createEntityId(`idem-cashier-${linkedInvoice.id}`);
      }
      const notesStr =
        payNotes.trim() ||
        tx(
          `Cashier settlement for completed session (${selectedSession.date} ${selectedSession.startTime})`,
          `تحصيل الكاشير للجلسة المكتملة (${selectedSession.date} ${selectedSession.startTime})`
        );

      let receipt: PaymentTransaction | null = null;
      if (onRecordSplitPayment) {
        receipt = await onRecordSplitPayment({
          invoiceId: linkedInvoice.id,
          patientId: selectedSession.patientId,
          allocations: draftAllocations,
          notes: notesStr,
          idempotencyKey: attemptIdemKeyRef.current,
        });
      } else if (draftAllocations.length === 1) {
        const single = draftAllocations[0];
        receipt = await onRecordPayment({
          invoiceId: linkedInvoice.id,
          patientId: selectedSession.patientId,
          amount: single.amount,
          method: single.methodCode as PaymentMethod,
          notes: notesStr,
          idempotencyKey: attemptIdemKeyRef.current,
        });
      }

      if (receipt) {
        setLatestReceipt(receipt);
        setPayNotes('');
        setPayErrors({});
        attemptIdemKeyRef.current = createEntityId(`idem-cashier-${linkedInvoice.id}`);
      } else {
        setSubmitError(
          tx(
            'Payment was not recorded. Verify drawer status, amount, and network/storage availability.',
            'لم يتم تسجيل الدفعة. تحقق من حالة الدرج والمبلغ وتوفر الحفظ.'
          )
        );
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : tx('Unable to persist payment.', 'تعذر حفظ الدفعة.')
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const selectedPatient = selectedSession
    ? patientsById[selectedSession.patientId]
    : undefined;
  const selectedTherapist = selectedSession
    ? therapistsById[selectedSession.therapistId]
    : undefined;
  const selectedPlan = selectedSession?.treatmentPlanId
    ? plansById[selectedSession.treatmentPlanId]
    : undefined;
  const selectedPlanProgress = selectedPlan
    ? getRemainingPlanSessions(selectedPlan, sessions)
    : null;

  const invoiceTransactions = linkedInvoice
    ? transactions.filter((t) => t.invoiceId === linkedInvoice.id)
    : [];

  const originalSubtotal = linkedInvoice
    ? linkedInvoice.subtotalAmount ??
      linkedInvoice.totalAmount + (linkedInvoice.discountAmount ?? 0)
    : 0;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left: Completed Sessions Queue */}
      <aside
        aria-label={tx('Completed sessions queue', 'قائمة الجلسات المكتملة')}
        className="xl:col-span-4 glass-surface rounded-2xl overflow-hidden self-start"
      >
        <div className="border-b border-[#DDE4EE] p-4 space-y-3 dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                `Completed Sessions (${queueItems.length})`,
                `الجلسات المكتملة (${queueItems.length})`
              )}
            </h2>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`typo-btn typo-label flex-1 rounded-lg px-2.5 py-2 transition-colors ${
                filterMode === 'all'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('All Completed', 'كل المكتملة')}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('due')}
              className={`typo-btn typo-label flex-1 rounded-lg px-2.5 py-2 transition-colors ${
                filterMode === 'due'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('Balance Due', 'بانتظار التحصيل')}
            </button>
          </div>
        </div>

        {queueItems.length === 0 ? (
          <div className="p-6 text-center">
            <p className="typo-body text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'No completed sessions match this filter.',
                'لا توجد جلسات مكتملة مطابقة للتصفية.'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E6ECF4] dark:divide-white/8 max-h-[560px] overflow-y-auto">
            {queueItems.map(({ session, invoice, remainingDue: itemDue }) => {
              const pat = patientsById[session.patientId];
              const isSelected = selectedSession?.id === session.id;
              const invCurr: CurrencyCode = invoice?.currency ?? activeCurrency;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                    isSelected
                      ? 'bg-[#F1F5FA] dark:bg-[#294F7F]/25'
                      : 'hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                      {pat?.name ?? tx('Patient', 'مريض')}
                    </span>
                    <span
                      className={`typo-label rounded-md border px-1.5 py-0.5 font-semibold shrink-0 ${
                        !invoice
                          ? 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                          : invoice.status === 'Paid'
                            ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                            : invoice.status === 'Partial'
                              ? 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                              : 'border-[#F87171]/50 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]'
                      }`}
                    >
                      {invoice
                        ? translateInvoiceStatus(invoice.status, locale)
                        : tx('No Invoice', 'بدون فاتورة')}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
                      {pat?.patientCode} · {session.date} · {session.startTime}
                    </span>
                    {invoice && itemDue !== null && toCents(itemDue) > 0 && (
                      <span className="typo-helper font-mono-data font-semibold text-[#991B1B] dark:text-[#FCA5A5] ltr-isolate">
                        {formatCurrency(itemDue, invCurr, locale)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right: Cashier Settlement Workspace */}
      <div className="xl:col-span-8 space-y-5">
        {!selectedSession ? (
          <div className="glass-surface rounded-2xl p-8 text-center">
            <p className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Select a Completed Session', 'اختر جلسة مكتملة')}
            </p>
            <p className="typo-body mt-1 text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'Choose a completed physiotherapy session from the queue to inspect billing and collect payment.',
                'اختر جلسة علاج طبيعي مكتملة من القائمة لمراجعة الفاتورة وتحصيل الدفعة.'
              )}
            </p>
          </div>
        ) : (
          <>
            {/* Patient, Session & Treatment Plan Details */}
            <section className="glass-surface rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col gap-3 border-b border-[#DDE4EE] pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-white/10">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                      {selectedPatient?.name ?? tx('Patient', 'مريض')}
                    </h2>
                    <span className="typo-helper font-mono-data ltr-isolate rounded-md border border-[#DDE4EE] bg-[#F4F6FA] px-2 py-0.5 text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]">
                      {selectedPatient?.patientCode}
                    </span>
                  </div>
                  <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                    {selectedPatient?.diagnosis}
                  </p>
                </div>
                <span className="typo-label inline-flex items-center gap-1.5 rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-1 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4] self-start">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{tx('Completed Session', 'جلسة مكتملة')}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Session Date & Time', 'تاريخ ووقت الجلسة')}
                  </p>
                  <p className="typo-body mt-1 font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                    <span className="ltr-isolate">
                      {selectedSession.date} · {selectedSession.startTime}
                      {selectedSession.endTime ? `–${selectedSession.endTime}` : ''}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Treating Physiotherapist', 'أخصائي العلاج الطبيعي')}
                  </p>
                  <p className="typo-body mt-1 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                    {selectedTherapist?.name ?? tx('Assigned PT', 'الأخصائي المعين')}
                  </p>
                </div>

                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Room / Visit Type', 'الغرفة / نوع الزيارة')}
                  </p>
                  <p className="typo-body mt-1 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                    {translateRoom(selectedSession.room, locale)} ·{' '}
                    {translateVisitType(selectedSession.visitType, locale)}
                  </p>
                </div>
              </div>

              {selectedPlan && selectedPlanProgress && (
                <div className="rounded-xl border border-[#294F7F]/25 bg-[#F1F5FA]/80 px-4 py-3 dark:border-[#294F7F]/40 dark:bg-[#294F7F]/18">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="typo-label text-[#294F7F] dark:text-[#C5D8F2]">
                        {tx('Related Treatment Plan / Package', 'خطة العلاج / الباقة المرتبطة')}
                      </p>
                      <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        {selectedPlan.title} ·{' '}
                        {translatePackageName(selectedPlan.packageName, locale)}
                      </p>
                    </div>
                    <span className="typo-label font-mono-data font-semibold text-[#176B67] dark:text-[#75C5B4]">
                      {tx(
                        `${selectedPlanProgress.completedCount} completed · ${selectedPlanProgress.remainingCount} remaining`,
                        `مكتمل ${selectedPlanProgress.completedCount} · متبقي ${selectedPlanProgress.remainingCount}`
                      )}
                    </span>
                  </div>
                </div>
              )}
            </section>

            {/* Immediate Unified Official Receipt Banner */}
            {latestReceipt && (
              <section
                data-testid="cashier-receipt-card"
                aria-label={tx('Payment receipt', 'إيصال الدفع')}
                className="glass-surface relative overflow-hidden rounded-2xl border-[#168C83]/40 bg-[#E9F5F2]/85 p-5 space-y-3 dark:border-[#168C83]/45 dark:bg-[#168C83]/15"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] to-[#176B67]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#176B67] dark:text-[#75C5B4]">
                    <Receipt className="h-5 w-5" />
                    <h3 className="typo-section-title">
                      {tx('Payment Persisted — Unified 80mm Receipt', 'تم حفظ الدفعة — إيصال موحد 80mm')}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="typo-body font-mono-data font-bold text-[#176B67] dark:text-[#75C5B4] ltr-isolate">
                      {latestReceipt.receiptNumber}
                    </span>
                    {onPrintReceipt && (
                      <button
                        type="button"
                        data-testid="print-latest-receipt-btn"
                        onClick={() => onPrintReceipt(latestReceipt)}
                        className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{tx('Print 80mm Receipt', 'طباعة إيصال 80mm')}</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 typo-helper">
                  <div>
                    <span className="block text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Amount Paid', 'المبلغ المدفوع')}
                    </span>
                    <span className="typo-body font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA] ltr-isolate">
                      {formatCurrency(
                        latestReceipt.amount,
                        latestReceipt.currency ?? invoiceCurrency,
                        locale
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Method Breakdown', 'تفاصيل الدفع')}
                    </span>
                    <span className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {latestReceipt.allocations && latestReceipt.allocations.length > 0
                        ? latestReceipt.allocations
                            .map((a: PaymentAllocation) =>
                              `${locale === 'ar' ? a.methodNameAr : a.methodNameEn}: ${formatCurrency(
                                a.amount,
                                latestReceipt.currency ?? invoiceCurrency,
                                locale
                              )}`
                            )
                            .join(' + ')
                        : translatePaymentMethod(latestReceipt.method, locale)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Date & Time', 'التاريخ والوقت')}
                    </span>
                    <span className="typo-body font-mono-data text-[#101D31] dark:text-[#F4F6FA] ltr-isolate">
                      {latestReceipt.date} · {latestReceipt.timestamp}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Remaining Balance', 'الرصيد المتبقي')}
                    </span>
                    <span className="typo-body font-mono-data font-semibold text-[#176B67] dark:text-[#75C5B4] ltr-isolate">
                      {formatCurrency(remainingDue, invoiceCurrency, locale)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Linked Invoice, Manual Discount & Multi-Method Split Payment Form */}
            <section className="glass-surface rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE4EE] pb-4 dark:border-white/10">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                      {tx('Invoice & Split Payment POS', 'ملخص الفاتورة ونقطة الدفع المقسم')}
                    </h3>
                    {linkedInvoice && (
                      <span className="typo-label rounded-md border border-[#DDE4EE] bg-[#F4F6FA] px-2 py-0.5 font-mono-data font-semibold text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]">
                        {invoiceCurrency === 'USD' ? 'USD (Legacy)' : 'EGP'}
                      </span>
                    )}
                  </div>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {linkedInvoice
                      ? `${linkedInvoice.invoiceNumber} · ${translatePackageName(
                          linkedInvoice.description,
                          locale
                        )}`
                      : tx(
                          'No invoice has been generated for this standalone session yet.',
                          'لم يتم إصدار فاتورة لهذه الجلسة المستقلة بعد.'
                        )}
                  </p>
                </div>

                {linkedInvoice && (
                  <div className="flex flex-wrap items-center gap-2">
                    {allowDiscount &&
                      onApplyDiscount &&
                      linkedInvoice.status !== 'Refunded' && (
                        <button
                          type="button"
                          data-testid="toggle-discount-panel-btn"
                          onClick={() => {
                            setDiscountOpen((v) => !v);
                            setDiscountError(null);
                          }}
                          className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#294F7F]/35 bg-[#F1F5FA] px-2.5 text-[#294F7F] transition-colors hover:bg-[#E4EDF8] dark:border-[#294F7F]/45 dark:bg-[#294F7F]/20 dark:text-[#C5D8F2] dark:hover:bg-[#294F7F]/30"
                        >
                          <Percent className="h-3.5 w-3.5" />
                          <span>
                            {toCents(linkedInvoice.discountAmount ?? 0) > 0
                              ? tx('Edit Discount', 'تعديل الخصم')
                              : tx('Apply Discount', 'تطبيق خصم')}
                          </span>
                        </button>
                      )}
                    <span
                      className={`typo-label rounded-md border px-2.5 py-1 font-semibold ${
                        linkedInvoice.status === 'Paid'
                          ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                          : linkedInvoice.status === 'Partial'
                            ? 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                            : linkedInvoice.status === 'Refunded'
                              ? 'border-[#DDE4EE] bg-[#F4F6FA] text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                              : 'border-[#F87171]/50 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]'
                      }`}
                    >
                      {translateInvoiceStatus(linkedInvoice.status, locale)}
                    </span>
                  </div>
                )}
              </div>

              {!linkedInvoice ? (
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <div>
                    <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {singlePackage
                        ? translatePackageName(singlePackage.name, locale)
                        : tx('Single Physiotherapy Session', 'جلسة علاج طبيعي فردية')}
                    </p>
                    <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                      {tx(
                        'Issue a single-session invoice so payment can be collected and receipted.',
                        'أصدر فاتورة للجلسة الفردية لتتمكن من تحصيل الدفعة وإصدار الإيصال.'
                      )}
                    </p>
                  </div>
                  {singlePackage && (
                    <button
                      type="button"
                      onClick={handleCreateStandaloneInvoice}
                      className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-2 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] shrink-0"
                    >
                      <FilePlus2 className="h-4 w-4" />
                      <span>
                        {tx(
                          `Create Session Invoice (${formatCurrency(
                            singlePackage.price,
                            singlePackage.currency ?? activeCurrency,
                            locale
                          )})`,
                          `إنشاء فاتورة الجلسة (${formatCurrency(
                            singlePackage.price,
                            singlePackage.currency ?? activeCurrency,
                            locale
                          )})`
                        )}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Totals Summary Grid */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                      <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Original Subtotal', 'المجموع قبل الخصم')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-[#101D31] dark:text-[#F4F6FA]">
                        <span className="ltr-isolate">
                          {formatCurrency(originalSubtotal, invoiceCurrency, locale)}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                      <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Manual Discount', 'الخصم اليدوي')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-[#8A6920] dark:text-[#E8CF96]">
                        <span className="ltr-isolate">
                          -{formatCurrency(linkedInvoice.discountAmount ?? 0, invoiceCurrency, locale)}
                        </span>
                      </p>
                      {linkedInvoice.discountReason && (
                        <p className="typo-helper mt-0.5 truncate text-[#52637A] dark:text-[#B8C4D5]">
                          {linkedInvoice.discountReason}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                      <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Final Total / Paid', 'الصافي / المدفوع')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-[#176B67] dark:text-[#75C5B4]">
                        <span className="ltr-isolate">
                          {formatCurrency(linkedInvoice.totalAmount, invoiceCurrency, locale)}
                        </span>
                      </p>
                      <p className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Paid:', 'المدفوع:')}{' '}
                        {formatCurrency(linkedInvoice.paidAmount, invoiceCurrency, locale)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                      <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Remaining Due', 'المتبقي المستحق')}
                      </p>
                      <p
                        className={`mt-1 font-mono-data text-lg font-bold ${
                          toCents(remainingDue) > 0
                            ? 'text-[#991B1B] dark:text-[#FCA5A5]'
                            : 'text-[#176B67] dark:text-[#75C5B4]'
                        }`}
                      >
                        <span className="ltr-isolate">
                          {formatCurrency(remainingDue, invoiceCurrency, locale)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Manual Discount Panel */}
                  {discountOpen && allowDiscount && onApplyDiscount && (
                    <form
                      onSubmit={(e) => void handleApplyDiscountSubmit(e)}
                      className="rounded-xl border border-[#294F7F]/30 bg-[#F8F7F4]/90 p-4 space-y-3 dark:border-[#294F7F]/40 dark:bg-[#0E1B2F]/85"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                          {tx('Apply Manual Invoice Discount', 'تطبيق خصم يدوي على الفاتورة')}
                        </h4>
                        <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                            {currentRole === 'owner'
                              ? tx('Owner: unlimited cap', 'المالك: صلاحية خصم غير محدودة')
                              : tx(
                                  `Policy cap: ${discountPolicy.maxPercentDiscount}% / ${discountPolicy.maxFixedDiscountEgp} EGP`,
                                  `حد السياسة: ${discountPolicy.maxPercentDiscount}% / ${discountPolicy.maxFixedDiscountEgp} ج.م`
                                )}
                        </span>
                      </div>

                      {discountError && (
                        <p role="alert" className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">
                          {discountError}
                        </p>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                            {tx('Discount Type', 'نوع الخصم')}
                          </label>
                          <select
                            data-testid="discount-type-select"
                            value={discountType}
                            onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                          >
                            <option value="fixed">
                              {tx(`Fixed (${invoiceCurrency})`, `مبلغ ثابت (${invoiceCurrency})`)}
                            </option>
                            <option value="percent">
                              {tx('Percentage (%)', 'نسبة مئوية (%)')}
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                            {discountType === 'percent'
                              ? tx('Percent (0–100)', 'النسبة %')
                              : tx(`Amount (${invoiceCurrency})`, `قيمة الخصم (${invoiceCurrency})`)}
                          </label>
                          <input
                            data-testid="discount-value-input"
                            type="number"
                            dir="ltr"
                            step="0.01"
                            min="0"
                            value={discountValue}
                            onChange={(e) => {
                              setDiscountValue(e.target.value);
                              setDiscountError(null);
                            }}
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                          />
                        </div>
                        <div>
                          <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                            {tx('Mandatory Reason *', 'سبب الخصم (إلزامي) *')}
                          </label>
                          <input
                            data-testid="discount-reason-input"
                            type="text"
                            value={discountReason}
                            onChange={(e) => {
                              setDiscountReason(e.target.value);
                              setDiscountError(null);
                            }}
                            placeholder={tx('e.g. Loyalty / Medical Courtesy', 'مثال: خصم ولاء / متابعة')}
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                          />
                        </div>
                      </div>

                      {discountPreview && (
                        <div className="typo-helper flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDE4EE] bg-white/95 px-3 py-2 dark:border-white/10 dark:bg-[#132238]/90">
                          {discountPreview.valid ? (
                            <>
                              <span className="text-[#176B67] dark:text-[#75C5B4]">
                                {tx('Discount:', 'الخصم:')}{' '}
                                <span className="font-mono-data ltr-isolate font-semibold">
                                  -{formatCurrency(discountPreview.discountAmount, invoiceCurrency, locale)}
                                </span>{' '}
                                ({discountPreview.effectivePercent}%)
                              </span>
                              <span className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                                {tx('New Final Total:', 'الإجمالي النهائي الجديد:')}{' '}
                                <span className="font-mono-data ltr-isolate">
                                  {formatCurrency(discountPreview.finalTotal, invoiceCurrency, locale)}
                                </span>
                              </span>
                            </>
                          ) : (
                            <span className="text-[#991B1B] dark:text-[#FCA5A5]">
                              {discountPreview.error}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDiscountOpen(false)}
                          className="typo-btn typo-label h-9 rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                        >
                          {tx('Cancel', 'إلغاء')}
                        </button>
                        <button
                          type="submit"
                          data-testid="apply-discount-submit-btn"
                          disabled={applyingDiscount}
                          className="typo-btn typo-label h-9 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
                        >
                          {applyingDiscount
                            ? tx('Applying...', 'جارٍ التطبيق...')
                            : tx('Save Discount', 'تأكيد الخصم')}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Collect Multi-Method Split Payment Form */}
                  {toCents(remainingDue) > 0 && linkedInvoice.status !== 'Refunded' ? (
                    <form
                      onSubmit={(e) => void handleCollectSubmit(e)}
                      className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-5 space-y-4 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                            {tx(
                              'Collect Payment (Single or Multi-Method Split)',
                              'تحصيل الدفعة (طريقة واحدة أو دفع مقسم متعدد الوسائل)'
                            )}
                          </h4>
                          <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                            {tx(
                              'Combine Cash, Card, InstaPay, or custom methods on one unified receipt.',
                              'اجمع بين النقدي والبطاقة وإنستاباي أو أي وسيلة معتمدة في إيصال واحد.'
                            )}
                          </p>
                        </div>
                        {needsCashDrawer && activeEmployeeDrawer && (
                          <span className="typo-helper font-mono-data text-[#176B67] dark:text-[#75C5B4]">
                            {tx('Open Drawer:', 'الدرج المفتوح:')}{' '}
                            <span className="ltr-isolate">
                              {formatCurrency(
                                activeDrawerExpectedCash ?? 0,
                                invoiceCurrency,
                                locale
                              )}
                            </span>
                          </span>
                        )}
                      </div>

                      {needsCashDrawer && !activeEmployeeDrawer && (
                        <div className="flex flex-col gap-2 rounded-xl border border-[#D6B978]/50 bg-[#FDF8EC] p-3 text-[#8A6920] sm:flex-row sm:items-center sm:justify-between dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                          <div className="flex items-center gap-2 typo-helper">
                            <Wallet className="h-4 w-4 shrink-0" />
                            <span>
                              {tx(
                                `No Open ${invoiceCurrency} Cash Custody drawer found for your staff account.`,
                                `لا يوجد درج عهدة نقدية مفتوح بعملة ${invoiceCurrency} لحسابك حالياً.`
                              )}
                            </span>
                          </div>
                          {onOpenCustodyDrawer && (
                            <button
                              type="button"
                              disabled={openingDrawer}
                              onClick={() => void handleOpenMyDrawer()}
                              className="typo-btn h-9 rounded-lg bg-[#101D31] px-3 typo-label text-white shadow-xs transition-colors hover:bg-[#1B2F4D] shrink-0 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                            >
                              {openingDrawer
                                ? tx('Opening...', 'جارٍ الفتح...')
                                : tx(`Open ${invoiceCurrency} Cash Drawer`, `فتح درج ${invoiceCurrency}`)}
                            </button>
                          )}
                        </div>
                      )}

                      {(submitError || payErrors.total || payErrors.custody || payErrors.allocations) && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]"
                        >
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            {submitError ||
                              payErrors.total ||
                              payErrors.custody ||
                              payErrors.allocations}
                          </span>
                        </div>
                      )}

                      {/* Dynamic Split Allocation Rows */}
                      <div className="space-y-2.5">
                        {splitRows.map((row, idx) => {
                          const selectedCfg = paymentMethodsByCode[row.methodCode];
                          return (
                            <div
                              key={row.rowKey}
                              className="rounded-xl border border-[#DDE4EE] bg-white/95 p-3 dark:border-white/10 dark:bg-[#132238]/90"
                            >
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                                <div className="sm:col-span-6">
                                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                                    {tx(`Payment Method #${idx + 1}`, `وسيلة الدفع #${idx + 1}`)}
                                  </label>
                                  <select
                                    data-testid={`split-method-select-${idx}`}
                                    value={row.methodCode}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setSplitRows((prev) =>
                                        prev.map((r) =>
                                          r.rowKey === row.rowKey
                                            ? { ...r, methodCode: val }
                                            : r
                                        )
                                      );
                                      setPayErrors({});
                                    }}
                                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                                  >
                                    {activeMethods.map((m) => (
                                      <option key={m.id} value={m.code}>
                                        {locale === 'ar' ? m.nameAr : m.nameEn}{' '}
                                        {m.isCash
                                          ? tx('(Adds to Cash Custody)', '(يُضاف للعهدة)')
                                          : tx('(Non-Cash)', '(غير نقدي)')}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="sm:col-span-4">
                                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                                    {tx(`Amount (${invoiceCurrency})`, `المبلغ (${invoiceCurrency})`)}
                                  </label>
                                  <input
                                    data-testid={`split-amount-input-${idx}`}
                                    type="number"
                                    dir="ltr"
                                    step="0.01"
                                    min="0"
                                    value={row.amount}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setSplitRows((prev) =>
                                        prev.map((r) =>
                                          r.rowKey === row.rowKey ? { ...r, amount: val } : r
                                        )
                                      );
                                      setPayErrors({});
                                      setSubmitError(null);
                                    }}
                                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                                  />
                                </div>

                                <div className="sm:col-span-2 flex justify-end">
                                  {splitRows.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeSplitRow(row.rowKey)}
                                      aria-label={tx('Remove split payment row', 'إزالة صف الدفع')}
                                      className="typo-btn inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#991B1B] transition-colors hover:bg-[#FEF2F2] dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]/60"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {payErrors[`row_${idx}`] && (
                                <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                                  {payErrors[`row_${idx}`]}
                                </p>
                              )}
                              {selectedCfg && (
                                <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                                  {selectedCfg.isCash
                                    ? tx(
                                        'Cash Custody Impact: Increases active employee cash drawer.',
                                        'تأثير العهدة: يزيد رصيد درج العهدة النقدية للموظف.'
                                      )
                                    : tx(
                                        'Cash Custody Impact: Zero (electronic / non-cash settlement).',
                                        'تأثير العهدة: صفر (سداد إلكتروني / غير نقدي).'
                                      )}
                                </p>
                              )}
                            </div>
                          );
                        })}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            data-testid="add-split-payment-row-btn"
                            onClick={addSplitRow}
                            className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#294F7F]/35 bg-white px-3 text-[#294F7F] transition-colors hover:bg-[#F1F5FA] dark:border-[#294F7F]/45 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#294F7F]/25"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{tx('Add Split Payment Method', 'إضافة وسيلة دفع أخرى (تقسيم)')}</span>
                          </button>

                          <div className="typo-helper flex flex-wrap items-center gap-4 font-mono-data">
                            <span className="text-[#101D31] dark:text-[#F4F6FA]">
                              {tx('Total Tendered:', 'إجمالي المدفوع:')}{' '}
                              <strong className="ltr-isolate">
                                {formatCurrency(liveTotalTendered, invoiceCurrency, locale)}
                              </strong>
                            </span>
                            <span className="text-[#176B67] dark:text-[#75C5B4]">
                              {tx('Custody Cash +:', 'إضافة للعهدة:')}{' '}
                              <strong className="ltr-isolate">
                                {formatCurrency(liveCashPortion, invoiceCurrency, locale)}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="cashier-notes"
                          className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                        >
                          {tx('Receipt Notes (Optional)', 'ملاحظات الإيصال (اختياري)')}
                        </label>
                        <input
                          id="cashier-notes"
                          type="text"
                          value={payNotes}
                          onChange={(e) => setPayNotes(e.target.value)}
                          placeholder={tx(
                            'Split or full settlement at cashier desk',
                            'دفعة مقسمة أو سداد كامل في الكاشير'
                          )}
                          className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>

                      <div className="flex justify-end pt-2">
                        <button
                          type="submit"
                          data-testid="cashier-submit-payment-btn"
                          disabled={submitting}
                          className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-2 rounded-lg bg-[#168C83] px-5 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
                        >
                          <CreditCard className="h-4 w-4" />
                          <span>
                            {submitting
                              ? tx('Recording & Persisting...', 'جارٍ التسجيل والحفظ...')
                              : tx(
                                  'Confirm Payment & Issue Unified Receipt',
                                  'تأكيد الدفع وإصدار الإيصال الموحد'
                                )}
                          </span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="rounded-xl border border-[#168C83]/30 bg-[#E9F5F2]/80 p-4 flex items-center gap-2.5 text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/18 dark:text-[#75C5B4]">
                      <CheckCircle2 className="h-5 w-5 shrink-0" />
                      <span className="typo-body font-medium">
                        {linkedInvoice.status === 'Refunded'
                          ? tx(
                              'This invoice has been refunded.',
                              'تم استرداد مبلغ هذه الفاتورة.'
                            )
                          : tx(
                              'Invoice is fully paid. No remaining balance due for this session.',
                              'الفاتورة مدفوعة بالكامل ولا يوجد رصيد مستحق لهذه الجلسة.'
                            )}
                      </span>
                    </div>
                  )}

                  {/* Invoice Payment History */}
                  {invoiceTransactions.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('Recorded Receipts for this Invoice', 'الإيصالات المسجلة لهذه الفاتورة')}
                      </h4>
                      <div className="overflow-x-auto rounded-xl border border-[#DDE4EE] dark:border-white/10">
                        <table className="w-full border-collapse text-start">
                          <thead>
                            <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
                              <th className="py-2.5 px-3 text-start font-medium">
                                {tx('Receipt #', 'رقم الإيصال')}
                              </th>
                              <th className="py-2.5 px-3 text-start font-medium">
                                {tx('Date / Time', 'التاريخ / الوقت')}
                              </th>
                              <th className="py-2.5 px-3 text-start font-medium">
                                {tx('Method(s)', 'طريقة الدفع')}
                              </th>
                              <th className="py-2.5 px-3 text-end font-medium">
                                {tx('Amount', 'المبلغ')}
                              </th>
                              {onPrintReceipt && (
                                <th className="py-2.5 px-3 text-end font-medium">
                                  {tx('Receipt', 'الإيصال')}
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
                            {invoiceTransactions.map((item) => {
                              const txCurr: CurrencyCode = item.currency ?? invoiceCurrency;
                              return (
                                <tr
                                  key={item.id}
                                  className="typo-helper transition-colors hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50"
                                >
                                  <td className="py-2.5 px-3 font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="ltr-isolate">{item.receiptNumber}</span>
                                      {(item.reprintCount ?? 0) > 0 && (
                                        <span className="rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                                          {tx(`Reprint #${item.reprintCount}`, `إعادة طباعة #${item.reprintCount}`)}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                                    <span className="ltr-isolate">
                                      {item.date} · {item.timestamp}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-[#101D31] dark:text-[#F4F6FA]">
                                    {item.type === 'Refund' && item.refundChannel === 'InstaPay'
                                      ? 'InstaPay'
                                      : item.allocations && item.allocations.length > 1
                                        ? item.allocations
                                            .map((a) =>
                                              `${locale === 'ar' ? a.methodNameAr : a.methodNameEn} (${formatCurrency(a.amount, txCurr, locale)})`
                                            )
                                            .join(' + ')
                                        : translatePaymentMethod(item.method, locale)}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-end font-mono-data font-semibold ${
                                      item.type === 'Refund'
                                        ? 'text-[#991B1B] dark:text-[#FCA5A5]'
                                        : 'text-[#176B67] dark:text-[#75C5B4]'
                                    }`}
                                  >
                                    <span className="ltr-isolate">
                                      {item.type === 'Refund' ? '-' : '+'}
                                      {formatCurrency(item.amount, txCurr, locale)}
                                    </span>
                                  </td>
                                  {onPrintReceipt && (
                                    <td className="py-2.5 px-3 text-end">
                                      <button
                                        type="button"
                                        onClick={() => onPrintReceipt(item)}
                                        className="typo-btn inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2 text-xs text-[#294F7F] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] dark:border-white/12 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]"
                                      >
                                        <Printer className="h-3 w-3" />
                                        <span>{tx('Print 80mm', 'طباعة')}</span>
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
