import { useEffect, useState } from 'react';
import {
  FileCheck2,
  Languages,
  Printer,
  RotateCw,
  Send,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import {
  CurrencyCode,
  Invoice,
  MedicalAttachmentRecord,
  Patient,
  PaymentTransaction,
  PrinterConfig,
} from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { resolveInvoiceCurrency } from '../utils/clinicLogic';
import { formatCurrency, subtractCurrency, toCents } from '../utils/money';

export interface EscPosBridgePreview {
  simulated: boolean;
  printerModel?: string;
  paperWidthMm?: number;
  openCashDrawerCommand?: string;
  cutCommand?: string;
  hexPreview: string;
  textPreview: string;
  timestamp: string;
}

interface ReceiptPrintModalProps {
  open: boolean;
  transaction: PaymentTransaction | null;
  invoice?: Invoice | null;
  patient?: Patient | null;
  proofAttachment?: MedicalAttachmentRecord | null;
  printerConfig?: PrinterConfig;
  onReprintReceipt?: (txId: string) => Promise<void>;
  onTriggerEscPos?: (txId: string) => Promise<EscPosBridgePreview | null>;
  onClose: () => void;
}

export function ReceiptPrintModal({
  open,
  transaction,
  invoice,
  patient,
  proofAttachment,
  printerConfig,
  onReprintReceipt,
  onTriggerEscPos,
  onClose,
}: ReceiptPrintModalProps) {
  const { locale } = useI18n();
  const [receiptLang, setReceiptLang] = useState<'en' | 'ar'>(locale);
  const [reprinting, setReprinting] = useState(false);
  const [sendingEscPos, setSendingEscPos] = useState(false);
  const [escPosPreview, setEscPosPreview] = useState<EscPosBridgePreview | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReceiptLang(locale);
      setEscPosPreview(null);
      setActionError(null);
    }
  }, [open, transaction?.id, locale]);

  if (!open || !transaction) return null;

  const isAr = receiptLang === 'ar';
  const isRefund = transaction.type === 'Refund';
  const currency: CurrencyCode =
    transaction.currency ?? resolveInvoiceCurrency(invoice);

  const docTitle = isRefund
    ? transaction.refundChannel === 'InstaPay'
      ? isAr
        ? 'إيصال استرداد عبر إنستاباي (InstaPay)'
        : 'Official InstaPay Refund Receipt'
      : isAr
        ? 'إيصال استرداد نقدي من العهدة'
        : 'Official Cash Refund Receipt'
    : isAr
      ? 'إيصال سداد رسمي'
      : 'Official Payment Receipt';

  const subtotal = invoice?.subtotalAmount ?? invoice?.totalAmount ?? transaction.amount;
  const discountAmt = invoice?.discountAmount ?? 0;
  const remainingDue = invoice
    ? Math.max(0, subtractCurrency(invoice.totalAmount, invoice.paidAmount))
    : 0;
  const reprintCount = transaction.reprintCount ?? 0;

  const handleLogReprint = async () => {
    if (!onReprintReceipt || reprinting) return;
    setReprinting(true);
    setActionError(null);
    try {
      await onReprintReceipt(transaction.id);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تسجيل إعادة الطباعة.'
            : 'Unable to log receipt reprint.'
      );
    } finally {
      setReprinting(false);
    }
  };

  const handleSendEscPos = async () => {
    if (!onTriggerEscPos || sendingEscPos) return;
    setSendingEscPos(true);
    setActionError(null);
    try {
      const preview = await onTriggerEscPos(transaction.id);
      if (preview) {
        setEscPosPreview(preview);
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تجهيز أوامر ESC/POS.'
            : 'Failed to prepare ESC/POS print payload.'
      );
    } finally {
      setSendingEscPos(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-line bg-white shadow-xl dark:border-line dark:bg-surface max-h-[94vh] overflow-y-auto">
        {/* Modal Chrome Controls */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5 dark:border-line">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-primary" />
            <div>
              <h2 id="receipt-modal-title" className="typo-section-title">
                {docTitle}
              </h2>
              <p className="typo-helper text-ink-muted dark:text-ink-muted">
                {printerConfig?.model ?? 'Xprinter XP-D200N'} ·{' '}
                {printerConfig?.paperWidthMm ?? 80}mm {isAr ? 'ورق حراري' : 'Thermal Roll'}
                {reprintCount > 0 && (
                  <span className="ms-2 rounded bg-warning-bg px-1.5 py-0.5 font-mono-data text-[11px] font-semibold text-warning dark:bg-warning-bg dark:text-warning">
                    {isAr ? `إعادة طباعة #${reprintCount}` : `Reprint #${reprintCount}`}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="receipt-lang-toggle"
              onClick={() => setReceiptLang((l) => (l === 'en' ? 'ar' : 'en'))}
              className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-2.5 typo-label text-ink hover:bg-canvas dark:border-line dark:text-ink dark:hover:bg-canvas"
            >
              <Languages className="h-3.5 w-3.5 text-primary" />
              <span>{receiptLang === 'en' ? 'العربية' : 'English'}</span>
            </button>

            {onReprintReceipt && (
              <button
                type="button"
                data-testid="log-reprint-btn"
                disabled={reprinting}
                onClick={() => void handleLogReprint()}
                className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 typo-label text-ink hover:bg-canvas disabled:opacity-50 dark:border-line dark:text-ink dark:hover:bg-canvas"
              >
                <RotateCw className="h-3.5 w-3.5 text-primary" />
                <span>
                  {reprinting
                    ? isAr
                      ? 'جارٍ التسجيل...'
                      : 'Logging...'
                    : isAr
                      ? 'تسجيل إعادة طباعة'
                      : 'Log Reprint'}
                </span>
              </button>
            )}

            {onTriggerEscPos && (
              <button
                type="button"
                data-testid="send-escpos-btn"
                disabled={sendingEscPos}
                onClick={() => void handleSendEscPos()}
                className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary px-3 typo-label text-primary hover:bg-success-bg disabled:opacity-50 dark:border-accent-text dark:text-accent-text"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isAr ? 'إرسال ESC/POS' : 'Send ESC/POS'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 typo-label text-white hover:bg-primary-hover"
            >
              <Printer className="h-4 w-4" />
              <span>{isAr ? 'طباعة (80mm)' : 'Print Receipt (80mm)'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={isAr ? 'إغلاق الإيصال' : 'Close receipt'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted hover:text-ink dark:border-line dark:text-ink-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {actionError && (
            <div
              role="alert"
              className="no-print rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
            >
              {actionError}
            </div>
          )}

          {/* 80mm Thermal Roll Preview & Printable Receipt */}
          <div
            id="clinic-receipt-printable"
            dir={isAr ? 'rtl' : 'ltr'}
            className="thermal-80mm mx-auto w-full max-w-[340px] rounded-xl border border-dashed border-line-strong bg-white p-4 text-ink shadow-xs space-y-3"
          >
            <div className="text-center border-b border-dashed border-line-strong pb-3 space-y-0.5">
              <p className="text-sm font-bold text-primary">
                {isAr
                  ? 'مركز الشفاء للعلاج الطبيعي والتأهيل'
                  : 'Al-Shifa Physiotherapy Center'}
              </p>
              <p className="text-[11px] text-ink-muted">
                {isAr ? 'نظام Clinic OS · Cairo Operations' : 'Clinic OS · Cairo Operations'}
              </p>
              <p className="text-[11px] font-semibold text-ink">
                {docTitle}
              </p>
              {reprintCount > 0 && (
                <p className="font-mono-data text-[10px] font-semibold text-warning">
                  {isAr
                    ? `نسخة مُعاد طباعتها (#${reprintCount})`
                    : `REPRINT COPY (#${reprintCount})`}
                </p>
              )}
            </div>

            <div className="space-y-1 text-[12px] border-b border-dashed border-line-strong pb-2.5">
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'رقم الإيصال:' : 'Receipt #:'}</span>
                <span className="font-mono-data ltr-isolate font-bold">
                  {transaction.receiptNumber}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'التاريخ:' : 'Date / Time:'}</span>
                <span className="font-mono-data ltr-isolate">
                  {transaction.date} {transaction.timestamp}
                </span>
              </div>
              {isRefund && transaction.originalReceiptNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">{isAr ? 'إيصال التحصيل الأصلي:' : 'Original collection receipt:'}</span>
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {transaction.originalReceiptNumber}
                  </span>
                </div>
              )}
              {transaction.processedAt && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">{isAr ? 'وقت تسجيل العملية:' : 'Processed at:'}</span>
                  <span className="font-mono-data ltr-isolate">
                    {new Date(transaction.processedAt).toLocaleString(isAr ? 'ar-EG' : 'en-EG')}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'رقم الفاتورة:' : 'Invoice #:'}</span>
                <span className="font-mono-data ltr-isolate font-semibold">
                  {invoice?.invoiceNumber ?? transaction.invoiceId}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'المريض:' : 'Patient:'}</span>
                <span className="font-semibold text-end">
                  {patient?.name ?? transaction.patientId}
                </span>
              </div>
              {patient?.patientCode && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">{isAr ? 'كود الملف:' : 'Patient ID:'}</span>
                  <span className="font-mono-data ltr-isolate">{patient.patientCode}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'الموظف:' : 'Staff:'}</span>
                <span>{transaction.authorizedByName || transaction.collectedByEmployeeId}</span>
              </div>
            </div>

            {/* Itemized Service & Discount Breakdown */}
            <div className="space-y-1 text-[12px] border-b border-dashed border-line-strong pb-2.5">
              {invoice?.description && (
                <div className="text-[11px] font-medium text-ink">
                  {invoice.description}
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">{isAr ? 'المبلغ الفرعي:' : 'Subtotal:'}</span>
                <span className="font-mono-data ltr-isolate">
                  {formatCurrency(subtotal, currency, receiptLang)}
                </span>
              </div>
              {toCents(discountAmt) > 0 && (
                <>
                  <div className="flex justify-between gap-2 text-danger">
                    <span>
                      {isAr ? 'الخصم' : 'Discount'}
                      {invoice?.discountType === 'percent' && invoice.discountValue
                        ? ` (${invoice.discountValue}%)`
                        : ''}
                      :
                    </span>
                    <span className="font-mono-data ltr-isolate">
                      -{formatCurrency(discountAmt, currency, receiptLang)}
                    </span>
                  </div>
                  {invoice?.discountReason && (
                    <div className="text-[10px] text-ink-muted">
                      {isAr ? 'سبب الخصم:' : 'Reason:'} {invoice.discountReason}
                    </div>
                  )}
                </>
              )}
              {invoice && (
                <div className="flex justify-between gap-2 font-semibold">
                  <span>{isAr ? 'صافي الفاتورة:' : 'Invoice Total:'}</span>
                  <span className="font-mono-data ltr-isolate">
                    {formatCurrency(invoice.totalAmount, currency, receiptLang)}
                  </span>
                </div>
              )}
            </div>

            {/* Split / Single Payment Allocation Lines */}
            <div className="space-y-1 text-[12px] border-b border-dashed border-line-strong pb-2.5">
              <div className="text-[11px] font-semibold text-ink-muted">
                {isRefund
                  ? isAr
                    ? 'قناة الاسترداد:'
                    : 'Refund Channel:'
                  : isAr
                    ? 'تفاصيل طرق السداد:'
                    : 'Payment Breakdown:'}
              </div>

              {isRefund ? (
                <div className="flex justify-between gap-2">
                  <span>
                    {transaction.refundChannel === 'InstaPay'
                      ? 'InstaPay'
                      : isAr
                        ? 'نقدي (من العهدة)'
                        : 'Cash (Drawer Deduction)'}
                  </span>
                  <span className="font-mono-data ltr-isolate font-semibold text-danger">
                    -{formatCurrency(transaction.amount, currency, receiptLang)}
                  </span>
                </div>
              ) : transaction.allocations && transaction.allocations.length > 0 ? (
                transaction.allocations.map((alloc, idx) => (
                  <div key={`${alloc.methodCode}-${idx}`} className="flex justify-between gap-2">
                    <span>
                      {isAr ? alloc.methodNameAr : alloc.methodNameEn}
                      {alloc.reference ? ` (${alloc.reference})` : ''}
                    </span>
                    <span className="font-mono-data ltr-isolate font-medium">
                      {formatCurrency(alloc.amount, currency, receiptLang)}
                    </span>
                  </div>
                ))
              ) : (
                <div className="flex justify-between gap-2">
                  <span>{transaction.method}</span>
                  <span className="font-mono-data ltr-isolate font-medium">
                    {formatCurrency(transaction.amount, currency, receiptLang)}
                  </span>
                </div>
              )}
            </div>

            {/* Net Transaction & Remaining Balance */}
            <div className="space-y-1 rounded-lg bg-canvas p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold">
                  {isRefund
                    ? isAr
                      ? 'الإجمالي المسترد'
                      : 'Total Refunded'
                    : isAr
                      ? 'الإجمالي المدفوع'
                      : 'Total Paid'}
                </span>
                <span
                  className={`font-mono-data ltr-isolate text-base font-bold ${
                    isRefund ? 'text-danger' : 'text-primary'
                  }`}
                >
                  {isRefund ? '-' : ''}
                  {formatCurrency(transaction.amount, currency, receiptLang)}
                </span>
              </div>
              {invoice && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span>{isAr ? 'الرصيد المتبقي:' : 'Remaining Balance:'}</span>
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {formatCurrency(remainingDue, currency, receiptLang)}
                  </span>
                </div>
              )}
            </div>

            {transaction.notes && (
              <p className="text-[10px] text-ink-muted">
                {isAr ? 'ملاحظات:' : 'Notes:'} {transaction.notes}
              </p>
            )}

            {isRefund && transaction.refundChannel === 'InstaPay' && (
              <div className="rounded border border-line-strong bg-canvas p-2 space-y-1.5 text-[10px] text-ink-muted">
                <div className="flex items-start gap-1.5">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    {isAr
                      ? `مستند تحويل InstaPay مُرفق (${transaction.proofFileName ?? 'مرفق التحويل'}). لا يخصم من العهدة النقدية.`
                      : `Employee-entered InstaPay proof (${transaction.proofFileName ?? 'Transfer screenshot'}). Does not deduct Cash Custody.`}
                  </span>
                </div>
                {proofAttachment?.dataUrl && (
                  <img
                    src={proofAttachment.dataUrl}
                    alt={proofAttachment.title}
                    className="max-h-32 w-full rounded border border-line object-contain bg-white"
                  />
                )}
              </div>
            )}

            {isRefund && (
              <div className="space-y-3 border-t border-dashed border-line-strong pt-3 text-[10px]">
                <p className="font-semibold">
                  {isAr
                    ? 'أقرّ أنا العميل بأنني طلبت استرداد المبلغ الموضح بهذا الإيصال.'
                    : 'I confirm that I requested the refund shown on this receipt.'}
                </p>
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <div className="border-b border-ink pb-5">
                    <span>{isAr ? 'اسم العميل' : 'Customer name'}</span>
                  </div>
                  <div className="border-b border-ink pb-5">
                    <span>{isAr ? 'توقيع العميل' : 'Customer signature'}</span>
                  </div>
                </div>
                <p className="text-ink-muted">
                  {isAr ? 'طريقة الاسترداد:' : 'Refund method:'} {transaction.refundChannel ?? transaction.method}
                </p>
              </div>
            )}
            <p className="text-center text-[10px] text-ink-muted pt-1 border-t border-dashed border-line-strong">
              {isAr
                ? 'شكراً لثقتكم بمركز الشفاء · نتمنى لكم تمام الشفاء'
                : 'Thank you for choosing Al-Shifa Physiotherapy Center'}
            </p>
          </div>

          {/* ESC/POS Hardware Bridge Payload Preview (Non-Printable) */}
          {escPosPreview && (
            <div
              data-testid="escpos-bridge-preview"
              className="no-print rounded-xl border border-line-strong bg-canvas p-4 space-y-2 dark:border-line dark:bg-canvas"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-accent-text dark:text-accent-text">
                  <Terminal className="h-4 w-4" />
                  <span className="typo-label font-semibold">
                    {isAr
                      ? 'معاينة أوامر ESC/POS (جسر محلي محاكى)'
                      : 'ESC/POS Command Payload (Simulated Local Bridge)'}
                  </span>
                </div>
                <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
                  {escPosPreview.timestamp}
                </span>
              </div>
              <p className="typo-helper text-ink-muted dark:text-ink-muted">
                {isAr
                  ? 'ملاحظة: لا يمكن لمتصفح الويب إرسال نبضة 24V لدرج النقدية أو منفذ USB مباشرة بدون تشغيل وكيل جسر الطباعة المحلي.'
                  : 'Hardware Notice: Web browsers cannot directly fire USB or RJ11 24V cash-drawer kick pulses without a local native ESC/POS bridge service running on the workstation.'}
              </p>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-line bg-white p-2.5 text-[11px] font-mono-data text-ink dark:border-line dark:bg-surface dark:text-ink"
              >
                {escPosPreview.textPreview}
              </pre>
              <p
                dir="ltr"
                className="truncate text-[11px] font-mono-data text-ink-muted dark:text-ink-muted"
              >
                HEX: {escPosPreview.hexPreview}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
