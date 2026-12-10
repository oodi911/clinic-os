import { useMemo, useState, type FormEvent } from 'react';
import { Printer, Plus, ReceiptText, Smartphone, CreditCard, CheckCircle2, AlertCircle } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { formatCurrency } from '../utils/money';
import { TODAY_DATE } from '../data/clinicSeed';

type SettlementMethod = 'InstaPay' | 'Card';
type SettlementStatus = 'Pending' | 'Settled' | 'Discrepancy';

interface DemoSettlement {
  id: string;
  method: SettlementMethod;
  date: string;
  grossAmount: number;
  fees: number;
  netAmount: number;
  receivedAmount: number;
  referenceNumber: string;
  batchNumber: string;
  status: SettlementStatus;
  notes: string;
}

const DEMO_SETTLEMENTS: DemoSettlement[] = [
  {
    id: 'SET-2026-014',
    method: 'InstaPay',
    date: TODAY_DATE,
    grossAmount: 4850,
    fees: 0,
    netAmount: 4850,
    receivedAmount: 4850,
    referenceNumber: 'IP-78421963',
    batchNumber: 'IP-DAY-014',
    status: 'Settled',
    notes: 'Demo reconciliation record',
  },
  {
    id: 'SET-2026-015',
    method: 'Card',
    date: TODAY_DATE,
    grossAmount: 12600,
    fees: 252,
    netAmount: 12348,
    receivedAmount: 12348,
    referenceNumber: 'POS-662190',
    batchNumber: 'BATCH-1206',
    status: 'Settled',
    notes: 'Demo POS batch',
  },
  {
    id: 'SET-2026-016',
    method: 'InstaPay',
    date: TODAY_DATE,
    grossAmount: 3200,
    fees: 0,
    netAmount: 3200,
    receivedAmount: 0,
    referenceNumber: 'IP-78422018',
    batchNumber: 'IP-DAY-016',
    status: 'Pending',
    notes: 'Awaiting manual bank confirmation',
  },
];

export function PaymentSettlementsPanel() {
  const { locale } = useI18n();
  const isArabic = locale === 'ar';
  const [records, setRecords] = useState<DemoSettlement[]>(DEMO_SETTLEMENTS);
  const [formOpen, setFormOpen] = useState(false);
  const [method, setMethod] = useState<SettlementMethod>('InstaPay');
  const [gross, setGross] = useState('');
  const [fees, setFees] = useState('0');
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [batch, setBatch] = useState('');
  const [date, setDate] = useState(TODAY_DATE);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const netAmount = Math.max(0, (Number(gross) || 0) - (Number(fees) || 0));
  const totals = useMemo(() => records.reduce(
    (sum, item) => ({
      gross: sum.gross + item.grossAmount,
      fees: sum.fees + item.fees,
      net: sum.net + item.netAmount,
      received: sum.received + item.receivedAmount,
      pending: sum.pending + (item.status !== 'Settled' ? item.netAmount - item.receivedAmount : 0),
    }),
    { gross: 0, fees: 0, net: 0, received: 0, pending: 0 },
  ), [records]);

  const money = (value: number) => formatCurrency(value, 'EGP', locale);
  const tx = (en: string, ar: string) => isArabic ? ar : en;

  const addRecord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const grossValue = Number(gross);
    const feeValue = Number(fees);
    const receivedValue = Number(received || 0);
    if (!grossValue || grossValue <= 0 || feeValue < 0 || feeValue > grossValue) {
      setError(tx('Enter a valid gross amount and fees.', 'أدخل إجمالي تحصيل صحيحاً ورسومًا لا تتجاوز الإجمالي.'));
      return;
    }
    if (receivedValue < 0 || receivedValue > grossValue - feeValue) {
      setError(tx('Received amount must be between zero and the net amount.', 'المبلغ المستلم يجب أن يكون بين صفر وصافي المبلغ.'));
      return;
    }
    const net = grossValue - feeValue;
    const status: SettlementStatus = receivedValue === net ? 'Settled' : receivedValue > 0 ? 'Discrepancy' : 'Pending';
    const record: DemoSettlement = {
      id: `SET-${Date.now()}`,
      method,
      date,
      grossAmount: grossValue,
      fees: feeValue,
      netAmount: net,
      receivedAmount: receivedValue,
      referenceNumber: reference.trim(),
      batchNumber: batch.trim(),
      status,
      notes: notes.trim(),
    };
    setRecords(current => [record, ...current]);
    setGross('');
    setFees('0');
    setReceived('');
    setReference('');
    setBatch('');
    setNotes('');
    setError('');
    setFormOpen(false);
  };

  const statusLabel = (status: SettlementStatus) => {
    if (status === 'Settled') return tx('Settled', 'تمت التسوية');
    if (status === 'Discrepancy') return tx('Difference', 'يوجد فرق');
    return tx('Pending', 'قيد التسوية');
  };

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #settlement-print-area, #settlement-print-area * { visibility: visible !important; }
          #settlement-print-area { position: absolute; inset: 0 auto auto 0; width: 76mm; padding: 2mm; color: #000 !important; background: #fff !important; }
          #settlement-print-area .no-print { display: none !important; }
          #settlement-print-area table { width: 100%; font-size: 9px; }
          #settlement-print-area th, #settlement-print-area td { padding: 3px 1px; border-bottom: 1px solid #bbb; }
        }
      `}</style>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="typo-section-title text-ink dark:text-ink">{tx('Payment Settlements', 'تسويات المدفوعات')}</h3>
            <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">{tx('DEMO', 'تجريبي')}</span>
          </div>
          <p className="typo-helper mt-1 text-ink-muted">{tx('Manual reconciliation for InstaPay transfers and POS card batches.', 'مطابقة يدوية لتحويلات InstaPay ودفعات أجهزة نقاط البيع.')}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button type="button" onClick={() => window.print()} className="typo-btn inline-flex h-10 items-center gap-2 rounded-lg border border-line px-3 text-ink dark:text-ink">
            <Printer className="h-4 w-4" /> {tx('Print 80mm', 'طباعة 80 مم')}
          </button>
          <button type="button" onClick={() => setFormOpen(value => !value)} className="typo-btn inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover">
            <Plus className="h-4 w-4" /> {tx('New settlement', 'تسوية جديدة')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: tx('Gross collected', 'إجمالي التحصيل'), value: totals.gross },
          { label: tx('Total fees', 'إجمالي الرسوم'), value: totals.fees },
          { label: tx('Net expected', 'صافي المستحق'), value: totals.net },
          { label: tx('Received', 'المبلغ المستلم'), value: totals.received },
        ].map(item => (
          <div key={item.label} className="rounded-xl border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
            <p className="typo-helper text-ink-muted">{item.label}</p>
            <p className="typo-kpi mt-1 font-mono-data text-ink dark:text-ink">{money(item.value)}</p>
          </div>
        ))}
      </div>

      {totals.pending > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {tx('Outstanding settlement amount:', 'المبلغ المتبقي للتسوية:')} <strong className="font-mono-data">{money(totals.pending)}</strong>
        </div>
      )}

      {formOpen && (
        <form onSubmit={addRecord} className="no-print grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas p-4 dark:border-line dark:bg-canvas sm:grid-cols-2 xl:grid-cols-3">
          <label className="typo-label text-ink">{tx('Payment channel', 'وسيلة الدفع')}
            <select value={method} onChange={event => setMethod(event.target.value as SettlementMethod)} className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface">
              <option value="InstaPay">InstaPay</option><option value="Card">{tx('Visa / POS', 'فيزا / POS')}</option>
            </select>
          </label>
          <label className="typo-label text-ink">{tx('Settlement date', 'تاريخ التسوية')}
            <input type="date" value={date} onChange={event => setDate(event.target.value)} required className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink">{tx('Gross amount (EGP)', 'إجمالي التحصيل (ج.م)')}
            <input type="number" min="0.01" step="0.01" value={gross} onChange={event => setGross(event.target.value)} required className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink">{tx('Fees (EGP)', 'الرسوم (ج.م)')}
            <input type="number" min="0" step="0.01" value={fees} onChange={event => setFees(event.target.value)} required className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink">{tx('Net amount', 'صافي المبلغ')}
            <input value={money(netAmount)} readOnly className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-slate-100 px-3 dark:bg-slate-900" />
          </label>
          <label className="typo-label text-ink">{tx('Received amount (EGP)', 'المبلغ المستلم (ج.م)')}
            <input type="number" min="0" step="0.01" value={received} onChange={event => setReceived(event.target.value)} className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink">{tx('Transfer reference', 'مرجع التحويل')}
            <input value={reference} onChange={event => setReference(event.target.value)} className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink">{tx('POS batch / transfer batch', 'رقم دفعة POS / التحويل')}
            <input value={batch} onChange={event => setBatch(event.target.value)} className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          <label className="typo-label text-ink sm:col-span-2 xl:col-span-1">{tx('Notes', 'ملاحظات')}
            <input value={notes} onChange={event => setNotes(event.target.value)} className="typo-control mt-1 block h-10 w-full rounded-lg border border-line bg-white px-3 dark:bg-surface" />
          </label>
          {error && <p role="alert" className="text-sm text-danger sm:col-span-2 xl:col-span-3">{error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2 xl:col-span-3">
            <button type="button" onClick={() => { setFormOpen(false); setError(''); }} className="typo-btn h-10 rounded-lg border border-line px-4 text-ink dark:text-ink">{tx('Cancel', 'إلغاء')}</button>
            <button type="submit" className="typo-btn h-10 rounded-lg bg-primary px-4 text-white">{tx('Save demo record', 'حفظ سجل تجريبي')}</button>
          </div>
        </form>
      )}

      <div id="settlement-print-area" className="overflow-hidden rounded-xl border border-line dark:border-line">
        <div className="flex items-center justify-between gap-3 border-b border-line p-4 dark:border-line">
          <div>
            <h4 className="typo-section-title text-ink dark:text-ink">{tx('Settlement register', 'سجل التسويات')}</h4>
            <p className="typo-helper mt-1 text-ink-muted">{tx('Manual records · EGP', 'سجلات يدوية · الجنيه المصري')}</p>
          </div>
          <ReceiptText className="no-print h-5 w-5 text-ink-muted" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-start">
            <thead className="bg-canvas text-ink-muted dark:bg-canvas">
              <tr className="typo-helper">
                <th className="p-3">{tx('Date / Ref', 'التاريخ / المرجع')}</th>
                <th className="p-3">{tx('Channel', 'الوسيلة')}</th>
                <th className="p-3 text-end">{tx('Gross', 'الإجمالي')}</th>
                <th className="p-3 text-end">{tx('Fees', 'الرسوم')}</th>
                <th className="p-3 text-end">{tx('Net', 'الصافي')}</th>
                <th className="p-3 text-end">{tx('Received', 'المستلم')}</th>
                <th className="p-3">{tx('Status', 'الحالة')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map(record => (
                <tr key={record.id} className="border-t border-line text-sm dark:border-line">
                  <td className="p-3"><span className="block font-mono-data text-xs">{record.date}</span><span className="text-xs text-ink-muted">{record.referenceNumber || record.batchNumber || '—'}</span></td>
                  <td className="p-3"><span className="inline-flex items-center gap-1.5">{record.method === 'InstaPay' ? <Smartphone className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}{record.method === 'Card' ? 'Visa / POS' : 'InstaPay'}</span></td>
                  <td className="p-3 text-end font-mono-data">{money(record.grossAmount)}</td>
                  <td className="p-3 text-end font-mono-data">{money(record.fees)}</td>
                  <td className="p-3 text-end font-mono-data font-semibold">{money(record.netAmount)}</td>
                  <td className="p-3 text-end font-mono-data">{money(record.receivedAmount)}</td>
                  <td className="p-3"><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${record.status === 'Settled' ? 'bg-success-bg text-success-text' : record.status === 'Pending' ? 'bg-warning/10 text-warning' : 'bg-danger/10 text-danger'}`}>{record.status === 'Settled' && <CheckCircle2 className="h-3 w-3" />}{statusLabel(record.status)}</span></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-line bg-canvas font-semibold dark:border-line dark:bg-canvas">
              <tr><td className="p-3" colSpan={2}>{tx('Total', 'الإجمالي')}</td><td className="p-3 text-end font-mono-data">{money(totals.gross)}</td><td className="p-3 text-end font-mono-data">{money(totals.fees)}</td><td className="p-3 text-end font-mono-data">{money(totals.net)}</td><td className="p-3 text-end font-mono-data">{money(totals.received)}</td><td /></tr>
            </tfoot>
          </table>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2 border-t border-line p-3 text-xs text-ink-muted dark:border-line">
          <span>{tx('Demo data only. Records are kept in this screen session and are not written to clinic storage.', 'بيانات تجريبية فقط. تُحفظ السجلات خلال جلسة الشاشة ولا تُكتب في تخزين العيادة.')}</span>
        </div>
      </div>
    </div>
  );
}
