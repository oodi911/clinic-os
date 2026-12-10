import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Plus, Printer, RefreshCw, XCircle } from 'lucide-react';
import type { AuditLogEntry, CashCustodyAccount, FinancialEvidence, FinancialMovement, FinancialPaymentMethod, Invoice, PaymentSettlement, PaymentTransaction, PayrollRecord, RefundRequest, RefundChannel, UserRole } from '../types/clinic';
import { computeCustodyReconciliation } from '../utils/clinicLogic';
import { TODAY_DATE } from '../data/clinicSeed';
import { apiFetch } from '../services/apiClient';
import { useI18n } from '../i18n/I18nContext';

type Props = {
  currentRole: UserRole;
  currentUserEmployeeId?: string;
  transactions: PaymentTransaction[];
  invoices: Invoice[];
  auditLogs: AuditLogEntry[];
  custodyAccounts: CashCustodyAccount[];
  refreshKey: number;
  onCreateRefundRequest: (payload: {
    invoiceId: string; patientId: string; amount: number; refundChannel: RefundChannel;
    linkedPaymentId?: string; notes: string; idempotencyKey?: string;
    proofAttachment?: RefundRequest['proofAttachment'];
  }) => Promise<RefundRequest | null>;
  onRefundProcessed: (transaction: PaymentTransaction) => Promise<void>;
};
type Tab = 'movements' | 'payroll' | 'settlements' | 'refunds';

const methods: FinancialPaymentMethod[] = ['Cash', 'InstaPay', 'Card', 'Bank Transfer', 'Bank Deposit'];
const money = (n: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

export function FinancialOperationsView({ currentRole, currentUserEmployeeId, transactions, invoices, auditLogs, custodyAccounts, refreshKey, onCreateRefundRequest, onRefundProcessed }: Props) {
  const { locale, tx } = useI18n();
  const [tab, setTab] = useState<Tab>(currentRole === 'cashier' ? 'refunds' : 'movements');
  const [movements, setMovements] = useState<FinancialMovement[]>([]);
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);
  const [settlements, setSettlements] = useState<PaymentSettlement[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [refundDraft, setRefundDraft] = useState({ invoiceId: invoices.find(item => item.paidAmount > 0 && item.status !== 'Refunded')?.id ?? '', amount: '', refundChannel: 'Cash' as RefundChannel, notes: '' });
  const [refundProof, setRefundProof] = useState<RefundRequest['proofAttachment']>();
  useEffect(() => {
    if (!refundDraft.invoiceId) {
      const firstRefundable = invoices.find(item => item.paidAmount > 0 && item.status !== 'Refunded');
      if (firstRefundable) setRefundDraft(current => ({ ...current, invoiceId: firstRefundable.id }));
    }
  }, [invoices, refundDraft.invoiceId]);
  const [showSettlement, setShowSettlement] = useState(false);
  const [settlementForm, setSettlementForm] = useState({ method: 'InstaPay' as PaymentSettlement['method'], currency: 'EGP', grossAmount: '', fees: '0', settlementDate: TODAY_DATE, referenceNumber: '', batchNumber: '', notes: '' });
  const [settlementEvidence, setSettlementEvidence] = useState<PaymentSettlement['evidence']>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [selectedSourceAllocationRefs, setSelectedSourceAllocationRefs] = useState<Array<{ transactionId: string; method: 'InstaPay' | 'Card'; amount: number }>>([]);
  const [receivedAmounts, setReceivedAmounts] = useState<Record<string,string>>({});
  const [confirmationEvidence, setConfirmationEvidence] = useState<Record<string, FinancialEvidence[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [payMethod, setPayMethod] = useState<FinancialPaymentMethod>('Cash');
  const [error, setError] = useState('');
  const [showMovement, setShowMovement] = useState(false);
  const [showPayroll, setShowPayroll] = useState(false);
  const [movement, setMovement] = useState({ movementType: 'expense' as FinancialMovement['movementType'], amount: '', currency: 'EGP', method: 'Cash' as FinancialPaymentMethod, category: '', description: '', recipientName: '', referenceNumber: '', custodyAccountId: '', notes: '' });
  const [movementPayoutEvidence, setMovementPayoutEvidence] = useState<Record<string, FinancialEvidence[]>>({});
  const [salary, setSalary] = useState({ employeeId: '', employeeName: '', periodStart: TODAY_DATE, periodEnd: TODAY_DATE, baseSalary: '', allowances: '0', deductions: '0', currency: 'EGP', notes: '' });
  const linkedSourceIds = useMemo(() => new Set(settlements.flatMap(item => item.sourceTransactionIds ?? [])), [settlements]);
  const linkedAllocationKeys = useMemo(() => new Set(settlements.flatMap(item =>
    (item.sourceAllocationRefs ?? []).map(ref => `${ref.transactionId}:${ref.method}`)
  )), [settlements]);
  const settlementAmountFor = (transaction: PaymentTransaction, method: PaymentSettlement['method']) => {
    if (transaction.type !== 'Payment') return 0;
    if (transaction.method === method) return transaction.amount;
    if (transaction.method !== 'Split') return 0;
    return (transaction.allocations ?? []).filter(allocation => {
      const label = (allocation.methodNameEn + ' ' + allocation.methodNameAr + ' ' + allocation.methodCode).toLowerCase();
      return method === 'Card'
        ? label.includes('card') || label.includes('visa')
        : label.includes('instapay') || label.includes('إنستاباي');
    }).reduce((sum, allocation) => sum + allocation.amount, 0);
  };
  const eligibleSourceTransactions = useMemo(() => transactions.filter(transaction => {
    if (transaction.type !== 'Payment' || (transaction.currency ?? 'EGP') !== settlementForm.currency) return false;
    if (transaction.method === settlementForm.method) return !linkedSourceIds.has(transaction.id);
    if (transaction.method === 'Split') return !linkedAllocationKeys.has(`${transaction.id}:${settlementForm.method}`) &&
      settlementAmountFor(transaction, settlementForm.method) > 0;
    return false;
  }), [transactions, linkedSourceIds, linkedAllocationKeys, settlementForm.currency, settlementForm.method]);
  const selectedSourceGross = eligibleSourceTransactions.reduce((sum, transaction) => {
    if (transaction.method === 'Split') {
      const selected = selectedSourceAllocationRefs.find(ref => ref.transactionId === transaction.id && ref.method === settlementForm.method);
      return sum + (selected?.amount ?? 0);
    }
    return sum + (selectedSourceIds.includes(transaction.id) ? transaction.amount : 0);
  }, 0);
  const canReview = currentRole === 'owner' || currentRole === 'doctor';
  const canPayMovement = canReview || currentRole === 'accountant' || currentRole === 'cashier' || currentRole === 'receptionist';
  const canPayPayroll = canReview || currentRole === 'accountant';
  const canPreparePayroll = ['owner', 'admin', 'hr'].includes(currentRole);
  const financialOverview = useMemo(() => (['EGP', 'USD'] as const).map(currency => ({
    currency,
    expenses: movements.filter(item => item.status === 'paid' && item.movementType === 'expense' && item.currency === currency).reduce((sum,item)=>sum+item.amount,0),
    withdrawals: movements.filter(item => item.status === 'paid' && item.movementType === 'withdrawal' && item.currency === currency).reduce((sum,item)=>sum+item.amount,0),
    payroll: payroll.filter(item => item.status === 'paid' && item.currency === currency).reduce((sum,item)=>sum+item.netPay,0),
    pendingApprovals: movements.filter(item=>item.status==='pending' && item.currency===currency).length + payroll.filter(item=>item.status==='pending' && item.currency===currency).length,
    pendingSettlements: settlements.filter(item=>['pending','requested','partially_settled'].includes(item.status) && item.currency===currency).length,
  })), [movements, payroll, settlements]);


  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const requests = await Promise.all([
        currentRole === 'cashier' ? Promise.resolve(null) : apiFetch('/api/financial-movements'),
        ['owner','admin','doctor','accountant','hr'].includes(currentRole) ? apiFetch('/api/payroll') : Promise.resolve(null),
        ['hr','cashier'].includes(currentRole) ? Promise.resolve(null) : apiFetch('/api/payment-settlements'),
        ['owner','admin','doctor','cashier','receptionist'].includes(currentRole)
          ? apiFetch('/api/refund-requests')
          : Promise.resolve(null),
      ]);
      for (const response of requests) if (response && !response.ok) throw new Error(tx('Could not load financial operations.', 'تعذر تحميل العمليات المالية.'));
      if (requests[0]) {
        const movementData = await requests[0].json();
        setMovements(movementData.movements ?? []);
      } else {
        setMovements([]);
      }
      if (requests[1]) { const data = await requests[1].json(); setPayroll(data.payroll ?? []); }
      if (requests[2]) {
        const settlementData = await requests[2].json();
        setSettlements(settlementData.settlements ?? []);
      } else {
        setSettlements([]);
      }
      if (requests[3]) {
        const refundData = await requests[3].json();
        setRefundRequests(refundData.requests ?? []);
      } else {
        setRefundRequests([]);
      }
    } catch (e) { setError(e instanceof Error ? e.message : tx('Loading failed.', 'فشل التحميل.')); }
    finally { setLoading(false); }
  }, [currentRole, tx]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const addMovementPayoutEvidence = async (movementId: string, file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError(tx('Use JPG, PNG or PDF files up to 2 MB.', 'استخدم JPG أو PNG أو PDF بحجم لا يتجاوز 2 ميجابايت.'));
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setMovementPayoutEvidence(current => ({
      ...current,
      [movementId]: [...(current[movementId] ?? []), {
        id: crypto.randomUUID(),
        fileName: file.name,
        mimeType: file.type,
        dataUrl,
        uploadedAt: new Date().toISOString(),
        uploadedByUserId: '',
        uploadedByName: '',
      }].slice(0, 5),
    }));
  };

  const submitMovement = async () => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/financial-movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ movement: { ...movement, method: movement.movementType === 'bank_deposit' ? 'Bank Deposit' : movement.movementType === 'bank_transfer' ? 'Bank Transfer' : movement.method, amount: Number(movement.amount), evidence: [] } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Could not create request.', 'تعذر إنشاء الطلب.'));
      setShowMovement(false); setMovement({ movementType: 'expense', amount: '', currency: 'EGP', method: 'Cash', category: '', description: '', recipientName: '', referenceNumber: '', custodyAccountId: '', notes: '' }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Request failed.', 'فشل الطلب.')); }
    finally { setBusy(false); }
  };

  const submitPayroll = async () => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/payroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payroll: { ...salary, baseSalary: Number(salary.baseSalary), allowances: Number(salary.allowances), deductions: Number(salary.deductions), evidence: [] } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Could not prepare payroll.', 'تعذر إعداد الراتب.'));
      setShowPayroll(false); setSalary({ employeeId: '', employeeName: '', periodStart: TODAY_DATE, periodEnd: TODAY_DATE, baseSalary: '', allowances: '0', deductions: '0', currency: 'EGP', notes: '' }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Payroll request failed.', 'فشل طلب الراتب.')); }
    finally { setBusy(false); }
  };

  const transition = async (kind: 'movement' | 'payroll', id: string, status: 'approved' | 'rejected' | 'paid', paymentMethod?: FinancialPaymentMethod, evidence?: FinancialEvidence[]) => {
    setBusy(true); setError('');
    try {
      const endpoint = kind === 'movement' ? '/api/financial-movements' : '/api/payroll';
      const response = await apiFetch(endpoint + '/' + encodeURIComponent(id) + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, ...(paymentMethod ? { paymentMethod } : {}), ...(evidence?.length ? { evidence } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Status change failed.', 'تعذر تغيير الحالة.'));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Status change failed.', 'تعذر تغيير الحالة.')); }
    finally { setBusy(false); }
  };

  const approveRefund = async (item: RefundRequest) => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/refund-requests/' + encodeURIComponent(item.id) + '/approve', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok || !data.transaction) throw new Error(data.error || data.errorCode || tx('Refund approval failed.', 'تعذر اعتماد الاسترداد.'));
      await onRefundProcessed(data.transaction as PaymentTransaction);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : tx('Refund approval failed.', 'تعذر اعتماد الاسترداد.'));
    } finally { setBusy(false); }
  };

  const rejectRefund = async (item: RefundRequest) => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/refund-requests/' + encodeURIComponent(item.id) + '/reject', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: tx('Rejected by reviewing doctor after review.', 'رفض الطبيب الطلب بعد المراجعة.') }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.errorCode || tx('Refund rejection failed.', 'تعذر رفض الاسترداد.'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : tx('Refund rejection failed.', 'تعذر رفض الاسترداد.'));
    } finally { setBusy(false); }
  };

  const submitSettlement = async () => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/payment-settlements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settlement: { ...settlementForm, grossAmount: Number(settlementForm.grossAmount), fees: Number(settlementForm.fees), evidence: settlementEvidence, sourceTransactionIds: selectedSourceIds, sourceAllocationRefs: selectedSourceAllocationRefs } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.errorCode ?? tx('Could not save manual settlement.', 'تعذر حفظ التسوية اليدوية.'));
      setShowSettlement(false); setSettlementEvidence([]); setSelectedSourceIds([]); setSelectedSourceAllocationRefs([]); setSettlementForm({ method: 'InstaPay', currency: 'EGP', grossAmount: '', fees: '0', settlementDate: TODAY_DATE, referenceNumber: '', batchNumber: '', notes: '' }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Settlement save failed.', 'فشل حفظ التسوية.')); }
    finally { setBusy(false); }
  };

  const confirmSettlement = async (item: PaymentSettlement) => {
    const enteredAmount = receivedAmounts[item.id]?.trim();
    if (!enteredAmount) { setError(tx('Enter the actual amount received before confirming.', 'أدخل المبلغ المستلم فعليًا قبل التأكيد.')); return; }
    const receivedAmount = Number(enteredAmount);
    if (!Number.isFinite(receivedAmount) || receivedAmount < 0) { setError(tx('Enter a valid received amount.', 'أدخل المبلغ المستلم بشكل صحيح.')); return; }
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/payment-settlements/' + encodeURIComponent(item.id) + '/confirm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ receivedAmount, discrepancy: Math.abs(receivedAmount-item.netAmount)>0.009, bankReference: item.bankReference ?? item.referenceNumber, notes: item.notes, evidence: confirmationEvidence[item.id] ?? [] }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.errorCode ?? tx('Could not confirm settlement.', 'تعذر تأكيد التسوية.'));
      setConfirmationEvidence(v=>({...v,[item.id]:[]}));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Settlement confirmation failed.', 'فشل تأكيد التسوية.')); }
    finally { setBusy(false); }
  };

  const printSettlement = (item: PaymentSettlement) => {
    const popup = window.open('', '_blank', 'width=420,height=720');
    if (!popup) { setError(tx('Allow pop-ups to print the 80mm report.', 'اسمح بالنوافذ المنبثقة لطباعة تقرير 80mm.')); return; }
    const safe = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch] ?? ch));
    const method = item.method === 'Card' ? 'Visa / POS' : 'InstaPay';
    const status = item.status === 'settled' ? tx('Settled','تمت التسوية') : item.status === 'discrepancy' ? tx('Discrepancy','يوجد فرق') : tx('Awaiting confirmation','بانتظار التأكيد');
    popup.document.write(`<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${safe(tx('Settlement report','تقرير تسوية'))}</title><style>
      @page{size:80mm auto;margin:3mm}*{box-sizing:border-box}body{width:74mm;margin:0 auto;font:12px/1.55 Arial,sans-serif;color:#111}
      h1{font-size:16px;text-align:center;margin:0 0 8px}.muted{text-align:center;color:#555;font-size:10px}
      .line{border-top:1px dashed #555;margin:8px 0}.row{display:flex;justify-content:space-between;gap:8px;margin:4px 0}
      .row span:first-child{color:#444}.strong{font-weight:bold;font-size:14px}.foot{text-align:center;font-size:10px;margin-top:10px}
      </style></head><body><h1>${safe(tx('Settlement report','تقرير تسوية'))}</h1><div class="muted">Clinic OS · 80mm</div><div class="line"></div>
      <div class="row"><span>${safe(tx('Method','الطريقة'))}</span><b>${safe(method)}</b></div>
      <div class="row"><span>${safe(tx('Date','التاريخ'))}</span><b>${safe(item.settlementDate)}</b></div>
      <div class="row"><span>${safe(tx('Record ID','رقم السجل'))}</span><b>${safe(item.id)}</b></div>
      <div class="row"><span>${safe(tx('Reference','المرجع'))}</span><b>${safe(item.referenceNumber || '—')}</b></div>
      <div class="row"><span>${safe(tx('POS batch','دفعة POS'))}</span><b>${safe(item.batchNumber || '—')}</b></div>
      <div class="line"></div><div class="row"><span>${safe(tx('Gross collection','إجمالي التحصيل'))}</span><b>${safe(money(item.grossAmount,item.currency,locale))}</b></div>
      <div class="row"><span>${safe(tx('Fees','الرسوم'))}</span><b>${safe(money(item.fees,item.currency,locale))}</b></div>
      <div class="row strong"><span>${safe(tx('Expected net','الصافي المتوقع'))}</span><b>${safe(money(item.netAmount,item.currency,locale))}</b></div>
      <div class="line"></div><div class="row"><span>${safe(tx('Actually received','المبلغ المستلم فعليًا'))}</span><b>${item.receivedAmount === undefined ? '—' : safe(money(item.receivedAmount,item.currency,locale))}</b></div>
      <div class="row"><span>${safe(tx('Difference','الفرق'))}</span><b>${item.receivedAmount === undefined ? '—' : safe(money(item.receivedAmount-item.netAmount,item.currency,locale))}</b></div>
      <div class="row"><span>${safe(tx('Status','الحالة'))}</span><b>${safe(status)}</b></div>
      <div class="row"><span>${safe(tx('Recorded by','سجلها'))}</span><b>${safe(item.requestedByName)}</b></div>
      <div class="row"><span>${safe(tx('Confirmed by','أكدها'))}</span><b>${safe(item.receivedByName || '—')}</b></div>
      <div class="row"><span>${safe(tx('Evidence','المرفقات'))}</span><b>${item.evidence?.length || 0}</b></div>
      <div class="row"><span>${safe(tx('Linked receipts','إيصالات التحصيل المرتبطة'))}</span><b>${safe([...(item.sourceTransactionIds ?? []), ...(item.sourceAllocationRefs ?? []).map(ref => ref.transactionId + ' (' + ref.method + ': ' + ref.amount + ')')].join(', ') || '—')}</b></div>
      ${item.notes ? '<div class="line"></div><div>' + safe(item.notes) + '</div>' : ''}
      <div class="line"></div><div class="foot">${safe(tx('Printed copy — does not itself confirm receipt or bank deposit.','نسخة مطبوعة — لا تُعد بذاتها تأكيد استلام أو إيداع بنكي.'))}</div>
      <script>window.onload=()=>{window.print();};<\/script></body></html>`);
    popup.document.close();
  };

  const addConfirmationEvidence = async (itemId: string, file?: File) => {
    if (!file) return;
    if (!['image/jpeg','image/png','application/pdf'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError(tx('Use JPG, PNG or PDF files up to 2 MB.', 'استخدم JPG أو PNG أو PDF بحجم لا يتجاوز 2 ميجابايت.')); return;
    }
    const dataUrl = await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
    setConfirmationEvidence(v=>({...v,[itemId]:[...(v[itemId] ?? []),{id:crypto.randomUUID(),fileName:file.name,mimeType:file.type,dataUrl,uploadedAt:new Date().toISOString(),uploadedByUserId:'',uploadedByName:''}].slice(0,5)}));
  };

  const addSettlementEvidence = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg','image/png','application/pdf'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError(tx('Use JPG, PNG or PDF files up to 2 MB.', 'استخدم JPG أو PNG أو PDF بحجم لا يتجاوز 2 ميجابايت.')); return;
    }
    const dataUrl = await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
    setSettlementEvidence(items => [...items, { id: crypto.randomUUID(), fileName: file.name, mimeType: file.type, dataUrl, uploadedAt: new Date().toISOString(), uploadedByUserId: '', uploadedByName: '' }].slice(0,5));
  };

  const addRefundProof = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      setError(tx('Use JPG, PNG or WebP files up to 3 MB.', 'استخدم JPG أو PNG أو WebP بحجم لا يتجاوز 3 ميجابايت.'));
      return;
    }
    const dataUrl = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setRefundProof({ id: crypto.randomUUID(), fileName: file.name, mimeType: file.type, dataUrl, fileSize: `${(file.size / 1024).toFixed(0)} KB` });
  };

  const submitRefundRequest = async () => {
    const invoice = invoices.find(item => item.id === refundDraft.invoiceId);
    const amount = Number(refundDraft.amount);
    if (!invoice || !Number.isFinite(amount) || amount <= 0 || amount > invoice.paidAmount) {
      setError(tx('Select an invoice and enter a valid refundable amount.', 'اختر فاتورة وأدخل مبلغ استرداد صحيح.'));
      return;
    }
    if (refundDraft.refundChannel === 'InstaPay' && !refundProof?.dataUrl) {
      setError(tx('Attach InstaPay refund proof before submitting.', 'أرفق إثبات تحويل الاسترداد عبر InstaPay قبل الإرسال.'));
      return;
    }
    setBusy(true); setError('');
    try {
      const request = await onCreateRefundRequest({
        invoiceId: invoice.id,
        patientId: invoice.patientId,
        amount,
        refundChannel: refundDraft.refundChannel,
        linkedPaymentId: transactions.find(item => item.invoiceId === invoice.id && item.type === 'Payment')?.id,
        notes: refundDraft.notes,
        idempotencyKey: `refund-request:${invoice.id}:${Date.now()}`,
        proofAttachment: refundDraft.refundChannel === 'InstaPay' ? refundProof : undefined,
      });
      if (!request) throw new Error(tx('Refund request was not saved.', 'لم يتم حفظ طلب الاسترداد.'));
      setRefundDraft({ invoiceId: invoices.find(item => item.paidAmount > 0 && item.status !== 'Refunded')?.id ?? '', amount: '', refundChannel: 'Cash', notes: '' });
      setRefundProof(undefined);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : tx('Refund request failed.', 'فشل إرسال طلب الاسترداد.'));
    } finally { setBusy(false); }
  };

  const statusLabel = (status: string) => ({ pending: tx('Awaiting approval', 'بانتظار الاعتماد'), approved: tx('Approved – awaiting payout', 'معتمد – بانتظار الصرف'), paid: tx('Paid', 'تم الصرف'), processed: tx('Refund issued', 'تم صرف الاسترداد'), rejected: tx('Rejected', 'مرفوض'), cancelled: tx('Cancelled', 'ملغي'), draft: tx('Draft', 'مسودة') }[status] ?? status);
  const statusClass = (status: string) => status === 'approved' || status === 'paid' ? 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40' : status === 'rejected' || status === 'cancelled' ? 'text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950/40' : 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/40';
  const netPay = Math.max(0, Number(salary.baseSalary || 0) + Number(salary.allowances || 0) - Number(salary.deductions || 0));
  const sortedMovements = useMemo(() => [...movements].sort((a,b) => b.requestedAt.localeCompare(a.requestedAt)), [movements]);
  const sortedPayroll = useMemo(() => [...payroll].sort((a,b) => b.preparedAt.localeCompare(a.preparedAt)), [payroll]);

  return <section className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold text-ink">{tx('Financial operations', 'العمليات المالية')}</h2><p className="mt-1 text-sm text-ink-muted">{tx('Expenses, withdrawals and payroll with separate approval and payout steps.', 'المصروفات والسحوبات والرواتب مع فصل الاعتماد عن الصرف الفعلي.')}</p></div>
      <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm"><RefreshCw size={16}/>{tx('Refresh', 'تحديث')}</button>
    </div>
    {currentRole !== 'cashier' && <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {financialOverview.map(bucket=><article key={bucket.currency} className="rounded-xl border border-line p-3">
        <div className="mb-2 text-xs font-semibold text-ink-muted">{bucket.currency}</div>
        <div className="flex justify-between gap-2 text-sm"><span>{tx('Paid expenses','مصروفات مصروفة')}</span><b>{money(bucket.expenses,bucket.currency,locale)}</b></div>
        <div className="mt-1 flex justify-between gap-2 text-sm"><span>{tx('Withdrawals','سحوبات')}</span><b>{money(bucket.withdrawals,bucket.currency,locale)}</b></div>
        <div className="mt-1 flex justify-between gap-2 text-sm"><span>{tx('Paid payroll','رواتب مصروفة')}</span><b>{money(bucket.payroll,bucket.currency,locale)}</b></div>
        <div className="mt-2 border-t border-line pt-2 text-xs text-ink-muted">{tx('Pending approvals','اعتمادات معلقة')}: {bucket.pendingApprovals} · {tx('Pending settlements','تسويات معلقة')}: {bucket.pendingSettlements}</div>
      </article>)}
    </div>}
    <div className="mt-4 flex gap-2 border-b border-line">
      {currentRole !== 'cashier' && <button onClick={() => setTab('movements')} className={`px-4 py-2 text-sm font-semibold ${tab === 'movements' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('Expenses & withdrawals', 'المصروفات والسحوبات')}</button>}
      {['owner','admin','doctor','accountant','hr'].includes(currentRole) && <button onClick={() => setTab('payroll')} className={`px-4 py-2 text-sm font-semibold ${tab === 'payroll' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('Payroll', 'الرواتب')}</button>}
      {['owner','admin','doctor','accountant','receptionist'].includes(currentRole) && <button onClick={() => setTab('settlements')} className={`px-4 py-2 text-sm font-semibold ${tab === 'settlements' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('InstaPay & Visa (manual)', 'InstaPay وVisa (يدوي)')}</button>}
      {['owner','admin','doctor','cashier','receptionist'].includes(currentRole) && <button onClick={() => setTab('refunds')} className={`px-4 py-2 text-sm font-semibold ${tab === 'refunds' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('Refund approvals', 'اعتمادات الاسترداد')} ({refundRequests.filter(item => item.status === 'pending').length})</button>}
    </div>
    {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {tab === 'refunds' ? <div className="mt-4 space-y-3">
      {currentRole === 'cashier' && <div className="rounded-xl border border-line p-4 space-y-3">
        <h3 className="font-semibold text-ink">{tx('Submit refund request','إرسال طلب استرداد')}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">{tx('Invoice','الفاتورة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={refundDraft.invoiceId} onChange={e=>setRefundDraft(v=>({...v,invoiceId:e.target.value}))}>
            {invoices.filter(item=>item.paidAmount>0 && item.status!=='Refunded').map(item=><option key={item.id} value={item.id}>{item.invoiceNumber} · {item.paidAmount.toFixed(2)} {item.currency ?? 'EGP'}</option>)}
          </select></label>
          <label className="text-sm">{tx('Refund amount','مبلغ الاسترداد')}<input type="number" min="0.01" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={refundDraft.amount} onChange={e=>setRefundDraft(v=>({...v,amount:e.target.value}))}/></label>
          <label className="text-sm">{tx('Refund method','طريقة الاسترداد')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={refundDraft.refundChannel} onChange={e=>setRefundDraft(v=>({...v,refundChannel:e.target.value as RefundChannel}))}><option value="Cash">Cash</option><option value="InstaPay">InstaPay</option></select></label>
          {refundDraft.refundChannel === 'InstaPay' && <label className="text-sm">{tx('Transfer proof','إثبات التحويل')}<input type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-xs" onChange={e=>void addRefundProof(e.target.files?.[0])}/><span className="text-xs text-ink-muted">{refundProof?.fileName ?? tx('No file selected','لم يتم اختيار ملف')}</span></label>}
          <label className="text-sm sm:col-span-2">{tx('Reason / notes','سبب الاسترداد / ملاحظات')}<textarea className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" rows={2} value={refundDraft.notes} onChange={e=>setRefundDraft(v=>({...v,notes:e.target.value}))}/></label>
        </div>
        <div className="flex justify-end"><button disabled={busy || !refundDraft.invoiceId || !refundDraft.amount || !refundDraft.notes.trim()} onClick={()=>void submitRefundRequest()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx('Send to doctor for approval','إرسال للطبيب للاعتماد')}</button></div>
      </div>}
      <p className="text-sm text-ink-muted">{tx('Front desk submits the request; only the Owner or Doctor can approve and issue the refund. The original cashier drawer is adjusted for cash refunds.', 'الاستقبال يرسل الطلب؛ المالك أو الطبيب فقط يعتمد وينفذ الاسترداد. ويُخصم الاسترداد النقدي من درج الموظف الذي طلبه.')}</p>
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : refundRequests.length === 0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No refund requests.','لا توجد طلبات استرداد.')}</p> : refundRequests.map(item => <article key={item.id} className="rounded-xl border border-line p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="font-semibold text-ink">{item.id} · {item.invoiceId}</div>
            <div className="mt-1 text-xs text-ink-muted">{tx('Requested by','طلبه')}: {item.requestedByName} · {item.refundChannel} · {new Date(item.requestedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</div>
            {item.notes && <p className="mt-2 text-sm text-ink-muted">{item.notes}</p>}
            {item.proofAttachment && <p className="mt-1 text-xs text-ink-muted">{tx('Proof attached','تم إرفاق الإثبات')}: {item.proofAttachment.fileName}</p>}
            {item.reviewedByName && <p className="mt-1 text-xs text-ink-muted">{tx('Reviewed by','راجعه')}: {item.reviewedByName}</p>}
            {item.rejectionReason && <p className="mt-1 text-sm text-red-600">{item.rejectionReason}</p>}
            {item.processedTransactionId && <p className="mt-1 text-xs text-ink-muted">{tx('Refund receipt','إيصال الاسترداد')}: {item.processedTransactionId}</p>}
          </div>
          <div className="text-end"><div className="font-bold tabular-nums text-ink">{money(item.amount,item.currency,locale)}</div><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-xs ${statusClass(item.status === 'processed' ? 'paid' : item.status === 'rejected' ? 'rejected' : 'pending')}`}>{item.status}</span></div>
        </div>
        {canReview && item.status === 'pending' && <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => void approveRefund(item)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><CheckCircle2 size={14}/>{tx('Approve & issue refund','اعتماد وصرف الاسترداد')}</button>
          <button disabled={busy} onClick={() => void rejectRefund(item)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700"><XCircle size={14}/>{tx('Reject request','رفض الطلب')}</button>
        </div>}
      </article>)}
    </div> : tab === 'settlements' ? <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-ink-muted">{tx('Paper / manual workflow only. No bank, InstaPay or POS API connection.', 'إجراء ورقي/يدوي فقط. لا يوجد ربط مع البنك أو InstaPay أو جهاز POS.')}</p><button onClick={()=>setShowSettlement(v=>!v)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"><Plus size={16} className="inline"/> {tx('Record settlement','تسجيل تسوية')}</button></div>
      {showSettlement && <div className="mb-4 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
        <label className="text-sm">{tx('Method','الطريقة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.method} onChange={e=>{setSettlementForm(v=>({...v,method:e.target.value as PaymentSettlement['method']}));setSelectedSourceIds([]);setSelectedSourceAllocationRefs([]);}}><option value="InstaPay">InstaPay</option><option value="Card">Visa / POS</option></select></label>
        <label className="text-sm">{tx('Collection date','تاريخ التحصيل / التسوية')}<input type="date" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.settlementDate} onChange={e=>setSettlementForm(v=>({...v,settlementDate:e.target.value}))}/></label>
        <label className="text-sm">{tx('Gross amount','إجمالي المبلغ')}<input type="number" min="0.01" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.grossAmount} onChange={e=>setSettlementForm(v=>({...v,grossAmount:e.target.value}))}/></label>
        <label className="text-sm">{tx('Fees (if any)','الرسوم (إن وجدت)')}<input type="number" min="0" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.fees} onChange={e=>setSettlementForm(v=>({...v,fees:e.target.value}))}/></label>
        <label className="text-sm">{tx('Transfer / POS reference','مرجع التحويل / عملية POS')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.referenceNumber} onChange={e=>setSettlementForm(v=>({...v,referenceNumber:e.target.value}))}/></label>
        <label className="text-sm">{tx('POS batch number','رقم دفعة جهاز POS')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.batchNumber} onChange={e=>setSettlementForm(v=>({...v,batchNumber:e.target.value}))}/></label>
        <label className="text-sm">{tx('Currency','العملة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.currency} onChange={e=>{setSettlementForm(v=>({...v,currency:e.target.value}));setSelectedSourceIds([]);setSelectedSourceAllocationRefs([]);}}><option>EGP</option><option>USD</option></select></label>
        <label className="text-sm">{tx('Evidence (paper receipt / POS report)','الإثبات (إيصال ورقي / تقرير POS)')}<input type="file" accept="image/jpeg,image/png,application/pdf" className="mt-1 block w-full text-xs" onChange={e=>void addSettlementEvidence(e.target.files?.[0])}/><span className="text-xs text-ink-muted">{settlementEvidence.map(x=>x.fileName).join('، ')}</span></label>
        <div className="sm:col-span-2 rounded-lg border border-line p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{tx('Link original collections (optional)','ربط عمليات التحصيل الأصلية (اختياري)')}</b><span className="text-xs text-ink-muted">{tx('Selected total','إجمالي المحدد')}: {money(selectedSourceGross,settlementForm.currency,locale)}</span></div>
          <p className="mb-2 text-xs text-ink-muted">{tx('Select payments received by this method. Refunds and already reconciled payments are excluded. If you select transactions, their total must equal the gross settlement amount.','حدد المدفوعات التي استلمت بهذه الوسيلة. تُستبعد المرتجعات والمدفوعات التي تمت تسويتها سابقًا. عند الاختيار يجب أن يساوي مجموعها إجمالي التسوية.')}</p>
          <div className="max-h-44 space-y-2 overflow-y-auto">
            {eligibleSourceTransactions.length === 0 ? <p className="text-xs text-ink-muted">{tx('No unlinked matching collections. You can still enter a paper-only manual record.','لا توجد عمليات تحصيل مطابقة غير مرتبطة. يمكنك تسجيل التسوية الورقية يدويًا دون ربط.')}</p> : eligibleSourceTransactions.map(transaction => <label key={transaction.id} className="flex items-center justify-between gap-3 text-xs"><span className="flex min-w-0 items-center gap-2"><input type="checkbox" checked={transaction.method === 'Split' ? selectedSourceAllocationRefs.some(ref=>ref.transactionId===transaction.id && ref.method===settlementForm.method) : selectedSourceIds.includes(transaction.id)} onChange={e=>{if(transaction.method==='Split'){const amount=settlementAmountFor(transaction,settlementForm.method);setSelectedSourceAllocationRefs(refs=>e.target.checked?[...refs,{transactionId:transaction.id,method:settlementForm.method,amount}]:refs.filter(ref=>!(ref.transactionId===transaction.id && ref.method===settlementForm.method)));}else{setSelectedSourceIds(ids=>e.target.checked?[...ids,transaction.id]:ids.filter(id=>id!==transaction.id));}}}/><span className="truncate">{transaction.receiptNumber} · {transaction.date}</span></span><b>{money(settlementAmountFor(transaction,settlementForm.method),settlementForm.currency,locale)}</b></label>)}
          </div>
          {(selectedSourceIds.length>0 || selectedSourceAllocationRefs.length>0) && <button type="button" onClick={()=>setSettlementForm(v=>({...v,grossAmount:String(selectedSourceGross)}))} className="mt-2 rounded-lg border border-line px-3 py-1.5 text-xs">{tx('Use selected total as gross amount','استخدام إجمالي المحدد كإجمالي التحصيل')}</button>}
        </div>
        <label className="text-sm sm:col-span-2">{tx('Notes','ملاحظات')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={settlementForm.notes} onChange={e=>setSettlementForm(v=>({...v,notes:e.target.value}))}/></label>
        <div className="sm:col-span-2 flex items-center justify-between text-sm"><span>{tx('Expected net settlement','صافي التسوية المتوقع')}: <b>{money(Math.max(0,Number(settlementForm.grossAmount||0)-Number(settlementForm.fees||0)),settlementForm.currency,locale)}</b></span><button disabled={busy || Number(settlementForm.grossAmount)<=0 || Number(settlementForm.fees)<0 || Number(settlementForm.fees)>Number(settlementForm.grossAmount)} onClick={()=>void submitSettlement()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx('Save manual record','حفظ السجل اليدوي')}</button></div>
      </div>}
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : settlements.length===0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No manual settlements recorded.','لا توجد تسويات يدوية مسجلة.')}</p> : <div className="space-y-3">{settlements.map(item=><article key={item.id} className="rounded-xl border border-line p-4"><div className="flex flex-wrap justify-between gap-3"><div><b>{item.method==='Card'?'Visa / POS':'InstaPay'}</b><div className="mt-1 text-xs text-ink-muted">{item.settlementDate} · {item.requestedByName} · {item.referenceNumber || item.batchNumber || tx('No reference','بلا مرجع')}</div><div className="mt-1 text-xs text-ink-muted">{tx('Gross','الإجمالي')}: {money(item.grossAmount,item.currency,locale)} · {tx('Fees','الرسوم')}: {money(item.fees,item.currency,locale)} · {tx('Net expected','الصافي المتوقع')}: {money(item.netAmount,item.currency,locale)}</div>{item.evidence.length>0 && <div className="mt-1 text-xs text-emerald-700">{tx('Evidence attached','تم إرفاق الإثبات')}: {item.evidence.map(x=>x.fileName).join('، ')}</div>}</div><div className="text-end"><b>{item.status==='settled'?tx('Settled','تمت التسوية'):item.status==='discrepancy'?tx('Discrepancy','يوجد فرق'):tx('Awaiting doctor confirmation','بانتظار تأكيد الطبيب')}</b>{item.receivedAmount!==undefined && <><div className="text-sm">{tx('Received','المستلم')}: {money(item.receivedAmount,item.currency,locale)}</div><div className="text-xs text-ink-muted">{tx('Difference','الفرق')}: {money(item.receivedAmount-item.netAmount,item.currency,locale)}</div><div className="text-xs text-ink-muted">{tx('Confirmed by','أكدها')}: {item.receivedByName} · {item.receivedAt ? new Date(item.receivedAt).toLocaleString(locale==='ar'?'ar-EG':'en-GB') : ''}</div></>}<button onClick={()=>printSettlement(item)} className="mt-2 rounded-lg border border-line px-3 py-1.5 text-xs"><Printer size={14} className="inline"/> {tx('Print 80mm','طباعة 80mm')}</button></div></div>{auditLogs.filter(log=>log.entityType==='payment_settlement' && log.entityId===item.id).length>0 && <div className="mt-3 rounded-lg bg-canvas p-3"><div className="mb-2 text-xs font-semibold">{tx('Settlement audit trail','سجل تدقيق التسوية')}</div>{auditLogs.filter(log=>log.entityType==='payment_settlement' && log.entityId===item.id).map(log=><div key={log.id} className="flex flex-wrap justify-between gap-2 border-t border-line py-1.5 text-xs"><span>{log.summary} · {log.actor}</span><span className="text-ink-muted">{new Date(log.timestamp).toLocaleString(locale==='ar'?'ar-EG':'en-GB')}</span></div>)}</div>}{canReview && ['pending','requested','partially_settled'].includes(item.status) && <div className="mt-3 flex flex-wrap items-center gap-2"><input aria-label={tx('Received amount','المبلغ المستلم')} type="number" min="0" step="0.01" className="w-36 rounded-lg border border-line bg-canvas p-2 text-sm" value={receivedAmounts[item.id] ?? ''} placeholder={String(item.netAmount)} onChange={e=>setReceivedAmounts(v=>({...v,[item.id]:e.target.value}))}/><label className="text-xs">{tx('Attach bank / settlement proof','إرفاق إثبات البنك / التسوية')}<input type="file" accept="image/jpeg,image/png,application/pdf" className="mt-1 block w-44 text-xs" onChange={e=>void addConfirmationEvidence(item.id,e.target.files?.[0])}/><span className="text-ink-muted">{(confirmationEvidence[item.id] ?? []).map(file=>file.fileName).join('، ')}</span></label><button disabled={busy} onClick={()=>void confirmSettlement(item)} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">{tx('Confirm received amount','تأكيد المبلغ المستلم')}</button></div>}</article>)}</div>}
    </div> : tab === 'movements' ? <div className="mt-4">
      <div className="mb-3 flex justify-end"><button onClick={() => setShowMovement(v => !v)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"><Plus size={16}/>{tx('New expense / withdrawal', 'طلب مصروف / سحب')}</button></div>
      {showMovement && <div className="mb-4 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
        <label className="text-sm">{tx('Type', 'النوع')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.movementType} onChange={e=>{const movementType=e.target.value as typeof movement.movementType;setMovement(v=>({...v,movementType,method:movementType==='bank_deposit'?'Bank Deposit':movementType==='bank_transfer'?'Bank Transfer':v.method,custodyAccountId:movementType==='bank_deposit'||(['expense','withdrawal'].includes(movementType)&&v.method==='Cash')?v.custodyAccountId:''}));}}><option value="expense">{tx('Expense', 'مصروف')}</option><option value="withdrawal">{tx('Withdrawal', 'سحب')}</option><option value="bank_deposit">{tx('Bank deposit', 'إيداع بنكي')}</option><option value="bank_transfer">{tx('Bank transfer', 'تحويل بنكي')}</option></select></label>
        <label className="text-sm">{tx('Amount', 'المبلغ')}<input type="number" min="0.01" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.amount} onChange={e=>setMovement(v=>({...v,amount:e.target.value}))}/></label>
        <label className="text-sm">{tx('Category', 'التصنيف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.category} onChange={e=>setMovement(v=>({...v,category:e.target.value}))} placeholder={tx('Electricity, supplies…','كهرباء، مستلزمات…')}/></label>
        <label className="text-sm">{tx('Payment method', 'طريقة الدفع')}<select disabled={movement.movementType==='bank_deposit'||movement.movementType==='bank_transfer'} className="mt-1 w-full rounded-lg border border-line bg-canvas p-2 disabled:opacity-60" value={movement.method} onChange={e=>{const method=e.target.value as FinancialPaymentMethod;setMovement(v=>({...v,method,custodyAccountId:v.movementType==='bank_deposit'||(['expense','withdrawal'].includes(v.movementType)&&method==='Cash')?v.custodyAccountId:''}));}}>{methods.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
        <label className="text-sm sm:col-span-2">{tx('Description', 'الوصف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.description} onChange={e=>setMovement(v=>({...v,description:e.target.value}))}/></label>
        <label className="text-sm">{tx('Recipient / destination', 'المستلم / الجهة')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.recipientName} onChange={e=>setMovement(v=>({...v,recipientName:e.target.value}))} placeholder={tx('Bank, supplier or employee','بنك أو مورد أو موظف')}/></label>
        <label className="text-sm">{tx('Reference / transaction number', 'المرجع / رقم العملية')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.referenceNumber} onChange={e=>setMovement(v=>({...v,referenceNumber:e.target.value}))}/></label>
        {(movement.movementType === 'bank_deposit' || (['expense','withdrawal'].includes(movement.movementType) && movement.method === 'Cash')) && <label className="text-sm sm:col-span-2">{tx('Cash drawer / source', 'درج العهدة / مصدر النقد')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.custodyAccountId} onChange={e=>setMovement(v=>({...v,custodyAccountId:e.target.value}))}><option value="">{tx('Select an open cash drawer','اختر درج عهدة مفتوح')}</option>{custodyAccounts.filter(account=>account.status==='Open' && (account.currency ?? 'EGP')===movement.currency && (['owner','admin','doctor','accountant'].includes(currentRole) || account.employeeId===currentUserEmployeeId)).map(account=><option key={account.id} value={account.id}>{account.employeeName} · {money(computeCustodyReconciliation(account).expectedCash,account.currency ?? 'EGP',locale)}</option>)}</select><span className="mt-1 block text-xs text-ink-muted">{movement.movementType === 'bank_deposit' ? tx('The deposit reduces this drawer only after proof is attached and the payout is recorded.','سيتم خصم الإيداع من هذه العهدة بعد إرفاق الإثبات وتسجيل التنفيذ الفعلي.') : tx('Cash expenses and withdrawals reduce this drawer only after the payout is recorded.','سيتم خصم المصروفات والسحوبات النقدية من العهدة بعد تسجيل الصرف الفعلي.')}</span></label>}
        <label className="text-sm">{tx('Currency', 'العملة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.currency} onChange={e=>setMovement(v=>({...v,currency:e.target.value,custodyAccountId:''}))}><option>EGP</option><option>USD</option></select></label>
        <label className="text-sm">{tx('Notes', 'ملاحظات')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.notes} onChange={e=>setMovement(v=>({...v,notes:e.target.value}))}/></label>
        <div className="flex justify-end gap-2 sm:col-span-2"><button onClick={()=>setShowMovement(false)} className="rounded-lg border border-line px-4 py-2 text-sm">{tx('Cancel','إلغاء')}</button><button disabled={busy || !movement.amount || Number(movement.amount)<=0 || !movement.category.trim() || !movement.description.trim() || ((movement.movementType==='bank_deposit'||(['expense','withdrawal'].includes(movement.movementType)&&movement.method==='Cash')) && !movement.custodyAccountId)} onClick={()=>void submitMovement()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx('Submit for approval','إرسال للاعتماد')}</button></div>
      </div>}
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : sortedMovements.length === 0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No financial requests yet.','لا توجد طلبات مالية حتى الآن.')}</p> : <div className="space-y-3">{sortedMovements.map(item=><article key={item.id} className="rounded-xl border border-line p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-semibold text-ink">{item.category} · {item.description}</div><div className="mt-1 text-xs text-ink-muted">{item.movementType} · {item.method} · {tx('Requested by','طلبه')}: {item.requestedByName} · {new Date(item.requestedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</div>
                  {item.reviewedAt && <div className="mt-1 text-xs text-ink-muted">{tx('Reviewed by','راجعه')}: {item.reviewedByName} · {new Date(item.reviewedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</div>}
                  {item.paidAt && <div className="mt-1 text-xs text-emerald-700">{tx('Paid by','صرفه')}: {item.paidByName} · {new Date(item.paidAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</div>}
                  {(item.recipientName || item.referenceNumber) && <div className="mt-1 text-xs text-ink-muted">{item.recipientName ? `${tx('Recipient','المستلم')}: ${item.recipientName}` : ''}{item.recipientName && item.referenceNumber ? ' · ' : ''}{item.referenceNumber ? `${tx('Reference','المرجع')}: ${item.referenceNumber}` : ''}</div>}
                  {item.custodyAccountId && <div className="mt-1 text-xs text-ink-muted">{tx('Cash drawer','العهدة')}: {custodyAccounts.find(account=>account.id===item.custodyAccountId)?.employeeName ?? item.custodyAccountId}</div>}</div><div className="text-end"><div className="font-bold tabular-nums text-ink">{money(item.amount,item.currency,locale)}</div><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-xs ${statusClass(item.status)}`}>{statusLabel(item.status)}</span></div></div>{item.rejectionReason && <p className="mt-2 text-sm text-red-600">{item.rejectionReason}</p>}{item.evidence?.length>0 && <div className="mt-2 flex flex-wrap gap-2 text-xs">{item.evidence.map(file=><a key={file.id} href={file.dataUrl} download={file.fileName} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-2 py-1 text-primary underline">{tx('View proof','عرض الإثبات')}: {file.fileName}</a>)}</div>}<div className="mt-3 flex flex-wrap gap-2">{canReview && item.status==='pending' && <><button disabled={busy} onClick={()=>void transition('movement',item.id,'approved')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><CheckCircle2 size={14}/>{tx('Approve','اعتماد')}</button><button disabled={busy} onClick={()=>void transition('movement',item.id,'rejected')} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700"><XCircle size={14}/>{tx('Reject','رفض')}</button></>}{canPayMovement && item.status==='approved' && <>{['bank_deposit','bank_transfer'].includes(item.movementType) && <label className="cursor-pointer rounded-lg border border-line px-3 py-2 text-xs">{tx('Attach bank proof (JPG/PNG/PDF)','إرفاق إثبات البنك (JPG/PNG/PDF)')}<input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={e=>{void addMovementPayoutEvidence(item.id,e.target.files?.[0]);e.currentTarget.value='';}}/></label>}{(movementPayoutEvidence[item.id]?.length ?? 0)>0 && <span className="self-center text-xs text-ink-muted">{movementPayoutEvidence[item.id].length} {tx('proof file(s)','مرفق')}</span>}<button disabled={busy || (['bank_deposit','bank_transfer'].includes(item.movementType) && !(item.evidence?.length || movementPayoutEvidence[item.id]?.length))} onClick={()=>void transition('movement',item.id,'paid',undefined,movementPayoutEvidence[item.id])} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{tx('Record actual payout','تسجيل الصرف الفعلي')}</button></>}</div></article>)}</div>}
    </div> : <div className="mt-4">
      {canPreparePayroll && <div className="mb-3 flex justify-end"><button onClick={()=>setShowPayroll(v=>!v)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"><Plus size={16}/>{tx('Prepare payroll','إعداد راتب')}</button></div>}
      {showPayroll && <div className="mb-4 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
        <label className="text-sm">{tx('Employee ID','رقم الموظف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.employeeId} onChange={e=>setSalary(v=>({...v,employeeId:e.target.value}))}/></label>
        <label className="text-sm">{tx('Employee name','اسم الموظف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.employeeName} onChange={e=>setSalary(v=>({...v,employeeName:e.target.value}))}/></label>
        <label className="text-sm">{tx('Period start','بداية الفترة')}<input type="date" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.periodStart} onChange={e=>setSalary(v=>({...v,periodStart:e.target.value}))}/></label>
        <label className="text-sm">{tx('Period end','نهاية الفترة')}<input type="date" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.periodEnd} onChange={e=>setSalary(v=>({...v,periodEnd:e.target.value}))}/></label>
        {(['baseSalary','allowances','deductions'] as const).map(key=><label key={key} className="text-sm">{({baseSalary:tx('Base salary','الراتب الأساسي'),allowances:tx('Allowances','البدلات'),deductions:tx('Deductions','الخصومات')})[key]}<input type="number" min="0" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary[key]} onChange={e=>setSalary(v=>({...v,[key]:e.target.value}))}/></label>)}
        <label className="text-sm">{tx('Currency','العملة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.currency} onChange={e=>setSalary(v=>({...v,currency:e.target.value}))}><option>EGP</option><option>USD</option></select></label>
        <div className="rounded-lg bg-canvas p-3 text-sm"><span className="text-ink-muted">{tx('Net pay','صافي الراتب')}</span><div className="mt-1 text-lg font-bold">{money(netPay,salary.currency,locale)}</div></div>
        <label className="text-sm sm:col-span-2">{tx('Notes','ملاحظات')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={salary.notes} onChange={e=>setSalary(v=>({...v,notes:e.target.value}))}/></label>
        <div className="flex justify-end gap-2 sm:col-span-2"><button onClick={()=>setShowPayroll(false)} className="rounded-lg border border-line px-4 py-2 text-sm">{tx('Cancel','إلغاء')}</button><button disabled={busy || !salary.employeeId.trim() || !salary.employeeName.trim() || !salary.baseSalary || netPay<0} onClick={()=>void submitPayroll()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx('Send for doctor approval','إرسال لاعتماد الطبيب')}</button></div>
      </div>}
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : sortedPayroll.length===0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No payroll records yet.','لا توجد سجلات رواتب حتى الآن.')}</p> : <div className="space-y-3">{sortedPayroll.map(item=><article key={item.id} className="rounded-xl border border-line p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-semibold text-ink">{item.employeeName}</div><div className="mt-1 text-xs text-ink-muted">{item.employeeId} · {item.periodStart} – {item.periodEnd} · {tx('Prepared by','أعده')}: {item.preparedByName}</div>
                {item.approvedAt && <div className="mt-1 text-xs text-ink-muted">{tx('Approved by','اعتمده')}: {item.approvedByName} · {new Date(item.approvedAt).toLocaleString(locale==='ar'?'ar-EG':'en-GB')}</div>}<div className="mt-1 text-xs text-ink-muted">{tx('Base','أساسي')}: {money(item.baseSalary,item.currency,locale)} · {tx('Allowances','بدلات')}: {money(item.allowances,item.currency,locale)} · {tx('Deductions','خصومات')}: {money(item.deductions,item.currency,locale)}</div></div><div className="text-end"><div className="font-bold text-ink">{money(item.netPay,item.currency,locale)}</div><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-xs ${statusClass(item.status)}`}>{statusLabel(item.status)}</span></div></div><div className="mt-3 flex flex-wrap gap-2">{canReview && item.status==='pending' && <><button disabled={busy} onClick={()=>void transition('payroll',item.id,'approved')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">{tx('Approve','اعتماد')}</button><button disabled={busy} onClick={()=>void transition('payroll',item.id,'rejected')} className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">{tx('Reject','رفض')}</button></>}{canPayPayroll && item.status==='approved' && <><select aria-label={tx('Payroll payment method','طريقة صرف الراتب')} value={payMethod} onChange={e=>setPayMethod(e.target.value as FinancialPaymentMethod)} className="rounded-lg border border-line bg-canvas px-2 py-2 text-xs">{methods.map(m=><option key={m} value={m}>{m}</option>)}</select><button disabled={busy} onClick={()=>void transition('payroll',item.id,'paid',payMethod)} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{tx('Record actual payout','تسجيل الصرف الفعلي')}</button></>}{item.paidAt && <span className="text-xs text-ink-muted">{tx('Paid at','تاريخ الصرف')}: {new Date(item.paidAt).toLocaleString(locale==='ar'?'ar-EG':'en-GB')} · {item.paymentMethod}</span>}</div></article>)}</div>}
    </div>}
    <div className="mt-3 flex items-center gap-2 text-xs text-ink-muted"><Clock3 size={14}/>{tx('Approval does not move money. Only the recorded payout marks a request as paid.','الاعتماد لا يعني خروج الأموال؛ لا تُسجل العملية مدفوعة إلا بعد تسجيل الصرف الفعلي.')}</div>
  </section>;
}
