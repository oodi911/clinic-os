import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Lock, Wallet, X } from 'lucide-react';
import {
  AuthUser,
  CashCustodyAccount,
  CashHandover,
  ClinicEmployee,
  CurrencyCode,
  UserRole,
} from '../types/clinic';
import {
  canCloseCustody,
  computeCustodyReconciliation,
  findActiveOpenCustodyAccount,
  validateHandoverInput,
  ValidationErrors,
} from '../utils/clinicLogic';
import { formatCurrency, fromCents, toCents } from '../utils/money';
import { TODAY_DATE } from '../data/clinicSeed';
import { createEntityId } from '../utils/syncEngine';
import { useI18n } from '../i18n/I18nContext';
import { translateEmployeeRole } from '../i18n/translations';

interface CashCustodyViewProps {
  currentRole: UserRole;
  currentUser: AuthUser;
  accounts: CashCustodyAccount[];
  handovers: CashHandover[];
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
      const list = accounts.filter((a) => (a.currency ?? 'USD') === curr);
      const opening = fromCents(list.reduce((s, a) => s + toCents(a.openingBalance), 0));
      const collections = fromCents(list.reduce((s, a) => s + toCents(a.cashCollections), 0));
      const refunds = fromCents(list.reduce((s, a) => s + toCents(a.cashRefunds ?? 0), 0));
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
          className="flex items-center gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-4 py-3 typo-label text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]"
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
          <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {tx('Active Shift Custody (EGP)', 'العهدة النقدية النشطة (ج.م)')}
          </h2>
          <span className="typo-label rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-0.5 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
            {tx('Primary Currency: EGP', 'العملة الأساسية: جنيه مصري')}
          </span>
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] to-[#294F7F]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {tx('Opening EGP Balance', 'الرصيد الافتتاحي (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#101D31] dark:text-[#F4F6FA]">
              {formatCurrency(egpSummary.opening, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#52637A] dark:text-[#B8C4D5]">
              {tx(`${egpSummary.drawerCount} EGP drawer(s)`, `${egpSummary.drawerCount} درج عهدة ج.م`)}
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] to-[#176B67]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {tx('EGP Cash Collections', 'التحصيلات النقدية (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#176B67] dark:text-[#75C5B4]">
              +{formatCurrency(egpSummary.collections, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#991B1B] dark:text-[#FCA5A5]">
              {tx('Cash Refunds:', 'استردادات نقدية:')}{' '}
              <span className="font-mono-data ltr-isolate">
                -{formatCurrency(egpSummary.refunds, 'EGP', locale)}
              </span>
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#D6B978] to-[#B89242]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {tx('EGP Cash Handed Over', 'النقدية المسلّمة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#101D31] dark:text-[#F4F6FA]">
              {formatCurrency(egpSummary.handedOver, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                `${handovers.filter((h) => (h.currency ?? 'USD') === 'EGP').length} EGP transfer(s)`,
                `${handovers.filter((h) => (h.currency ?? 'USD') === 'EGP').length} تسليمات بالجنيه`
              )}
            </span>
          </div>

          <div className="glass-surface relative overflow-hidden min-w-0 rounded-2xl p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#294F7F] to-[#4A78B0]"
            />
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {tx('Expected EGP in Custody', 'النقد المتوقع بالعهدة (ج.م)')}
            </span>
            <div className="typo-kpi font-mono-data mt-1.5 text-[#101D31] dark:text-[#F4F6FA]">
              {formatCurrency(egpSummary.expected, 'EGP', locale)}
            </div>
            <span className="typo-helper mt-2 inline-block text-[#52637A] dark:text-[#B8C4D5]">
              {tx('Only Cash-custody allocations add here', 'تتأثر فقط بالمدفوعات النقدية')}
            </span>
          </div>
        </div>

        {/* Segregated Legacy USD Custody Strip (Never mixed into EGP totals) */}
        {usdSummary.drawerCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 px-4 py-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
            <div className="flex items-center gap-2">
              <span className="typo-label rounded-md border border-[#DDE4EE] bg-white px-2 py-0.5 font-semibold text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]">
                USD {tx('Legacy Historical', 'رصيد تاريخي')}
              </span>
              <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  'Pre-migration USD custody drawers are kept segregated without currency conversion:',
                  'يتم فصل عهد الدولار التاريخية بوضوح دون تحويل عملة:'
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 typo-label font-mono-data ltr-isolate text-[#101D31] dark:text-[#F4F6FA]">
              <span>
                {tx('Opening:', 'افتتاحي:')} {formatCurrency(usdSummary.opening, 'USD', locale)}
              </span>
              <span>
                {tx('Collections:', 'تحصيل:')} +{formatCurrency(usdSummary.collections, 'USD', locale)}
              </span>
              <span className="font-bold text-[#176B67] dark:text-[#75C5B4]">
                {tx('Expected:', 'المتوقع:')} {formatCurrency(usdSummary.expected, 'USD', locale)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Employee Cash Custody Table */}
      <section className="glass-surface min-w-0 rounded-2xl overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#DDE4EE] p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div>
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                'Employee Cash Custody & Daily Closing',
                'عهد الموظفين النقدية والإغلاق اليومي'
              )}
            </h2>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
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
                className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] whitespace-nowrap shrink-0 dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
              >
                <Wallet className="h-4 w-4 text-[#294F7F] dark:text-[#93B8E8]" />
                <span>{tx('Open Shift Drawer', 'فتح درج مناوبة')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setHandoverModalOpen(true)}
              className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg bg-[#101D31] px-4 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] whitespace-nowrap shrink-0 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
            >
              <ArrowRightLeft className="h-4 w-4" />
              <span>{tx('Record Cash Handover', 'تسجيل تسليم عهدة نقدية')}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
                <th className="py-3 ps-5 pe-3 text-start font-medium">{tx('Employee', 'الموظف')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Currency', 'العملة')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Opening', 'الافتتاحي')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Collections', 'التحصيلات')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Received H/O', 'مستلم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Cash Refunds', 'استرداد نقدي')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Handed Over', 'المسلّم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Expected Cash', 'النقد المتوقع')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Reconciliation', 'التسوية')}</th>
                <th className="py-3 ps-3 pe-5 text-end font-medium">{tx('Daily Closing', 'الإغلاق اليومي')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
              {accounts.map((acc) => {
                const curr: CurrencyCode = acc.currency ?? 'USD';
                const recon = computeCustodyReconciliation(acc);
                return (
                  <tr
                    key={acc.id}
                    className="typo-body transition-colors hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50"
                  >
                    <td className="py-3.5 ps-5 pe-3">
                      <div className="font-medium text-[#101D31] dark:text-[#F4F6FA]">
                        {acc.employeeName}
                      </div>
                      <div className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                        {translateEmployeeRole(acc.role, locale)}
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`typo-label inline-flex rounded-md border px-2 py-0.5 font-mono-data font-semibold ${
                          curr === 'EGP'
                            ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                            : 'border-[#DDE4EE] bg-[#F4F6FA] text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                        }`}
                      >
                        {curr === 'USD' ? 'USD (Legacy)' : 'EGP'}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">
                        {formatCurrency(acc.openingBalance, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-[#176B67] dark:text-[#75C5B4]">
                      <span className="ltr-isolate">
                        +{formatCurrency(acc.cashCollections, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-[#294F7F] dark:text-[#93B8E8]">
                      <span className="ltr-isolate">
                        +{formatCurrency(acc.cashReceivedFromHandover ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-[#991B1B] dark:text-[#FCA5A5]">
                      <span className="ltr-isolate">
                        -{formatCurrency(acc.cashRefunds ?? 0, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                      <span className="ltr-isolate">
                        -{formatCurrency(acc.cashHandedOver, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-end font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">
                        {formatCurrency(recon.expectedCash, curr, locale)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      {recon.reconciliationState === 'Pending' && (
                        <span className="typo-label rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-2 py-0.5 font-semibold text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                          {tx('Open Shift', 'مناوبة مفتوحة')}
                        </span>
                      )}
                      {recon.reconciliationState === 'Balanced' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                          <span>{tx('Balanced', 'متطابق')}</span>
                        </span>
                      )}
                      {recon.reconciliationState === 'Surplus' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md border border-[#294F7F]/25 bg-[#F1F5FA] px-2 py-0.5 font-semibold text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                          <span>{tx('Surplus', 'زيادة')}</span>
                          <span className="ltr-isolate font-mono-data">
                            +{formatCurrency(recon.variance, curr, locale)}
                          </span>
                        </span>
                      )}
                      {recon.reconciliationState === 'Shortage' && (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md border border-[#F87171]/50 bg-[#FEF2F2] px-2 py-0.5 font-semibold text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]">
                          <span>{tx('Shortage', 'عجز')}</span>
                          <span className="ltr-isolate font-mono-data">
                            -{formatCurrency(Math.abs(recon.variance), curr, locale)}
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
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#294F7F]/35 bg-[#F1F5FA] px-2.5 text-[#294F7F] transition-colors hover:bg-[#E4EDF8] whitespace-nowrap dark:border-[#294F7F]/45 dark:bg-[#294F7F]/20 dark:text-[#C5D8F2] dark:hover:bg-[#294F7F]/30"
                          >
                            <Lock className="h-3 w-3" />
                            <span>{tx('Close Custody', 'إغلاق العهدة')}</span>
                          </button>
                        ) : (
                          <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                            {tx('Owner/Admin approval req.', 'يتطلب موافقة المالك / المدير')}
                          </span>
                        )
                      ) : (
                        <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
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
      <section className="glass-surface rounded-2xl overflow-hidden">
        <div className="border-b border-[#DDE4EE] px-5 py-3.5 dark:border-white/10">
          <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {tx('Cash Handover History', 'سجل تسليم العهدة النقدية')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
                <th className="py-3 ps-5 pe-3 text-start font-medium">{tx('Date / Time', 'التاريخ / الوقت')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Handing Over', 'المسلّم')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Receiving Employee', 'الموظف المستلم')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Expected', 'المتوقع')}</th>
                <th className="py-3 px-3 text-end font-medium">{tx('Actual', 'الفعلي')}</th>
                <th className="py-3 px-3 text-start font-medium">{tx('Variance', 'الفرق')}</th>
                <th className="py-3 ps-3 pe-5 text-start font-medium">{tx('Notes', 'ملاحظات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
              {handovers.map((ho) => {
                const hoCurr: CurrencyCode = ho.currency ?? 'USD';
                return (
                  <tr
                    key={ho.id}
                    className="typo-body transition-colors hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50"
                  >
                    <td className="py-3 ps-5 pe-3 font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">
                        {ho.date} · {ho.timestamp}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-[#101D31] dark:text-[#F4F6FA]">
                      {ho.fromEmployeeName}
                    </td>
                    <td className="py-3 px-3 font-medium text-[#101D31] dark:text-[#F4F6FA]">
                      {ho.toEmployeeName}
                    </td>
                    <td className="py-3 px-3 text-end font-mono-data text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">
                        {formatCurrency(ho.expectedAmount, hoCurr, locale)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-end font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">
                        {formatCurrency(ho.actualAmount, hoCurr, locale)}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {toCents(ho.variance) === 0 ? (
                        <span className="text-[#176B67] dark:text-[#75C5B4]">
                          <span className="font-mono-data ltr-isolate">
                            {formatCurrency(0, hoCurr, locale)}
                          </span>{' '}
                          ({tx('Matched', 'متطابق')})
                        </span>
                      ) : ho.variance > 0 ? (
                        <span className="text-[#294F7F] dark:text-[#93B8E8]">
                          <span className="font-mono-data ltr-isolate">
                            +{formatCurrency(ho.variance, hoCurr, locale)}
                          </span>{' '}
                          {tx('Surplus', 'زيادة')}
                        </span>
                      ) : (
                        <span className="text-[#991B1B] dark:text-[#FCA5A5]">
                          <span className="font-mono-data ltr-isolate">
                            -{formatCurrency(Math.abs(ho.variance), hoCurr, locale)}
                          </span>{' '}
                          {tx('Shortage', 'عجز')}
                        </span>
                      )}
                    </td>
                    <td dir="auto" className="typo-helper py-3 ps-3 pe-5 text-[#52637A] dark:text-[#B8C4D5]">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-5 py-4 dark:border-white/10">
              <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {tx('Open Shift Cash Drawer', 'فتح درج عهدة المناوبة')}
              </h2>
              <button
                type="button"
                onClick={() => setOpenDrawerModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleOpenDrawerSubmit(e)} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="opening-currency-select"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  <option value="EGP">{tx('EGP — Active Clinic Currency', 'ج.م — العملة النشطة')}</option>
                  <option value="USD">{tx('USD — Legacy / Special Drawer', 'دولار أمريكي')}</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="opening-float-input"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOpenDrawerModalOpen(false)}
                  className="typo-btn h-9 rounded-lg border border-[#DDE4EE] bg-white px-3.5 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn h-9 rounded-lg bg-[#168C83] px-4 typo-label text-white shadow-xs transition-colors hover:bg-[#176B67]"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="handover-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
              <h2
                id="handover-modal-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
              >
                {tx('Record Cash Handover', 'تسجيل تسليم عهدة نقدية')}
              </h2>
              <button
                type="button"
                onClick={() => setHandoverModalOpen(false)}
                aria-label={tx('Close handover modal', 'إغلاق نافذة التسليم')}
                className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleHandoverSubmit(e)} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="ho-currency"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {tx('Drawer Currency', 'عملة العهدة')}
                </label>
                <select
                  id="ho-currency"
                  value={hoForm.currency}
                  onChange={(e) =>
                    setHoForm({ ...hoForm, currency: e.target.value as CurrencyCode })
                  }
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  <option value="EGP">EGP</option>
                  <option value="USD">USD (Legacy)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="ho-from"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({translateEmployeeRole(emp.role, locale)})
                    </option>
                  ))}
                </select>
                {senderAvailableCash !== undefined && (
                  <p className="typo-helper mt-1 text-[#176B67] dark:text-[#75C5B4]">
                    {tx('Drawer Expected Cash:', 'النقد المتاح بالدرج:')}{' '}
                    <span className="font-mono-data ltr-isolate">
                      {formatCurrency(
                        senderAvailableCash,
                        senderOpenDrawer?.currency ?? hoForm.currency,
                        locale
                      )}
                    </span>
                  </p>
                )}
                {hoErrors.fromEmployeeId && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {hoErrors.fromEmployeeId}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="ho-to"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({translateEmployeeRole(emp.role, locale)})
                    </option>
                  ))}
                </select>
                {hoErrors.toEmployeeId && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {hoErrors.toEmployeeId}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ho-expected"
                    className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                  {hoErrors.amount && (
                    <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                      {hoErrors.amount}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="ho-actual"
                    className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                  {hoErrors.actualAmount && (
                    <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                      {hoErrors.actualAmount}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="ho-notes"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE4EE] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setHandoverModalOpen(false)}
                  className="typo-btn typo-control h-10 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn typo-control h-10 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="closing-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between border-b border-[#DDE4EE] px-5 py-4 dark:border-white/10">
              <h2
                id="closing-modal-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
              >
                {tx('Daily Cash Closing', 'الإغلاق النقدي اليومي')}
              </h2>
              <button
                type="button"
                onClick={() => setClosingTarget(null)}
                aria-label={tx('Close daily closing modal', 'إغلاق نافذة الإغلاق اليومي')}
                className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCloseCustodySubmit(e)} className="p-5 space-y-4">
              <div className="typo-helper rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {closingTarget.employeeName} ({closingTarget.currency ?? 'USD'})
                </p>
                <p className="mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('Expected Cash:', 'النقد المتوقع:')}{' '}
                  <span className="font-mono-data ltr-isolate">
                    {formatCurrency(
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
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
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
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                {closingError && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {closingError}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClosingTarget(null)}
                  className="typo-btn typo-control h-9 rounded-lg border border-[#DDE4EE] bg-white px-3.5 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="typo-btn typo-control h-9 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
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
