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
    transaction.currency ?? invoice?.currency ?? 'USD';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[94vh] overflow-y-auto">
        {/* Modal Chrome Controls */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE4EE] px-5 py-3.5 dark:border-white/10">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-[#168C83] dark:text-[#75C5B4]" />
            <div>
              <h2
                id="receipt-modal-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
              >
                {docTitle}
              </h2>
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {printerConfig?.model ?? 'Xprinter XP-D200N'} ·{' '}
                {printerConfig?.paperWidthMm ?? 80}mm {isAr ? 'ورق حراري' : 'Thermal Roll'}
                {reprintCount > 0 && (
                  <span className="ms-2 rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-1.5 py-0.5 font-mono-data text-[11px] font-semibold text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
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
              className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-white px-2.5 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
            >
              <Languages className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
              <span>{receiptLang === 'en' ? 'العربية' : 'English'}</span>
            </button>

            {onReprintReceipt && (
              <button
                type="button"
                data-testid="log-reprint-btn"
                disabled={reprinting}
                onClick={() => void handleLogReprint()}
                className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-white px-3 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] disabled:opacity-50 dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
              >
                <RotateCw className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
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
                className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#168C83]/45 bg-[#E9F5F2] px-3 typo-label text-[#176B67] transition-colors hover:bg-[#DDF0EB] disabled:opacity-50 dark:border-[#168C83]/40 dark:bg-[#168C83]/18 dark:text-[#75C5B4] dark:hover:bg-[#168C83]/28"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isAr ? 'إرسال ESC/POS' : 'Send ESC/POS'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-3.5 typo-label text-white shadow-xs transition-colors hover:bg-[#176B67]"
            >
              <Printer className="h-4 w-4" />
              <span>{isAr ? 'طباعة (80mm)' : 'Print Receipt (80mm)'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={isAr ? 'إغلاق الإيصال' : 'Close receipt'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] hover:text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {actionError && (
            <div
              role="alert"
              className="no-print rounded-lg border border-[#F87171] bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
            >
              {actionError}
            </div>
          )}

          {/* 80mm Thermal Roll Preview & Printable Receipt */}
          <div
            id="clinic-receipt-printable"
            dir={isAr ? 'rtl' : 'ltr'}
            className="thermal-80mm mx-auto w-full max-w-[340px] rounded-xl border border-dashed border-[#CBD5E1] bg-white p-4 text-[#111827] shadow-xs space-y-3"
          >
            <div className="text-center border-b border-dashed border-[#94A3B8] pb-3 space-y-0.5">
              <p className="text-sm font-bold text-[#168C83]">
                {isAr
                  ? 'مركز الشفاء للعلاج الطبيعي والتأهيل'
                  : 'Al-Shifa Physiotherapy Center'}
              </p>
              <p className="text-[11px] text-[#475569]">
                {isAr ? 'نظام Clinic OS · Cairo Operations' : 'Clinic OS · Cairo Operations'}
              </p>
              <p className="text-[11px] font-semibold text-[#111827]">
                {docTitle}
              </p>
              {reprintCount > 0 && (
                <p className="font-mono-data text-[10px] font-semibold text-[#92400E]">
                  {isAr
                    ? `نسخة مُعاد طباعتها (#${reprintCount})`
                    : `REPRINT COPY (#${reprintCount})`}
                </p>
              )}
            </div>

            <div className="space-y-1 text-[12px] border-b border-dashed border-[#CBD5E1] pb-2.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'رقم الإيصال:' : 'Receipt #:'}</span>
                <span className="font-mono-data ltr-isolate font-bold">
                  {transaction.receiptNumber}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'التاريخ:' : 'Date / Time:'}</span>
                <span className="font-mono-data ltr-isolate">
                  {transaction.date} {transaction.timestamp}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'رقم الفاتورة:' : 'Invoice #:'}</span>
                <span className="font-mono-data ltr-isolate font-semibold">
                  {invoice?.invoiceNumber ?? transaction.invoiceId}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'المريض:' : 'Patient:'}</span>
                <span className="font-semibold text-end">
                  {patient?.name ?? transaction.patientId}
                </span>
              </div>
              {patient?.patientCode && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#475569]">{isAr ? 'كود الملف:' : 'Patient ID:'}</span>
                  <span className="font-mono-data ltr-isolate">{patient.patientCode}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'الموظف:' : 'Staff:'}</span>
                <span>{transaction.authorizedByName || transaction.collectedByEmployeeId}</span>
              </div>
            </div>

            {/* Itemized Service & Discount Breakdown */}
            <div className="space-y-1 text-[12px] border-b border-dashed border-[#CBD5E1] pb-2.5">
              {invoice?.description && (
                <div className="text-[11px] font-medium text-[#111827]">
                  {invoice.description}
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">{isAr ? 'المبلغ الفرعي:' : 'Subtotal:'}</span>
                <span className="font-mono-data ltr-isolate">
                  {formatCurrency(subtotal, currency, receiptLang)}
                </span>
              </div>
              {toCents(discountAmt) > 0 && (
                <>
                  <div className="flex justify-between gap-2 text-[#991B1B]">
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
                    <div className="text-[10px] text-[#64748B]">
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
            <div className="space-y-1 text-[12px] border-b border-dashed border-[#CBD5E1] pb-2.5">
              <div className="text-[11px] font-semibold text-[#475569]">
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
                  <span className="font-mono-data ltr-isolate font-semibold text-[#B91C1C]">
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
            <div className="space-y-1 rounded-lg bg-[#F8FAFC] p-2.5">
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
                    isRefund ? 'text-[#B91C1C]' : 'text-[#168C83]'
                  }`}
                >
                  {isRefund ? '-' : ''}
                  {formatCurrency(transaction.amount, currency, receiptLang)}
                </span>
              </div>
              {invoice && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569]">
                  <span>{isAr ? 'الرصيد المتبقي:' : 'Remaining Balance:'}</span>
                  <span className="font-mono-data ltr-isolate font-semibold">
                    {formatCurrency(remainingDue, currency, receiptLang)}
                  </span>
                </div>
              )}
            </div>

            {transaction.notes && (
              <p className="text-[10px] text-[#475569]">
                {isAr ? 'ملاحظات:' : 'Notes:'} {transaction.notes}
              </p>
            )}

            {isRefund && transaction.refundChannel === 'InstaPay' && (
              <div className="rounded border border-[#CBD5E1] bg-[#F8FAFC] p-2 space-y-1.5 text-[10px] text-[#475569]">
                <div className="flex items-start gap-1.5">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#168C83]" />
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
                    className="max-h-32 w-full rounded border border-[#E4EAE6] object-contain bg-white"
                  />
                )}
              </div>
            )}

            <p className="text-center text-[10px] text-[#64748B] pt-1 border-t border-dashed border-[#CBD5E1]">
              {isAr
                ? 'شكراً لثقتكم بمركز الشفاء · نتمنى لكم تمام الشفاء'
                : 'Thank you for choosing Al-Shifa Physiotherapy Center'}
            </p>
          </div>

          {/* ESC/POS Hardware Bridge Payload Preview (Non-Printable) */}
          {escPosPreview && (
            <div
              data-testid="escpos-bridge-preview"
              className="no-print rounded-xl border border-[#168C83]/30 bg-[#F8F7F4]/90 p-4 space-y-2 dark:border-white/10 dark:bg-[#0E1B2F]/80"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#176B67] dark:text-[#75C5B4]">
                  <Terminal className="h-4 w-4" />
                  <span className="typo-label font-semibold">
                    {isAr
                      ? 'معاينة أوامر ESC/POS (جسر محلي محاكى)'
                      : 'ESC/POS Command Payload (Simulated Local Bridge)'}
                  </span>
                </div>
                <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                  {escPosPreview.timestamp}
                </span>
              </div>
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {isAr
                  ? 'ملاحظة: لا يمكن لمتصفح الويب إرسال نبضة 24V لدرج النقدية أو منفذ USB مباشرة بدون تشغيل وكيل جسر الطباعة المحلي.'
                  : 'Hardware Notice: Web browsers cannot directly fire USB or RJ11 24V cash-drawer kick pulses without a local native ESC/POS bridge service running on the workstation.'}
              </p>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-[#DDE4EE] bg-white p-2.5 text-[11px] font-mono-data text-[#101D31] dark:border-white/12 dark:bg-[#122036] dark:text-[#F4F6FA]"
              >
                {escPosPreview.textPreview}
              </pre>
              <p
                dir="ltr"
                className="truncate text-[11px] font-mono-data text-[#52637A] dark:text-[#B8C4D5]"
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
