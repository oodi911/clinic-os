import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  ImagePlus,
  Percent,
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
  validateRefundInput,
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
import {
  DEFAULT_PAYMENT_METHODS,
  TODAY_DATE,
} from '../data/clinicSeed';
import { createEntityId } from '../utils/syncEngine';
import { useI18n } from '../i18n/I18nContext';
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
  }) => Promise<PaymentTransaction | null>;
  onCreateInvoice: (invoice: Invoice) => Promise<void> | void;
  onOpenCustodyDrawer?: (openingBalance: number, currency?: CurrencyCode) => Promise<void>;
  onPrintReceipt: (transaction: PaymentTransaction) => void;
}

type FinanceTab = 'invoices' | 'transactions' | 'packages' | 'reports';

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
  invoices,
  transactions,
  packages,
  patients,
  custodyAccounts,
  attachments,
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
  const allowCollect = canCollectPayments(currentRole);
  const allowCreate = canCreateInvoices(currentRole);
  const allowRefund = canIssueRefunds(currentRole);
  const allowDiscount =
    allowCollect && (discountPolicy.allowCashierDiscount || currentRole === 'owner');
  const { locale, tx: i18nTx } = useI18n();

  const [activeTab, setActiveTab] = useState<FinanceTab>('invoices');
  const [paymentTarget, setPaymentTarget] = useState<Invoice | null>(null);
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
    const egpInvs = invoices.filter((i) => (i.currency ?? 'USD') === 'EGP');
    const usdInvs = invoices.filter((i) => (i.currency ?? 'USD') === 'USD');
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

  const paymentCurrency: CurrencyCode = paymentTarget?.currency ?? activeCurrency;
  const refundCurrency: CurrencyCode = refundTarget?.currency ?? 'USD';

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
    const remaining = Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount));
    const defaultMethod = activeMethods[0]?.code ?? 'Cash';
    setPaymentTarget(inv);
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

  const openDiscountModal = (inv: Invoice) => {
    setDiscountTarget(inv);
    setDiscountType(inv.discountType ?? 'fixed');
    setDiscountValue(inv.discountValue ? String(inv.discountValue) : '');
    setDiscountReason(inv.discountReason ?? '');
    setDiscountError(null);
  };

  const openRefundModal = (inv: Invoice) => {
    const invCurr: CurrencyCode = inv.currency ?? 'USD';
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
    const entered = splitRows.reduce((s, r) => s + toCents(r.amount || 0), 0);
    const leftover = Math.max(0, toCents(remaining) - entered);
    setSplitRows((prev) => [
      ...prev,
      {
        rowKey: createEntityId('row'),
        methodCode: nextMethod.code,
        amount: leftover > 0 ? fromCents(leftover).toFixed(2) : '',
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
    };
  });

  const liveCashPortion = computeCustodyDeltaFromAllocations(draftAllocations);

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget || !allowCollect || submittingRef.current) return;
    const remaining = Math.max(
      0,
      subtractCurrency(paymentTarget.totalAmount, paymentTarget.paidAmount)
    );
    const splitError = validateSplitPayment({
      allocations: draftAllocations,
      remainingDue: remaining,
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
        setPaymentTarget(null);
        onPrintReceipt(tx);
      } else {
        setSubmitError(
          i18nTx(
            'Unable to persist payment. Check drawer balance and retry.',
            'تعذر حفظ الدفعة. تحقق من حالة الدرج وأعد المحاولة.'
          )
        );
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : i18nTx('Payment commit failed.', 'فشل حفظ الدفعة.')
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

    try {
      const tx = await onIssueRefund({
        invoiceId: refundTarget.id,
        patientId: refundTarget.patientId,
        amount: fromCents(toCents(payAmount)),
        refundChannel,
        linkedPaymentId: refundOriginPayment?.id,
        notes: payNotes.trim(),
        idempotencyKey: submissionKey || undefined,
        proofAttachment: refundChannel === 'InstaPay' ? refundProof ?? undefined : undefined,
      });
      if (tx) {
        setRefundTarget(null);
        setRefundProof(null);
        onPrintReceipt(tx);
      } else {
        setSubmitError(
          i18nTx(
            'Refund was not committed. Verify drawer cash or InstaPay proof and retry.',
            'لم يتم حفظ الاسترداد. تحقق من رصيد الدرج أو مرفق إثبات InstaPay.'
          )
        );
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
      {/* Currency-Segregated Active EGP Financial KPIs */}
      <section
        aria-label={i18nTx('Active EGP financial summary', 'المؤشرات المالية النشطة بالجنيه المصري')}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] to-[#294F7F]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx('Net Revenue (Active EGP)', 'صافي الإيرادات (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#101D31] dark:text-[#F4F6FA]">
              {formatCurrency(egpSummary.netRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#176B67] dark:text-[#75C5B4]">
              {i18nTx('Refunds:', 'الاستردادات:')}{' '}
              <bdi dir="ltr" className="font-mono-data inline-block">
                {formatCurrency(egpSummary.refundsTotal, 'EGP', locale)}
              </bdi>
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] to-[#176B67]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx("Today's Revenue (EGP)", 'إيرادات اليوم (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#176B67] dark:text-[#75C5B4]">
              {formatCurrency(egpSummary.dailyRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
              {TODAY_DATE}
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#294F7F] to-[#4A78B0]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx('Monthly Revenue (EGP)', 'الإيراد الشهري (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#101D31] dark:text-[#F4F6FA]">
              {formatCurrency(egpSummary.monthlyRevenue, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx('Discounts Granted:', 'إجمالي الخصومات:')}{' '}
              <span className="font-mono-data ltr-isolate">
                {formatCurrency(egpSummary.totalDiscountsGranted, 'EGP', locale)}
              </span>
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#D6B978] to-[#B89242]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx('Outstanding Balances (EGP)', 'الأرصدة المستحقة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#8A6920] dark:text-[#E8CF96]">
              {formatCurrency(egpSummary.outstandingBalance, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#52637A] dark:text-[#B8C4D5]">
              {i18nTx(
                `${egpSummary.invoiceCount} EGP invoice(s)`,
                `${egpSummary.invoiceCount} فواتير بالجنيه`
              )}
            </span>
          </div>
        </div>

        {/* Legacy USD Segregated Bar */}
        {usdSummary.invoiceCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 px-4 py-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
            <div className="flex items-center gap-2">
              <span className="typo-label rounded-md border border-[#DDE4EE] bg-white px-2 py-0.5 font-semibold text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]">
                USD {i18nTx('Legacy Historical', 'سجلات تاريخية')}
              </span>
              <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {i18nTx(
                  'Pre-existing USD records preserved separately without currency conversion:',
                  'يتم عرض السجلات التاريخية بالدولار بشكل منفصل دون خلط أو تحويل عملة:'
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 typo-label font-mono-data ltr-isolate text-[#101D31] dark:text-[#F4F6FA]">
              <span>
                {i18nTx('Net Revenue:', 'صافي الإيراد:')}{' '}
                <strong>{formatCurrency(usdSummary.netRevenue, 'USD', locale)}</strong>
              </span>
              <span>
                {i18nTx('Daily:', 'اليومي:')}{' '}
                {formatCurrency(usdSummary.dailyRevenue, 'USD', locale)}
              </span>
              <span className="text-[#8A6920] dark:text-[#E8CF96]">
                {i18nTx('Outstanding:', 'المستحق:')}{' '}
                {formatCurrency(usdSummary.outstandingBalance, 'USD', locale)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Main Financial Workspace */}
      <section className="glass-surface min-w-0 rounded-2xl overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#DDE4EE] p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            {(
              [
                { id: 'invoices', label: i18nTx('Invoices & Payments', 'الفواتير والمدفوعات') },
                { id: 'transactions', label: i18nTx('Receipts & Refunds', 'الإيصالات والاستردادات') },
                { id: 'packages', label: i18nTx('Treatment Packages', 'الباقات العلاجية') },
                { id: 'reports', label: i18nTx('Daily & Monthly Reports', 'التقارير اليومية والشهرية') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`typo-btn typo-label rounded-lg px-3 py-2 sm:py-1.5 whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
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
              className="typo-btn typo-control inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-lg bg-[#101D31] px-4 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] whitespace-nowrap shrink-0 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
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
                <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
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
              <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
                {invoices.map((inv) => {
                  const pat = patientsById[inv.patientId];
                  const invCurr: CurrencyCode = inv.currency ?? 'USD';
                  const balance = Math.max(0, subtractCurrency(inv.totalAmount, inv.paidAmount));
                  return (
                    <tr
                      key={inv.id}
                      className="typo-body transition-colors hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50"
                    >
                      <td className="py-3.5 ps-5 pe-3 font-mono-data font-medium text-[#101D31] dark:text-[#F4F6FA]">
                        <div className="flex items-center gap-1.5">
                          <span className="ltr-isolate">{inv.invoiceNumber}</span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                              invCurr === 'EGP'
                                ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                                : 'border-[#DDE4EE] bg-[#F4F6FA] text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                            }`}
                          >
                            {invCurr === 'USD' ? 'USD Legacy' : 'EGP'}
                          </span>
                        </div>
                        <div className="typo-helper ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
                          {inv.issuedDate}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-medium text-[#101D31] dark:text-[#F4F6FA]">
                          {pat?.name ?? i18nTx('Patient', 'مريض')}
                        </div>
                        <div className="typo-helper font-mono-data ltr-isolate inline-block text-[#52637A] dark:text-[#B8C4D5]">
                          {pat?.patientCode}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#101D31] dark:text-[#F4F6FA]">
                        <div>{translatePackageName(inv.description, locale)}</div>
                        {toCents(inv.discountAmount ?? 0) > 0 && (
                          <div className="typo-helper text-[#8A6920] dark:text-[#E8CF96]">
                            {i18nTx('Discount:', 'خصم:')}{' '}
                            <span className="font-mono-data ltr-isolate">
                              -{formatCurrency(inv.discountAmount ?? 0, invCurr, locale)}
                            </span>
                            {inv.discountReason ? ` (${inv.discountReason})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                        <span className="ltr-isolate">
                          {formatCurrency(inv.totalAmount, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data text-[#176B67] dark:text-[#75C5B4]">
                        <span className="ltr-isolate">
                          {formatCurrency(inv.paidAmount, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-end font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        <span className="ltr-isolate">
                          {formatCurrency(balance, invCurr, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`typo-label inline-flex rounded-md border px-2 py-0.5 font-semibold ${
                            inv.status === 'Paid'
                              ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                              : inv.status === 'Partial'
                                ? 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                                : inv.status === 'Refunded'
                                  ? 'border-[#DDE4EE] bg-[#F4F6FA] text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                                  : 'border-[#F87171]/50 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]'
                          }`}
                        >
                          {translateInvoiceStatus(inv.status, locale)}
                        </span>
                      </td>
                      <td className="py-3.5 ps-3 pe-5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {allowDiscount && onApplyDiscount && inv.status !== 'Refunded' && (
                            <button
                              type="button"
                              onClick={() => openDiscountModal(inv)}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#101D31] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                            >
                              <Percent className="h-3.5 w-3.5 text-[#294F7F] dark:text-[#93B8E8]" />
                              <span>{i18nTx('Discount', 'خصم')}</span>
                            </button>
                          )}
                          {allowCollect && toCents(balance) > 0 && inv.status !== 'Refunded' && (
                            <button
                              type="button"
                              data-testid={`collect-btn-${inv.id}`}
                              onClick={() => openPaymentModal(inv)}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg bg-[#168C83] px-2.5 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              <span>{i18nTx('Collect', 'تحصيل')}</span>
                            </button>
                          )}
                          {allowRefund && toCents(inv.paidAmount) > 0 && inv.status !== 'Refunded' && (
                            <button
                              type="button"
                              data-testid={`refund-btn-${inv.id}`}
                              onClick={() => openRefundModal(inv)}
                              className="typo-btn typo-label inline-flex h-9 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#52637A] transition-colors hover:border-[#F87171]/60 hover:bg-[#FEF2F2] hover:text-[#991B1B] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#3B1C1D]/60 dark:hover:text-[#FCA5A5]"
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
                <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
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
              <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
                {transactions.map((txItem) => {
                  const pat = patientsById[txItem.patientId];
                  const txCurr: CurrencyCode = txItem.currency ?? 'USD';
                  const attachedProof = txItem.refundProofAttachmentId
                    ? attachmentsById[txItem.refundProofAttachmentId]
                    : undefined;
                  return (
                    <tr
                      key={txItem.id}
                      className="typo-body transition-colors hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50"
                    >
                      <td className="py-3 ps-5 pe-3 font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        <div className="flex items-center gap-1.5">
                          <span className="ltr-isolate">{txItem.receiptNumber}</span>
                          {(txItem.reprintCount ?? 0) > 0 && (
                            <span className="rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                              {i18nTx(`Reprint #${txItem.reprintCount}`, `إعادة طباعة #${txItem.reprintCount}`)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                        <span className="ltr-isolate">
                          {txItem.date} · {txItem.timestamp}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-medium text-[#101D31] dark:text-[#F4F6FA]">
                        {pat?.name ?? i18nTx('Patient', 'مريض')}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`typo-label rounded-md px-2 py-0.5 font-semibold border ${
                            txItem.type === 'Payment'
                              ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                              : 'border-[#F87171]/50 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]'
                          }`}
                        >
                          {translateTxType(txItem.type, locale)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[#101D31] dark:text-[#F4F6FA]">
                        {txItem.type === 'Refund' && txItem.refundChannel === 'InstaPay' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#294F7F]/25 bg-[#F1F5FA] px-2 py-0.5 text-xs font-semibold text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                            InstaPay
                          </span>
                        ) : txItem.type === 'Refund' && txItem.refundChannel === 'Cash' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-2 py-0.5 text-xs font-semibold text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                            {i18nTx('Cash (Drawer)', 'نقدي (العهدة)')}
                          </span>
                        ) : txItem.allocations && txItem.allocations.length > 1 ? (
                          <span className="typo-helper">
                            {txItem.allocations
                              .map(
                                (a) =>
                                  `${locale === 'ar' ? a.methodNameAr : a.methodNameEn}: ${formatCurrency(a.amount, txCurr, locale)}`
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
                            ? 'text-[#991B1B] dark:text-[#FCA5A5]'
                            : 'text-[#176B67] dark:text-[#75C5B4]'
                        }`}
                      >
                        <span className="ltr-isolate">
                          {txItem.type === 'Refund' ? '-' : '+'}
                          {formatCurrency(txItem.amount, txCurr, locale)}
                        </span>
                      </td>
                      <td dir="auto" className="typo-helper py-3 px-3 text-[#52637A] dark:text-[#B8C4D5]">
                        <span>{txItem.notes}</span>
                        {attachedProof?.dataUrl && (
                          <button
                            type="button"
                            onClick={() => setProofPreviewModal(attachedProof)}
                            className="ms-2 inline-flex items-center gap-1 rounded-md border border-[#294F7F]/30 bg-[#F1F5FA] px-1.5 py-0.5 text-[11px] font-medium text-[#294F7F] transition-colors hover:bg-[#E4EDF8] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]"
                          >
                            {i18nTx('View Proof', 'عرض الإثبات')}
                          </button>
                        )}
                      </td>
                      <td className="py-3 ps-3 pe-5 text-end">
                        <button
                          type="button"
                          onClick={() => onPrintReceipt(txItem)}
                          className="typo-btn inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2 text-xs text-[#294F7F] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] dark:border-white/12 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]"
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
                  className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 flex flex-col justify-between gap-3 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                          {translatePackageName(pkg.name, locale)}
                        </h3>
                        <span
                          className={`typo-label inline-block rounded-md border px-1.5 py-0.5 font-mono-data font-semibold ${
                            pkgCurr === 'EGP'
                              ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                              : 'border-[#DDE4EE] bg-white text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                          }`}
                        >
                          {pkgCurr === 'USD' ? 'USD Legacy' : 'EGP Active'}
                        </span>
                      </div>
                      <span className="typo-section-title font-mono-data ltr-isolate text-[#168C83] dark:text-[#75C5B4] shrink-0">
                        {formatCurrency(pkg.price, pkgCurr, locale)}
                      </span>
                    </div>
                    <p className="typo-helper mt-2 text-[#52637A] dark:text-[#B8C4D5]">
                      {translatePackageDesc(pkg.description, locale)}
                    </p>
                  </div>
                  <div className="typo-label flex items-center justify-between border-t border-[#DDE4EE] pt-2.5 dark:border-white/10">
                    <span className="font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                      {i18nTx(
                        `${pkg.sessionsIncluded} sessions included`,
                        `تشمل ${pkg.sessionsIncluded} جلسات`
                      )}
                    </span>
                    <span className="font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                      <span className="ltr-isolate">
                        {formatCurrency(pkg.price / pkg.sessionsIncluded, pkgCurr, locale)}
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
                  <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                    {bucket.currency === 'EGP'
                      ? i18nTx('Active Operations Report — EGP (ج.م)', 'تقرير العمليات النشطة — جنيه مصري (ج.م)')
                      : i18nTx('Legacy Historical Report — USD ($)', 'التقرير التاريخي المنفصل — دولار أمريكي ($)')}
                  </h3>
                  <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                    {i18nTx(`${bucket.invoiceCount} invoice(s)`, `${bucket.invoiceCount} فاتورة`)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-5 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                    <h4 className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {i18nTx('Net Collections by Payment Method', 'صافي التحصيل حسب طريقة الدفع')}
                    </h4>
                    <div className="space-y-2">
                      {Object.entries(bucket.byMethod).map(([method, val]) => (
                        <div
                          key={method}
                          className="typo-body flex items-center justify-between border-b border-[#E6ECF4] pb-1.5 last:border-0 dark:border-white/8"
                        >
                          <span className="font-medium text-[#101D31] dark:text-[#F4F6FA]">
                            {translatePaymentMethod(method, locale)}
                          </span>
                          <span className="font-mono-data ltr-isolate font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                            {formatCurrency(val, bucket.currency, locale)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-5 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                    <h4 className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {i18nTx('Daily & Monthly Closing Summary', 'ملخص الإقفال اليومي والشهري')}
                    </h4>
                    <div className="typo-body space-y-2">
                      <div className="flex items-center justify-between border-b border-[#E6ECF4] pb-1.5 dark:border-white/8">
                        <span className="text-[#52637A] dark:text-[#B8C4D5]">
                          {i18nTx('Daily Net Collections', 'صافي التحصيل اليومي')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-[#176B67] dark:text-[#75C5B4]">
                          {formatCurrency(bucket.dailyRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-[#E6ECF4] pb-1.5 dark:border-white/8">
                        <span className="text-[#52637A] dark:text-[#B8C4D5]">
                          {i18nTx('Monthly Net Collections', 'صافي التحصيل الشهري')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                          {formatCurrency(bucket.monthlyRevenue, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-[#E6ECF4] pb-1.5 dark:border-white/8">
                        <span className="text-[#52637A] dark:text-[#B8C4D5]">
                          {i18nTx('Cash Refunds (Drawer)', 'استردادات نقدية')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                          {formatCurrency(bucket.cashRefundsTotal, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-b border-[#E6ECF4] pb-1.5 dark:border-white/8">
                        <span className="text-[#52637A] dark:text-[#B8C4D5]">
                          {i18nTx('Discounts Granted', 'الخصومات الممنوحة')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-[#8A6920] dark:text-[#E8CF96]">
                          {formatCurrency(bucket.totalDiscountsGranted, bucket.currency, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#52637A] dark:text-[#B8C4D5]">
                          {i18nTx('Accounts Receivable', 'الذمم المدينة المستحقة')}
                        </span>
                        <span className="font-mono-data ltr-isolate font-semibold text-[#8A6920] dark:text-[#E8CF96]">
                          {formatCurrency(bucket.outstandingBalance, bucket.currency, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Multi-Method Split Payment Modal */}
      {paymentTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
              <h2
                id="pay-modal-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
              >
                {i18nTx('Collect Split Payment', 'تحصيل دفعة (أو دفع مقسم)')} ·{' '}
                <span className="font-mono-data ltr-isolate">
                  {paymentTarget.invoiceNumber}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                aria-label={i18nTx('Close payment modal', 'إغلاق نافذة الدفع')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handlePaymentSubmit(e)} className="p-6 space-y-4">
              <div className="typo-helper rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {patientsById[paymentTarget.patientId]?.name}
                </p>
                <p className="mt-0.5 text-[#52637A] dark:text-[#B8C4D5]">
                  {i18nTx('Remaining Balance:', 'الرصيد المتبقي:')}{' '}
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {formatCurrency(
                      subtractCurrency(paymentTarget.totalAmount, paymentTarget.paidAmount),
                      paymentCurrency,
                      locale
                    )}
                  </span>
                </p>
              </div>

              {toCents(liveCashPortion) > 0 && !activePaymentDrawer && (
                <div className="flex flex-col gap-2 rounded-xl border border-[#D6B978]/50 bg-[#FDF8EC] p-3 text-[#8A6920] sm:flex-row sm:items-center sm:justify-between dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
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
                      className="typo-btn h-8 rounded-lg bg-[#101D31] px-3 typo-label text-white shadow-xs transition-colors hover:bg-[#1B2F4D] shrink-0 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                    >
                      {i18nTx(`Open ${paymentCurrency} Drawer`, `فتح درج ${paymentCurrency}`)}
                    </button>
                  )}
                </div>
              )}

              {(submitError || payErrors.total || payErrors.custody) && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{submitError || payErrors.total || payErrors.custody}</span>
                </div>
              )}

              <div className="space-y-2.5">
                {splitRows.map((row, idx) => (
                  <div key={row.rowKey} className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-6">
                      <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                        {i18nTx(`Method #${idx + 1}`, `الوسيلة #${idx + 1}`)}
                      </label>
                      <select
                        value={row.methodCode}
                        onChange={(e) =>
                          setSplitRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey
                                ? { ...r, methodCode: e.target.value }
                                : r
                            )
                          )
                        }
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      >
                        {activeMethods.map((m) => (
                          <option key={m.id} value={m.code}>
                            {locale === 'ar' ? m.nameAr : m.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-4">
                      <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                        {i18nTx(`Amount (${paymentCurrency})`, `المبلغ`)}
                      </label>
                      <input
                        type="number"
                        dir="ltr"
                        step="0.01"
                        value={row.amount}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSplitRows((prev) =>
                            prev.map((r) => (r.rowKey === row.rowKey ? { ...r, amount: val } : r))
                          );
                          setPayErrors({});
                        }}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                    <div className="col-span-2 flex justify-end">
                      {splitRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSplitRow(row.rowKey)}
                          className="typo-btn inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#991B1B] transition-colors hover:bg-[#FEF2F2] dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#FCA5A5]"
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
                    onClick={addSplitRow}
                    className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#294F7F]/35 bg-[#F1F5FA] px-2.5 text-[#294F7F] transition-colors hover:bg-[#E4EDF8] dark:border-[#294F7F]/45 dark:bg-[#294F7F]/20 dark:text-[#C5D8F2]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{i18nTx('Add Split Method', 'إضافة وسيلة أخرى')}</span>
                  </button>
                  <span className="typo-helper font-mono-data text-[#176B67] dark:text-[#75C5B4]">
                    {i18nTx('Cash Drawer +:', 'للعهدة النقدية:')}{' '}
                    <strong className="ltr-isolate">
                      {formatCurrency(liveCashPortion, paymentCurrency, locale)}
                    </strong>
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="pay-notes"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE4EE] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setPaymentTarget(null)}
                  className="typo-btn typo-control h-10 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn typo-control h-10 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
              <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {i18nTx('Apply Invoice Discount', 'تطبيق خصم على الفاتورة')} ·{' '}
                <span className="font-mono-data ltr-isolate">{discountTarget.invoiceNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setDiscountTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleDiscountSubmit(e)} className="p-6 space-y-4">
              {discountError && (
                <p role="alert" className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">
                  {discountError}
                </p>
              )}
              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {i18nTx('Discount Type', 'نوع الخصم')}
                </label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  <option value="fixed">
                    {i18nTx(
                      `Fixed Amount (${discountTarget.currency ?? 'USD'})`,
                      `مبلغ ثابت (${discountTarget.currency ?? 'USD'})`
                    )}
                  </option>
                  <option value="percent">{i18nTx('Percentage (%)', 'نسبة مئوية (%)')}</option>
                </select>
              </div>
              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {i18nTx('Value', 'القيمة')}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {i18nTx('Mandatory Reason *', 'سبب الخصم (إلزامي) *')}
                </label>
                <input
                  type="text"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
              {discountPreview && (
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 typo-helper dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  {discountPreview.valid ? (
                    <span className="text-[#176B67] dark:text-[#75C5B4]">
                      {i18nTx('New Total:', 'الإجمالي النهائي:')}{' '}
                      <strong className="font-mono-data ltr-isolate">
                        {formatCurrency(
                          discountPreview.finalTotal,
                          discountTarget.currency ?? 'USD',
                          locale
                        )}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-[#991B1B] dark:text-[#FCA5A5]">{discountPreview.error}</span>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDiscountTarget(null)}
                  className="typo-btn h-9 rounded-lg border border-[#DDE4EE] bg-white px-3.5 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn h-9 rounded-lg bg-[#168C83] px-4 typo-label text-white shadow-xs transition-colors hover:bg-[#176B67]"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
              <div>
                <h2
                  id="refund-modal-title"
                  className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {i18nTx('Issue Official Refund', 'إصدار استرداد رسمي')} ·{' '}
                  <span className="font-mono-data ltr-isolate">
                    {refundTarget.invoiceNumber}
                  </span>
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {patientsById[refundTarget.patientId]?.name} ·{' '}
                  {i18nTx('Refundable Paid:', 'المدفوع القابل للاسترداد:')}{' '}
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {formatCurrency(refundTarget.paidAmount, refundCurrency, locale)}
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
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRefundSubmit(e)} className="p-6 space-y-4">
              {submitError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="space-y-2">
                <span className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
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
                        ? 'border-[#294F7F] bg-[#F1F5FA] dark:border-[#93B8E8] dark:bg-[#294F7F]/25'
                        : 'border-[#DDE4EE] bg-[#F8F7F4]/90 hover:border-[#294F7F]/50 dark:border-white/10 dark:bg-[#0E1B2F]/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      <Banknote className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                      <span>{i18nTx('Option A: Cash Refund', 'الخيار أ: استرداد نقدي')}</span>
                    </div>
                    <p className="mt-1 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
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
                        ? 'border-[#294F7F] bg-[#F1F5FA] dark:border-[#93B8E8] dark:bg-[#294F7F]/25'
                        : 'border-[#DDE4EE] bg-[#F8F7F4]/90 hover:border-[#294F7F]/50 dark:border-white/10 dark:bg-[#0E1B2F]/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      <Smartphone className="h-4 w-4 text-[#294F7F] dark:text-[#93B8E8]" />
                      <span>{i18nTx('Option B: InstaPay', 'الخيار ب: تحويل InstaPay')}</span>
                    </div>
                    <p className="mt-1 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                      {i18nTx(
                        'Requires screenshot proof upload. Does not affect Cash Custody.',
                        'يتطلب رفع صورة إثبات التحويل. لا يؤثر على العهدة النقدية.'
                      )}
                    </p>
                  </button>
                </div>
              </div>

              {refundChannel === 'Cash' ? (
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 space-y-2 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-label flex items-center gap-1.5 text-[#101D31] dark:text-[#F4F6FA]">
                      <Wallet className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                      {i18nTx(`Active ${refundCurrency} Custody Drawer`, `درج العهدة (${refundCurrency})`)}
                    </span>
                    <span className="font-mono-data ltr-isolate typo-control font-bold text-[#176B67] dark:text-[#75C5B4]">
                      {activeRefundDrawerExpectedCash !== null
                        ? formatCurrency(activeRefundDrawerExpectedCash, refundCurrency, locale)
                        : i18nTx('Not Open', 'غير مفتوح')}
                    </span>
                  </div>
                  {!activeRefundDrawer && onOpenCustodyDrawer && (
                    <button
                      type="button"
                      onClick={() => void onOpenCustodyDrawer(0, refundCurrency)}
                      className="typo-btn h-9 rounded-lg bg-[#101D31] px-3 typo-label text-white shadow-xs transition-colors hover:bg-[#1B2F4D] dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                    >
                      {i18nTx(`Open ${refundCurrency} Shift Drawer`, `فتح درج ${refundCurrency}`)}
                    </button>
                  )}
                  {payErrors.channel && (
                    <p className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">
                      {payErrors.channel}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <div className="flex items-start gap-2 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#294F7F] dark:text-[#93B8E8]" />
                    <span>
                      {i18nTx(
                        'Upload transfer screenshot (PNG, JPG, WEBP <= 3 MB). Stored encrypted in clinical financial attachments; reflects staff-recorded evidence rather than automated bank settlement.',
                        'ارفع لقطة شاشة لإثبات التحويل (PNG أو JPG أو WEBP بحد أقصى 3 ميجابايت). يُحفظ الإثبات مشفراً ولا يخصم من العهدة النقدية.'
                      )}
                    </span>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#294F7F]/40 bg-white/95 px-4 py-3 typo-label text-[#294F7F] transition-colors hover:bg-[#F1F5FA] dark:border-[#294F7F]/50 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]">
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
                      className="max-h-40 w-full rounded-lg border border-[#DDE4EE] object-contain bg-white dark:border-white/12 dark:bg-[#0E1B2F]"
                    />
                  )}

                  {payErrors.proof && (
                    <p className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">
                      {payErrors.proof}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="refund-amount"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                {payErrors.amount && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {payErrors.amount}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="refund-notes"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                {payErrors.notes && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {payErrors.notes}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE4EE] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="typo-btn typo-control h-10 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-refund-btn"
                  disabled={submitting}
                  className="typo-btn typo-control h-10 rounded-lg bg-[#991B1B] px-4 text-white shadow-xs transition-colors hover:bg-[#7F1D1D] disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DDE4EE] bg-white/95 p-5 space-y-3 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between">
              <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {proofPreviewModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setProofPreviewModal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {proofPreviewModal.notes}
            </p>
            {proofPreviewModal.dataUrl && (
              <img
                src={proofPreviewModal.dataUrl}
                alt={proofPreviewModal.title}
                className="max-h-72 w-full rounded-xl border border-[#DDE4EE] object-contain bg-[#F8F7F4] dark:border-white/12 dark:bg-[#0E1B2F]"
              />
            )}
          </div>
        </div>
      )}

      {/* Create Package Invoice Modal */}
      {newInvoiceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-inv-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
              <h2
                id="new-inv-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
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
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateInvoiceSubmit(e)} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="new-inv-pat"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {i18nTx('Patient', 'المريض')}
                </label>
                <select
                  id="new-inv-pat"
                  value={newInvPatientId}
                  onChange={(e) => setNewInvPatientId(e.target.value)}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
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
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {i18nTx('Treatment Package / Service', 'الباقة العلاجية / الخدمة')}
                </label>
                <select
                  id="new-inv-pkg"
                  value={newInvPackageId}
                  onChange={(e) => setNewInvPackageId(e.target.value)}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  {packages.map((pkg) => {
                    const curr: CurrencyCode = pkg.currency ?? 'USD';
                    return (
                      <option key={pkg.id} value={pkg.id}>
                        {translatePackageName(pkg.name, locale)} —{' '}
                        {formatCurrency(pkg.price, curr, locale)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE4EE] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setNewInvoiceOpen(false)}
                  className="typo-btn typo-control h-10 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {i18nTx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  className="typo-btn typo-control h-10 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67]"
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
