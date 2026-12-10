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
  CollectionRequest,
  CurrencyCode,
  DiscountPolicy,
  Invoice,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  RefundChannel,
  RefundRequest,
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
  getPaymentErrorMessage,
  getRemainingPlanSessions,
  planSplitRowAddition,
  resolveInvoiceCurrency,
  resolveSessionInvoice,
  validateSplitPayment,
  ValidationErrors,
} from '../utils/clinicLogic';
import {
  formatCurrency,
  formatCurrency as formatCurrencyAmount,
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
  /** Explicit collection right. Fail-closed for Admin when omitted. */
  canCollect?: boolean;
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
  onRequestRefund?: (payload: {
    invoiceId: string;
    patientId: string;
    amount: number;
    refundChannel: RefundChannel;
    linkedPaymentId?: string;
    notes: string;
    idempotencyKey?: string;
    proofAttachment?: RefundRequest['proofAttachment'];
  }) => Promise<RefundRequest | null>;
  collectionRequests?: CollectionRequest[];
  onCancelCollectionRequest?: (requestId: string) => Promise<void>;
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
  canCollect,
  sessions = [],
  patients = [],
  therapists = [],
  plans = [],
  packages = [],
  invoices,
  transactions,
  paymentMethods = DEFAULT_PAYMENT_METHODS,
  discountPolicy = FALLBACK_DISCOUNT_POLICY,
  activeCurrency = 'EGP',
  custodyAccounts = [],
  selectedSessionId,
  onSelectSession,
  onRecordPayment,
  onRecordSplitPayment,
  onApplyDiscount,
  onCreateInvoice,
  onOpenCustodyDrawer,
  onPrintReceipt,
  onRequestRefund,
  collectionRequests = [],
  onCancelCollectionRequest,
  onReturnToReception,
}: CashierViewProps) {
  const { locale, tx } = useI18n();
  const [queueSource, setQueueSource] = useState<'invoices' | 'sessions' | 'requests'>(() =>
    currentRole === 'cashier' || sessions.filter((s) => s.status === 'completed').length === 0
      ? 'invoices'
      : 'sessions'
  );
  const [queueSearch, setQueueSearch] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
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
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundChannel, setRefundChannel] = useState<RefundChannel>('Cash');
  const [refundNotes, setRefundNotes] = useState('');
  const [refundProof, setRefundProof] = useState<RefundRequest['proofAttachment']>();
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundSuccess, setRefundSuccess] = useState<string | null>(null);
  const [refundSubmitting, setRefundSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const attemptIdemKeyRef = useRef<string>('');
  const formContextRef = useRef<{
    contextKey: string;
    remainingDueCents: number;
    methodCodesKey: string;
  } | null>(null);

  const authorized = canAccessCashier(currentRole);
  const allowCollect = canCollect ?? canCollectPayments(currentRole);
  const allowDiscount =
    allowCollect &&
    (discountPolicy.allowCashierDiscount || currentRole === 'owner');

  const activeMethods = useMemo(
    () =>
      paymentMethods
        .filter((m) => m.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [paymentMethods]
  );

  const activeMethodCodesKey = activeMethods.map((m) => m.code).join('|');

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

  const pendingCollectionRequests = useMemo(
    () => collectionRequests.filter((r) => r.status === 'pending'),
    [collectionRequests]
  );

  const normalizedSearch = queueSearch.trim().toLowerCase();

  const invoiceQueueItems = useMemo(() => {
    return [...invoices]
      .sort((a, b) => b.issuedDate.localeCompare(a.issuedDate))
      .map((inv) => ({
        invoice: inv,
        remainingDue: Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount)),
      }))
      .filter(({ invoice, remainingDue: due }) => {
        if (filterMode === 'due' && toCents(due) <= 0) return false;
        if (normalizedSearch) {
          const pat = patientsById[invoice.patientId];
          return (
            invoice.invoiceNumber.toLowerCase().includes(normalizedSearch) ||
            invoice.description.toLowerCase().includes(normalizedSearch) ||
            pat?.name.toLowerCase().includes(normalizedSearch) ||
            pat?.patientCode.toLowerCase().includes(normalizedSearch)
          );
        }
        return true;
      });
  }, [invoices, filterMode, normalizedSearch, patientsById]);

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
          if (!(item.invoice === null || toCents(item.remainingDue ?? 0) > 0)) {
            return false;
          }
        }
        if (normalizedSearch) {
          const pat = patientsById[item.session.patientId];
          return (
            pat?.name.toLowerCase().includes(normalizedSearch) ||
            pat?.patientCode.toLowerCase().includes(normalizedSearch) ||
            item.invoice?.invoiceNumber.toLowerCase().includes(normalizedSearch) ||
            item.session.date.includes(normalizedSearch)
          );
        }
        return true;
      });
  }, [completedSessions, invoices, plans, packages, filterMode, normalizedSearch, patientsById]);

  const selectedItem =
    queueSource === 'sessions'
      ? queueItems.find((i) => i.session.id === selectedSessionId) ??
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
        null
      : null;

  const selectedDirectInvoiceItem =
    queueSource === 'invoices'
      ? invoiceQueueItems.find((i) => i.invoice.id === selectedInvoiceId) ??
        (selectedSessionId
          ? invoiceQueueItems.find((i) => i.invoice.sessionId === selectedSessionId)
          : undefined) ??
        invoiceQueueItems[0] ??
        null
      : null;

  const selectedSession =
    selectedItem?.session ??
    (selectedDirectInvoiceItem?.invoice.sessionId
      ? sessions.find((s) => s.id === selectedDirectInvoiceItem.invoice.sessionId) ?? null
      : null);
  const linkedInvoice =
    queueSource === 'invoices'
      ? selectedDirectInvoiceItem?.invoice ?? null
      : selectedItem?.invoice ?? null;
  const remainingDue =
    queueSource === 'invoices'
      ? selectedDirectInvoiceItem?.remainingDue ?? 0
      : selectedItem?.remainingDue ?? 0;
  const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(linkedInvoice);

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
    const sessionId = selectedSession?.id ?? '';
    const invoiceId = linkedInvoice?.id ?? '';
    const contextKey = `${sessionId}|${invoiceId}`;
    const remainingCents = Math.max(0, toCents(remainingDue));
    const defaultMethodCode = activeMethods[0]?.code ?? 'Cash';
    const previous = formContextRef.current;
    const contextChanged = !previous || previous.contextKey !== contextKey;

    if (contextChanged || remainingCents <= 0) {
      setSplitRows(
        linkedInvoice && remainingCents > 0
          ? [
              {
                rowKey: createEntityId('row'),
                methodCode: defaultMethodCode,
                amount: fromCents(remainingCents).toFixed(2),
                reference: '',
              },
            ]
          : []
      );
      attemptIdemKeyRef.current =
        linkedInvoice && remainingCents > 0
          ? createEntityId(`idem-cashier-${linkedInvoice.id}`)
          : '';
      setPayNotes('');
      setDiscountOpen(false);
      setDiscountError(null);
    } else {
      // Snapshot refreshes must not discard a method the cashier just chose.
      // Keep methods/references and only repair rows whose method disappeared.
      const validCodes = new Set(activeMethods.map((m) => m.code));
      setSplitRows((rows) => {
        const normalized = rows.map((row) =>
          validCodes.has(row.methodCode)
            ? row
            : { ...row, methodCode: defaultMethodCode }
        );
        if (previous.remainingDueCents === remainingCents || normalized.length === 0) {
          return normalized;
        }
        const currentTotalCents = normalized.reduce(
          (sum, row) => sum + Math.max(0, toCents(row.amount || 0)),
          0
        );
        if (currentTotalCents !== previous.remainingDueCents && currentTotalCents <= remainingCents) {
          return normalized;
        }
        const otherRowsCents = normalized
          .slice(1)
          .reduce((sum, row) => sum + Math.max(0, toCents(row.amount || 0)), 0);
        const firstRowCents = Math.max(0, remainingCents - otherRowsCents);
        return normalized.map((row, index) =>
          index === 0
            ? { ...row, amount: fromCents(firstRowCents).toFixed(2) }
            : row
        );
      });
    }

    formContextRef.current = {
      contextKey,
      remainingDueCents: remainingCents,
      methodCodesKey: activeMethodCodesKey,
    };
    setPayErrors({});
    setSubmitError(null);
  }, [selectedSession?.id, linkedInvoice?.id, remainingDue, activeMethodCodesKey]);

  useEffect(() => {
    setLatestReceipt(null);
  }, [selectedSession?.id, linkedInvoice?.id]);

  if (!authorized) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-danger-line/60 bg-white p-8 text-center dark:border-danger-line/40 dark:bg-surface"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-danger-bg text-danger dark:bg-danger-bg dark:text-danger">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="typo-section-title mt-4 text-ink dark:text-ink">
          {tx('Cashier Access Restricted', 'الوصول إلى الكاشير مقيد')}
        </h2>
        <p className="typo-body mx-auto mt-1.5 max-w-md text-ink-muted dark:text-ink-muted">
          {tx(
            'Payment collection and invoice settlement are restricted to Cashier, Receptionist, Admin, and Owner roles. Therapists may complete sessions and document clinical notes only.',
            'تحصيل المدفوعات وتسوية الفواتير مقتصر على أمين الصندوق وموظف الاستقبال والمدير والمالك. يمكن للأخصائي إتمام الجلسات وتوثيق الملاحظات السريرية فقط.'
          )}
        </p>
        <button
          type="button"
          onClick={onReturnToReception}
          className="typo-btn typo-control mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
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

    const plan = planSplitRowAddition(splitRows, remainingDue);
    if (!plan) {
      setPayErrors({
        total: tx(
          'Enter an amount before adding another payment method.',
          'أدخل مبلغاً قبل إضافة وسيلة دفع أخرى.'
        ),
      });
      return;
    }

    setSplitRows((prev) => [
      ...prev.map((row, index) => ({ ...row, amount: plan.amounts[index] })),
      {
        rowKey: createEntityId('row'),
        methodCode: nextMethod.code,
        amount: plan.newAmount,
        reference: '',
      },
    ]);
    setPayErrors({});
    setSubmitError(null);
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
    if (!linkedInvoice || submittingRef.current) return;
    const targetPatientId = selectedSession?.patientId ?? linkedInvoice.patientId;
    if (!allowCollect) {
      setSubmitError(
        getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT', {
          locale,
          currency: invoiceCurrency,
        })
      );
      return;
    }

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
        (selectedSession
          ? tx(
              `Cashier settlement for completed session (${selectedSession.date} ${selectedSession.startTime})`,
              `تحصيل الكاشير للجلسة المكتملة (${selectedSession.date} ${selectedSession.startTime})`
            )
          : tx(
              `Cashier settlement for invoice ${linkedInvoice.invoiceNumber}`,
              `تحصيل الكاشير للفاتورة ${linkedInvoice.invoiceNumber}`
            ));

      let receipt: PaymentTransaction | null = null;
      if (onRecordSplitPayment) {
        receipt = await onRecordSplitPayment({
          invoiceId: linkedInvoice.id,
          patientId: targetPatientId,
          allocations: draftAllocations,
          notes: notesStr,
          idempotencyKey: attemptIdemKeyRef.current,
        });
      } else if (draftAllocations.length === 1) {
        const single = draftAllocations[0];
        receipt = await onRecordPayment({
          invoiceId: linkedInvoice.id,
          patientId: targetPatientId,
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
      const rawMessage =
        err instanceof Error
          ? err.message
          : tx('Unable to persist payment.', 'تعذر حفظ الدفعة.');
      setSubmitError(
        /^ERR_/.test(rawMessage)
          ? getPaymentErrorMessage(rawMessage, {
              locale,
              currency: invoiceCurrency,
            })
          : rawMessage
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const addRefundProof = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      setRefundError(tx('Use JPG, PNG or WebP files up to 3 MB.', 'استخدم JPG أو PNG أو WebP بحجم لا يتجاوز 3 ميجابايت.'));
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setRefundProof({
      id: createEntityId('refund-proof'),
      fileName: file.name,
      mimeType: file.type,
      dataUrl,
      fileSize: `${(file.size / 1024).toFixed(0)} KB`,
    });
  };

  const submitRefundRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!linkedInvoice || !onRequestRefund || refundSubmitting) return;
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > linkedInvoice.paidAmount) {
      setRefundError(tx('Enter a valid amount within the paid balance.', 'أدخل مبلغاً صحيحاً لا يتجاوز المبلغ المدفوع.'));
      return;
    }
    if (!refundNotes.trim()) {
      setRefundError(tx('A refund reason is required.', 'سبب الاسترداد مطلوب.'));
      return;
    }
    if (refundChannel === 'InstaPay' && !refundProof?.dataUrl) {
      setRefundError(tx('Attach InstaPay transfer proof.', 'أرفق إثبات تحويل InstaPay.'));
      return;
    }
    setRefundSubmitting(true);
    setRefundError(null);
    try {
      const request = await onRequestRefund({
        invoiceId: linkedInvoice.id,
        patientId: linkedInvoice.patientId,
        amount,
        refundChannel,
        linkedPaymentId: transactions.find(item => item.invoiceId === linkedInvoice.id && item.type === 'Payment')?.id,
        notes: refundNotes.trim(),
        idempotencyKey: createEntityId(`refund-request-${linkedInvoice.id}`),
        proofAttachment: refundChannel === 'InstaPay' ? refundProof : undefined,
      });
      if (!request) throw new Error(tx('Refund request was not saved.', 'لم يتم حفظ طلب الاسترداد.'));
      setRefundOpen(false);
      setRefundAmount('');
      setRefundNotes('');
      setRefundProof(undefined);
      setRefundSuccess(tx('Refund request sent to the doctor for approval.', 'تم إرسال طلب الاسترداد للطبيب للاعتماد.'));
    } catch (error) {
      setRefundError(error instanceof Error ? error.message : tx('Could not submit refund request.', 'تعذر إرسال طلب الاسترداد.'));
    } finally {
      setRefundSubmitting(false);
    }
  };

  const selectedPatient = selectedSession
    ? patientsById[selectedSession.patientId]
    : linkedInvoice
      ? patientsById[linkedInvoice.patientId]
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
    <>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {refundSuccess && <div role="status" className="xl:col-span-12 rounded-xl border border-success-line bg-success-bg px-4 py-3 text-sm text-success-text">{refundSuccess}</div>}
      {/* Left: Cashier Settlement Queue (Invoices, Completed Sessions, Collection Requests) */}
      <aside
        data-testid="cashier-queue-panel"
        aria-label={tx('Cashier collection queue', 'قائمة التحصيل والخزينة')}
        className="xl:col-span-4 rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden self-start"
      >
        <div className="border-b border-line p-4 space-y-3 dark:border-line">
          <div className="flex items-center justify-between gap-2">
            <h2 className="typo-section-title text-ink dark:text-ink">
              {tx('Cashier Queue', 'قائمة التحصيل')}
            </h2>
            <span className="typo-helper font-mono-data text-ink-muted">
              {queueSource === 'invoices'
                ? invoiceQueueItems.length
                : queueSource === 'sessions'
                  ? queueItems.length
                  : pendingCollectionRequests.length}
            </span>
          </div>

          {/* Queue Source Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-canvas p-1 dark:bg-canvas">
            <button
              type="button"
              data-testid="cashier-tab-invoices"
              onClick={() => setQueueSource('invoices')}
              className={`typo-btn rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                queueSource === 'invoices'
                  ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tx(`Invoices (${invoices.length})`, `الفواتير (${invoices.length})`)}
            </button>
            <button
              type="button"
              data-testid="cashier-tab-sessions"
              onClick={() => setQueueSource('sessions')}
              className={`typo-btn rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                queueSource === 'sessions'
                  ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tx(`Sessions (${completedSessions.length})`, `الجلسات (${completedSessions.length})`)}
            </button>
            <button
              type="button"
              data-testid="cashier-tab-requests"
              onClick={() => setQueueSource('requests')}
              className={`typo-btn rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                queueSource === 'requests'
                  ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tx(
                `Requests (${pendingCollectionRequests.length})`,
                `الطلبات (${pendingCollectionRequests.length})`
              )}
            </button>
          </div>

          {queueSource !== 'requests' && (
            <>
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder={tx(
                  'Search patient, code, or invoice #...',
                  'بحث بالمريض أو رقم الملف أو الفاتورة...'
                )}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
              <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`typo-btn typo-label flex-1 rounded-md px-2.5 py-1.5 transition-colors ${
                    filterMode === 'all'
                      ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                      : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                  }`}
                >
                  {tx('All', 'الكل')}
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('due')}
                  className={`typo-btn typo-label flex-1 rounded-md px-2.5 py-1.5 transition-colors ${
                    filterMode === 'due'
                      ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                      : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                  }`}
                >
                  {tx('Balance Due', 'بانتظار التحصيل')}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Queue Body */}
        {queueSource === 'invoices' ? (
          invoiceQueueItems.length === 0 ? (
            <div className="p-6 text-center">
              <p className="typo-body text-ink-muted">
                {tx('No invoices match this filter.', 'لا توجد فواتير مطابقة للتصفية.')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line dark:divide-line max-h-[560px] overflow-y-auto">
              {invoiceQueueItems.map(({ invoice, remainingDue: itemDue }) => {
                const pat = patientsById[invoice.patientId];
                const isSelected = linkedInvoice?.id === invoice.id;
                const invCurr: CurrencyCode = resolveInvoiceCurrency(invoice);
                return (
                  <button
                    key={invoice.id}
                    type="button"
                    data-testid={`cashier-invoice-item-${invoice.id}`}
                    onClick={() => setSelectedInvoiceId(invoice.id)}
                    className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                      isSelected
                        ? 'bg-success-bg/75 dark:bg-success-bg'
                        : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="typo-body font-semibold text-ink truncate">
                        {pat?.name ?? invoice.patientId}
                      </span>
                      <span
                        className={`typo-label rounded border px-1.5 py-0.5 font-semibold shrink-0 ${
                          invoice.status === 'Paid'
                            ? 'bg-success-bg border-line-strong text-accent-text'
                            : invoice.status === 'Partial'
                              ? 'bg-warning-bg border-warning-line text-warning'
                              : 'bg-danger-bg border-danger-line text-danger'
                        }`}
                      >
                        {translateInvoiceStatus(invoice.status, locale)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="typo-helper font-mono-data ltr-isolate text-ink-muted">
                        {invoice.invoiceNumber} · {invoice.issuedDate}
                      </span>
                      {toCents(itemDue) > 0 && (
                        <span className="typo-helper font-mono-data font-semibold text-danger ltr-isolate">
                          {formatCurrency(itemDue, invCurr, locale)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : queueSource === 'requests' ? (
          pendingCollectionRequests.length === 0 ? (
            <div className="p-6 text-center">
              <p className="typo-body text-ink-muted">
                {tx(
                  'No pending collection requests from therapists.',
                  'لا توجد طلبات تحصيل معلقة من الأخصائيين.'
                )}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line dark:divide-line max-h-[560px] overflow-y-auto">
              {pendingCollectionRequests.map((req) => {
                const pat = patientsById[req.patientId];
                const matchingInv =
                  invoices.find((inv) => inv.sessionId === req.sessionId) ??
                  invoices.find(
                    (inv) =>
                      inv.patientId === req.patientId &&
                      (inv.status === 'Unpaid' || inv.status === 'Partial')
                  );
                return (
                  <div key={req.id} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="typo-body font-semibold text-ink truncate">
                        {pat?.name ?? req.patientId}
                      </span>
                      <span className="typo-helper font-mono-data text-ink-muted">
                        {req.requestedAt.slice(0, 10)}
                      </span>
                    </div>
                    <p className="typo-helper text-ink-muted">
                      {req.note ||
                        formatCurrency(req.amountDue, activeCurrency, locale)}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      {matchingInv ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQueueSource('invoices');
                            setSelectedInvoiceId(matchingInv.id);
                          }}
                          className="typo-btn typo-label rounded-lg bg-primary px-3 py-1.5 text-white hover:bg-primary-hover"
                        >
                          {tx('Open Invoice', 'فتح الفاتورة')}
                        </button>
                      ) : completedSessions.some((s) => s.id === req.sessionId) ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQueueSource('sessions');
                            onSelectSession(req.sessionId);
                          }}
                          className="typo-btn typo-label rounded-lg bg-primary px-3 py-1.5 text-white hover:bg-primary-hover"
                        >
                          {tx('Open Session', 'فتح الجلسة')}
                        </button>
                      ) : null}
                      {onCancelCollectionRequest && (
                        <button
                          type="button"
                          onClick={() => void onCancelCollectionRequest(req.id)}
                          className="typo-btn typo-label rounded-lg border border-line px-2.5 py-1.5 text-ink-muted hover:text-danger"
                        >
                          {tx('Dismiss', 'إلغاء')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : queueItems.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="typo-body text-ink-muted dark:text-ink-muted">
              {tx(
                'No completed sessions match this filter.',
                'لا توجد جلسات مكتملة مطابقة للتصفية.'
              )}
            </p>
            {invoices.length > 0 && (
              <button
                type="button"
                onClick={() => setQueueSource('invoices')}
                className="typo-btn typo-label text-primary hover:underline"
              >
                {tx('Switch to Invoices & Open Balances →', 'الانتقال إلى الفواتير والأرصدة ←')}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-line dark:divide-line max-h-[560px] overflow-y-auto">
            {queueItems.map(({ session, invoice, remainingDue: itemDue }) => {
              const pat = patientsById[session.patientId];
              const isSelected = selectedSession?.id === session.id;
              const invCurr: CurrencyCode = resolveInvoiceCurrency(invoice);
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                    isSelected
                      ? 'bg-success-bg/75 dark:bg-success-bg'
                      : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-body font-semibold text-ink dark:text-ink truncate">
                      {pat?.name ?? tx('Patient', 'مريض')}
                    </span>
                    <span
                      className={`typo-label rounded border px-1.5 py-0.5 font-semibold shrink-0 ${
                        !invoice
                          ? 'bg-warning-bg border-warning-line text-warning dark:bg-warning-bg dark:text-warning'
                          : invoice.status === 'Paid'
                            ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                            : invoice.status === 'Partial'
                              ? 'bg-warning-bg border-warning-line text-warning dark:bg-warning-bg dark:text-warning'
                              : 'bg-danger-bg border-danger-line text-danger dark:bg-danger-bg dark:text-danger'
                      }`}
                    >
                      {invoice
                        ? translateInvoiceStatus(invoice.status, locale)
                        : tx('No Invoice', 'بدون فاتورة')}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                      {pat?.patientCode} · {session.date} · {session.startTime}
                    </span>
                    {invoice && itemDue !== null && toCents(itemDue) > 0 && (
                      <span className="typo-helper font-mono-data font-semibold text-danger dark:text-danger ltr-isolate">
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
        {!selectedSession && !linkedInvoice ? (
          <div className="rounded-xl border border-line bg-white p-8 text-center dark:border-line dark:bg-surface">
            <p className="typo-section-title text-ink dark:text-ink">
              {tx('Select an Invoice or Completed Session', 'اختر فاتورة أو جلسة مكتملة')}
            </p>
            <p className="typo-body mt-1 text-ink-muted dark:text-ink-muted">
              {tx(
                'Choose an open invoice or completed session from the queue on the left to collect payment and issue a receipt.',
                'اختر فاتورة مفتوحة أو جلسة مكتملة من القائمة لتحصيل الدفعة وإصدار الإيصال.'
              )}
            </p>
          </div>
        ) : (
          <>
            {/* Patient, Session / Invoice Header Card */}
            <section className="rounded-xl border border-line bg-white p-5 sm:p-6 space-y-4 dark:border-line dark:bg-surface">
              <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-line">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="typo-section-title text-ink dark:text-ink">
                      {selectedPatient?.name ?? tx('Patient', 'مريض')}
                    </h2>
                    <span className="typo-helper font-mono-data ltr-isolate rounded border border-line bg-canvas px-2 py-0.5 text-ink dark:border-line dark:bg-canvas dark:text-ink">
                      {selectedPatient?.patientCode}
                    </span>
                  </div>
                  {selectedPatient?.diagnosis && currentRole !== 'cashier' && (
                    <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                      {selectedPatient.diagnosis}
                    </p>
                  )}
                </div>
                <span className="typo-label inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-success-bg px-2.5 py-1 font-semibold text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text self-start">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {selectedSession
                      ? tx('Completed Session', 'جلسة مكتملة')
                      : tx('Invoice Settlement', 'تسوية فاتورة')}
                  </span>
                </span>
                {linkedInvoice && linkedInvoice.paidAmount > 0 && onRequestRefund && (
                  <button
                    type="button"
                    onClick={() => {
                      setRefundAmount(String(linkedInvoice.paidAmount));
                      setRefundChannel('Cash');
                      setRefundNotes('');
                      setRefundProof(undefined);
                      setRefundError(null);
                      setRefundOpen(true);
                    }}
                    className="typo-btn rounded-lg border border-warning-line bg-warning-bg px-3 py-2 text-xs font-semibold text-warning hover:bg-warning-bg/80"
                  >
                    {tx('Request refund', 'طلب استرداد')}
                  </button>
                )}
              </div>

              {selectedSession ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
                    <p className="typo-label text-ink-muted dark:text-ink-muted">
                      {tx('Session Date & Time', 'تاريخ ووقت الجلسة')}
                    </p>
                    <p className="typo-body mt-1 font-mono-data font-semibold text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {selectedSession.date} · {selectedSession.startTime}
                        {selectedSession.endTime ? `–${selectedSession.endTime}` : ''}
                      </span>
                    </p>
                  </div>

                  <div className="rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
                    <p className="typo-label text-ink-muted dark:text-ink-muted">
                      {tx('Treating Physiotherapist', 'أخصائي العلاج الطبيعي')}
                    </p>
                    <p className="typo-body mt-1 font-semibold text-ink dark:text-ink">
                      {selectedTherapist?.name ?? tx('Assigned PT', 'الأخصائي المعين')}
                    </p>
                  </div>

                  <div className="rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
                    <p className="typo-label text-ink-muted dark:text-ink-muted">
                      {tx('Room / Visit Type', 'الغرفة / نوع الزيارة')}
                    </p>
                    <p className="typo-body mt-1 font-semibold text-ink dark:text-ink">
                      {translateRoom(selectedSession.room, locale)} ·{' '}
                      {translateVisitType(selectedSession.visitType, locale)}
                    </p>
                  </div>
                </div>
              ) : linkedInvoice ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">
                      {tx('Invoice Number', 'رقم الفاتورة')}
                    </p>
                    <p className="typo-body mt-1 font-mono-data font-semibold text-ink">
                      {linkedInvoice.invoiceNumber}
                    </p>
                  </div>
                  <div className="rounded-lg border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">
                      {tx('Issued Date', 'تاريخ الإصدار')}
                    </p>
                    <p className="typo-body mt-1 font-mono-data font-semibold text-ink">
                      {linkedInvoice.issuedDate}
                    </p>
                  </div>
                  <div className="rounded-lg border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">
                      {tx('Service / Package', 'الخدمة / الباقة')}
                    </p>
                    <p className="typo-body mt-1 font-semibold text-ink truncate">
                      {linkedInvoice.description}
                    </p>
                  </div>
                </div>
              ) : null}

              {selectedPlan && selectedPlanProgress && (
                <div className="rounded-lg border border-line-strong bg-success-bg/60 px-4 py-3 dark:border-line dark:bg-success-bg/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="typo-label text-accent-text dark:text-accent-text">
                        {tx('Related Treatment Plan / Package', 'خطة العلاج / الباقة المرتبطة')}
                      </p>
                      <p className="typo-body font-semibold text-ink dark:text-ink">
                        {selectedPlan.title} ·{' '}
                        {translatePackageName(selectedPlan.packageName, locale)}
                      </p>
                    </div>
                    <span className="typo-label font-mono-data font-semibold text-accent-text dark:text-accent-text">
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
                className="rounded-xl border border-primary bg-success-bg/80 p-5 space-y-3 dark:border-accent-text dark:bg-success-bg"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-accent-text dark:text-accent-text">
                    <Receipt className="h-5 w-5" />
                    <h3 className="typo-section-title">
                      {tx('Payment Persisted — Unified 80mm Receipt', 'تم حفظ الدفعة — إيصال موحد 80mm')}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="typo-body font-mono-data font-bold text-accent-text dark:text-accent-text ltr-isolate">
                      {latestReceipt.receiptNumber}
                    </span>
                    {onPrintReceipt && (
                      <button
                        type="button"
                        data-testid="print-latest-receipt-btn"
                        onClick={() => onPrintReceipt(latestReceipt)}
                        className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{tx('Print 80mm Receipt', 'طباعة إيصال 80mm')}</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 typo-helper">
                  <div>
                    <span className="block text-ink-muted dark:text-ink-muted">
                      {tx('Amount Paid', 'المبلغ المدفوع')}
                    </span>
                    <span className="typo-body font-mono-data font-semibold text-ink dark:text-ink ltr-isolate">
                      {formatCurrencyAmount(
                        latestReceipt.amount,
                        latestReceipt.currency ?? invoiceCurrency,
                        locale
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-ink-muted dark:text-ink-muted">
                      {tx('Method Breakdown', 'تفاصيل الدفع')}
                    </span>
                    <span className="typo-body font-semibold text-ink dark:text-ink">
                      {latestReceipt.allocations && latestReceipt.allocations.length > 0
                        ? latestReceipt.allocations
                            .map((a: PaymentAllocation) =>
                              `${locale === 'ar' ? a.methodNameAr : a.methodNameEn}: ${formatCurrencyAmount(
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
                    <span className="block text-ink-muted dark:text-ink-muted">
                      {tx('Date & Time', 'التاريخ والوقت')}
                    </span>
                    <span className="typo-body font-mono-data text-ink dark:text-ink ltr-isolate">
                      {latestReceipt.date} · {latestReceipt.timestamp}
                    </span>
                  </div>
                  <div>
                    <span className="block text-ink-muted dark:text-ink-muted">
                      {tx('Remaining Balance', 'الرصيد المتبقي')}
                    </span>
                    <span className="typo-body font-mono-data font-semibold text-accent-text dark:text-accent-text ltr-isolate">
                      {formatCurrencyAmount(remainingDue, invoiceCurrency, locale)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Linked Invoice, Manual Discount & Multi-Method Split Payment Form */}
            <section className="rounded-xl border border-line bg-white p-5 sm:p-6 space-y-5 dark:border-line dark:bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4 dark:border-line">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="typo-section-title text-ink dark:text-ink">
                      {tx('Invoice & Split Payment POS', 'ملخص الفاتورة ونقطة الدفع المقسم')}
                    </h3>
                    {linkedInvoice && (
                      <span className="typo-label rounded border border-line bg-canvas px-2 py-0.5 font-mono-data font-semibold text-ink dark:border-line dark:bg-canvas dark:text-ink">
                        {invoiceCurrency}
                      </span>
                    )}
                  </div>
                  <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                          className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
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
                      className={`typo-label rounded border px-2.5 py-1 font-semibold ${
                        linkedInvoice.status === 'Paid'
                          ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                          : linkedInvoice.status === 'Partial'
                            ? 'bg-warning-bg border-warning-line text-warning dark:bg-warning-bg dark:text-warning'
                            : linkedInvoice.status === 'Refunded'
                              ? 'bg-canvas border-line-strong text-ink-muted dark:bg-surface dark:text-ink-faint'
                              : 'bg-danger-bg border-danger-line text-danger dark:bg-danger-bg dark:text-danger'
                      }`}
                    >
                      {translateInvoiceStatus(linkedInvoice.status, locale)}
                    </span>
                  </div>
                )}
              </div>

              {!linkedInvoice ? (
                <div className="rounded-xl border border-line bg-canvas p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between dark:border-line dark:bg-canvas">
                  <div>
                    <p className="typo-body font-semibold text-ink dark:text-ink">
                      {singlePackage
                        ? translatePackageName(singlePackage.name, locale)
                        : tx('Single Physiotherapy Session', 'جلسة علاج طبيعي فردية')}
                    </p>
                    <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                      className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-2 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover shrink-0"
                    >
                      <FilePlus2 className="h-4 w-4" />
                      <span>
                        {tx(
                          `Create Session Invoice (${formatCurrencyAmount(
                            singlePackage.price,
                            singlePackage.currency ?? activeCurrency,
                            locale
                          )})`,
                          `إنشاء فاتورة الجلسة (${formatCurrencyAmount(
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
                    <div className="rounded-lg border border-line bg-canvas p-3.5 dark:border-line dark:bg-canvas">
                      <p className="typo-label text-ink-muted dark:text-ink-muted">
                        {tx('Original Subtotal', 'المجموع قبل الخصم')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-ink dark:text-ink">
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(originalSubtotal, invoiceCurrency, locale)}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-canvas p-3.5 dark:border-line dark:bg-canvas">
                      <p className="typo-label text-ink-muted dark:text-ink-muted">
                        {tx('Manual Discount', 'الخصم اليدوي')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-warning dark:text-warning">
                        <span className="ltr-isolate">
                          -{formatCurrencyAmount(linkedInvoice.discountAmount ?? 0, invoiceCurrency, locale)}
                        </span>
                      </p>
                      {linkedInvoice.discountReason && (
                        <p className="typo-helper mt-0.5 truncate text-ink-muted dark:text-ink-muted">
                          {linkedInvoice.discountReason}
                        </p>
                      )}
                    </div>
                    <div className="rounded-lg border border-line bg-canvas p-3.5 dark:border-line dark:bg-canvas">
                      <p className="typo-label text-ink-muted dark:text-ink-muted">
                        {tx('Final Total / Paid', 'الصافي / المدفوع')}
                      </p>
                      <p className="mt-1 font-mono-data text-lg font-bold text-accent-text dark:text-accent-text">
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(linkedInvoice.totalAmount, invoiceCurrency, locale)}
                        </span>
                      </p>
                      <p className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                        {tx('Paid:', 'المدفوع:')}{' '}
                        {formatCurrencyAmount(linkedInvoice.paidAmount, invoiceCurrency, locale)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-canvas p-3.5 dark:border-line dark:bg-canvas">
                      <p className="typo-label text-ink-muted dark:text-ink-muted">
                        {tx('Remaining Due', 'المتبقي المستحق')}
                      </p>
                      <p
                        className={`mt-1 font-mono-data text-lg font-bold ${
                          toCents(remainingDue) > 0
                            ? 'text-danger dark:text-danger'
                            : 'text-accent-text dark:text-accent-text'
                        }`}
                      >
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(remainingDue, invoiceCurrency, locale)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Manual Discount Panel */}
                  {discountOpen && allowDiscount && onApplyDiscount && (
                    <form
                      onSubmit={(e) => void handleApplyDiscountSubmit(e)}
                      className="rounded-xl border border-primary/40 bg-canvas p-4 space-y-3 dark:border-line dark:bg-canvas"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="typo-body font-semibold text-ink dark:text-ink">
                          {tx('Apply Manual Invoice Discount', 'تطبيق خصم يدوي على الفاتورة')}
                        </h4>
                        <span className="typo-helper text-ink-muted dark:text-ink-muted">
                            {currentRole === 'owner'
                              ? tx('Owner: unlimited cap', 'المالك: صلاحية خصم غير محدودة')
                              : tx(
                                  `Policy cap: ${discountPolicy.maxPercentDiscount}% / ${discountPolicy.maxFixedDiscountEgp} EGP`,
                                  `حد السياسة: ${discountPolicy.maxPercentDiscount}% / ${discountPolicy.maxFixedDiscountEgp} ج.م`
                                )}
                        </span>
                      </div>

                      {discountError && (
                        <p role="alert" className="typo-helper text-danger dark:text-danger">
                          {discountError}
                        </p>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="typo-label block text-ink dark:text-ink">
                            {tx('Discount Type', 'نوع الخصم')}
                          </label>
                          <select
                            data-testid="discount-type-select"
                            value={discountType}
                            onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-surface"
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
                          <label className="typo-label block text-ink dark:text-ink">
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
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-line bg-white px-2.5 font-mono-data dark:border-line dark:bg-surface"
                          />
                        </div>
                        <div>
                          <label className="typo-label block text-ink dark:text-ink">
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
                            className="typo-control mt-1 h-9 w-full rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-surface"
                          />
                        </div>
                      </div>

                      {discountPreview && (
                        <div className="typo-helper flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2 dark:border-line dark:bg-surface">
                          {discountPreview.valid ? (
                            <>
                              <span className="text-accent-text dark:text-accent-text">
                                {tx('Discount:', 'الخصم:')}{' '}
                                <span className="font-mono-data ltr-isolate font-semibold">
                                  -{formatCurrencyAmount(discountPreview.discountAmount, invoiceCurrency, locale)}
                                </span>{' '}
                                ({discountPreview.effectivePercent}%)
                              </span>
                              <span className="font-semibold text-ink dark:text-ink">
                                {tx('New Final Total:', 'الإجمالي النهائي الجديد:')}{' '}
                                <span className="font-mono-data ltr-isolate">
                                  {formatCurrencyAmount(discountPreview.finalTotal, invoiceCurrency, locale)}
                                </span>
                              </span>
                            </>
                          ) : (
                            <span className="text-danger dark:text-danger">
                              {discountPreview.error}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDiscountOpen(false)}
                          className="typo-btn typo-label h-9 rounded-lg border border-line px-3 dark:border-line"
                        >
                          {tx('Cancel', 'إلغاء')}
                        </button>
                        <button
                          type="submit"
                          data-testid="apply-discount-submit-btn"
                          disabled={applyingDiscount}
                          className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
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
                      className="rounded-xl border border-line bg-canvas p-5 space-y-4 dark:border-line dark:bg-canvas"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="typo-body font-semibold text-ink dark:text-ink">
                            {tx(
                              'Collect Payment (Single or Multi-Method Split)',
                              'تحصيل الدفعة (طريقة واحدة أو دفع مقسم متعدد الوسائل)'
                            )}
                          </h4>
                          <p className="typo-helper text-ink-muted dark:text-ink-muted">
                            {tx(
                              'Combine Cash, Card, InstaPay, or custom methods on one unified receipt.',
                              'اجمع بين النقدي والبطاقة وإنستاباي أو أي وسيلة معتمدة في إيصال واحد.'
                            )}
                          </p>
                        </div>
                        {needsCashDrawer && activeEmployeeDrawer && (
                          <span className="typo-helper font-mono-data text-accent-text dark:text-accent-text">
                            {tx('Open Drawer:', 'الدرج المفتوح:')}{' '}
                            <span className="ltr-isolate">
                              {formatCurrencyAmount(
                                activeDrawerExpectedCash ?? 0,
                                invoiceCurrency,
                                locale
                              )}
                            </span>
                          </span>
                        )}
                      </div>

                      {needsCashDrawer && !activeEmployeeDrawer && (
                        <div className="flex flex-col gap-2 rounded-lg border border-warning-line bg-warning-bg p-3 text-warning sm:flex-row sm:items-center sm:justify-between dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning">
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
                              className="typo-btn h-9 rounded-lg bg-primary px-3 typo-label text-white hover:bg-primary-hover shrink-0"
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
                          className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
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

                      {!allowCollect && (
                        <div
                          role="alert"
                          className="rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
                        >
                          {getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT', {
                            locale,
                            currency: invoiceCurrency,
                          })}
                        </div>
                      )}

                      {/* Dynamic Split Allocation Rows */}
                      <div className="space-y-2.5">
                        {splitRows.map((row, idx) => {
                          const selectedCfg = paymentMethodsByCode[row.methodCode];
                          return (
                            <div
                              key={row.rowKey}
                              className="rounded-lg border border-line bg-white p-3 dark:border-line dark:bg-surface"
                            >
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                                <div className="sm:col-span-6">
                                  <label className="typo-label block text-ink dark:text-ink">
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
                                      setSubmitError(null);
                                    }}
                                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-canvas px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink"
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
                                  <label className="typo-label block text-ink dark:text-ink">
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
                                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-canvas px-3 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink"
                                  />
                                </div>

                                <div className="sm:col-span-2 flex justify-end">
                                  {splitRows.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeSplitRow(row.rowKey)}
                                      aria-label={tx('Remove split payment row', 'إزالة صف الدفع')}
                                      className="typo-btn inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-danger hover:bg-danger-bg dark:border-line dark:text-danger"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {payErrors[`row_${idx}`] && (
                                <p className="typo-helper mt-1 text-danger dark:text-danger">
                                  {payErrors[`row_${idx}`]}
                                </p>
                              )}
                              {selectedCfg && (
                                <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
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
                            className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-white px-3 text-primary hover:bg-success-bg dark:bg-surface dark:text-accent-text"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{tx('Add Split Payment Method', 'إضافة وسيلة دفع أخرى (تقسيم)')}</span>
                          </button>

                          <div className="typo-helper flex flex-wrap items-center gap-4 font-mono-data">
                            <span className="text-ink dark:text-ink">
                              {tx('Total Tendered:', 'إجمالي المدفوع:')}{' '}
                              <strong className="ltr-isolate">
                                {formatCurrencyAmount(liveTotalTendered, invoiceCurrency, locale)}
                              </strong>
                            </span>
                            <span className="text-accent-text dark:text-accent-text">
                              {tx('Custody Cash +:', 'إضافة للعهدة:')}{' '}
                              <strong className="ltr-isolate">
                                {formatCurrencyAmount(liveCashPortion, invoiceCurrency, locale)}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="cashier-notes"
                          className="typo-label block text-ink dark:text-ink"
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
                          className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                        />
                      </div>

                      <div className="flex justify-end pt-2">
                        <button
                          type="submit"
                          data-testid="cashier-submit-payment-btn"
                          disabled={submitting || !allowCollect}
                          className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-2 rounded-lg bg-primary px-5 text-white hover:bg-primary-hover disabled:opacity-50"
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
                    <div className="rounded-xl border border-line-strong bg-success-bg/60 p-4 flex items-center gap-2.5 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text">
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
                      <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                        {tx('Recorded Receipts for this Invoice', 'الإيصالات المسجلة لهذه الفاتورة')}
                      </h4>
                      <div className="overflow-x-auto rounded-lg border border-line dark:border-line">
                        <table className="w-full border-collapse text-start">
                          <thead>
                            <tr className="typo-label border-b border-line bg-canvas text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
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
                          <tbody className="divide-y divide-line dark:divide-line">
                            {invoiceTransactions.map((item) => {
                              const txCurr: CurrencyCode = item.currency ?? invoiceCurrency;
                              return (
                                <tr key={item.id} className="typo-helper">
                                  <td className="py-2.5 px-3 font-mono-data font-semibold text-ink dark:text-ink">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="ltr-isolate">{item.receiptNumber}</span>
                                      {(item.reprintCount ?? 0) > 0 && (
                                        <span className="rounded border border-warning-line bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning">
                                          {tx(`Reprint #${item.reprintCount}`, `إعادة طباعة #${item.reprintCount}`)}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-data text-ink-muted dark:text-ink-muted">
                                    <span className="ltr-isolate">
                                      {item.date} · {item.timestamp}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-ink dark:text-ink">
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
                                        ? 'text-danger dark:text-danger'
                                        : 'text-accent-text dark:text-accent-text'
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
                                        className="typo-btn inline-flex h-8 items-center gap-1 rounded border border-line px-2 text-xs text-primary hover:border-primary dark:border-line dark:text-accent-text"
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
    {refundOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="cashier-refund-title">
        <form onSubmit={(event) => void submitRefundRequest(event)} className="w-full max-w-lg space-y-4 rounded-2xl border border-line bg-white p-5 shadow-menu dark:bg-surface-elevated">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="cashier-refund-title" className="typo-section-title text-ink">{tx('Refund request','طلب استرداد')}</h2>
              <p className="mt-1 typo-helper text-ink-muted">{linkedInvoice?.invoiceNumber} · {selectedPatient?.name}</p>
            </div>
            <button type="button" onClick={() => setRefundOpen(false)} className="rounded-lg border border-line px-3 py-1.5 text-sm">{tx('Close','إغلاق')}</button>
          </div>
          {refundError && <div role="alert" className="rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-sm text-danger">{refundError}</div>}
          <label className="block typo-label text-ink">{tx('Amount','المبلغ')}
            <input type="number" min="0.01" max={linkedInvoice?.paidAmount ?? 0} step="0.01" value={refundAmount} onChange={event=>setRefundAmount(event.target.value)} className="mt-1 w-full rounded-lg border border-line bg-canvas p-2 text-sm"/>
          </label>
          <label className="block typo-label text-ink">{tx('Refund method','طريقة الاسترداد')}
            <select value={refundChannel} onChange={event=>setRefundChannel(event.target.value as RefundChannel)} className="mt-1 w-full rounded-lg border border-line bg-canvas p-2 text-sm">
              <option value="Cash">Cash</option><option value="InstaPay">InstaPay</option>
            </select>
          </label>
          {refundChannel === 'InstaPay' && <label className="block typo-label text-ink">{tx('Transfer proof','إثبات التحويل')}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>void addRefundProof(event.target.files?.[0])} className="mt-1 block w-full text-sm"/>
            <span className="mt-1 block typo-helper text-ink-muted">{refundProof?.fileName ?? tx('No proof attached','لم يتم إرفاق إثبات')}</span>
          </label>}
          <label className="block typo-label text-ink">{tx('Reason','سبب الاسترداد')}
            <textarea required rows={3} value={refundNotes} onChange={event=>setRefundNotes(event.target.value)} className="mt-1 w-full rounded-lg border border-line bg-canvas p-2 text-sm"/>
          </label>
          <p className="typo-helper text-ink-muted">{tx('This request is not a payout. The doctor must approve it before the refund is issued.','هذا الطلب لا يصرف المبلغ مباشرة؛ يجب اعتماد الطبيب قبل تنفيذ الاسترداد.')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={()=>setRefundOpen(false)} className="rounded-lg border border-line px-4 py-2 text-sm">{tx('Cancel','إلغاء')}</button>
            <button type="submit" disabled={refundSubmitting} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{refundSubmitting ? tx('Sending…','جارٍ الإرسال…') : tx('Send for approval','إرسال للاعتماد')}</button>
          </div>
        </form>
      </div>
    )}
    </>
  );
}
