import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Lock, Wallet, X } from 'lucide-react';
import {
  AuthUser,
  CashCustodyAccount,
  CashHandover,
  ClinicEmployee,
  PaymentTransaction,
  CurrencyCode,
  UserRole,
} from '../types/clinic';
import {
  canCloseCustody,
  computeCustodyReconciliation,
  findActiveOpenCustodyAccount,
  resolveCustodyCurrency,
  validateHandoverInput,
  ValidationErrors,
} from '../utils/clinicLogic';
import {
  formatCurrency,
  formatCurrency as formatCurrencyAmount,
  fromCents,
  toCents,
} from '../utils/money';
import { TODAY_DATE } from '../data/clinicSeed';
import { createEntityId } from '../utils/syncEngine';
import { useI18n } from '../i18n/I18nContext';
import { translateEmployeeRole } from '../i18n/translations';

interface CashCustodyViewProps {
  currentRole: UserRole;
  currentUser: AuthUser;
  accounts: CashCustodyAccount[];
  handovers: CashHandover[];
  transactions: PaymentTransaction[];
  employees: ClinicEmployee[];
  activeCurrency?: CurrencyCode;
  onOpenCustodyDrawer: (
    openingBalance: number,
    currency?: CurrencyCode
  ) => Promise<void>;
  onRecordHandover: (handover: CashHandover) => Promise<boolean>;
  onCloseEmployeeCustody: (
    accountId: string,
    actualCountedCash: number
  ) => Promise<boolean>;
}

export function CashCustodyView({
  currentRole,
  currentUser,
  accounts,
  handovers,
  transactions,
  employees,
  activeCurrency = 'EGP',
  onOpenCustodyDrawer,
  onRecordHandover,
  onCloseEmployeeCustody,
}: CashCustodyViewProps) {
  const { locale, tx } = useI18n();
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [openDrawerModalOpen, setOpenDrawerModalOpen] = useState(false);
  const [openingFloatInput, setOpeningFloatInput] = useState(
    activeCurrency === 'EGP' ? '1000.00' : '150.00'
  );
  const [openingCurrency, setOpeningCurrency] = useState<CurrencyCode>(activeCurrency);
  const [closingTarget, setClosingTarget] = useState<CashCustodyAccount | null>(
    null
  );
  const [actualCountInput, setActualCountInput] = useState('');
  const [closingError, setClosingError] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const [hoForm, setHoForm] = useState({
    fromEmployeeId: currentUser.employeeId ?? employees[0]?.id ?? '',
    toEmployeeId:
      employees.find((e) => e.id !== (currentUser.employeeId ?? employees[0]?.id))
        ?.id ??
      employees[1]?.id ??
      '',
    currency: 'EGP' as CurrencyCode,
    amount: '',
    actualAmount: '',
    notes: '',
  });
  const [hoErrors, setHoErrors] = useState<ValidationErrors>({});

  const dailyCollectionsByMethod = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of transactions) {
      if (transaction.type !== 'Payment' || transaction.date !== TODAY_DATE) continue;
      const allocations = transaction.allocations?.length
        ? transaction.allocations
        : [{ methodCode: String(transaction.method), amount: transaction.amount }];
      for (const allocation of allocations) {
        const key = allocation.methodCode || 'Other';
        totals.set(key, (totals.get(key) ?? 0) + toCents(allocation.amount));
      }
    }
    return [...totals.entries()]
      .map(([method, cents]) => ({ method, amount: fromCents(cents) }))
      .sort((left, right) => right.amount - left.amount);
  }, [transactions]);

  const dailyCollectionsTotal = fromCents(
    dailyCollectionsByMethod.reduce((sum, item) => sum + toCents(item.amount), 0)
  );

  const allowClose = canCloseCustody(currentRole);

  const myOpenEgpDrawer = useMemo(
    () => findActiveOpenCustodyAccount(accounts, currentUser.employeeId, 'EGP'),
    [accounts, currentUser.employeeId]
  );

  const myOpenUsdDrawer = useMemo(
    () => findActiveOpenCustodyAccount(accounts, currentUser.employeeId, 'USD'),
    [accounts, currentUser.employeeId]
  );

  const senderOpenDrawer = useMemo(
    () =>
      findActiveOpenCustodyAccount(
        accounts,
        hoForm.fromEmployeeId,
        hoForm.currency
      ) ?? findActiveOpenCustodyAccount(accounts, hoForm.fromEmployeeId),
    [accounts, hoForm.fromEmployeeId, hoForm.currency]
  );

  const senderAvailableCash = senderOpenDrawer
    ? computeCustodyReconciliation(senderOpenDrawer).expectedCash
    : undefined;

  // Segregated Currency Totals (EGP Active vs USD Legacy — never summed across currencies)
  const currencySummaries = useMemo(() => {
    const computeFor = (curr: CurrencyCode) => {
      const list = accounts.filter((a) => resolveCustodyCurrency(a.currency) === curr);
      const opening = fromCents(list.reduce((s, a) => s + toCents(a.openingBalance), 0));
      const collections = fromCents(list.reduce((s, a) => s + toCents(a.cashCollections), 0));
      const refunds = fromCents(list.reduce((s, a) => s + toCents(a.cashRefunds ?? 0), 0));
      const bankDeposits = fromCents(list.reduce((s, a) => s + toCents(a.cashDepositedToBank ?? 0), 0));
      const cashOtherOutflows = fromCents(list.reduce((s, a) => s + toCents(a.cashOtherOutflows ?? 0), 0));
      const handedOver = fromCents(list.reduce((s, a) => s + toCents(a.cashHandedOver), 0));
      const expected = fromCents(
        list.reduce(
          (s, a) => s + toCents(computeCustodyReconciliation(a).expectedCash),
          0
        )
      );
      return {
        currency: curr,
        drawerCount: list.length,
        opening,
        collections,
        refunds,
        bankDeposits,
        cashOtherOutflows,
        handedOver,
        expected,
      };
    };
    return {
      EGP: computeFor('EGP'),
      USD: computeFor('USD'),
    };
  }, [accounts]);

  const handleOpenDrawerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const floatNum = Math.max(0, fromCents(toCents(openingFloatInput || '0')));
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await onOpenCustodyDrawer(floatNum, openingCurrency);
      setOpenDrawerModalOpen(false);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tx('Unable to open cash drawer.', 'تعذر فتح درج العهدة.')
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleHandoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const activeCurr: CurrencyCode = senderOpenDrawer?.currency ?? hoForm.currency;
    const errs = validateHandoverInput(
      {
        fromEmployeeId: hoForm.fromEmployeeId,
        toEmployeeId: hoForm.toEmployeeId,
        amount: hoForm.amount,
        actualAmount: hoForm.actualAmount,
        availableExpectedCash: senderAvailableCash,
      },
      locale
    );
    if (!senderOpenDrawer) {
      errs.fromEmployeeId = tx(
        `Handing-over employee must have an active Open ${hoForm.currency} shift drawer.`,
        `يجب أن يكون لدى الموظف المسلّم درج مناوبة مفتوح بعملة ${hoForm.currency}.`
      );
    }
    if (Object.keys(errs).length > 0) {
      setHoErrors(errs);
      return;
    }

    const fromEmp = employees.find((emp) => emp.id === hoForm.fromEmployeeId);
    const toEmp = employees.find((emp) => emp.id === hoForm.toEmployeeId);
    const expected = fromCents(toCents(hoForm.amount));
    const actual = fromCents(toCents(hoForm.actualAmount));
    const variance = fromCents(toCents(actual) - toCents(expected));

    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const ok = await onRecordHandover({
        id: createEntityId('ho'),
        currency: activeCurr,
        fromEmployeeId: hoForm.fromEmployeeId,
        fromEmployeeName: fromEmp?.name ?? 'Employee',
        toEmployeeId: hoForm.toEmployeeId,
        toEmployeeName: toEmp?.name ?? 'Receiving Staff',
        amount: expected,
        expectedAmount: expected,
        actualAmount: actual,
        variance,
        timestamp: new Date().toTimeString().slice(0, 5),
        date: TODAY_DATE,
        notes: hoForm.notes.trim() || 'Shift cash custody handover.',
      });
      if (ok) {
        setHandoverModalOpen(false);
        setHoForm({
          ...hoForm,
          amount: '',
          actualAmount: '',
          notes: '',
        });
        setHoErrors({});
      } else {
        setActionError(
          tx(
            'Cash handover could not be committed. Check drawer balance and try again.',
            'تعذر تسجيل تسليم العهدة. تحقق من رصيد الدرج وأعد المحاولة.'
          )
        );
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleCloseCustodySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingTarget || !allowClose || busyRef.current) return;
    const countedCents = toCents(actualCountInput);
    if (
      actualCountInput.trim() === '' ||
      Number.isNaN(Number(actualCountInput)) ||
      countedCents < 0
    ) {
      setClosingError(
        tx(
          'Enter a valid counted cash amount.',
          'أدخل المبلغ النقدي المعدود بشكل صحيح.'
        )
      );
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setClosingError('');
    try {
      const ok = await onCloseEmployeeCustody(
        closingTarget.id,
        fromCents(countedCents)
      );
      if (ok) {
        setClosingTarget(null);
        setActualCountInput('');
      } else {
        setClosingError(
          tx(
            'Only Owner/Admin is authorized to close a cash custody drawer.',
            'إغلاق العهدة النقدية مقتصر على المالك / المدير فقط.'
          )
        );
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const egpSummary = currencySummaries.EGP;
  const usdSummary = currencySummaries.USD;

  return (
    <div className="space-y-6">
      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger-line bg-danger-bg px-4 py-3 typo-label text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Active EGP Custody Summary Strip */}
      <section
        aria-label={tx('Active EGP cash custody summary', 'ملخص العهدة النقدية النشطة بالجنيه المصري')}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="typo-section-title text-ink dark:text-ink">
            {tx('Active Shift Custody (EGP)', 'العهدة النقدية النشطة (ج.م)')}
          </h2>
          <span className="typo-label rounded border border-line-strong bg-success-bg px-2.5 py-0.5 font-semibold text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text">
            {tx('Primary Currency: EGP', 'العملة الأساسية: جنيه مصري')}
          </span>
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {tx('Opening EGP Balance', 'الرصيد الافتتاحي (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-ink dark:text-ink">
              {formatCurrency(egpSummary.opening, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-ink-muted dark:text-ink-muted">
              {tx(`${egpSummary.drawerCount} EGP drawer(s)`, `${egpSummary.drawerCount} درج عهدة ج.م`)}
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {tx('EGP Cash Collections', 'التحصيلات النقدية (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-accent-text dark:text-accent-text">
              +{formatCurrency(egpSummary.collections, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-danger dark:text-danger">
              {tx('Cash Refunds:', 'استردادات نقدية:')}{' '}
              <span className="font-mono-data ltr-isolate">
                -{formatCurrencyAmount(egpSummary.refunds, 'EGP', locale)}
              </span>
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {tx('EGP Cash Handed Over', 'النقدية المسلّمة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-ink dark:text-ink">
              {formatCurrencyAmount(egpSummary.handedOver, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-ink-muted dark:text-ink-muted">
              {tx(
                `${handovers.filter((h) => (h.currency ?? 'USD') === 'EGP').length} EGP transfer(s)`,
                `${handovers.filter((h) => (h.currency ?? 'USD') === 'EGP').length} تسليمات بالجنيه`
              )}
            </span>
            <span className="typo-helper mt-1 block text-info dark:text-info">
              {tx('Bank deposits:', 'الإيداعات البنكية:')} -{formatCurrencyAmount(egpSummary.bankDeposits, 'EGP', locale)}
            </span>
            <span className="typo-helper mt-1 block text-danger dark:text-danger">
              {tx('Cash expenses / withdrawals:', 'المصروفات / السحوبات النقدية:')} -{formatCurrencyAmount(egpSummary.cashOtherOutflows, 'EGP', locale)}
            </span>
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {tx('Expected EGP in Custody', 'النقد المتوقع بالعهدة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-ink dark:text-ink">
              {formatCurrencyAmount(egpSummary.expected, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-ink-muted dark:text-ink-muted">
              {tx('Only Cash-custody allocations add here', 'تتأثر فقط بالمدفوعات النقدية')}
            </span>
          </div>
        </div>

        <section className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="typo-label font-semibold text-ink dark:text-ink">
                {tx("Today's collections by payment method", 'تحصيلات اليوم حسب وسيلة الدفع')}
              </h3>
              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                {tx('Payment totals are shown separately from cash physically held in the drawer.', 'تظهر التحصيلات منفصلة عن النقد الموجود فعليًا في درج العهدة.')}
              </p>
            </div>
            <strong className="typo-kpi font-mono-data text-ink dark:text-ink">
              {formatCurrency(dailyCollectionsTotal, activeCurrency, locale)}
            </strong>
          </div>
          {dailyCollectionsByMethod.length > 0 ? (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {dailyCollectionsByMethod.map((item) => (
                <div key={item.method} className="rounded-lg bg-canvas px-3 py-2 dark:bg-canvas">
                  <span className="typo-helper text-ink-muted dark:text-ink-muted">{item.method}</span>
                  <div className="typo-label mt-1 font-semibold font-mono-data text-ink dark:text-ink">
                    {formatCurrency(item.amount, activeCurrency, locale)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="typo-helper mt-3 text-ink-muted dark:text-ink-muted">
              {tx('No collections recorded for today.', 'لا توجد تحصيلات مسجلة لهذا اليوم.')}
            </p>
          )}
        </section>

        {/* Segregated Legacy USD Custody Strip (Never mixed into EGP totals) */}
        {usdSummary.drawerCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-3 dark:border-line dark:bg-canvas">
            <div className="flex items-center gap-2">
              <span className="typo-label rounded border border-line-strong bg-white px-2 py-0.5 font-semibold text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted">
                USD {tx('Legacy Historical', 'رصيد تاريخي')}
              </span>
              <span className="typo-helper text-ink-muted dark:text-ink-muted">
                {tx(
                  'Pre-migration USD custody drawers are kept segregated without currency conversion:',
                  'يتم فصل عهد الدولار التاريخية بوضوح دون تحويل عملة:'
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 typo-label font-mono-data ltr-isolate text-ink dark:text-ink">
              <span>
                {tx('Opening:', 'افتتاحي:')} {formatCurrencyAmount(usdSummary.opening, 'USD', locale)}
              </span>
              <span>
                {tx('Collections:', 'تحصيل:')} +{formatCurrencyAmount(usdSummary.collections, 'USD', locale)}
              </span>
              <span className="font-bold text-accent-text dark:text-accent-text">
                {tx('Expected:', 'المتوقع:')} {formatCurrencyAmount(usdSummary.expected, 'USD', locale)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Employee Cash Custody Table */}
      <section className="min-w-0 rounded-xl border border-line bg-white dark:border-line dark:bg-surface">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div>
            <h2 className="typo-section-title text-ink dark:text-ink">
              {tx(
                'Employee Cash Custody & Daily Closing',
                'عهد الموظفين النقدية والإغلاق اليومي'
              )}
            </h2>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
              {tx(
                'Expected = Opening + Collections + Received Handovers − Cash Refunds − Handed Over (Owner & Admin may close)',
                'المتوقع = الافتتاحي + التحصيلات + المستلم − الاستردادات النقدية − المسلّم (الإغلاق للمالك والمدير)'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(!myOpenEgpDrawer || !myOpenUsdDrawer) && currentUser.employeeId && (
              <button
                type="button"
                data-testid="open-shift-drawer-btn"
                onClick={() => {
                  const defaultCurr: CurrencyCode = !myOpenEgpDrawer ? 'EGP' : 'USD';
                  setOpeningCurrency(defaultCurr);
                  setOpeningFloatInput(defaultCurr === 'EGP' ? '1000.00' : '150.00');
                  setOpenDrawerModalOpen(true);
                }}
                className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg border border-primary bg-white px-4 text-primary hover:bg-success-bg whitespace-nowrap shrink-0 dark:bg-canvas dark:text-accent-text"
              >
                <Wallet className="h-4 w-4" />
                <span>{tx('Open Shift Drawer', 'فتح درج مناوبة')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setHandoverModalOpen(true)}
              className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover whitespace-nowrap shrink-0"
            >
              <ArrowRightLeft className="h-4 w-4" />
              <span>{tx('Record Cash Handover', 'تسجيل تسليم عهدة نقدية')}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="typo-label border-b border-line bg-canvas/70 text-ink-muted dark:border-line dark:bg-canvas/60 dark:text-ink-muted">
                <th className="py-3 ps-5 pe-3 text-start font-medium">{tx('Employee', 'الموظف')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Currency', 'العملة')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Opening', 'الافتتاحي')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Collections', 'التحصيلات')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Received H/O', 'مستلم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Cash Refunds', 'استرداد نقدي')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Bank Deposits', 'الإيداعات البنكية')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Cash Expenses / Withdrawals', 'المصروفات / السحوبات النقدية')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Handed Over', 'المسلّم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Expected Cash', 'النقد المتوقع')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Reconciliation', 'التسوية')}</th>
                <th className="py-3 ps-3 pe-5 text-end font-medium">{tx('Daily Closing', 'الإغلاق اليومي')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line dark:divide-line">
              {accounts.map((acc) => {
                const curr: CurrencyCode = acc.currency ?? 'USD';
                const recon = computeCustodyReconciliation(acc);
                return (
                  <tr
                    key={acc.id}
                    className="typo-body hover:bg-canvas dark:hover:bg-surface-elevated/50"
                  >
                    <td className="py-3.5 ps-5 pe-3">
                      <div className="font-medium text-ink dark:text-ink">
                        {acc.employeeName}
                      </div>
                      <div className="typo-helper text-ink-muted dark:text-ink-muted">
                        {translateEmployeeRole(acc.role, locale)}
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`typo-label inline-flex rounded border px-2 py-0.5 font-mono-data font-semibold ${
                          curr === 'EGP'
                            ? 'border-line-strong bg-success-bg text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text'
                            : 'border-line-strong bg-canvas text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted'
                        }`}
                      >
                        {curr === 'USD' ? 'USD (Legacy)' : 'EGP'}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {formatCurrencyAmount(acc.openingBalance, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-accent-text dark:text-accent-text">
                      <span className="ltr-isolate">
                        +{formatCurrencyAmount(acc.cashCollections, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-info dark:text-info">
                      <span className="ltr-isolate">
                        +{formatCurrencyAmount(acc.cashReceivedFromHandover ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-danger dark:text-danger">
                      <span className="ltr-isolate">
                        -{formatCurrencyAmount(acc.cashRefunds ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-info dark:text-info">
                      <span className="ltr-isolate">
                        -{formatCurrencyAmount(acc.cashDepositedToBank ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-danger dark:text-danger">
                      <span className="ltr-isolate">
                        -{formatCurrencyAmount(acc.cashOtherOutflows ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-ink-muted dark:text-ink-muted">
                      <span className="ltr-isolate">
                        -{formatCurrencyAmount(acc.cashHandedOver, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data font-semibold text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {formatCurrencyAmount(recon.expectedCash, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      {recon.reconciliationState === 'Pending' && (
                        <span className="typo-label rounded border border-warning-line bg-warning-bg px-2 py-0.5 font-semibold text-warning dark:bg-warning-bg dark:text-warning">
                          {tx('Open Shift', 'مناوبة مفتوحة')}
                        </span>
                      )}
                      {recon.reconciliationState === 'Balanced' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded border border-line-strong bg-success-bg px-2 py-0.5 font-semibold text-accent-text dark:bg-success-bg dark:text-accent-text">
                          <span>{tx('Balanced', 'متطابق')}</span>
                        </span>
                      )}
                      {recon.reconciliationState === 'Surplus' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded border border-info-line bg-info-bg px-2 py-0.5 font-semibold text-info dark:bg-info-bg dark:text-info">
                          <span>{tx('Surplus', 'زيادة')}</span>
                          <span className="ltr-isolate font-mono-data">
                            +{formatCurrencyAmount(recon.variance, curr, locale)}
                          </span>
                        </span>
                      )}
                      {recon.reconciliationState === 'Shortage' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded border border-danger-line bg-danger-bg px-2 py-0.5 font-semibold text-danger dark:bg-danger-bg dark:text-danger">
                          <span>{tx('Shortage', 'عجز')}</span>
                          <span className="ltr-isolate font-mono-data">
                            -{formatCurrencyAmount(Math.abs(recon.variance), curr, locale)}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 ps-3 pe-5 text-end">
                      {acc.status === 'Open' ? (
                        allowClose ? (
                          <button
                            type="button"
                            data-testid={`close-custody-${acc.id}`}
                            onClick={() => {
                              setClosingTarget(acc);
                              setActualCountInput(recon.expectedCash.toFixed(2));
                              setClosingError('');
                            }}
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg whitespace-nowrap dark:border-accent-text dark:text-accent-text"
                          >
                            <Lock className="h-3 w-3" />
                            <span>{tx('Close Custody', 'إغلاق العهدة')}</span>
                          </button>
                        ) : (
                          <span className="typo-helper text-ink-muted dark:text-ink-muted">
                            {tx('Owner/Admin approval req.', 'يتطلب موافقة المالك / المدير')}
                          </span>
                        )
                      ) : (
                        <span className="typo-helper text-ink-muted dark:text-ink-muted">
                          {tx('Closed', 'مغلقة')}{' '}
                          <span className="font-mono-data ltr-isolate">
                            {acc.closedAt}
                          </span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Handover History */}
      <section className="rounded-xl border border-line bg-white dark:border-line dark:bg-surface">
        <div className="border-b border-line px-5 py-3.5 dark:border-line">
          <h2 className="typo-section-title text-ink dark:text-ink">
            {tx('Cash Handover History', 'سجل تسليم العهدة النقدية')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="typo-label border-b border-line bg-canvas/70 text-ink-muted dark:border-line dark:bg-canvas/60 dark:text-ink-muted">
                <th className="py-3 ps-5 pe-3 text-start font-medium">{tx('Date / Time', 'التاريخ / الوقت')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Handing Over', 'المسلّم')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Receiving Employee', 'الموظف المستلم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Expected', 'المتوقع')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Actual', 'الفعلي')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Variance', 'الفرق')}</th>
                <th className="py-3 ps-3 pe-5 text-start font-medium">{tx('Notes', 'ملاحظات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line dark:divide-line">
              {handovers.map((ho) => {
                const hoCurr: CurrencyCode = ho.currency ?? 'USD';
                return (
                  <tr key={ho.id} className="typo-body">
                    <td className="py-3 ps-5 pe-3 font-mono-data text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {ho.date} · {ho.timestamp}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-ink dark:text-ink">
                      {ho.fromEmployeeName}
                    </td>
                    <td className="py-3 px-3 font-medium text-ink dark:text-ink">
                      {ho.toEmployeeName}
                    </td>
                    <td className="py-3 px-3 text-end font-mono-data text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {formatCurrencyAmount(ho.expectedAmount, hoCurr, locale)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-end font-mono-data font-semibold text-ink dark:text-ink">
                      <span className="ltr-isolate">
                        {formatCurrencyAmount(ho.actualAmount, hoCurr, locale)}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {toCents(ho.variance) === 0 ? (
                        <span className="text-accent-text dark:text-accent-text">
                          <span className="font-mono-data ltr-isolate">
                            {formatCurrencyAmount(0, hoCurr, locale)}
                          </span>{' '}
                          ({tx('Matched', 'متطابق')})
                        </span>
                      ) : ho.variance > 0 ? (
                        <span className="text-info dark:text-info">
                          <span className="font-mono-data ltr-isolate">
                            +{formatCurrencyAmount(ho.variance, hoCurr, locale)}
                          </span>{' '}
                          {tx('Surplus', 'زيادة')}
                        </span>
                      ) : (
                        <span className="text-danger dark:text-danger">
                          <span className="font-mono-data ltr-isolate">
                            -{formatCurrencyAmount(Math.abs(ho.variance), hoCurr, locale)}
                          </span>{' '}
                          {tx('Shortage', 'عجز')}
                        </span>
                      )}
                    </td>
                    <td dir="auto" className="typo-helper py-3 ps-3 pe-5 text-ink-muted dark:text-ink-muted">
                      {ho.notes}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Open Shift Drawer Modal */}
      {openDrawerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-line/15 bg-white shadow-xl dark:border-line dark:bg-surface-elevated">
            <div className="flex items-center justify-between border-b border-line px-5 py-4 dark:border-line">
              <h2 className="typo-section-title">
                {tx('Open Shift Cash Drawer', 'فتح درج عهدة المناوبة')}
              </h2>
              <button
                type="button"
                onClick={() => setOpenDrawerModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleOpenDrawerSubmit(e)} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="opening-currency-select"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx('Drawer Currency', 'عملة الدرج')}
                </label>
                <select
                  id="opening-currency-select"
                  value={openingCurrency}
                  onChange={(e) => {
                    const nextCurr = e.target.value as CurrencyCode;
                    setOpeningCurrency(nextCurr);
                    setOpeningFloatInput(nextCurr === 'EGP' ? '1000.00' : '150.00');
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                >
                  <option value="EGP">{tx('EGP — Active Clinic Currency', 'ج.م — العملة النشطة')}</option>
                  <option value="USD">{tx('USD — Legacy / Special Drawer', 'دولار أمريكي')}</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="opening-float-input"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx(`Starting Shift Float (${openingCurrency})`, `رصيد بداية المناوبة (${openingCurrency})`)}
                </label>
                <input
                  id="opening-float-input"
                  type="number"
                  dir="ltr"
                  step="0.01"
                  min="0"
                  value={openingFloatInput}
                  onChange={(e) => setOpeningFloatInput(e.target.value)}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data dark:border-line dark:bg-surface"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOpenDrawerModalOpen(false)}
                  className="typo-btn h-9 rounded-lg border border-line px-3.5 typo-label dark:border-line"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn h-9 rounded-lg bg-primary px-4 typo-label text-white hover:bg-primary-hover"
                >
                  {tx('Open Drawer', 'فتح الدرج')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Handover Modal */}
      {handoverModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="handover-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-line/15 bg-white shadow-menu dark:border-line dark:bg-surface-elevated">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <h2
                id="handover-modal-title"
                className="typo-section-title text-ink dark:text-ink"
              >
                {tx('Record Cash Handover', 'تسجيل تسليم عهدة نقدية')}
              </h2>
              <button
                type="button"
                onClick={() => setHandoverModalOpen(false)}
                aria-label={tx('Close handover modal', 'إغلاق نافذة التسليم')}
                className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleHandoverSubmit(e)} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="ho-currency"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx('Drawer Currency', 'عملة العهدة')}
                </label>
                <select
                  id="ho-currency"
                  value={hoForm.currency}
                  onChange={(e) =>
                    setHoForm({ ...hoForm, currency: e.target.value as CurrencyCode })
                  }
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  <option value="EGP">EGP</option>
                  <option value="USD">USD (Legacy)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="ho-from"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx('Handing-Over Employee', 'الموظف المسلّم للعهدة')}
                </label>
                <select
                  id="ho-from"
                  value={hoForm.fromEmployeeId}
                  onChange={(e) => {
                    setHoForm({ ...hoForm, fromEmployeeId: e.target.value });
                    setHoErrors({});
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({translateEmployeeRole(emp.role, locale)})
                    </option>
                  ))}
                </select>
                {senderAvailableCash !== undefined && (
                  <p className="typo-helper mt-1 text-accent-text dark:text-accent-text">
                    {tx('Drawer Expected Cash:', 'النقد المتاح بالدرج:')}{' '}
                    <span className="font-mono-data ltr-isolate">
                      {formatCurrencyAmount(
                        senderAvailableCash,
                        senderOpenDrawer?.currency ?? hoForm.currency,
                        locale
                      )}
                    </span>
                  </p>
                )}
                {hoErrors.fromEmployeeId && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {hoErrors.fromEmployeeId}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="ho-to"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx('Receiving Employee', 'الموظف المستلم للعهدة')}
                </label>
                <select
                  id="ho-to"
                  value={hoForm.toEmployeeId}
                  onChange={(e) => {
                    setHoForm({ ...hoForm, toEmployeeId: e.target.value });
                    setHoErrors({ ...hoErrors, toEmployeeId: '' });
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({translateEmployeeRole(emp.role, locale)})
                    </option>
                  ))}
                </select>
                {hoErrors.toEmployeeId && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {hoErrors.toEmployeeId}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ho-expected"
                    className="typo-label block text-ink dark:text-ink"
                  >
                    {tx(`Expected (${hoForm.currency})`, `المتوقع (${hoForm.currency})`)}
                  </label>
                  <input
                    id="ho-expected"
                    type="number"
                    dir="ltr"
                    step="0.01"
                    value={hoForm.amount}
                    onChange={(e) =>
                      setHoForm({ ...hoForm, amount: e.target.value })
                    }
                    placeholder="500.00"
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-surface dark:text-ink"
                  />
                  {hoErrors.amount && (
                    <p className="typo-helper mt-1 text-danger dark:text-danger">
                      {hoErrors.amount}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="ho-actual"
                    className="typo-label block text-ink dark:text-ink"
                  >
                    {tx(`Actual Counted (${hoForm.currency})`, `المعدود فعلياً (${hoForm.currency})`)}
                  </label>
                  <input
                    id="ho-actual"
                    type="number"
                    dir="ltr"
                    step="0.01"
                    value={hoForm.actualAmount}
                    onChange={(e) =>
                      setHoForm({ ...hoForm, actualAmount: e.target.value })
                    }
                    placeholder="500.00"
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-surface dark:text-ink"
                  />
                  {hoErrors.actualAmount && (
                    <p className="typo-helper mt-1 text-danger dark:text-danger">
                      {hoErrors.actualAmount}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="ho-notes"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx('Handover Notes', 'ملاحظات التسليم')}
                </label>
                <input
                  id="ho-notes"
                  type="text"
                  value={hoForm.notes}
                  onChange={(e) =>
                    setHoForm({ ...hoForm, notes: e.target.value })
                  }
                  placeholder={tx('Shift change vault drop', 'إيداع تسليم المناوبة')}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line dark:border-line">
                <button
                  type="button"
                  onClick={() => setHandoverModalOpen(false)}
                  className="typo-btn typo-control h-10 rounded-lg border border-line px-4 text-ink dark:border-line dark:text-ink"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn typo-control h-10 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {tx('Confirm Handover', 'تأكيد التسليم')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Daily Cash Closing Modal (Owner & Admin) */}
      {closingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="closing-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-line/15 bg-white shadow-menu dark:border-line dark:bg-surface-elevated">
            <div className="flex items-center justify-between border-b border-line px-5 py-4 dark:border-line">
              <h2
                id="closing-modal-title"
                className="typo-section-title text-ink dark:text-ink"
              >
                {tx('Daily Cash Closing', 'الإغلاق النقدي اليومي')}
              </h2>
              <button
                type="button"
                onClick={() => setClosingTarget(null)}
                aria-label={tx('Close daily closing modal', 'إغلاق نافذة الإغلاق اليومي')}
                className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCloseCustodySubmit(e)} className="p-5 space-y-4">
              <div className="typo-helper rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-surface">
                <p className="typo-body font-semibold text-ink dark:text-ink">
                  {closingTarget.employeeName} ({closingTarget.currency ?? 'USD'})
                </p>
                <p className="mt-1 text-ink-muted dark:text-ink-muted">
                  {tx('Expected Cash:', 'النقد المتوقع:')}{' '}
                  <span className="font-mono-data ltr-isolate">
                    {formatCurrencyAmount(
                      computeCustodyReconciliation(closingTarget).expectedCash,
                      closingTarget.currency ?? 'USD',
                      locale
                    )}
                  </span>
                </p>
              </div>

              <div>
                <label
                  htmlFor="close-counted"
                  className="typo-label block text-ink dark:text-ink"
                >
                  {tx(
                    `Actual Counted Cash (${closingTarget.currency ?? 'USD'})`,
                    `النقد المعدود فعلياً (${closingTarget.currency ?? 'USD'})`
                  )}
                </label>
                <input
                  id="close-counted"
                  type="number"
                  dir="ltr"
                  step="0.01"
                  value={actualCountInput}
                  onChange={(e) => {
                    setActualCountInput(e.target.value);
                    setClosingError('');
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-surface dark:text-ink"
                />
                {closingError && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {closingError}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClosingTarget(null)}
                  className="typo-btn typo-control h-9 rounded-lg border border-line px-3.5 text-ink dark:border-line dark:text-ink"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn typo-control h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {tx('Reconcile & Close', 'تسوية وإغلاق')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
