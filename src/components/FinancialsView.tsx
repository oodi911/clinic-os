import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Eye,
  History,
  ImagePlus,
  Percent,
  Receipt,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  CashCustodyAccount,
  CurrencyCode,
  DiscountPolicy,
  Invoice,
  MedicalAttachmentRecord,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  RefundChannel,
  RefundRequest,
  TreatmentPackage,
  UserRole,
} from '../types/clinic';
import {
  canCollectPayments,
  canCreateInvoices,
  canIssueRefunds,
  computeCustodyDeltaFromAllocations,
  computeCustodyReconciliation,
  computeFinancialSummaryByCurrency,
  computeInvoiceDiscount,
  findActiveOpenCustodyAccount,
  getInvoiceCollectionUiState,
  getLatestInvoicePaymentReceipt,
  getPaymentErrorMessage,
  listInvoiceTransactions,
  methodRequiresCashDrawer,
  planSplitRowAddition,
  resolveInvoiceCurrency,
  validateRefundInput,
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
import {
  DEFAULT_PAYMENT_METHODS,
  TODAY_DATE,
} from '../data/clinicSeed';
import { createEntityId } from '../utils/syncEngine';
import { useI18n } from '../i18n/I18nContext';
import { PaymentSettlementsPanel } from './PaymentSettlementsPanel';
import {
  translateInvoiceStatus,
  translatePackageDesc,
  translatePackageName,
  translatePaymentMethod,
  translateTxType,
} from '../i18n/translations';

const FALLBACK_DISCOUNT_POLICY: DiscountPolicy = {
  maxFixedDiscountEgp: 500,
  maxPercentDiscount: 25,
  requireReason: true,
  allowCashierDiscount: true,
};

interface FinancialsViewProps {
  currentRole: UserRole;
  currentUserEmployeeId?: string;
  /** Explicit collection right. Fail-closed for Admin when omitted. */
  canCollect?: boolean;
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  packages: TreatmentPackage[];
  patients: Patient[];
  custodyAccounts: CashCustodyAccount[];
  attachments: MedicalAttachmentRecord[];
  paymentMethods?: PaymentMethodConfig[];
  discountPolicy?: DiscountPolicy;
  activeCurrency?: CurrencyCode;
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
  onIssueRefund: (payload: {
    invoiceId: string;
    patientId: string;
    amount: number;
    refundChannel: RefundChannel;
    linkedPaymentId?: string;
    notes: string;
    idempotencyKey?: string;
    proofAttachment?: {
      id: string;
      fileName: string;
      mimeType: string;
      dataUrl: string;
      fileSize: string;
    };
  }) => Promise<RefundRequest | null>;
  onCreateInvoice: (invoice: Invoice) => Promise<void> | void;
  onOpenCustodyDrawer?: (openingBalance: number, currency?: CurrencyCode) => Promise<void>;
  onPrintReceipt: (transaction: PaymentTransaction) => void;
}

type FinanceTab = 'invoices' | 'transactions' | 'packages' | 'reports' | 'settlements';

const MAX_PROOF_BYTES = 3 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface SplitDraftRow {
  rowKey: string;
  methodCode: string;
  amount: string;
}

export function FinancialsView({
  currentRole,
  currentUserEmployeeId,
  canCollect,
  invoices = [],
  transactions = [],
  packages = [],
  patients = [],
  custodyAccounts = [],
  attachments = [],
  paymentMethods = DEFAULT_PAYMENT_METHODS,
  discountPolicy = FALLBACK_DISCOUNT_POLICY,
  activeCurrency = 'EGP',
  onRecordPayment,
  onRecordSplitPayment,
  onApplyDiscount,
  onIssueRefund,
  onCreateInvoice,
  onOpenCustodyDrawer,
  onPrintReceipt,
}: FinancialsViewProps) {
  const allowCollect = canCollect ?? canCollectPayments(currentRole);
  const allowCreate = canCreateInvoices(currentRole);
  const allowRefund = canIssueRefunds(currentRole);
  const allowDiscount =
    allowCollect && (discountPolicy.allowCashierDiscount || currentRole === 'owner');
  const { locale, tx: i18nTx } = useI18n();

  const [activeTab, setActiveTab] = useState<FinanceTab>('invoices');
  const [paymentTargetId, setPaymentTargetId] = useState<string | null>(null);
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [historyTargetId, setHistoryTargetId] = useState<string | null>(null);
  const [discountTarget, setDiscountTarget] = useState<Invoice | null>(null);
  const [refundTarget, setRefundTarget] = useState<Invoice | null>(null);
  const [newInvoiceOpen, setNewInvoiceOpen] = useState(false);

  // Split Payment Modal State
  const [splitRows, setSplitRows] = useState<SplitDraftRow[]>([]);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payErrors, setPayErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  // Discount Modal State
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [discountError, setDiscountError] = useState<string | null>(null);

  // Refund Channel & Proof State
  const [refundChannel, setRefundChannel] = useState<RefundChannel>('Cash');
  const [refundSuccess, setRefundSuccess] = useState<string | null>(null);
  const [refundProof, setRefundProof] = useState<{
    id: string;
    fileName: string;
    mimeType: string;
    dataUrl: string;
    fileSize: string;
  } | null>(null);

  const [newInvPatientId, setNewInvPatientId] = useState(patients[0]?.id ?? '');
  const [newInvPackageId, setNewInvPackageId] = useState(
    packages.find((p) => (p.currency ?? 'USD') === activeCurrency)?.id ?? packages[0]?.id ?? ''
  );
  const [proofPreviewModal, setProofPreviewModal] =
    useState<MedicalAttachmentRecord | null>(null);

  const submittingRef = useRef(false);

  // Resolve from live invoice state so an authoritative sync cannot leave a
  // stale balance or paid/refunded invoice inside an open payment modal.
  const paymentTarget = paymentTargetId
    ? invoices.find((inv) => inv.id === paymentTargetId) ?? null
    : null;
  const detailInvoice = detailTargetId
    ? invoices.find((inv) => inv.id === detailTargetId) ?? null
    : null;
  const detailRemaining = detailInvoice
    ? Math.max(0, subtractCurrency(detailInvoice.totalAmount, detailInvoice.paidAmount))
    : 0;
  const detailCollectionState = detailInvoice
    ? getInvoiceCollectionUiState(detailInvoice, {
        canCollect: allowCollect,
        hasPaymentHistory: listInvoiceTransactions(transactions, detailInvoice.id).length > 0,
      })
    : null;
  const detailReceipt = detailInvoice
    ? getLatestInvoicePaymentReceipt(transactions, detailInvoice.id)
    : null;
  const historyInvoice = historyTargetId
    ? invoices.find((inv) => inv.id === historyTargetId) ?? null
    : null;
  const historyTransactions = historyInvoice
    ? listInvoiceTransactions(transactions, historyInvoice.id)
    : [];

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

  const attachmentsById = useMemo(
    () => Object.fromEntries(attachments.map((att) => [att.id, att])),
    [attachments]
  );

  const summaryByCurrency = useMemo(
    () =>
      computeFinancialSummaryByCurrency(
        invoices,
        transactions,
        TODAY_DATE,
        TODAY_DATE.slice(0, 7)
      ),
    [invoices, transactions]
  );

  const { egpSummary, usdSummary } = useMemo(() => {
    const egpInvs = invoices.filter((i) => resolveInvoiceCurrency(i) === 'EGP');
    const usdInvs = invoices.filter((i) => resolveInvoiceCurrency(i) === 'USD');
    return {
      egpSummary: {
        ...summaryByCurrency.EGP,
        currency: 'EGP' as CurrencyCode,
        invoiceCount: egpInvs.length,
        totalDiscountsGranted: fromCents(
          egpInvs.reduce((s, inv) => s + toCents(inv.discountAmount ?? 0), 0)
        ),
      },
      usdSummary: {
        ...summaryByCurrency.USD,
        currency: 'USD' as CurrencyCode,
        invoiceCount: usdInvs.length,
        totalDiscountsGranted: fromCents(
          usdInvs.reduce((s, inv) => s + toCents(inv.discountAmount ?? 0), 0)
        ),
      },
    };
  }, [invoices, summaryByCurrency]);

  const paymentCurrency: CurrencyCode = resolveInvoiceCurrency(paymentTarget);
  const paymentRemaining = paymentTarget
    ? Math.max(0, subtractCurrency(paymentTarget.totalAmount, paymentTarget.paidAmount))
    : 0;
  const discountCurrency: CurrencyCode = resolveInvoiceCurrency(discountTarget);
  const refundCurrency: CurrencyCode = resolveInvoiceCurrency(refundTarget);

  const activePaymentDrawer = useMemo(
    () =>
      findActiveOpenCustodyAccount(
        custodyAccounts,
        currentUserEmployeeId,
        paymentCurrency
      ),
    [custodyAccounts, currentUserEmployeeId, paymentCurrency]
  );

  const activeRefundDrawer = useMemo(
    () =>
      findActiveOpenCustodyAccount(
        custodyAccounts,
        currentUserEmployeeId,
        refundCurrency
      ),
    [custodyAccounts, currentUserEmployeeId, refundCurrency]
  );

  const activeRefundDrawerExpectedCash = activeRefundDrawer
    ? computeCustodyReconciliation(activeRefundDrawer).expectedCash
    : null;

  const openPaymentModal = (inv: Invoice) => {
    const liveInvoice = invoices.find((item) => item.id === inv.id) ?? inv;
    const remaining = Math.max(
      0,
      subtractCurrency(liveInvoice.totalAmount, liveInvoice.paidAmount)
    );
    const defaultMethod = activeMethods[0]?.code ?? 'Cash';
    setPaymentTargetId(liveInvoice.id);
    setDetailTargetId(null);
    setSplitRows([
      {
        rowKey: createEntityId('row'),
        methodCode: defaultMethod,
        amount: remaining.toFixed(2),
      },
    ]);
    setPayNotes('');
    setPayErrors({});
    setSubmitError(null);
    setSubmissionKey(createEntityId('idem-pay'));
  };

  const openInvoiceDetails = (inv: Invoice) => {
    setDetailTargetId(inv.id);
  };

  const openPaymentHistory = (inv: Invoice) => {
    setDetailTargetId(null);
    setHistoryTargetId(inv.id);
  };

  const openDiscountModal = (inv: Invoice) => {
    setDiscountTarget(inv);
    setDiscountType(inv.discountType ?? 'fixed');
    setDiscountValue(inv.discountValue ? String(inv.discountValue) : '');
    setDiscountReason(inv.discountReason ?? '');
    setDiscountError(null);
  };

  const openRefundModal = (inv: Invoice) => {
    const invCurr: CurrencyCode = resolveInvoiceCurrency(inv);
    const matchingDrawer = findActiveOpenCustodyAccount(
      custodyAccounts,
      currentUserEmployeeId,
      invCurr
    );
    setRefundTarget(inv);
    setPayAmount(inv.paidAmount.toFixed(2));
    setRefundChannel(matchingDrawer ? 'Cash' : 'InstaPay');
    setPayNotes('');
    setRefundProof(null);
    setPayErrors({});
    setSubmitError(null);
    setSubmissionKey(createEntityId('idem-rfd'));
  };

  const refundOriginPayment = useMemo(() => {
    if (!refundTarget) return null;
    return (
      transactions.find(
        (t) => t.invoiceId === refundTarget.id && t.type === 'Payment'
      ) ?? null
    );
  }, [refundTarget, transactions]);

  const handleProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPayErrors((prev) => {
      const next = { ...prev };
      delete next.proof;
      return next;
    });

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setPayErrors((prev) => ({
        ...prev,
        proof: i18nTx(
          'Only PNG, JPG, or WEBP transfer screenshot images are supported.',
          'يُسمح فقط بصور إثبات التحويل بصيغة PNG أو JPG أو WEBP.'
        ),
      }));
      return;
    }

    if (file.size > MAX_PROOF_BYTES) {
      setPayErrors((prev) => ({
        ...prev,
        proof: i18nTx(
          'Screenshot exceeds 3 MB limit. Please upload a compressed image.',
          'حجم الصورة يتجاوز الحد الأقصى (3 ميجابايت). يرجى رفع صورة أصغر.'
        ),
      }));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) return;
      const sizeKb = `${Math.max(1, Math.round(file.size / 1024))} KB`;
      setRefundProof({
        id: createEntityId('att-proof'),
        fileName: file.name,
        mimeType: file.type,
        dataUrl,
        fileSize: sizeKb,
      });
    };
    reader.readAsDataURL(file);
  };

  const addSplitRow = () => {
    if (!paymentTarget) return;
    const remaining = Math.max(
      0,
      subtractCurrency(paymentTarget.totalAmount, paymentTarget.paidAmount)
    );
    const usedCodes = new Set(splitRows.map((r) => r.methodCode));
    const nextMethod =
      activeMethods.find((m) => !usedCodes.has(m.code)) ?? activeMethods[0];
    if (!nextMethod) return;

    const plan = planSplitRowAddition(splitRows, remaining);
    if (!plan) {
      setPayErrors({
        total: i18nTx(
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
      isCash: methodRequiresCashDrawer(cfg?.code ?? r.methodCode, paymentMethods),
      amount: Math.max(0, fromCents(toCents(r.amount || 0))),
    };
  });

  const liveCashPortion = computeCustodyDeltaFromAllocations(draftAllocations);
  const liveTotalTendered = fromCents(
    splitRows.reduce((sum, row) => sum + toCents(row.amount || 0), 0)
  );
  const liveRemainingAfterTender = Math.max(
    0,
    subtractCurrency(paymentRemaining, liveTotalTendered)
  );

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget || submittingRef.current) return;
    if (!allowCollect) {
      setSubmitError(getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT', { locale }));
      return;
    }
    const splitError = validateSplitPayment({
      allocations: draftAllocations,
      remainingDue: paymentRemaining,
      hasOpenCashDrawer: Boolean(activePaymentDrawer),
      locale,
    });

    if (splitError) {
      setPayErrors({ total: splitError });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      let tx: PaymentTransaction | null = null;
      if (onRecordSplitPayment) {
        tx = await onRecordSplitPayment({
          invoiceId: paymentTarget.id,
          patientId: paymentTarget.patientId,
          allocations: draftAllocations,
          notes: payNotes.trim() || 'Patient payment collected.',
          idempotencyKey: submissionKey || undefined,
        });
      } else if (draftAllocations.length === 1) {
        const single = draftAllocations[0];
        tx = await onRecordPayment({
          invoiceId: paymentTarget.id,
          patientId: paymentTarget.patientId,
          amount: single.amount,
          method: single.methodNameEn as PaymentMethod,
          notes: payNotes.trim() || 'Patient payment collected.',
          idempotencyKey: submissionKey || undefined,
        });
      }

      if (tx) {
        setPaymentTargetId(null);
        onPrintReceipt(tx);
      } else {
        setSubmitError(
          i18nTx(
            'Payment was not recorded. Check the invoice balance and try again.',
            'لم يتم تسجيل الدفعة. تحقق من رصيد الفاتورة وأعد المحاولة.'
          )
        );
      }
    } catch (err) {
      const rawMessage =
        err instanceof Error
          ? err.message
          : i18nTx('Payment commit failed.', 'فشل حفظ الدفعة.');
      setSubmitError(
        /^ERR_/.test(rawMessage)
          ? getPaymentErrorMessage(rawMessage, { locale, currency: paymentCurrency })
          : rawMessage
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const discountPreview = useMemo(() => {
    if (!discountTarget) return null;
    const subtotal =
      discountTarget.subtotalAmount ??
      discountTarget.totalAmount + (discountTarget.discountAmount ?? 0);
    const val = Number(discountValue);
    if (!discountValue.trim() || !Number.isFinite(val) || val < 0) {
      return {
        valid: false,
        discountAmount: 0,
        finalTotal: subtotal,
        error: i18nTx('Enter a valid non-negative discount value.', 'أدخل قيمة خصم صالحة.'),
      };
    }
    const { discountAmount, finalTotal } = computeInvoiceDiscount({
      subtotal,
      discountType,
      discountValue: val,
    });
    if (currentRole !== 'owner') {
      if (discountType === 'percent' && val > discountPolicy.maxPercentDiscount) {
        return {
          valid: false,
          discountAmount,
          finalTotal,
          error: i18nTx(
            `Discount exceeds clinic policy limit (${discountPolicy.maxPercentDiscount}%).`,
            `الخصم يتجاوز الحد الأقصى المسموح (${discountPolicy.maxPercentDiscount}%).`
          ),
        };
      }
      if (discountType === 'fixed' && val > discountPolicy.maxFixedDiscountEgp) {
        return {
          valid: false,
          discountAmount,
          finalTotal,
          error: i18nTx(
            `Fixed discount exceeds clinic policy limit (${discountPolicy.maxFixedDiscountEgp} EGP).`,
            `الخصم الثابت يتجاوز الحد الأقصى المسموح (${discountPolicy.maxFixedDiscountEgp} ج.م).`
          ),
        };
      }
    }
    if (toCents(finalTotal) < toCents(discountTarget.paidAmount)) {
      return {
        valid: false,
        discountAmount,
        finalTotal,
        error: i18nTx(
          'Discount cannot reduce final total below already paid amount.',
          'لا يمكن أن يقل الصافي بعد الخصم عن المبلغ المدفوع مسبقاً.'
        ),
      };
    }
    return {
      valid: true,
      discountAmount,
      finalTotal,
      error: null as string | null,
    };
  }, [discountTarget, discountType, discountValue, currentRole, discountPolicy, i18nTx]);

  const handleDiscountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discountTarget || !onApplyDiscount || submittingRef.current) return;
    if (discountPolicy.requireReason && (!discountReason.trim() || discountReason.trim().length < 3)) {
      setDiscountError(
        i18nTx(
          'Enter a mandatory reason for this discount.',
          'أدخل سبب الخصم بشكل واضح (إلزامي).'
        )
      );
      return;
    }
    if (!discountPreview || !discountPreview.valid) {
      setDiscountError(
        discountPreview?.error ||
          i18nTx('Discount value is invalid or exceeds policy limits.', 'قيمة الخصم غير صالحة أو تتجاوز الحد المسموح.')
      );
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setDiscountError(null);
    try {
      await onApplyDiscount({
        invoiceId: discountTarget.id,
        discountType,
        discountValue: Number(discountValue),
        reason: discountReason.trim(),
      });
      setDiscountTarget(null);
    } catch (err) {
      setDiscountError(
        err instanceof Error
          ? err.message
          : i18nTx('Failed to apply discount.', 'تعذر تطبيق الخصم.')
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !allowRefund || submittingRef.current) return;

    const errs = validateRefundInput(
      {
        invoiceId: refundTarget.id,
        amount: payAmount,
        refundableBalance: refundTarget.paidAmount,
        refundChannel,
        hasInstaPayProof: Boolean(refundProof?.dataUrl),
        activeOpenDrawerExpectedCash: activeRefundDrawerExpectedCash,
        notes: payNotes,
      },
      locale
    );
    if (Object.keys(errs).length > 0) {
      setPayErrors(errs);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setRefundSuccess(null);

    try {
      const request = await onIssueRefund({
        invoiceId: refundTarget.id,
        patientId: refundTarget.patientId,
        amount: fromCents(toCents(payAmount)),
        refundChannel,
        linkedPaymentId: refundOriginPayment?.id,
        notes: payNotes.trim(),
        idempotencyKey: submissionKey || undefined,
        proofAttachment: refundChannel === 'InstaPay' ? refundProof ?? undefined : undefined,
      });
      if (request) {
        setRefundTarget(null);
        setRefundProof(null);
        setRefundSuccess(i18nTx(
          `Refund request ${request.id} submitted. Waiting for doctor approval before payout.`,
          `تم إرسال طلب الاسترداد ${request.id}. بانتظار اعتماد الطبيب قبل صرف المبلغ.`
        ));
      } else {
        setSubmitError(i18nTx('Refund request was not saved. Please retry.', 'لم يتم حفظ طلب الاسترداد. حاول مرة أخرى.'));
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : i18nTx('Refund commit failed.', 'فشل حفظ الاسترداد.')
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCreateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = packages.find((p) => p.id === newInvPackageId);
    if (!pkg || !newInvPatientId || !allowCreate) return;
    const invCurr: CurrencyCode = pkg.currency ?? activeCurrency;

    await onCreateInvoice({
      id: createEntityId('inv'),
      invoiceNumber: generateInvoiceNumber(TODAY_DATE),
      patientId: newInvPatientId,
      packageId: pkg.id,
      description: pkg.name,
      currency: invCurr,
      subtotalAmount: pkg.price,
      totalAmount: pkg.price,
      paidAmount: 0,
      status: 'Unpaid',
      issuedDate: TODAY_DATE,
    });
    setNewInvoiceOpen(false);
  };

  return (
    <div className="space-y-6">
      {refundSuccess && (
        <div role="status" className="rounded-xl border border-success-line bg-success-bg px-4 py-3 text-sm text-success-text">
          {refundSuccess}
        </div>
      )}
      {/* Currency-Segregated Active EGP Financial KPIs */}
      <section
        aria-label={i18nTx('Active EGP financial summary', 'المؤشرات المالية النشطة بالجنيه المصري')}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {i18nTx('Net Collected (Active EGP)', 'صافي التحصيل (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-ink dark:text-ink">
              {formatCurrency(egpSummary.netRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-accent-text dark:text-accent-text">
              {i18nTx('Refunds:', 'الاستردادات:')}{' '}
              <bdi dir="ltr" className="font-mono-data inline-block">
                {formatCurrencyAmount(egpSummary.refundsTotal, 'EGP', locale)}
              </bdi>
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {i18nTx("Today's Revenue (EGP)", 'إيرادات اليوم (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-accent-text dark:text-accent-text">
              {formatCurrencyAmount(egpSummary.dailyRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
              {TODAY_DATE}
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {i18nTx('Monthly Revenue (EGP)', 'الإيراد الشهري (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-ink dark:text-ink">
              {formatCurrencyAmount(egpSummary.monthlyRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-ink-muted dark:text-ink-muted">
              {i18nTx('Discounts Granted:', 'إجمالي الخصومات:')}{' '}
              <span className="font-mono-data ltr-isolate">
                {formatCurrencyAmount(egpSummary.totalDiscountsGranted, 'EGP', locale)}
              </span>
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {i18nTx('Outstanding Balances (EGP)', 'الأرصدة المستحقة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-warning dark:text-warning">
              {formatCurrencyAmount(egpSummary.outstandingBalance, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-ink-muted dark:text-ink-muted">
              {i18nTx(
                `${egpSummary.invoiceCount} EGP invoice(s)`,
                `${egpSummary.invoiceCount} فواتير بالجنيه`
              )}
            </span>
          </div>
        </div>

        {/* Legacy USD Segregated Bar */}
        {usdSummary.invoiceCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-3 dark:border-line dark:bg-canvas">
            <div className="flex items-center gap-2">
              <span className="typo-label rounded border border-line-strong bg-white px-2 py-0.5 font-semibold text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted">
                USD {i18nTx('Legacy Historical', 'سجلات تاريخية')}
              </span>
              <span className="typo-helper text-ink-muted dark:text-ink-muted">
                {i18nTx(
                  'Pre-existing USD records preserved separately without currency conversion:',
                  'يتم عرض السجلات التاريخية بالدولار بشكل منفصل دون خلط أو تحويل عملة:'
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 typo-label font-mono-data ltr-isolate text-ink dark:text-ink">
              <span>
                {i18nTx('Net Collected:', 'صافي التحصيل:')}{' '}
                <strong>{formatCurrencyAmount(usdSummary.netRevenue, 'USD', locale)}</strong>
              </span>
              <span>
                {i18nTx('Daily:', 'اليومي:')}{' '}
                {formatCurrencyAmount(usdSummary.dailyRevenue, 'USD', locale)}
              </span>
              <span className="text-warning dark:text-warning">
                {i18nTx('Outstanding:', 'المستحق:')}{' '}
                {formatCurrencyAmount(usdSummary.outstandingBalance, 'USD', locale)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Main Financial Workspace */}
      <section className="min-w-0 rounded-xl border border-line bg-white dark:border-line dark:bg-surface">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
            {(
              [
                { id: 'invoices', label: i18nTx('Invoices & Payments', 'الفواتير والمدفوعات') },
                { id: 'transactions', label: i18nTx('Receipts & Refunds', 'الإيصالات والاستردادات') },
                { id: 'packages', label: i18nTx('Treatment Packages', 'الباقات العلاجية') },
                { id: 'reports', label: i18nTx('Daily & Monthly Reports', 'التقارير اليومية والشهرية') },
                { id: 'settlements', label: i18nTx('Settlements', 'التسويات') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`typo-btn typo-label rounded-md px-3 py-2 sm:py-1.5 whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {allowCreate && (
            <button
              type="button"
              data-testid="new-package-invoice-btn"
              onClick={() => setNewInvoiceOpen(true)}
              className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>{i18nTx('New Package Invoice', 'فاتورة باقة جديدة')}</span>
            </button>
          )}
        </div>

        {/* Tab 1: Invoices & Balances */}
        {activeTab === 'invoices' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-line bg-canvas/70 text-ink-muted dark:border-line dark:bg-canvas/60 dark:text-ink-muted">
                  <th className="py-3 ps-5 pe-3 text-start font-medium">{i18nTx('Invoice', 'الفاتورة')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Patient', 'المريض')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Package / Service', 'الباقة / الخدمة')}</th>
                  <th className="py-3 px-3 text-end font-medium">{i18nTx('Net Total', 'الصافي')}</th>
                  <th className="py-3 px-3 text-end font-medium">{i18nTx('Paid', 'المدفوع')}</th>
                  <th className="py-3 px-3 text-end font-medium">{i18nTx('Balance', 'المتبقي')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Status', 'الحالة')}</th>
                  <th className="py-3 ps-3 pe-5 text-end font-medium">{i18nTx('Actions', 'الإجراءات')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line dark:divide-line">
                {invoices.map((inv) => {
                  const pat = patientsById[inv.patientId];
                  const invCurr: CurrencyCode = resolveInvoiceCurrency(inv);
                  const balance = Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount));
                  const collectionState = getInvoiceCollectionUiState(inv, {
                    canCollect: allowCollect,
                    hasPaymentHistory: listInvoiceTransactions(transactions, inv.id).length > 0,
                  });
                  const latestReceipt = getLatestInvoicePaymentReceipt(transactions, inv.id);
                  return (
                    <tr
                      key={inv.id}
                      role="button"
                      tabIndex={0}
                      data-testid={`invoice-row-${inv.id}`}
                      aria-label={i18nTx(
                        `Open invoice ${inv.invoiceNumber}`,
                        `فتح الفاتورة ${inv.invoiceNumber}`
                      )}
                      onClick={() => openInvoiceDetails(inv)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openInvoiceDetails(inv);
                        }
                      }}
                      className="typo-body cursor-pointer hover:bg-canvas focus-visible:bg-canvas dark:hover:bg-surface-elevated/50 dark:focus-visible:bg-surface-elevated/50"
                    >
                      <td className="py-3.5 ps-5 pe-3 font-mono-data font-medium text-ink dark:text-ink">
                        <div className="flex items-center gap-1.5">
                          <span className="ltr-isolate">{inv.invoiceNumber}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              invCurr === 'EGP'
                                ? 'bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                                : 'bg-canvas text-ink-muted dark:bg-surface dark:text-ink-muted'
                            }`}
                          >
                            {invCurr}
                          </span>
                        </div>
                        <div className="typo-helper ltr-isolate text-ink-muted dark:text-ink-muted">
                          {inv.issuedDate}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-medium text-ink dark:text-ink">
                          {pat?.name ?? i18nTx('Patient', 'مريض')}
                        </div>
                        <div className="typo-helper font-mono-data ltr-isolate inline-block text-ink-muted dark:text-ink-muted">
                          {pat?.patientCode}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-ink dark:text-ink">
                        <div>{translatePackageName(inv.description, locale)}</div>
                        {toCents(inv.discountAmount ?? 0) > 0 && (
                          <div className="typo-helper text-warning dark:text-warning">
                            {i18nTx('Discount:', 'خصم:')}{' '}
                            <span className="font-mono-data ltr-isolate">
                              -{formatCurrencyAmount(inv.discountAmount ?? 0, invCurr, locale)}
                            </span>
                            {inv.discountReason ? ` (${inv.discountReason})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data text-ink dark:text-ink">
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(inv.totalAmount, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data text-accent-text dark:text-accent-text">
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(inv.paidAmount, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data font-semibold text-ink dark:text-ink">
                        <span className="ltr-isolate">
                          {formatCurrencyAmount(balance, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`typo-label inline-flex rounded border px-2 py-0.5 font-semibold ${
                            inv.status === 'Paid'
                              ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                              : inv.status === 'Partial'
                                ? 'bg-warning-bg border-warning-line text-warning dark:bg-warning-bg dark:text-warning'
                                : inv.status === 'Refunded'
                                  ? 'bg-canvas border-line-strong text-ink-muted dark:bg-surface dark:text-ink-faint'
                                  : 'bg-danger-bg border-danger-line text-danger dark:bg-danger-bg dark:text-danger'
                          }`}
                        >
                          {translateInvoiceStatus(inv.status, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 ps-3 pe-5 text-end">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            data-testid={`invoice-view-btn-${inv.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openInvoiceDetails(inv);
                            }}
                            className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink hover:border-primary dark:border-line dark:text-ink"
                          >
                            <Eye className="h-3.5 w-3.5 text-primary" />
                            <span>{i18nTx('View Invoice', 'عرض الفاتورة')}</span>
                          </button>
                          {collectionState.canCollect && (
                            <button
                              type="button"
                              data-testid={`collect-btn-${inv.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openPaymentModal(inv);
                              }}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg bg-primary px-2.5 text-white hover:bg-primary-hover"
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              <span>{i18nTx('Collect Payment', 'تحصيل الدفعة')}</span>
                            </button>
                          )}
                          {collectionState.canViewReceipt && latestReceipt && (
                            <button
                              type="button"
                              data-testid={`invoice-receipt-btn-${inv.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onPrintReceipt(latestReceipt);
                              }}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink hover:border-primary dark:border-line dark:text-ink"
                            >
                              <Printer className="h-3.5 w-3.5 text-primary" />
                              <span>{i18nTx('View Receipt', 'عرض الإيصال')}</span>
                            </button>
                          )}
                          {collectionState.canViewHistory && (
                            <button
                              type="button"
                              data-testid={`invoice-history-btn-${inv.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openPaymentHistory(inv);
                              }}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink hover:border-primary dark:border-line dark:text-ink"
                            >
                              <History className="h-3.5 w-3.5 text-primary" />
                              <span>{i18nTx('Payment History', 'سجل المدفوعات')}</span>
                            </button>
                          )}
                          {allowDiscount && onApplyDiscount && inv.status !== 'Refunded' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDiscountModal(inv);
                              }}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink hover:border-primary dark:border-line dark:text-ink"
                            >
                              <Percent className="h-3.5 w-3.5 text-primary" />
                              <span>{i18nTx('Discount', 'خصم')}</span>
                            </button>
                          )}
                          {allowRefund && toCents(inv.paidAmount) > 0 && inv.status !== 'Refunded' && (
                            <button
                              type="button"
                              data-testid={`refund-btn-${inv.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openRefundModal(inv);
                              }}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink-muted hover:text-danger dark:border-line dark:text-ink-muted"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>{i18nTx('Refund', 'استرداد')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Financial Transactions & Receipts */}
        {activeTab === 'transactions' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-line bg-canvas/70 text-ink-muted dark:border-line dark:bg-canvas/60 dark:text-ink-muted">
                  <th className="py-3 ps-5 pe-3 text-start font-medium">{i18nTx('Receipt #', 'رقم الإيصال')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Date / Time', 'التاريخ / الوقت')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Patient', 'المريض')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Type', 'النوع')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Method / Channel', 'الطريقة / القناة')}</th>
                  <th className="py-3 px-3 text-end font-medium">{i18nTx('Amount', 'المبلغ')}</th>
                  <th className="py-3 px-3 text-start font-medium">{i18nTx('Notes & Proof', 'الملاحظات والإثبات')}</th>
                  <th className="py-3 ps-3 pe-5 text-end font-medium">{i18nTx('Receipt', 'الإيصال')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line dark:divide-line">
                {transactions.map((txItem) => {
                  const pat = patientsById[txItem.patientId];
                  const txCurr: CurrencyCode =
                    txItem.currency ??
                    resolveInvoiceCurrency(invoices.find((inv) => inv.id === txItem.invoiceId));
                  const attachedProof = txItem.refundProofAttachmentId
                    ? attachmentsById[txItem.refundProofAttachmentId]
                    : undefined;
                  return (
                    <tr key={txItem.id} className="typo-body">
                      <td className="py-3 ps-5 pe-3 font-mono-data font-semibold text-ink dark:text-ink">
                        <div className="flex items-center gap-1.5">
                          <span className="ltr-isolate">{txItem.receiptNumber}</span>
                          {(txItem.reprintCount ?? 0) > 0 && (
                            <span className="rounded bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning dark:bg-warning-bg dark:text-warning">
                              {i18nTx(`Reprint #${txItem.reprintCount}`, `إعادة طباعة #${txItem.reprintCount}`)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono-data text-ink-muted dark:text-ink-muted">
                        <span className="ltr-isolate">
                          {txItem.date} · {txItem.timestamp}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-medium text-ink dark:text-ink">
                        {pat?.name ?? i18nTx('Patient', 'مريض')}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`typo-label rounded px-2 py-0.5 font-semibold border ${
                            txItem.type === 'Payment'
                              ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                              : 'bg-danger-bg border-danger-line text-danger dark:bg-danger-bg dark:text-danger'
                          }`}
                        >
                          {translateTxType(txItem.type, locale)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-ink dark:text-ink">
                        {txItem.type === 'Refund' && txItem.refundChannel === 'InstaPay' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-info-bg px-2 py-0.5 text-xs font-semibold text-info dark:bg-info-bg dark:text-info">
                            InstaPay
                          </span>
                        ) : txItem.type === 'Refund' && txItem.refundChannel === 'Cash' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning dark:bg-warning-bg dark:text-warning">
                            {i18nTx('Cash (Drawer)', 'نقدي (العهدة)')}
                          </span>
                        ) : txItem.allocations && txItem.allocations.length > 1 ? (
                          <span className="typo-helper">
                            {txItem.allocations
                              .map(
                                (a) =>
                                  `${locale === 'ar' ? a.methodNameAr : a.methodNameEn}: ${formatCurrencyAmount(a.amount, txCurr, locale)}`
                              )
                              .join(' + ')}
                          </span>
                        ) : (
                          translatePaymentMethod(txItem.method, locale)
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 text-end font-mono-data font-semibold ${
                          txItem.type === 'Refund'
                            ? 'text-danger dark:text-danger'
                            : 'text-accent-text dark:text-accent-text'
                        }`}
                      >
                        <span className="ltr-isolate">
                          {txItem.type === 'Refund' ? '-' : '+'}
                          {formatCurrencyAmount(txItem.amount, txCurr, locale)}
                        </span>
                      </td>
                      <td dir="auto" className="typo-helper py-3 px-3 text-ink-muted dark:text-ink-muted">
                        <span>{txItem.notes}</span>
                        {attachedProof?.dataUrl && (
                          <button
                            type="button"
                            onClick={() => setProofPreviewModal(attachedProof)}
                            className="ms-2 inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/12 px-1.5 py-0.5 text-[11px] font-medium text-accent-text hover:bg-primary/18 dark:bg-primary/20 dark:text-accent-text"
                          >
                            {i18nTx('View Proof', 'عرض الإثبات')}
                          </button>
                        )}
                      </td>
                      <td className="py-3 ps-3 pe-5 text-end">
                        <button
                          type="button"
                          onClick={() => onPrintReceipt(txItem)}
                          className="typo-btn inline-flex h-8 items-center gap-1 rounded border border-line px-2 text-xs text-primary hover:border-primary dark:border-line dark:text-accent-text"
                        >
                          <Printer className="h-3 w-3" />
                          <span>{i18nTx('Print 80mm', 'طباعة')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Treatment Packages Catalog */}
        {activeTab === 'packages' && (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            {packages.map((pkg) => {
              const pkgCurr: CurrencyCode = pkg.currency ?? 'USD';
              return (
                <div
                  key={pkg.id}
                  className="rounded-xl border border-line bg-canvas p-4 flex flex-col justify-between gap-3 dark:border-line dark:bg-canvas"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <h3 className="typo-section-title text-ink dark:text-ink">
                          {translatePackageName(pkg.name, locale)}
                        </h3>
                        <span
                          className={`typo-label inline-block rounded border px-1.5 py-0.5 font-mono-data font-semibold ${
                            pkgCurr === 'EGP'
                              ? 'border-line-strong bg-success-bg text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text'
                              : 'border-line-strong bg-white text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted'
                          }`}
                        >
                          {pkgCurr === 'USD' ? 'USD Legacy' : 'EGP Active'}
                        </span>
                      </div>
                      <span className="typo-section-title font-mono-data ltr-isolate text-primary dark:text-accent-text shrink-0">
                        {formatCurrencyAmount(pkg.price, pkgCurr, locale)}
                      </span>
                    </div>
                    <p className="typo-helper mt-2 text-ink-muted dark:text-ink-muted">
                      {translatePackageDesc(pkg.description, locale)}
                    </p>
                  </div>
                  <div className="typo-label flex items-center justify-between border-t border-line pt-2.5 dark:border-line">
                    <span className="font-mono-data text-ink dark:text-ink">
                      {i18nTx(
                        `${pkg.sessionsIncluded} sessions included`,
                        `تشمل ${pkg.sessionsIncluded} جلسات`
                      )}
                    </span>
                    <span className="font-mono-data text-ink-muted dark:text-ink-muted">
                      <span className="ltr-isolate">
                        {formatCurrencyAmount(pkg.price / pkg.sessionsIncluded, pkgCurr, locale)}
                      </span>{' '}
                      {i18nTx('/ session', '/ للجلسة')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tab 4: Segregated Daily & Monthly Reports (EGP Active + USD Legacy) */}
        {activeTab === 'reports' && (
          <div className="p-5 space-y-6">
            {([egpSummary, usdSummary] as const).map((bucket) => (
              <div key={bucket.currency} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="typo-section-title text-ink dark:text-ink">
                    {bucket.currency === 'EGP'
                      ? i18nTx('Active Operations Report — EGP (ج.م)', 'تقرير العمليات النشطة — جنيه مصري (ج.م)')
                      : i18nTx('Legacy Historical Report — USD ($)', 'التقرير التاريخي المنفصل — دولار أمريكي ($)')}
                  </h3>
                  <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
                    {i18nTx(`${bucket.invoiceCount} invoice(s)`, `${bucket.invoiceCount} فاتورة`)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="rounded-xl border border-line bg-canvas p-5 space-y-3 dark:border-line dark:bg-canvas">
                    <h4 className="typo-body font-semibold text-ink dark:text-ink">
                      {i18nTx('Net Collections by Payment Method', 'صافي التحصيل حسب طريقة الدفع')}
                    </h4>
                    <div className="space-y-2">
                      {Object.entries(bucket.byMethod).map(([method, val]) => (
                        <div
                          key={method}
                          className="typo-body flex items-center justify-between border-b border-line pb-1.5 last:border-0 dark:border-line"
                        >
                          <span className="font-medium text-ink dark:text-ink">
                            {translatePaymentMethod(method, locale)}
                          </span>
                          <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                            {formatCurrencyAmount(val, bucket.currency, locale)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-canvas p-5 space-y-3 dark:border-line dark:bg-canvas">
                    <h4 className="typo-body font-semibold text-ink dark:text-ink">
                      {i18nTx('Daily & Monthly Closing Summary', 'ملخص الإقفال اليومي والشهري')}
                    </h4>
                    <div className="typo-body space-y-2">
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Gross Revenue (Invoiced)', 'إجمالي الإيراد (المفوتر)')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                          {formatCurrencyAmount(bucket.invoicedRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Gross Collections (Before Refunds)', 'إجمالي التحصيل (قبل الاسترداد)')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                          {formatCurrencyAmount(bucket.grossRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Daily Net Collections', 'صافي التحصيل اليومي')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-accent-text dark:text-accent-text">
                          {formatCurrencyAmount(bucket.dailyRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Monthly Net Collections', 'صافي التحصيل الشهري')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                          {formatCurrencyAmount(bucket.monthlyRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Cash Refunds (Drawer)', 'استردادات نقدية')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-danger dark:text-danger">
                          {formatCurrencyAmount(bucket.cashRefundsTotal, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-line pb-1.5 dark:border-line">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Discounts Granted', 'الخصومات الممنوحة')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-warning dark:text-warning">
                          {formatCurrencyAmount(bucket.totalDiscountsGranted, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-ink-muted dark:text-ink-muted">
                          {i18nTx('Accounts Receivable', 'الذمم المدينة المستحقة')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-warning dark:text-warning">
                          {formatCurrencyAmount(bucket.outstandingBalance, bucket.currency, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 5: Manual InstaPay and POS settlements (demo-only, no persistence) */}
        {activeTab === 'settlements' && <PaymentSettlementsPanel />}
      </section>

      {/* Invoice Detail Drawer */}
      {detailInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-detail-title"
          data-testid="invoice-detail-modal"
        >
          <div className="glass-panel-strong w-full max-w-xl rounded-2xl border border-line/20 shadow-modal max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <div>
                <h2
                  id="invoice-detail-title"
                  className="typo-section-title text-ink dark:text-ink"
                >
                  {i18nTx('Invoice Details', 'تفاصيل الفاتورة')}
                </h2>
                <p className="typo-helper mt-0.5 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                  {detailInvoice.invoiceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTargetId(null)}
                aria-label={i18nTx('Close invoice details', 'إغلاق تفاصيل الفاتورة')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div className="rounded-xl border border-line bg-white/70 p-4 shadow-card dark:border-line dark:bg-surface/70">
                <p className="typo-body font-semibold text-ink dark:text-ink">
                  {patientsById[detailInvoice.patientId]?.name ??
                    i18nTx('Patient', 'مريض')}
                </p>
                <p className="typo-helper mt-0.5 text-ink-muted dark:text-ink-muted">
                  {translatePackageName(detailInvoice.description, locale)} ·{' '}
                  {detailInvoice.issuedDate}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  {
                    label: i18nTx('Net Total', 'الصافي'),
                    value: detailInvoice.totalAmount,
                  },
                  {
                    label: i18nTx('Paid', 'المدفوع'),
                    value: detailInvoice.paidAmount,
                  },
                  {
                    label: i18nTx('Outstanding Balance', 'الرصيد المستحق'),
                    value: Math.max(
                      0,
                      subtractCurrency(detailInvoice.totalAmount, detailInvoice.paidAmount)
                    ),
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-canvas"
                  >
                    <p className="typo-label text-ink-muted dark:text-ink-muted">
                      {item.label}
                    </p>
                    <p className="typo-body mt-1 font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                      {formatCurrencyAmount(
                        item.value,
                        resolveInvoiceCurrency(detailInvoice),
                        locale
                      )}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 dark:border-line">
                <span
                  className={`typo-label inline-flex rounded border px-2 py-0.5 font-semibold ${
                    detailInvoice.status === 'Paid'
                      ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                      : detailInvoice.status === 'Partial'
                        ? 'bg-warning-bg border-warning-line text-warning dark:bg-warning-bg dark:text-warning'
                        : detailInvoice.status === 'Refunded'
                          ? 'bg-canvas border-line-strong text-ink-muted dark:bg-surface dark:text-ink-faint'
                          : 'bg-danger-bg border-danger-line text-danger dark:bg-danger-bg dark:text-danger'
                  }`}
                >
                  {translateInvoiceStatus(detailInvoice.status, locale)}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {detailCollectionState?.canViewReceipt && detailReceipt && (
                    <button
                      type="button"
                      data-testid="invoice-detail-receipt-btn"
                      onClick={() => onPrintReceipt(detailReceipt)}
                      className="typo-btn typo-label inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-ink dark:border-line dark:text-ink"
                    >
                      <Printer className="h-4 w-4 text-primary" />
                      {i18nTx('View Receipt', 'عرض الإيصال')}
                    </button>
                  )}
                  {detailCollectionState?.canViewHistory && (
                    <button
                      type="button"
                      data-testid="invoice-detail-history-btn"
                      onClick={() => openPaymentHistory(detailInvoice)}
                      className="typo-btn typo-label inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-ink dark:border-line dark:text-ink"
                    >
                      <History className="h-4 w-4 text-primary" />
                      {i18nTx('Payment History', 'سجل المدفوعات')}
                    </button>
                  )}
                  {allowDiscount && onApplyDiscount && detailInvoice.status !== 'Refunded' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailTargetId(null);
                        openDiscountModal(detailInvoice);
                      }}
                      className="typo-btn typo-label inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-ink dark:border-line dark:text-ink"
                    >
                      <Percent className="h-3.5 w-3.5 text-primary" />
                      {i18nTx('Discount', 'خصم')}
                    </button>
                  )}
                  {detailCollectionState?.canCollect && (
                    <button
                      type="button"
                      data-testid="invoice-detail-collect-btn"
                      onClick={() => openPaymentModal(detailInvoice)}
                      className="typo-btn typo-label inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
                    >
                      <CreditCard className="h-4 w-4" />
                      {i18nTx('Collect Payment', 'تحصيل الدفعة')}
                    </button>
                  )}
                </div>
              </div>
              {detailCollectionState?.blockedErrorCode && (
                <p role="status" className="typo-helper text-ink-muted dark:text-ink-muted">
                  {getPaymentErrorMessage(detailCollectionState.blockedErrorCode, {
                    locale,
                    currency: resolveInvoiceCurrency(detailInvoice),
                  })}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Invoice Payment History */}
      {historyInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-history-title"
          data-testid="invoice-payment-history-modal"
        >
          <div className="glass-panel-strong w-full max-w-xl rounded-2xl border border-line/20 shadow-modal max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <div>
                <h2
                  id="invoice-history-title"
                  className="typo-section-title text-ink dark:text-ink"
                >
                  {i18nTx('Payment History', 'سجل المدفوعات')}
                </h2>
                <p className="typo-helper mt-0.5 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                  {historyInvoice.invoiceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTargetId(null)}
                aria-label={i18nTx('Close payment history', 'إغلاق سجل المدفوعات')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 p-6">
              {historyTransactions.length === 0 ? (
                <p className="typo-body rounded-lg border border-line bg-canvas p-4 text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
                  {i18nTx(
                    'No payments or refunds have been recorded for this invoice yet.',
                    'لم يتم تسجيل أي مدفوعات أو استردادات لهذه الفاتورة بعد.'
                  )}
                </p>
              ) : (
                historyTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white/70 p-3 dark:border-line dark:bg-surface/70"
                  >
                    <div className="min-w-0">
                      <p className="typo-label font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                        {tx.receiptNumber}
                      </p>
                      <p className="typo-helper text-ink-muted dark:text-ink-muted">
                        {tx.date} · {translateTxType(tx.type, locale)} ·{' '}
                        {translatePaymentMethod(tx.method, locale)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="typo-body font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                        {tx.type === 'Refund' ? '-' : '+'}
                        {formatCurrencyAmount(
                          tx.amount,
                          tx.currency ?? resolveInvoiceCurrency(historyInvoice),
                          locale
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPrintReceipt(tx)}
                        className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-ink hover:border-primary dark:border-line dark:text-ink"
                      >
                        <Printer className="h-3.5 w-3.5 text-primary" />
                        {i18nTx('View Receipt', 'عرض الإيصال')}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Method Split Payment Modal */}
      {paymentTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-modal-title"
        >
          <div className="glass-panel-strong w-full max-w-lg rounded-2xl border border-line/20 shadow-modal max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <h2
                id="pay-modal-title"
                className="typo-section-title text-ink dark:text-ink"
              >
                {i18nTx('Collect Split Payment', 'تحصيل دفعة (أو دفع مقسم)')} ·{' '}
                <span className="font-mono-data ltr-isolate">
                  {paymentTarget.invoiceNumber}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setPaymentTargetId(null)}
                aria-label={i18nTx('Close payment modal', 'إغلاق نافذة الدفع')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handlePaymentSubmit(e)} className="p-6 space-y-4">
              <div className="rounded-xl border border-line bg-white/70 p-4 shadow-card dark:border-line dark:bg-surface/70">
                <p className="typo-body font-semibold text-ink dark:text-ink">
                  {patientsById[paymentTarget.patientId]?.name}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 xl:grid-cols-4">
                  {[
                    {
                      label: i18nTx('Invoice Total', 'إجمالي الفاتورة'),
                      value: paymentTarget.totalAmount,
                    },
                    {
                      label: i18nTx('Already Paid', 'المدفوع سابقاً'),
                      value: paymentTarget.paidAmount,
                    },
                    {
                      label: i18nTx('Collecting Now', 'المبلغ المحصّل الآن'),
                      value: liveTotalTendered,
                    },
                    {
                      label: i18nTx('Remaining Balance', 'الرصيد المتبقي'),
                      value: liveRemainingAfterTender,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg border border-line bg-canvas px-3 py-2 dark:border-line dark:bg-canvas"
                    >
                      <p className="typo-label text-ink-muted dark:text-ink-muted">
                        {item.label}
                      </p>
                      <p className="typo-body mt-0.5 font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                        {formatCurrencyAmount(item.value, paymentCurrency, locale)}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="typo-helper mt-2 text-ink-muted dark:text-ink-muted">
                  {i18nTx('Outstanding before this payment:', 'المستحق قبل هذه الدفعة:')}{' '}
                  <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                    {formatCurrencyAmount(paymentRemaining, paymentCurrency, locale)}
                  </span>
                </p>
              </div>

              <div
                role="note"
                data-testid="collection-method-guidance"
                className="rounded-lg border border-line bg-canvas px-3 py-2 typo-helper text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted"
              >
                {i18nTx(
                  `Cash requires an active ${paymentCurrency} Cash Drawer. Card / POS and InstaPay do not require a cash drawer.`,
                  `يتطلب الدفع النقدي درج عهدة نشط بعملة ${paymentCurrency}. لا تتطلب البطاقة البنكية أو إنستاباي درجاً نقدياً.`
                )}
              </div>

              {toCents(liveCashPortion) > 0 && !activePaymentDrawer && (
                <div className="flex flex-col gap-2 rounded-lg border border-warning-line bg-warning-bg p-3 text-warning sm:flex-row sm:items-center sm:justify-between dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning">
                  <span className="typo-helper">
                    {i18nTx(
                      `Open a ${paymentCurrency} Cash Custody drawer before accepting Cash.`,
                      `افتح درج العهدة بعملة ${paymentCurrency} قبل التحصيل النقدي.`
                    )}
                  </span>
                  {onOpenCustodyDrawer && (
                    <button
                      type="button"
                      onClick={() => void onOpenCustodyDrawer(0, paymentCurrency)}
                      className="typo-btn h-8 rounded-lg bg-primary px-3 typo-label text-white shrink-0"
                    >
                      {i18nTx(`Open ${paymentCurrency} Drawer`, `فتح درج ${paymentCurrency}`)}
                    </button>
                  )}
                </div>
              )}

              {(submitError || payErrors.total || payErrors.custody) && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{submitError || payErrors.total || payErrors.custody}</span>
                </div>
              )}

              {!allowCollect && (
                <div
                  role="alert"
                  className="rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
                >
                  {getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT', { locale })}
                </div>
              )}

              <div className="space-y-2.5">
                {splitRows.map((row, idx) => (
                  <div key={row.rowKey} className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-6">
                      <label className="typo-label block text-ink dark:text-ink">
                        {i18nTx(`Method #${idx + 1}`, `الوسيلة #${idx + 1}`)}
                      </label>
                      <select
                        data-testid={`financials-split-method-select-${idx}`}
                        aria-label={i18nTx(`Payment method ${idx + 1}`, `وسيلة الدفع ${idx + 1}`)}
                        value={row.methodCode}
                        onChange={(e) => {
                          setSplitRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey
                                ? { ...r, methodCode: e.target.value }
                                : r
                            )
                          );
                          setPayErrors({});
                          setSubmitError(null);
                        }}
                        className="typo-control mt-1 h-10 w-full rounded-control border border-line bg-surface px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                      >
                        {activeMethods.map((m) => (
                          <option key={m.id} value={m.code}>
                            {locale === 'ar' ? m.nameAr : m.nameEn}
                            {m.isCash
                              ? ` · ${i18nTx('Cash Drawer', 'العهدة النقدية')}`
                              : ` · ${i18nTx('Non-Cash', 'غير نقدي')}`}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-4">
                      <label className="typo-label block text-ink dark:text-ink">
                        {i18nTx(`Amount (${paymentCurrency})`, `المبلغ`)}
                      </label>
                      <input
                        data-testid={`financials-split-amount-input-${idx}`}
                        type="number"
                        dir="ltr"
                        step="0.01"
                        min="0"
                        value={row.amount}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSplitRows((prev) =>
                            prev.map((r) => (r.rowKey === row.rowKey ? { ...r, amount: val } : r))
                          );
                          setPayErrors({});
                          setSubmitError(null);
                        }}
                        className="typo-control mt-1 h-10 w-full rounded-control border border-line bg-surface px-3 font-mono-data dark:border-line dark:bg-canvas"
                      />
                    </div>
                    <div className="col-span-2 flex justify-end">
                      {splitRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSplitRow(row.rowKey)}
                          className="typo-btn inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-danger dark:border-line dark:text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    data-testid="financials-add-split-row-btn"
                    onClick={addSplitRow}
                    className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-control border border-primary bg-surface px-3 text-primary dark:bg-canvas dark:text-accent-text"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{i18nTx('Add Split Method', 'إضافة وسيلة أخرى')}</span>
                  </button>
                  <span className="typo-helper font-mono-data text-accent-text dark:text-accent-text">
                    {i18nTx('Cash Drawer +:', 'للعهدة النقدية:')}{' '}
                    <strong className="ltr-isolate">
                      {formatCurrencyAmount(liveCashPortion, paymentCurrency, locale)}
                    </strong>
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="pay-notes"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {i18nTx('Receipt Notes', 'ملاحظات الإيصال')}
                </label>
                <input
                  id="pay-notes"
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder={i18nTx(
                    'Installment or full settlement',
                    'دفعة جزئية أو سداد كامل'
                  )}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line dark:border-line">
                <button
                  type="button"
                  onClick={() => setPaymentTargetId(null)}
                  className="typo-btn typo-control h-10 rounded-lg border border-line px-4 text-ink dark:border-line dark:text-ink"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  data-testid="financials-confirm-payment-btn"
                  disabled={submitting || !allowCollect}
                  className="typo-btn typo-control h-10 rounded-control bg-primary px-4 text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting
                    ? i18nTx('Saving...', 'جارٍ الحفظ...')
                    : i18nTx('Confirm & Issue Receipt', 'تأكيد وإصدار الإيصال')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Discount Modal */}
      {discountTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-line/15 bg-white shadow-xl dark:border-line dark:bg-surface-elevated">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <h2 className="typo-section-title text-ink dark:text-ink">
                {i18nTx('Apply Invoice Discount', 'تطبيق خصم على الفاتورة')} ·{' '}
                <span className="font-mono-data ltr-isolate">{discountTarget.invoiceNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setDiscountTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleDiscountSubmit(e)} className="p-6 space-y-4">
              {discountError && (
                <p role="alert" className="typo-helper text-danger dark:text-danger">
                  {discountError}
                </p>
              )}
              <div>
                <label className="typo-label block">{i18nTx('Discount Type', 'نوع الخصم')}</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                >
                  <option value="fixed">
                    {i18nTx(
                      `Fixed Amount (${discountCurrency})`,
                      `مبلغ ثابت (${discountCurrency})`
                    )}
                  </option>
                  <option value="percent">{i18nTx('Percentage (%)', 'نسبة مئوية (%)')}</option>
                </select>
              </div>
              <div>
                <label className="typo-label block">{i18nTx('Value', 'القيمة')}</label>
                <input
                  type="number"
                  dir="ltr"
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data dark:border-line dark:bg-surface"
                />
              </div>
              <div>
                <label className="typo-label block">
                  {i18nTx('Mandatory Reason *', 'سبب الخصم (إلزامي) *')}
                </label>
                <input
                  type="text"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                />
              </div>
              {discountPreview && (
                <div className="rounded-lg border border-line bg-canvas p-3 typo-helper dark:border-line dark:bg-canvas">
                  {discountPreview.valid ? (
                    <span className="text-accent-text dark:text-accent-text">
                      {i18nTx('New Total:', 'الإجمالي النهائي:')}{' '}
                      <strong className="font-mono-data ltr-isolate">
                        {formatCurrencyAmount(
                          discountPreview.finalTotal,
                          discountCurrency,
                          locale
                        )}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-danger dark:text-danger">{discountPreview.error}</span>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDiscountTarget(null)}
                  className="typo-btn h-9 rounded-lg border border-line px-3.5 typo-label dark:border-line"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn h-9 rounded-lg bg-primary px-4 typo-label text-white hover:bg-primary-hover"
                >
                  {i18nTx('Apply Discount', 'تطبيق الخصم')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enhanced Refund Modal */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-line/15 bg-white shadow-menu dark:border-line dark:bg-surface-elevated max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <div>
                <h2
                  id="refund-modal-title"
                  className="typo-section-title text-ink dark:text-ink"
                >
                  {i18nTx('Issue Official Refund', 'إصدار استرداد رسمي')} ·{' '}
                  <span className="font-mono-data ltr-isolate">
                    {refundTarget.invoiceNumber}
                  </span>
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {patientsById[refundTarget.patientId]?.name} ·{' '}
                  {i18nTx('Refundable Paid:', 'المدفوع القابل للاسترداد:')}{' '}
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {formatCurrencyAmount(refundTarget.paidAmount, refundCurrency, locale)}
                  </span>
                  {refundOriginPayment && (
                    <>
                      {' '}· {i18nTx('Orig:', 'الأصل:')}{' '}
                      {translatePaymentMethod(refundOriginPayment.method, locale)}
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                aria-label={i18nTx('Close refund modal', 'إغلاق نافذة الاسترداد')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRefundSubmit(e)} className="p-6 space-y-4">
              {submitError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="space-y-2">
                <span className="typo-label block text-ink dark:text-ink">
                  {i18nTx('Select Refund Channel', 'اختر قناة الاسترداد')}
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="refund-channel-cash"
                    onClick={() => {
                      setRefundChannel('Cash');
                      setPayErrors({});
                    }}
                    className={`rounded-xl border p-3 text-start transition-colors ${
                      refundChannel === 'Cash'
                        ? 'border-primary bg-success-bg/80 dark:border-accent-text dark:bg-success-bg'
                        : 'border-line bg-canvas hover:border-primary/60 dark:border-line dark:bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2 typo-control font-semibold">
                      <Banknote className="h-4 w-4 text-primary" />
                      <span>{i18nTx('Option A: Cash Refund', 'الخيار أ: استرداد نقدي')}</span>
                    </div>
                    <p className="mt-1 typo-helper text-ink-muted dark:text-ink-muted">
                      {i18nTx(
                        `Deducts directly from your open ${refundCurrency} Cash Custody drawer.`,
                        `يُخصم مباشرة من درج العهدة بعملة ${refundCurrency}.`
                      )}
                    </p>
                  </button>

                  <button
                    type="button"
                    data-testid="refund-channel-instapay"
                    onClick={() => {
                      setRefundChannel('InstaPay');
                      setPayErrors({});
                    }}
                    className={`rounded-xl border p-3 text-start transition-colors ${
                      refundChannel === 'InstaPay'
                        ? 'border-primary bg-success-bg/80 dark:border-accent-text dark:bg-success-bg'
                        : 'border-line bg-canvas hover:border-primary/60 dark:border-line dark:bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2 typo-control font-semibold">
                      <Smartphone className="h-4 w-4 text-primary" />
                      <span>{i18nTx('Option B: InstaPay', 'الخيار ب: تحويل InstaPay')}</span>
                    </div>
                    <p className="mt-1 typo-helper text-ink-muted dark:text-ink-muted">
                      {i18nTx(
                        'Requires screenshot proof upload. Does not affect Cash Custody.',
                        'يتطلب رفع صورة إثبات التحويل. لا يؤثر على العهدة النقدية.'
                      )}
                    </p>
                  </button>
                </div>
              </div>

              {refundChannel === 'Cash' ? (
                <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-2 dark:border-line dark:bg-canvas">
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-label flex items-center gap-1.5 text-ink dark:text-ink">
                      <Wallet className="h-4 w-4 text-primary" />
                      {i18nTx(`Active ${refundCurrency} Custody Drawer`, `درج العهدة (${refundCurrency})`)}
                    </span>
                    <span className="font-mono-data ltr-isolate typo-control font-bold text-accent-text dark:text-accent-text">
                      {activeRefundDrawerExpectedCash !== null
                        ? formatCurrencyAmount(activeRefundDrawerExpectedCash, refundCurrency, locale)
                        : i18nTx('Not Open', 'غير مفتوح')}
                    </span>
                  </div>
                  {!activeRefundDrawer && onOpenCustodyDrawer && (
                    <button
                      type="button"
                      onClick={() => void onOpenCustodyDrawer(0, refundCurrency)}
                      className="typo-btn h-9 rounded-lg bg-primary px-3 typo-label text-white hover:bg-primary-hover"
                    >
                      {i18nTx(`Open ${refundCurrency} Shift Drawer`, `فتح درج ${refundCurrency}`)}
                    </button>
                  )}
                  {payErrors.channel && (
                    <p className="typo-helper text-danger dark:text-danger">
                      {payErrors.channel}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-3 dark:border-line dark:bg-canvas">
                  <div className="flex items-start gap-2 typo-helper text-ink-muted dark:text-ink-muted">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      {i18nTx(
                        'Upload transfer screenshot (PNG, JPG, WEBP <= 3 MB). Stored encrypted in clinical financial attachments; reflects staff-recorded evidence rather than automated bank settlement.',
                        'ارفع لقطة شاشة لإثبات التحويل (PNG أو JPG أو WEBP بحد أقصى 3 ميجابايت). يُحفظ الإثبات مشفراً ولا يخصم من العهدة النقدية.'
                      )}
                    </span>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/50 bg-white px-4 py-3 typo-label text-accent-text hover:bg-success-bg/40 dark:bg-surface dark:text-accent-text">
                    <ImagePlus className="h-4 w-4" />
                    <span>
                      {refundProof
                        ? i18nTx(`Attached: ${refundProof.fileName} (${refundProof.fileSize})`, `تم الإرفاق: ${refundProof.fileName}`)
                        : i18nTx('Upload InstaPay Transfer Screenshot *', 'رفع صورة إثبات تحويل InstaPay *')}
                    </span>
                    <input
                      data-testid="instapay-proof-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleProofFileChange}
                      className="sr-only"
                    />
                  </label>

                  {refundProof?.dataUrl && (
                    <img
                      src={refundProof.dataUrl}
                      alt="InstaPay transfer screenshot preview"
                      className="max-h-40 w-full rounded-lg border border-line object-contain bg-white dark:border-line"
                    />
                  )}

                  {payErrors.proof && (
                    <p className="typo-helper text-danger dark:text-danger">
                      {payErrors.proof}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="refund-amount"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {i18nTx(`Refund Amount (${refundCurrency})`, `مبلغ الاسترداد (${refundCurrency})`)}
                </label>
                <input
                  id="refund-amount"
                  type="number"
                  dir="ltr"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => {
                    setPayAmount(e.target.value);
                    setPayErrors({});
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-surface dark:text-ink"
                />
                {payErrors.amount && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {payErrors.amount}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="refund-notes"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {i18nTx('Reason for Refund *', 'سبب الاسترداد *')}
                </label>
                <input
                  id="refund-notes"
                  type="text"
                  value={payNotes}
                  onChange={(e) => {
                    setPayNotes(e.target.value);
                    setPayErrors((prev) => {
                      const next = { ...prev };
                      delete next.notes;
                      return next;
                    });
                  }}
                  placeholder={i18nTx('Unused package sessions / cancellation', 'جلسات باقة غير مستخدمة / إلغاء')}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                />
                {payErrors.notes && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {payErrors.notes}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line dark:border-line">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="typo-btn typo-control h-10 rounded-lg border border-line px-4 text-ink dark:border-line dark:text-ink"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-refund-btn"
                  disabled={submitting}
                  className="typo-btn typo-control h-10 rounded-lg bg-danger px-4 text-white hover:bg-danger disabled:opacity-50"
                >
                  {submitting
                    ? i18nTx('Processing...', 'جارٍ المعالجة...')
                    : i18nTx('Confirm & Issue Refund Receipt', 'تأكيد وإصدار إيصال الاسترداد')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Proof Image Lightbox Modal */}
      {proofPreviewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-5 space-y-3 dark:border-line dark:bg-surface">
            <div className="flex items-center justify-between">
              <h3 className="typo-section-title">{proofPreviewModal.title}</h3>
              <button
                type="button"
                onClick={() => setProofPreviewModal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
              {proofPreviewModal.notes}
            </p>
            {proofPreviewModal.dataUrl && (
              <img
                src={proofPreviewModal.dataUrl}
                alt={proofPreviewModal.title}
                className="max-h-72 w-full rounded-lg border border-line object-contain bg-canvas dark:border-line"
              />
            )}
          </div>
        </div>
      )}

      {/* Create Package Invoice Modal */}
      {newInvoiceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-inv-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-line/15 bg-white shadow-menu dark:border-line dark:bg-surface-elevated">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <h2
                id="new-inv-title"
                className="typo-section-title text-ink dark:text-ink"
              >
                {i18nTx(
                  'Create Treatment Package Invoice',
                  'إنشاء فاتورة باقة علاجية'
                )}
              </h2>
              <button
                type="button"
                onClick={() => setNewInvoiceOpen(false)}
                aria-label={i18nTx('Close new invoice modal', 'إغلاق نافذة الفاتورة الجديدة')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateInvoiceSubmit(e)} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="new-inv-pat"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {i18nTx('Patient', 'المريض')}
                </label>
                <select
                  id="new-inv-pat"
                  value={newInvPatientId}
                  onChange={(e) => setNewInvPatientId(e.target.value)}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.patientCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="new-inv-pkg"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {i18nTx('Treatment Package / Service', 'الباقة العلاجية / الخدمة')}
                </label>
                <select
                  id="new-inv-pkg"
                  value={newInvPackageId}
                  onChange={(e) => setNewInvPackageId(e.target.value)}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  {packages.map((pkg) => {
                    const curr: CurrencyCode = pkg.currency ?? 'USD';
                    return (
                      <option key={pkg.id} value={pkg.id}>
                        {translatePackageName(pkg.name, locale)} —{' '}
                        {formatCurrencyAmount(pkg.price, curr, locale)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line dark:border-line">
                <button
                  type="button"
                  onClick={() => setNewInvoiceOpen(false)}
                  className="typo-btn typo-control h-10 rounded-lg border border-line px-4 text-ink dark:border-line dark:text-ink"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  className="typo-btn typo-control h-10 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
                >
                  {i18nTx('Generate Invoice', 'إصدار الفاتورة')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
