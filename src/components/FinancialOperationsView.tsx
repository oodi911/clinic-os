import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Plus, RefreshCw, XCircle } from 'lucide-react';
import type { FinancialMovement, FinancialPaymentMethod, PayrollRecord, UserRole } from '../types/clinic';
import { apiFetch } from '../services/apiClient';
import { useI18n } from '../i18n/I18nContext';

type Props = { currentRole: UserRole };
type Tab = 'movements' | 'payroll';

const methods: FinancialPaymentMethod[] = ['Cash', 'InstaPay', 'Card', 'Bank Transfer', 'Bank Deposit'];
const money = (n: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

export function FinancialOperationsView({ currentRole }: Props) {
  const { locale, tx } = useI18n();
  const [tab, setTab] = useState<Tab>('movements');
  const [movements, setMovements] = useState<FinancialMovement[]>([]);
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);\n  const [payMethod, setPayMethod] = useState<FinancialPaymentMethod>('Cash');
  const [error, setError] = useState('');
  const [showMovement, setShowMovement] = useState(false);
  const [showPayroll, setShowPayroll] = useState(false);
  const [movement, setMovement] = useState({ movementType: 'expense' as FinancialMovement['movementType'], amount: '', currency: 'EGP', method: 'Cash' as FinancialPaymentMethod, category: '', description: '', notes: '' });
  const [salary, setSalary] = useState({ employeeId: '', employeeName: '', periodStart: new Date().toISOString().slice(0, 10), periodEnd: new Date().toISOString().slice(0, 10), baseSalary: '', allowances: '0', deductions: '0', currency: 'EGP', notes: '' });
  const canReview = currentRole === 'owner' || currentRole === 'doctor';
  const canPay = canReview || currentRole === 'accountant';
  const canPreparePayroll = ['owner', 'admin', 'hr'].includes(currentRole);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const requests = await Promise.all([
        apiFetch('/api/financial-movements'),
        ['owner','admin','doctor','accountant','hr'].includes(currentRole) ? apiFetch('/api/payroll') : Promise.resolve(null),
      ]);
      for (const response of requests) if (response && !response.ok) throw new Error(tx('Could not load financial operations.', 'تعذر تحميل العمليات المالية.'));
      const movementData = await requests[0].json();
      setMovements(movementData.movements ?? []);
      if (requests[1]) { const data = await requests[1].json(); setPayroll(data.payroll ?? []); }
    } catch (e) { setError(e instanceof Error ? e.message : tx('Loading failed.', 'فشل التحميل.')); }
    finally { setLoading(false); }
  }, [currentRole, tx]);

  useEffect(() => { void load(); }, [load]);

  const submitMovement = async () => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/financial-movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ movement: { ...movement, amount: Number(movement.amount), evidence: [] } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Could not create request.', 'تعذر إنشاء الطلب.'));
      setShowMovement(false); setMovement({ movementType: 'expense', amount: '', currency: 'EGP', method: 'Cash', category: '', description: '', notes: '' }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Request failed.', 'فشل الطلب.')); }
    finally { setBusy(false); }
  };

  const submitPayroll = async () => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/payroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payroll: { ...salary, baseSalary: Number(salary.baseSalary), allowances: Number(salary.allowances), deductions: Number(salary.deductions), evidence: [] } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Could not prepare payroll.', 'تعذر إعداد الراتب.'));
      setShowPayroll(false); setSalary({ employeeId: '', employeeName: '', periodStart: new Date().toISOString().slice(0,10), periodEnd: new Date().toISOString().slice(0,10), baseSalary: '', allowances: '0', deductions: '0', currency: 'EGP', notes: '' }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Payroll request failed.', 'فشل طلب الراتب.')); }
    finally { setBusy(false); }
  };

  const transition = async (kind: 'movement' | 'payroll', id: string, status: 'approved' | 'rejected' | 'paid', paymentMethod?: FinancialPaymentMethod) => {
    setBusy(true); setError('');
    try {
      const endpoint = kind === 'movement' ? '/api/financial-movements' : '/api/payroll';
      const response = await apiFetch(endpoint + '/' + encodeURIComponent(id) + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, ...(paymentMethod ? { paymentMethod } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? tx('Status change failed.', 'تعذر تغيير الحالة.'));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : tx('Status change failed.', 'تعذر تغيير الحالة.')); }
    finally { setBusy(false); }
  };

  const statusLabel = (status: string) => ({ pending: tx('Awaiting approval', 'بانتظار الاعتماد'), approved: tx('Approved – awaiting payout', 'معتمد – بانتظار الصرف'), paid: tx('Paid', 'تم الصرف'), rejected: tx('Rejected', 'مرفوض'), cancelled: tx('Cancelled', 'ملغي'), draft: tx('Draft', 'مسودة') }[status] ?? status);
  const statusClass = (status: string) => status === 'approved' || status === 'paid' ? 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40' : status === 'rejected' || status === 'cancelled' ? 'text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950/40' : 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/40';
  const netPay = Math.max(0, Number(salary.baseSalary || 0) + Number(salary.allowances || 0) - Number(salary.deductions || 0));
  const sortedMovements = useMemo(() => [...movements].sort((a,b) => b.requestedAt.localeCompare(a.requestedAt)), [movements]);
  const sortedPayroll = useMemo(() => [...payroll].sort((a,b) => b.preparedAt.localeCompare(a.preparedAt)), [payroll]);

  return <section className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold text-ink">{tx('Financial operations', 'العمليات المالية')}</h2><p className="mt-1 text-sm text-ink-muted">{tx('Expenses, withdrawals and payroll with separate approval and payout steps.', 'المصروفات والسحوبات والرواتب مع فصل الاعتماد عن الصرف الفعلي.')}</p></div>
      <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm"><RefreshCw size={16}/>{tx('Refresh', 'تحديث')}</button>
    </div>
    <div className="mt-4 flex gap-2 border-b border-line">
      <button onClick={() => setTab('movements')} className={`px-4 py-2 text-sm font-semibold ${tab === 'movements' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('Expenses & withdrawals', 'المصروفات والسحوبات')}</button>
      {['owner','admin','doctor','accountant','hr'].includes(currentRole) && <button onClick={() => setTab('payroll')} className={`px-4 py-2 text-sm font-semibold ${tab === 'payroll' ? 'border-b-2 border-primary text-primary' : 'text-ink-muted'}`}>{tx('Payroll', 'الرواتب')}</button>}
    </div>
    {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {tab === 'movements' ? <div className="mt-4">
      <div className="mb-3 flex justify-end"><button onClick={() => setShowMovement(v => !v)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"><Plus size={16}/>{tx('New expense / withdrawal', 'طلب مصروف / سحب')}</button></div>
      {showMovement && <div className="mb-4 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
        <label className="text-sm">{tx('Type', 'النوع')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.movementType} onChange={e=>setMovement(v=>({...v,movementType:e.target.value as typeof v.movementType}))}><option value="expense">{tx('Expense', 'مصروف')}</option><option value="withdrawal">{tx('Withdrawal', 'سحب')}</option></select></label>
        <label className="text-sm">{tx('Amount', 'المبلغ')}<input type="number" min="0.01" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.amount} onChange={e=>setMovement(v=>({...v,amount:e.target.value}))}/></label>
        <label className="text-sm">{tx('Category', 'التصنيف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.category} onChange={e=>setMovement(v=>({...v,category:e.target.value}))} placeholder={tx('Electricity, supplies…','كهرباء، مستلزمات…')}/></label>
        <label className="text-sm">{tx('Payment method', 'طريقة الدفع')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.method} onChange={e=>setMovement(v=>({...v,method:e.target.value as FinancialPaymentMethod}))}>{methods.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
        <label className="text-sm sm:col-span-2">{tx('Description', 'الوصف')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.description} onChange={e=>setMovement(v=>({...v,description:e.target.value}))}/></label>
        <label className="text-sm">{tx('Currency', 'العملة')}<select className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.currency} onChange={e=>setMovement(v=>({...v,currency:e.target.value}))}><option>EGP</option><option>USD</option></select></label>
        <label className="text-sm">{tx('Notes', 'ملاحظات')}<input className="mt-1 w-full rounded-lg border border-line bg-canvas p-2" value={movement.notes} onChange={e=>setMovement(v=>({...v,notes:e.target.value}))}/></label>
        <div className="flex justify-end gap-2 sm:col-span-2"><button onClick={()=>setShowMovement(false)} className="rounded-lg border border-line px-4 py-2 text-sm">{tx('Cancel','إلغاء')}</button><button disabled={busy || !movement.amount || Number(movement.amount)<=0 || !movement.category.trim() || !movement.description.trim()} onClick={()=>void submitMovement()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx('Submit for approval','إرسال للاعتماد')}</button></div>
      </div>}
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : sortedMovements.length === 0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No financial requests yet.','لا توجد طلبات مالية حتى الآن.')}</p> : <div className="space-y-3">{sortedMovements.map(item=><article key={item.id} className="rounded-xl border border-line p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-semibold text-ink">{item.category} · {item.description}</div><div className="mt-1 text-xs text-ink-muted">{item.movementType} · {item.method} · {item.requestedByName} · {new Date(item.requestedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</div></div><div className="text-end"><div className="font-bold tabular-nums text-ink">{money(item.amount,item.currency,locale)}</div><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-xs ${statusClass(item.status)}`}>{statusLabel(item.status)}</span></div></div>{item.rejectionReason && <p className="mt-2 text-sm text-red-600">{item.rejectionReason}</p>}<div className="mt-3 flex flex-wrap gap-2">{canReview && item.status==='pending' && <><button disabled={busy} onClick={()=>void transition('movement',item.id,'approved')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><CheckCircle2 size={14}/>{tx('Approve','اعتماد')}</button><button disabled={busy} onClick={()=>void transition('movement',item.id,'rejected')} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700"><XCircle size={14}/>{tx('Reject','رفض')}</button></>}{canPay && item.status==='approved' && <button disabled={busy} onClick={()=>void transition('movement',item.id,'paid')} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{tx('Record actual payout','تسجيل الصرف الفعلي')}</button>}</div></article>)}</div>}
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
      {loading ? <p className="py-8 text-center text-sm text-ink-muted">{tx('Loading…','جارٍ التحميل…')}</p> : sortedPayroll.length===0 ? <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">{tx('No payroll records yet.','لا توجد سجلات رواتب حتى الآن.')}</p> : <div className="space-y-3">{sortedPayroll.map(item=><article key={item.id} className="rounded-xl border border-line p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-semibold text-ink">{item.employeeName}</div><div className="mt-1 text-xs text-ink-muted">{item.employeeId} · {item.periodStart} – {item.periodEnd}</div><div className="mt-1 text-xs text-ink-muted">{tx('Base','أساسي')}: {money(item.baseSalary,item.currency,locale)} · {tx('Allowances','بدلات')}: {money(item.allowances,item.currency,locale)} · {tx('Deductions','خصومات')}: {money(item.deductions,item.currency,locale)}</div></div><div className="text-end"><div className="font-bold text-ink">{money(item.netPay,item.currency,locale)}</div><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-xs ${statusClass(item.status)}`}>{statusLabel(item.status)}</span></div></div><div className="mt-3 flex flex-wrap gap-2">{canReview && item.status==='pending' && <><button disabled={busy} onClick={()=>void transition('payroll',item.id,'approved')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">{tx('Approve','اعتماد')}</button><button disabled={busy} onClick={()=>void transition('payroll',item.id,'rejected')} className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">{tx('Reject','رفض')}</button></>}{canPay && item.status==='approved' && <><select aria-label={tx('Payroll payment method','طريقة صرف الراتب')} value={payMethod} onChange={e=>setPayMethod(e.target.value as FinancialPaymentMethod)} className="rounded-lg border border-line bg-canvas px-2 py-2 text-xs">{methods.map(m=><option key={m} value={m}>{m}</option>)}</select><button disabled={busy} onClick={()=>void transition('payroll',item.id,'paid',payMethod)} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{tx('Record actual payout','تسجيل الصرف الفعلي')}</button></>}{item.paidAt && <span className="text-xs text-ink-muted">{tx('Paid at','تاريخ الصرف')}: {new Date(item.paidAt).toLocaleString(locale==='ar'?'ar-EG':'en-GB')} · {item.paymentMethod}</span>}</div></article>)}</div>}
    </div>}
    <div className="mt-3 flex items-center gap-2 text-xs text-ink-muted"><Clock3 size={14}/>{tx('Approval does not move money. Only the recorded payout marks a request as paid.','الاعتماد لا يعني خروج الأموال؛ لا تُسجل العملية مدفوعة إلا بعد تسجيل الصرف الفعلي.')}</div>
  </section>;
}
