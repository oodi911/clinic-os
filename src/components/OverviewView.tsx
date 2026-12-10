import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  Clock,
  FileText,
  Info,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  AuditLogEntry,
  AuthUser,
  CashCustodyAccount,
  CashHandover,
  CollectionRequest,
  ConnectivityStatus,
  CurrencyCode,
  Invoice,
  Patient,
  PaymentTransaction,
  ScreenId,
  StaffUser,
  TechnicalIssue,
  Therapist,
  TherapistStatus,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canAccessCashier,
  canAccessCustody,
  canAccessFinancials,
  computeCustodyReconciliation,
  formatHourTime,
  getRemainingPlanSessions,
  ReceptionSummary,
} from '../utils/clinicLogic';
import { hasPermission } from '../utils/permissions';
import {
  computeOverviewClinicOperations,
  computeOverviewClinicalPerformance,
  computeOverviewFinancialInsights,
  computeOverviewStaffSummary,
  getCurrentSystemIsoDate,
  isDateInOverviewPeriod,
  resolveInitialOverviewCurrency,
  type OverviewPeriod,
} from '../utils/overviewAnalytics';
import {
  APPOINTMENT_TONE_CLASSES,
  canManageAppointmentFlow,
  getAppointmentPresentationLabel,
  getAppointmentTone,
  getOperationalNow,
  isAppointmentMovable,
} from '../utils/appointmentStatus';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import {
  translateRoom,
  translateTherapistLiveStatus,
  translateUserRole,
} from '../i18n/translations';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  MetricCard,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from './ui';
import { OverviewPremiumHero } from './OverviewPremiumHero';
import {
  AppointmentsFollowUpSection,
  ClinicalPerformanceSection,
  ClinicOperationsSection,
  FinancialPositionSection,
} from './OverviewManagementSections';

export interface OverviewViewProps {
  role: UserRole;
  currentUser: AuthUser;
  patients: Patient[];
  therapists: Therapist[];
  staffUsers?: StaffUser[];
  plans: TreatmentPlan[];
  sessions: TreatmentSession[];
  appointments: Appointment[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  auditLogs: AuditLogEntry[];
  technicalIssues: TechnicalIssue[];
  collectionRequests: CollectionRequest[];
  activeCurrency?: CurrencyCode;
  demoMode?: boolean;
  summary: ReceptionSummary;
  connectivityStatus: ConnectivityStatus;
  pendingSyncCount: number;
  conflictCount: number;
  liveStatus: TherapistStatus;
  onNavigate: (screen: ScreenId) => void;
  onQuickRegister: () => void;
  onOpenSession: (sessionId: string) => void;
  onJumpToPatient: (patientId: string) => void;
  onChangeLiveStatus: (status: TherapistStatus) => void;
  onOpenAppointment: (appointmentId: string) => void;
  onUpdateAppointmentStatus: (appointmentId: string, status: AppointmentStatus) => void;
  canOpenCashier: boolean;
  onOpenCashier: (sessionId?: string) => void;
  onCancelCollectionRequest?: (requestId: string) => Promise<void>;
}

function isClinicalRole(role: UserRole): boolean {
  return role === 'therapist' || role === 'doctor' || role === 'doctor_assistant';
}

interface PeriodFilterBarProps {
  period: OverviewPeriod;
  onChangePeriod: (next: OverviewPeriod) => void;
  referenceDate: string;
  onChangeReferenceDate: (next: string) => void;
  currency?: CurrencyCode;
  onChangeCurrency?: (next: CurrencyCode) => void;
}

function OverviewFilterBar({
  period,
  onChangePeriod,
  referenceDate,
  onChangeReferenceDate,
  currency,
  onChangeCurrency,
}: PeriodFilterBarProps) {
  const { tx } = useI18n();
  const options: Array<{ key: OverviewPeriod; label: string }> = [
    { key: 'today', label: tx('Today', 'اليوم') },
    { key: 'month', label: tx('This Month', 'هذا الشهر') },
    { key: 'all', label: tx('All Data', 'كل البيانات') },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      <div
        role="group"
        aria-label={tx('Reporting period', 'فترة التقرير')}
        className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(16,29,49,0.04)] dark:border-white/12 dark:bg-[#122036]"
      >
        {options.map((opt) => {
          const active = period === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={active}
              onClick={() => onChangePeriod(opt.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#E7EEF7] dark:text-[#0B1524]'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#A9B7C9] dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <label className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 shadow-[0_1px_2px_rgba(16,29,49,0.04)] dark:border-white/12 dark:bg-[#122036]">
        <span className="sr-only">{tx('Reference date', 'التاريخ المرجعي')}</span>
        <input
          type="date"
          value={referenceDate}
          onChange={(e) => {
            if (e.target.value) onChangeReferenceDate(e.target.value);
          }}
          aria-label={tx('Reference date', 'التاريخ المرجعي')}
          className="bg-transparent font-mono-data ltr-isolate text-xs font-medium text-[#334155] focus:outline-none dark:text-[#DCE5F2]"
        />
      </label>

      {currency && onChangeCurrency && (
        <div
          role="group"
          aria-label={tx('Display currency', 'عملة العرض')}
          className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(16,29,49,0.04)] dark:border-white/12 dark:bg-[#122036]"
        >
          {(['EGP', 'USD'] as CurrencyCode[]).map((code) => {
            const active = currency === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeCurrency(code)}
                className={`rounded-lg px-2.5 py-1 font-mono-data text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#101D31] text-white dark:bg-[#E7EEF7] dark:text-[#0B1524]'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#A9B7C9] dark:hover:text-white'
                }`}
              >
                {code}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OverviewView(props: OverviewViewProps) {
  const {
    role,
    currentUser,
    patients,
    therapists,
    staffUsers = [],
    plans,
    sessions,
    appointments,
    invoices,
    transactions,
    custodyAccounts,
    handovers,
    auditLogs,
    collectionRequests,
    activeCurrency = 'EGP',
    demoMode = false,
    summary,
    onNavigate,
    onQuickRegister,
    onOpenSession,
    onJumpToPatient,
    onOpenAppointment,
    onUpdateAppointmentStatus,
    canOpenCashier,
    onOpenCashier,
    onCancelCollectionRequest,
  } = props;

  const { locale, tx } = useI18n();
  const [currentTimestamp, setCurrentTimestamp] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTimestamp(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Synchronized dashboard filters driving EVERY section consistently.
  // Always defaults to the actual current system date rather than a hardcoded demo date.
  const [period, setPeriod] = useState<OverviewPeriod>('today');
  const [referenceDate, setReferenceDate] = useState<string>(() =>
    getCurrentSystemIsoDate()
  );
  const manualCurrencyRef = useRef(false);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(() =>
    resolveInitialOverviewCurrency(activeCurrency, invoices, transactions)
  );

  useEffect(() => {
    if (manualCurrencyRef.current) return;
    setSelectedCurrency(
      resolveInitialOverviewCurrency(activeCurrency, invoices, transactions)
    );
  }, [activeCurrency, invoices, transactions]);

  const handleCurrencyChange = (next: CurrencyCode) => {
    manualCurrencyRef.current = true;
    setSelectedCurrency(next);
  };

  const patientsById = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );
  const therapistsById = useMemo(
    () => new Map(therapists.map((t) => [t.id, t])),
    [therapists]
  );

  const pendingCollectionRequests = useMemo(
    () => collectionRequests.filter((r) => r.status === 'pending'),
    [collectionRequests]
  );

  // Permission evaluations respecting both role defaults and Owner-delegated overrides
  const canViewFinancialReports =
    role === 'owner' ||
    (canAccessFinancials(role) &&
      hasPermission(role, currentUser.permissions, 'financialReports', 'view'));
  const canViewCashierSection =
    role === 'owner' ||
    (canAccessCashier(role) &&
      hasPermission(role, currentUser.permissions, 'cashier', 'view'));
  const canViewCustodySection =
    role === 'owner' ||
    (canAccessCustody(role) &&
      hasPermission(role, currentUser.permissions, 'custody', 'view'));
  const canViewAuditSection =
    role === 'owner' ||
    hasPermission(role, currentUser.permissions, 'auditLogs', 'view');

  // Shared synchronized selectors
  const clinicOperations = useMemo(
    () =>
      computeOverviewClinicOperations({
        patients,
        appointments,
        sessions,
        plans,
        therapists,
        period,
        referenceDate,
      }),
    [patients, appointments, sessions, plans, therapists, period, referenceDate]
  );

  const financialInsights = useMemo(
    () =>
      canViewFinancialReports || role === 'cashier'
        ? computeOverviewFinancialInsights({
            invoices,
            transactions,
            custodyAccounts,
            handovers,
            period,
            referenceDate,
            currency: selectedCurrency,
          })
        : null,
    [
      canViewFinancialReports,
      role,
      invoices,
      transactions,
      custodyAccounts,
      handovers,
      period,
      referenceDate,
      selectedCurrency,
    ]
  );

  const clinicalPerformance = useMemo(
    () =>
      computeOverviewClinicalPerformance({
        therapists,
        patients,
        appointments,
        sessions,
        plans,
        period,
        referenceDate,
        therapistScopeId: isClinicalRole(role) ? currentUser.therapistId ?? null : null,
      }),
    [
      therapists,
      patients,
      appointments,
      sessions,
      plans,
      period,
      referenceDate,
      role,
      currentUser.therapistId,
    ]
  );

  // =========================================================================
  // 1. OWNER / SUPER ADMIN & ADMIN OVERVIEW — Full Complete Clinic Management
  //    Preserves every approved Hero section & restores Clinic Operations,
  //    Financial Position, Clinical Performance, Appointments & Follow-up,
  //    Cashier & Custody Queue, and Recent Clinic Activity & Alerts.
  // =========================================================================
  if (role === 'owner' || role === 'admin') {
    const openCustodyAccounts = custodyAccounts.filter((c) => c.status === 'Open');
    const varianceAlerts = handovers.filter((h) => Math.abs(h.variance) >= 0.01);
    const recentAudit = auditLogs.slice(0, 6);

    const operationalAlerts: Array<{
      id: string;
      tone: 'warning' | 'danger' | 'info';
      text: string;
      actionLabel: string;
      onAction: () => void;
    }> = [];

    if (varianceAlerts.length > 0 && canViewCustodySection) {
      operationalAlerts.push({
        id: 'alert-variance',
        tone: 'danger',
        text: tx(
          `${varianceAlerts.length} cash handover(s) recorded with a variance flag`,
          `${varianceAlerts.length} عملية تسليم عهدة مسجلة بفرق نقدي`
        ),
        actionLabel: tx('Custody', 'العهدة'),
        onAction: () => onNavigate('custody'),
      });
    }
    if (clinicOperations.noShowAppointmentsCount > 0) {
      operationalAlerts.push({
        id: 'alert-noshow',
        tone: 'warning',
        text: tx(
          `${clinicOperations.noShowAppointmentsCount} no-show patient(s) detected in selected range`,
          `${clinicOperations.noShowAppointmentsCount} حالة عدم حضور في الفترة المحددة`
        ),
        actionLabel: tx('Appointments', 'المواعيد'),
        onAction: () => onNavigate('appointments'),
      });
    }
    if (clinicOperations.plansNearCompletion.length > 0) {
      operationalAlerts.push({
        id: 'alert-plans',
        tone: 'info',
        text: tx(
          `${clinicOperations.plansNearCompletion.length} active treatment plan(s) near completion or awaiting next booking`,
          `${clinicOperations.plansNearCompletion.length} خطة علاج نشطة قريبة من الانتهاء أو تحتاج حجز متابعة`
        ),
        actionLabel: tx('Patients', 'المرضى'),
        onAction: () => onNavigate('patients'),
      });
    }

    return (
      <div className="space-y-6 pb-8" data-testid="overview-owner-admin">
        {/* 1. Header + Quick Actions, 2. Compact KPI Row, 4a. Revenue & Top Doctors */}
        <OverviewPremiumHero
          role={role}
          period={period}
          onChangePeriod={setPeriod}
          referenceDate={referenceDate}
          onChangeReferenceDate={setReferenceDate}
          selectedCurrency={selectedCurrency}
          onChangeSelectedCurrency={handleCurrencyChange}
          showFinancialSummaryOverride={canViewFinancialReports}
          demoMode={demoMode}
          quickActions={
            <Button size="sm" onClick={onQuickRegister}>
              <UserPlus className="h-3.5 w-3.5" />
              {tx('Register Patient', 'تسجيل مريض / استقبال فوري')}
            </Button>
          }
          therapists={therapists}
          sessions={sessions}
          appointments={appointments}
          invoices={invoices}
          transactions={transactions}
          activeCurrency={activeCurrency}
          onNavigate={onNavigate}
        />

        {/* 3. Clinic Operations Overview */}
        <ClinicOperationsSection
          operations={clinicOperations}
          period={period}
          onNavigate={onNavigate}
          onJumpToPatient={onJumpToPatient}
          showTreatmentPlans={true}
        />

        {/* 4b. Financial Position & Verified Cash Movement (RBAC + Permission gated) */}
        {canViewFinancialReports && financialInsights && (
          <FinancialPositionSection
            insights={financialInsights}
            period={period}
            referenceDate={referenceDate}
            onNavigate={onNavigate}
            canOpenFinancials={true}
          />
        )}

        {/* 5. Clinical Performance & Doctors' Workload */}
        <ClinicalPerformanceSection
          performance={clinicalPerformance}
          period={period}
          onNavigate={onNavigate}
        />

        {/* 6. Appointments & Patient Follow-Up */}
        <AppointmentsFollowUpSection
          upcomingAppointments={clinicOperations.upcomingAppointments}
          followUpRequirements={clinicalPerformance.followUpRequirements}
          patientsById={patientsById}
          therapistsById={therapistsById}
          referenceDate={referenceDate}
          onJumpToPatient={onJumpToPatient}
          onOpenAppointment={onOpenAppointment}
          onOpenSession={onOpenSession}
          onNavigate={onNavigate}
          showClinicalFollowUps={true}
        />

        {/* 7. Cashier & Custody Queue + 8. Recent Clinic Activity & Alerts */}
        <section
          data-testid="owner-operations-strip"
          className="grid grid-cols-1 gap-4 lg:grid-cols-12"
        >
          {(canViewCashierSection || canViewCustodySection) && (
            <Card className={canViewAuditSection ? 'lg:col-span-7' : 'lg:col-span-12'}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Wallet className="h-4 w-4 text-primary" />
                      {tx('Cashier & Custody Queue', 'قائمة التحصيل وعهدة الصندوق')}
                    </CardTitle>
                    <CardDescription>
                      {tx(
                        'Pending therapist collection hand-offs and active cash drawer governance',
                        'طلبات التحصيل المعلقة من الأخصائيين وحوكمة أدراج النقدية المفتوحة'
                      )}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {canOpenCashier && canViewCashierSection && (
                      <Button size="sm" variant="secondary" onClick={() => onOpenCashier()}>
                        {tx('Open Cashier', 'فتح الخزينة')}
                      </Button>
                    )}
                    {canViewCustodySection && (
                      <Button size="sm" variant="ghost" onClick={() => onNavigate('custody')}>
                        {tx('Cash Custody', 'عهدة النقدية')}
                        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5 dark:bg-surface">
                    <p className="typo-label text-ink-muted">
                      {tx('Open Drawers', 'أدراج مفتوحة')}
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-ink">
                      {openCustodyAccounts.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5 dark:bg-surface">
                    <p className="typo-label text-ink-muted">
                      {tx('Recorded Handovers', 'عمليات التسليم')}
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-ink">
                      {handovers.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5 dark:bg-surface">
                    <p className="typo-label text-ink-muted">
                      {tx('Variance Flags', 'تنبيهات فروقات')}
                    </p>
                    <p
                      className={`mt-1 text-lg font-bold tabular-nums ${
                        varianceAlerts.length > 0 ? 'text-danger' : 'text-ink'
                      }`}
                    >
                      {varianceAlerts.length}
                    </p>
                  </div>
                </div>

                {pendingCollectionRequests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line px-4 py-5 text-center">
                    <p className="typo-label text-ink-muted">
                      {tx(
                        'No pending collection requests from therapists right now.',
                        'لا توجد طلبات تحصيل معلقة من الأخصائيين حالياً.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="typo-label font-semibold text-ink">
                      {tx(
                        `Pending Collection Requests (${pendingCollectionRequests.length})`,
                        `طلبات تحصيل معلقة (${pendingCollectionRequests.length})`
                      )}
                    </p>
                    {pendingCollectionRequests.slice(0, 4).map((req) => {
                      const patient = patientsById.get(req.patientId);
                      return (
                        <div
                          key={req.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-line/70 bg-warning-bg/50 px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="typo-label font-semibold text-ink truncate">
                              {patient?.name ?? req.patientId}
                            </p>
                            <p className="typo-helper text-ink-muted truncate">
                              {req.note ||
                                formatCurrency(req.amountDue, activeCurrency, locale)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canOpenCashier && (
                              <Button
                                size="sm"
                                onClick={() => onOpenCashier(req.sessionId)}
                              >
                                {tx('Collect', 'تحصيل')}
                              </Button>
                            )}
                            {onCancelCollectionRequest && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void onCancelCollectionRequest(req.id)}
                              >
                                {tx('Dismiss', 'إلغاء')}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {canViewAuditSection && (
            <Card
              className={
                canViewCashierSection || canViewCustodySection
                  ? 'lg:col-span-5'
                  : 'lg:col-span-12'
              }
            >
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      {tx('Recent Clinic Activity & Alerts', 'أحدث نشاط العيادة والتنبيهات')}
                    </CardTitle>
                    <CardDescription>
                      {tx(
                        'Operational alerts and latest audited staff actions',
                        'التنبيهات التشغيلية وآخر الإجراءات المسجلة في سجل التدقيق'
                      )}
                    </CardDescription>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onNavigate('audit')}>
                    {tx('Audit Log', 'سجل التدقيق')}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {operationalAlerts.length > 0 && (
                  <div className="space-y-2">
                    {operationalAlerts.map((alert) => (
                      <div
                        key={alert.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                          alert.tone === 'danger'
                            ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
                            : alert.tone === 'warning'
                              ? 'border-[#E6D5A7] bg-[#FDFBF4] text-[#8E6819] dark:border-[#C9A85C]/35 dark:bg-[#C9A85C]/10 dark:text-[#E7CA7E]'
                              : 'border-[#CFE0F5] bg-[#F1F6FC] text-[#1B355B] dark:border-[#5E93DD]/30 dark:bg-[#1B355B]/25 dark:text-[#BFD7F8]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate font-medium">{alert.text}</span>
                        </div>
                        <button
                          type="button"
                          onClick={alert.onAction}
                          className="shrink-0 font-semibold underline-offset-2 hover:underline"
                        >
                          {alert.actionLabel}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {recentAudit.length === 0 ? (
                  <EmptyState
                    title={tx('No recent audit events', 'لا توجد أحداث حديثة')}
                    description={tx(
                      'Clinical and financial actions will appear here as staff work.',
                      'ستظهر الإجراءات السريرية والمالية هنا عند تنفيذها.'
                    )}
                  />
                ) : (
                  <div className="divide-y divide-line">
                    {recentAudit.map((entry) => (
                      <div key={entry.id} className="py-2.5 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="typo-label font-semibold text-ink truncate">
                            {entry.actor}
                          </span>
                          <span className="typo-helper font-mono-data text-ink-muted shrink-0">
                            {entry.timestamp.slice(11, 16)}
                          </span>
                        </div>
                        <p className="typo-helper mt-0.5 text-ink-muted line-clamp-2">
                          {entry.summary}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 2. DOCTOR / THERAPIST / DOCTOR ASSISTANT OVERVIEW — Pure Clinical View
  //    Personal workload, appointments, sessions, assigned patients, treatment
  //    progress, and follow-up requirements. ZERO financial information.
  // =========================================================================
  if (isClinicalRole(role)) {
    const myTherapistId = currentUser.therapistId;
    const myScopedAppointments = appointments.filter(
      (a) => !myTherapistId || a.therapistId === myTherapistId
    );
    const myAppointmentsInRange = myScopedAppointments
      .filter(
        (a) =>
          a.status !== 'cancelled' &&
          isDateInOverviewPeriod(a.date, period, referenceDate)
      )
      .sort((a, b) =>
        a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
      );

    const myUpcomingAppointments = myScopedAppointments
      .filter(
        (a) =>
          a.status !== 'cancelled' &&
          a.status !== 'completed' &&
          (a.date > referenceDate ||
            (a.date === referenceDate &&
              (a.status === 'scheduled' || a.status === 'confirmed')))
      )
      .sort((a, b) =>
        a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
      );

    const myAssignedPatients = myTherapistId
      ? patients.filter((p) => p.treatingTherapistId === myTherapistId)
      : patients;

    const mySessions = myTherapistId
      ? sessions.filter((s) => s.therapistId === myTherapistId)
      : sessions;

    const activeOrWaitingSessions = mySessions.filter(
      (s) => s.status === 'in-session' || s.status === 'checked-in'
    );
    // Keep reminders private to the clinician who owns the session.
    // Accounts without a linked therapist profile see only reminders they documented.
    const exerciseFollowUps = mySessions
      .filter(
        (session) =>
          session.exerciseFollowUpAt &&
          !session.exerciseFollowUpCompleted &&
          (myTherapistId
            ? session.therapistId === myTherapistId
            : session.documentedByUserId === currentUser.id)
      )
      .sort((a, b) => (a.exerciseFollowUpAt ?? '').localeCompare(b.exerciseFollowUpAt ?? ''));

    const activePlans = plans
      .filter((pl) => pl.status === 'Active')
      .filter((pl) => {
        if (!myTherapistId) return true;
        const patient = patientsById.get(pl.patientId);
        return (
          pl.therapistId === myTherapistId ||
          !patient?.treatingTherapistId ||
          patient.treatingTherapistId === myTherapistId
        );
      });

    const clinicalNow = getOperationalNow(referenceDate);

    return (
      <div className="space-y-6 pb-8" data-testid="overview-clinical">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="typo-page-title text-ink">
              {tx('Clinical Overview', 'نظرة عامة سريرية')}
            </h1>
            <p className="typo-helper text-ink-muted">
              {tx(
                `Welcome, ${currentUser.displayName} · Personal schedule, assigned patients, and clinical outcomes`,
                `مرحباً ${currentUser.displayName} · جدولك السريري، المرضى المسندون، ومؤشرات التحسن`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <OverviewFilterBar
              period={period}
              onChangePeriod={setPeriod}
              referenceDate={referenceDate}
              onChangeReferenceDate={setReferenceDate}
            />
            <Button size="sm" onClick={() => onNavigate('doctor-workspace')}>
              <Stethoscope className="h-4 w-4" />
              {tx('Doctor Workspace', 'مساحة الطبيب')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onNavigate('sessions')}>
              <ClipboardList className="h-4 w-4" />
              {tx('Sessions', 'الجلسات')}
            </Button>
          </div>
        </div>

        {exerciseFollowUps.length > 0 && (
          <section
            aria-label={tx('Exercise follow-up reminders', 'تذكيرات متابعة التمارين')}
            data-testid="exercise-follow-up-reminders"
            className="rounded-xl border border-warning-line bg-warning-bg/60 p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">{tx('Exercise follow-ups', 'متابعة التمارين المنزلية')}</h2>
                <p className="mt-0.5 text-xs text-ink-muted">{tx('Scheduled reminders assigned to your patients', 'تذكيرات مجدولة للمرضى المسندين إليك')}</p>
              </div>
              <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-ink dark:bg-surface">{exerciseFollowUps.length}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {exerciseFollowUps.slice(0, 6).map((session) => {
                const patient = patientsById.get(session.patientId);
                const dueAt = new Date(session.exerciseFollowUpAt ?? '');
                const isDue = dueAt.getTime() <= currentTimestamp;
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onOpenSession(session.id)}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-line bg-white/90 px-3 py-2.5 text-start transition-colors hover:border-primary dark:bg-surface"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{patient?.name ?? tx('Patient', 'مريض')}</span>
                      <span className="mt-0.5 block text-xs text-ink-muted">{dueAt.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US')}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${isDue ? 'bg-warning-bg text-warning' : 'bg-primary-soft text-primary'}`}>
                      {isDue ? tx('Due', 'مستحق') : tx('Upcoming', 'قادم')}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 4 Focused Clinical KPIs */}
        <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <MetricCard
            label={
              period === 'today'
                ? tx('My Appointments Today', 'مواعيدي اليوم')
                : period === 'month'
                  ? tx('My Appointments (Month)', 'مواعيدي هذا الشهر')
                  : tx('All My Appointments', 'جميع مواعيدي')
            }
            value={myAppointmentsInRange.length}
            hint={tx(`Ref: ${referenceDate}`, `التاريخ: ${referenceDate}`)}
            icon={<CalendarCheck className="h-4 w-4" />}
          />
          <MetricCard
            label={tx('Assigned Patients', 'المرضى المسندون')}
            value={myAssignedPatients.length}
            hint={tx(`${activePlans.length} active plan(s)`, `${activePlans.length} خطة نشطة`)}
            icon={<Users className="h-4 w-4" />}
          />
          <MetricCard
            label={tx('Waiting & Active Sessions', 'الانتظار والجلسات الجارية')}
            value={activeOrWaitingSessions.length}
            hint={tx('Ready for clinical care', 'جاهز للرعاية السريرية')}
            icon={<Activity className="h-4 w-4" />}
            tone={activeOrWaitingSessions.length > 0 ? 'warning' : 'neutral'}
          />
          <MetricCard
            label={tx('Needs Documentation', 'تحتاج توثيق')}
            value={clinicalPerformance.pendingDocumentationCount}
            hint={tx('Draft or pending notes', 'مسودة أو بدون ملاحظات')}
            icon={<FileText className="h-4 w-4" />}
            tone={clinicalPerformance.pendingDocumentationCount > 0 ? 'info' : 'positive'}
          />
        </section>

        {/* Today's / Range Clinical Queue + Active Plans */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    {tx('Patient Clinical Queue', 'قائمة المرضى السريرية')}
                  </CardTitle>
                  <CardDescription>
                    {tx(
                      'Jump straight into session documentation or patient EMR without searching twice',
                      'انتقل مباشرة لتوثيق الجلسة أو السجل الطبي للمريض دون إعادة البحث'
                    )}
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onNavigate('appointments')}
                >
                  {tx('Full Calendar', 'التقويم الكامل')}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx('Date & Time', 'التاريخ والوقت')}</TableHead>
                    <TableHead>{tx('Patient', 'المريض')}</TableHead>
                    <TableHead>{tx('Room', 'الغرفة')}</TableHead>
                    <TableHead>{tx('Status', 'الحالة')}</TableHead>
                    <TableHead className="text-end">{tx('Action', 'الإجراء')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {myAppointmentsInRange.length === 0 ? (
                    <TableEmpty colSpan={5}>
                      {tx(
                        'No clinical appointments scheduled in this date range.',
                        'لا توجد مواعيد سريرية مجدولة في هذه الفترة.'
                      )}
                    </TableEmpty>
                  ) : (
                    myAppointmentsInRange.slice(0, 8).map((appt) => {
                      const patient = patientsById.get(appt.patientId);
                      const linkedSession = sessions.find(
                        (s) => s.appointmentId === appt.id || s.id === appt.sessionId
                      );
                      const tone = getAppointmentTone(appt, clinicalNow);
                      return (
                        <TableRow key={appt.id}>
                          <TableCell className="font-mono-data whitespace-nowrap">
                            {period !== 'today' ? `${appt.date} · ` : ''}
                            {formatHourTime(appt.startHour)}
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => onJumpToPatient(appt.patientId)}
                              className="text-start hover:underline"
                            >
                              <p className="typo-label font-semibold text-ink">
                                {patient?.name ?? appt.patientId}
                              </p>
                              <p className="typo-helper text-ink-muted line-clamp-1">
                                {patient?.diagnosis || appt.reason}
                              </p>
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {translateRoom(appt.room, locale)}
                          </TableCell>
                          <TableCell>
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${APPOINTMENT_TONE_CLASSES[tone]}`}
                            >
                              {getAppointmentPresentationLabel(appt, clinicalNow, locale)}
                            </span>
                          </TableCell>
                          <TableCell className="text-end">
                            <div className="inline-flex items-center gap-1.5">
                              {linkedSession && (
                                <Button
                                  size="sm"
                                  onClick={() => onOpenSession(linkedSession.id)}
                                >
                                  {linkedSession.status === 'completed'
                                    ? tx('View Note', 'عرض التوثيق')
                                    : tx('Document', 'توثيق')}
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onJumpToPatient(appt.patientId)}
                              >
                                {tx('EMR', 'السجل')}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Active Treatment Plans', 'خطط العلاج النشطة')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Remaining sessions across your active rehabilitation plans',
                  'الجلسات المتبقية لخطط التأهيل النشطة'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {activePlans.length === 0 ? (
                <EmptyState
                  title={tx('No active plans', 'لا توجد خطط نشطة')}
                  description={tx(
                    'Create a rehabilitation plan from any patient EMR.',
                    'يمكنك إنشاء خطة علاجية من السجل الطبي لأي مريض.'
                  )}
                />
              ) : (
                activePlans.slice(0, 6).map((plan) => {
                  const patient = patientsById.get(plan.patientId);
                  const planProgress = getRemainingPlanSessions(plan, sessions);
                  const completed = planProgress.completedCount;
                  const pct =
                    plan.totalSessions > 0
                      ? Math.min(100, Math.round((completed / plan.totalSessions) * 100))
                      : 0;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => onJumpToPatient(plan.patientId)}
                      className="w-full rounded-xl border border-line bg-canvas/50 p-3 text-start transition-colors hover:border-primary/40 dark:bg-surface"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="typo-label font-semibold text-ink truncate">
                          {patient?.name ?? plan.patientId}
                        </span>
                        <span className="typo-helper font-mono-data text-primary shrink-0">
                          {completed}/{plan.totalSessions}
                        </span>
                      </div>
                      <p className="typo-helper mt-0.5 text-ink-muted truncate">{plan.title}</p>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Personal Clinical Performance & Recovery Outcomes */}
        <ClinicalPerformanceSection
          performance={clinicalPerformance}
          period={period}
          onNavigate={onNavigate}
          title={tx('My Clinical Performance & Outcomes', 'أدائي السريري ومؤشرات التحسن')}
          subtitle={tx(
            'Your completed sessions, upcoming workload, and verified patient progress',
            'جلساتك المكتملة، الحمل القادم، ومؤشرات تحسن مرضاك'
          )}
        />

        {/* Upcoming Personal Appointments & Follow-Up Requirements */}
        <AppointmentsFollowUpSection
          upcomingAppointments={myUpcomingAppointments}
          followUpRequirements={clinicalPerformance.followUpRequirements}
          patientsById={patientsById}
          therapistsById={therapistsById}
          referenceDate={referenceDate}
          onJumpToPatient={onJumpToPatient}
          onOpenAppointment={onOpenAppointment}
          onOpenSession={onOpenSession}
          onNavigate={onNavigate}
          showClinicalFollowUps={true}
        />
      </div>
    );
  }

  // =========================================================================
  // 3. RECEPTIONIST OVERVIEW — Front Desk Operations, Arrivals, Queue, Rooms
  //    ZERO financial analytics or revenue charts.
  // =========================================================================
  if (role === 'receptionist') {
    const rangeAppts = appointments
      .filter((a) => isDateInOverviewPeriod(a.date, period, referenceDate))
      .sort((a, b) =>
        a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
      );
    const waitingCount = rangeAppts.filter(
      (a) => a.status === 'checked-in' || a.status === 'waiting'
    ).length;
    const activeCount = rangeAppts.filter((a) => a.status === 'in-session').length;
    const availableTherapists = therapists.filter((t) => t.status === 'available');
    const nowCtx = getOperationalNow(referenceDate);

    return (
      <div className="space-y-6 pb-8" data-testid="overview-receptionist">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="typo-page-title text-ink">
              {tx('Reception & Front Desk', 'الاستقبال وقائمة الانتظار')}
            </h1>
            <p className="typo-helper text-ink-muted">
              {tx(
                `Appointments, patient registration, check-in desk, and room availability (${referenceDate})`,
                `المواعيد، تسجيل المرضى، مكتب تسجيل الحضور، وتوفر الغرف (${referenceDate})`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <OverviewFilterBar
              period={period}
              onChangePeriod={setPeriod}
              referenceDate={referenceDate}
              onChangeReferenceDate={setReferenceDate}
            />
            <Button size="sm" onClick={onQuickRegister}>
              <UserPlus className="h-4 w-4" />
              {tx('Register Patient', 'تسجيل مريض')}
            </Button>
          </div>
        </div>

        {/* 4 Front-Desk KPIs */}
        <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <MetricCard
            label={
              period === 'today'
                ? tx("Today's Appointments", 'مواعيد اليوم')
                : period === 'month'
                  ? tx("Month's Appointments", 'مواعيد الشهر')
                  : tx('All Appointments', 'جميع المواعيد')
            }
            value={rangeAppts.filter((a) => a.status !== 'cancelled').length}
            hint={tx(`Ref: ${referenceDate}`, `التاريخ: ${referenceDate}`)}
            icon={<CalendarCheck className="h-4 w-4" />}
          />
          <MetricCard
            label={tx('Waiting Queue', 'قائمة الانتظار')}
            value={waitingCount}
            hint={tx('Checked-in patients', 'مرضى بانتظار الأخصائي')}
            icon={<Clock className="h-4 w-4" />}
            tone={waitingCount > 0 ? 'warning' : 'neutral'}
          />
          <MetricCard
            label={tx('In Session', 'جلسات نشطة')}
            value={activeCount}
            hint={tx(
              `${(summary.room1Busy ? 1 : 0) + (summary.room2Busy ? 1 : 0)}/2 rooms occupied`,
              `${(summary.room1Busy ? 1 : 0) + (summary.room2Busy ? 1 : 0)}/2 غرف مشغولة`
            )}
            icon={<Activity className="h-4 w-4" />}
            tone="info"
          />
          <MetricCard
            label={tx('Available Therapists', 'الأخصائيون المتاحون')}
            value={availableTherapists.length}
            hint={tx(`of ${therapists.length} active`, `من أصل ${therapists.length}`)}
            icon={<Users className="h-4 w-4" />}
            tone="positive"
          />
        </section>

        {/* Clinic Operations (New Patients, Cancelled, No-Show, Upcoming, Room Utilization — no clinical plans) */}
        <ClinicOperationsSection
          operations={clinicOperations}
          period={period}
          onNavigate={onNavigate}
          onJumpToPatient={onJumpToPatient}
          showTreatmentPlans={false}
        />

        {/* Front-Desk Check-In Queue + Therapist Availability */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Front-Desk Arrival & Check-In Queue', 'قائمة الحضور وتسجيل الوصول')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Confirm arrivals, check in waiting patients, or manage appointment slots',
                  'تأكيد المواعيد وتسجيل وصول المرضى أو إدارة تفاصيل الموعد'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx('Time', 'الوقت')}</TableHead>
                    <TableHead>{tx('Patient', 'المريض')}</TableHead>
                    <TableHead>{tx('Therapist & Room', 'الأخصائي والغرفة')}</TableHead>
                    <TableHead>{tx('Status', 'الحالة')}</TableHead>
                    <TableHead className="text-end">{tx('Actions', 'الإجراءات')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rangeAppts.length === 0 ? (
                    <TableEmpty colSpan={5}>
                      {tx(
                        'No appointments scheduled in this date range.',
                        'لا توجد مواعيد مجدولة في هذه الفترة.'
                      )}
                    </TableEmpty>
                  ) : (
                    rangeAppts.slice(0, 10).map((appt) => {
                      const patient = patientsById.get(appt.patientId);
                      const therapist = therapistsById.get(appt.therapistId);
                      const tone = getAppointmentTone(appt, nowCtx);
                      const canManage = canManageAppointmentFlow(role);
                      return (
                        <TableRow key={appt.id}>
                          <TableCell className="font-mono-data whitespace-nowrap">
                            {period !== 'today' ? `${appt.date} · ` : ''}
                            {formatHourTime(appt.startHour)}
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => onJumpToPatient(appt.patientId)}
                              className="text-start hover:underline"
                            >
                              <p className="typo-label font-semibold text-ink">
                                {patient?.name ?? appt.patientId}
                              </p>
                              <p className="typo-helper font-mono-data text-ink-muted">
                                {patient?.patientCode}
                              </p>
                            </button>
                          </TableCell>
                          <TableCell>
                            <p className="typo-label text-ink">
                              {therapist?.name ?? tx('Unassigned', 'غير محدد')}
                            </p>
                            <p className="typo-helper text-ink-muted">
                              {translateRoom(appt.room, locale)}
                            </p>
                          </TableCell>
                          <TableCell>
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${APPOINTMENT_TONE_CLASSES[tone]}`}
                            >
                              {getAppointmentPresentationLabel(appt, nowCtx, locale)}
                            </span>
                          </TableCell>
                          <TableCell className="text-end">
                            <div className="inline-flex items-center gap-1.5">
                              {canManage && appt.status === 'scheduled' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => onUpdateAppointmentStatus(appt.id, 'confirmed')}
                                >
                                  {tx('Confirm', 'تأكيد')}
                                </Button>
                              )}
                              {canManage &&
                                (appt.status === 'scheduled' || appt.status === 'confirmed') && (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      onUpdateAppointmentStatus(appt.id, 'checked-in')
                                    }
                                  >
                                    {tx('Check In', 'تسجيل حضور')}
                                  </Button>
                                )}
                              {isAppointmentMovable(appt.status) && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => onOpenAppointment(appt.id)}
                                >
                                  {tx('Manage', 'إدارة')}
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Therapist Availability', 'توفر الأخصائيين')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Live availability across clinic rooms',
                  'حالة التوفر المباشرة في غرف العلاج'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {therapists.map((th) => (
                <div
                  key={th.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/50 px-3 py-2.5 dark:bg-surface"
                >
                  <div className="min-w-0">
                    <p className="typo-label font-semibold text-ink truncate">{th.name}</p>
                    <p className="typo-helper text-ink-muted truncate">{th.specialty}</p>
                  </div>
                  <StatusPill
                    tone={
                      th.status === 'available'
                        ? 'success'
                        : th.status === 'in-session'
                          ? 'info'
                          : th.status === 'home-visit'
                            ? 'warning'
                            : 'neutral'
                    }
                    label={translateTherapistLiveStatus(th.status, locale)}
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Upcoming Appointments (no clinical follow-ups exposed to receptionist) */}
        <AppointmentsFollowUpSection
          upcomingAppointments={clinicOperations.upcomingAppointments}
          followUpRequirements={[]}
          patientsById={patientsById}
          therapistsById={therapistsById}
          referenceDate={referenceDate}
          onJumpToPatient={onJumpToPatient}
          onOpenAppointment={onOpenAppointment}
          onOpenSession={onOpenSession}
          onNavigate={onNavigate}
          showClinicalFollowUps={false}
        />
      </div>
    );
  }

  // =========================================================================
  // 4. CASHIER OVERVIEW — Invoices, Collections, Outstanding Balances & Custody
  //    Strictly scoped to Cashier's backend-projected records (sessions: []).
  // =========================================================================
  if (role === 'cashier') {
    const currencyOpenDrawers = custodyAccounts.filter(
      (a) => a.status === 'Open' && (a.currency ?? 'USD') === selectedCurrency
    );
    const myOpenDrawers = currencyOpenDrawers.filter(
      (a) => a.employeeId === (currentUser.employeeId || '')
    );
    const openDrawer = myOpenDrawers[0] ?? currencyOpenDrawers[0];
    const drawerExpected = openDrawer
      ? computeCustodyReconciliation(openDrawer).expectedCash
      : 0;
    const openInvoices = invoices.filter(
      (inv) =>
        (inv.status === 'Unpaid' || inv.status === 'Partial') &&
        (inv.currency ?? 'USD') === selectedCurrency
    );
    const totalUncollected = openInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.totalAmount - inv.paidAmount),
      0
    );

    return (
      <div className="space-y-6 pb-8" data-testid="overview-cashier">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="typo-page-title text-ink">
                {tx('Cashier & Collections Overview', 'نظرة عامة للخزينة والتحصيل')}
              </h1>
              <p className="typo-helper text-ink-muted">
                {tx(
                  `Cash drawer custody, open invoices, collections, and therapist requests (${referenceDate})`,
                  `عهدة درج النقدية، الفواتير المفتوحة، التحصيلات، وطلبات الأخصائيين (${referenceDate})`
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button size="sm" onClick={() => onOpenCashier()}>
                <CircleDollarSign className="h-4 w-4" />
                {tx('Open Cashier', 'فتح الخزينة')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('custody')}>
                <Wallet className="h-4 w-4" />
                {tx('Cash Custody', 'عهدة النقدية')}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
            <OverviewFilterBar
              period={period}
              onChangePeriod={setPeriod}
              referenceDate={referenceDate}
              onChangeReferenceDate={setReferenceDate}
              currency={selectedCurrency}
              onChangeCurrency={handleCurrencyChange}
            />
          </div>
        </div>

        <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <MetricCard
            label={tx(`Drawer Expected Cash (${selectedCurrency})`, `النقد المتوقع بالدرج (${selectedCurrency})`)}
            value={
              openDrawer
                ? formatCurrency(drawerExpected, openDrawer.currency ?? selectedCurrency, locale)
                : tx(`No Open ${selectedCurrency} Drawer`, `لا يوجد درج ${selectedCurrency} مفتوح`)
            }
            hint={
              openDrawer
                ? tx(`Drawer: ${openDrawer.employeeName}`, `الدرج: ${openDrawer.employeeName}`)
                : tx('Open drawer in Cash Custody', 'افتح الدرج من عهدة النقدية')
            }
            icon={<Wallet className="h-4 w-4" />}
            tone={openDrawer ? 'positive' : 'warning'}
          />
          <MetricCard
            label={tx('Collected Today', 'المحصل اليوم')}
            value={formatCurrency(
              financialInsights?.collectedTodayNet ?? 0,
              selectedCurrency,
              locale
            )}
            hint={tx(`Date: ${referenceDate}`, `التاريخ: ${referenceDate}`)}
            icon={<CircleDollarSign className="h-4 w-4" />}
          />
          <MetricCard
            label={tx('Open & Partial Invoices', 'فواتير مفتوحة وجزئية')}
            value={openInvoices.length}
            hint={tx(
              `Remaining: ${formatCurrency(totalUncollected, selectedCurrency, locale)}`,
              `المتبقي: ${formatCurrency(totalUncollected, selectedCurrency, locale)}`
            )}
            icon={<FileText className="h-4 w-4" />}
            tone={openInvoices.length > 0 ? 'warning' : 'positive'}
          />
          <MetricCard
            label={tx('Pending Collection Requests', 'طلبات تحصيل معلقة')}
            value={pendingCollectionRequests.length}
            hint={tx('Hand-offs from therapists', 'طلبات من الأخصائيين')}
            icon={<CheckCircle2 className="h-4 w-4" />}
            tone={pendingCollectionRequests.length > 0 ? 'info' : 'neutral'}
          />
        </section>

        {financialInsights && (
          <FinancialPositionSection
            insights={financialInsights}
            period={period}
            referenceDate={referenceDate}
            canOpenFinancials={false}
          />
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Pending Collection Requests', 'طلبات التحصيل المعلقة')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Therapist service hand-offs awaiting payment collection',
                  'خدمات مرسلة من الأخصائيين بانتظار التحصيل'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {pendingCollectionRequests.length === 0 ? (
                <EmptyState
                  title={tx('Queue is clear', 'لا توجد طلبات معلقة')}
                  description={tx(
                    'All therapist collection requests have been handled.',
                    'تمت معالجة جميع طلبات التحصيل.'
                  )}
                />
              ) : (
                pendingCollectionRequests.map((req) => {
                  const patient = patientsById.get(req.patientId);
                  return (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-warning-line/70 bg-warning-bg/50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="typo-label font-semibold text-ink truncate">
                          {patient?.name ?? req.patientId}
                        </p>
                        <p className="typo-helper text-ink-muted truncate">
                          {req.note || formatCurrency(req.amountDue, selectedCurrency, locale)}
                        </p>
                      </div>
                      <Button size="sm" onClick={() => onOpenCashier(req.sessionId)}>
                        {tx('Collect', 'تحصيل')}
                      </Button>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    {tx(
                      `Unpaid & Partial Invoices (${selectedCurrency})`,
                      `الفواتير غير المدفوعة والجزئية (${selectedCurrency})`
                    )}
                  </CardTitle>
                  <CardDescription>
                    {tx(
                      'Select any open invoice in Cashier to collect payment',
                      'اختر أي فاتورة مفتوحة في الخزينة لتحصيل المبلغ'
                    )}
                  </CardDescription>
                </div>
                <Button size="sm" variant="secondary" onClick={() => onOpenCashier()}>
                  {tx('Go to Cashier', 'الذهاب للخزينة')}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx('Invoice', 'الفاتورة')}</TableHead>
                    <TableHead>{tx('Patient', 'المريض')}</TableHead>
                    <TableHead>{tx('Remaining', 'المتبقي')}</TableHead>
                    <TableHead>{tx('Status', 'الحالة')}</TableHead>
                    <TableHead className="text-end">{tx('Action', 'الإجراء')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {openInvoices.length === 0 ? (
                    <TableEmpty colSpan={5}>
                      {tx(
                        `All ${selectedCurrency} invoices are fully settled.`,
                        `جميع فواتير ${selectedCurrency} مسددة بالكامل.`
                      )}
                    </TableEmpty>
                  ) : (
                    openInvoices.slice(0, 8).map((inv) => {
                      const patient = patientsById.get(inv.patientId);
                      const remaining = Math.max(0, inv.totalAmount - inv.paidAmount);
                      return (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono-data">{inv.invoiceNumber}</TableCell>
                          <TableCell className="typo-label font-medium text-ink">
                            {patient?.name ?? inv.patientId}
                          </TableCell>
                          <TableCell className="font-mono-data font-semibold text-ink">
                            {formatCurrency(remaining, inv.currency ?? selectedCurrency, locale)}
                          </TableCell>
                          <TableCell>
                            <StatusPill
                              tone={inv.status === 'Partial' ? 'warning' : 'danger'}
                              label={inv.status}
                            />
                          </TableCell>
                          <TableCell className="text-end">
                            <Button size="sm" onClick={() => onOpenCashier(inv.sessionId)}>
                              {tx('Collect', 'تحصيل')}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 5. ACCOUNTANT OVERVIEW — Financial Reports, Analytics, Custody & Ledger
  //    Full financial clarity with ZERO clinical notes exposed.
  // =========================================================================
  if (role === 'accountant') {
    const openInvoices = invoices.filter(
      (inv) =>
        (inv.status === 'Unpaid' || inv.status === 'Partial') &&
        (inv.currency ?? 'USD') === selectedCurrency
    );

    return (
      <div className="space-y-6 pb-8" data-testid="overview-accountant">
        <OverviewPremiumHero
          role={role}
          period={period}
          onChangePeriod={setPeriod}
          referenceDate={referenceDate}
          onChangeReferenceDate={setReferenceDate}
          selectedCurrency={selectedCurrency}
          onChangeSelectedCurrency={handleCurrencyChange}
          showFinancialSummaryOverride={canViewFinancialReports}
          demoMode={demoMode}
          hideKpiRow={true}
          hideTopDoctors={true}
          title={tx('Financial & Accounting Overview', 'النظرة المالية والمحاسبية')}
          subtitle={tx(
            'Verified collections, payment methods, outstanding receivables, and cash custody reconciliation',
            'التحصيلات المؤكدة، وسائل الدفع، الأرصدة المستحقة، ومطابقة عهدة النقدية'
          )}
          quickActions={
            <div className="flex items-center gap-1.5">
              <Button size="sm" onClick={() => onNavigate('financials')}>
                <CircleDollarSign className="h-3.5 w-3.5" />
                {tx('Financial Ledger', 'السجل المالي')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('custody')}>
                <Wallet className="h-3.5 w-3.5" />
                {tx('Custody', 'العهدة')}
              </Button>
            </div>
          }
          therapists={therapists}
          sessions={sessions}
          appointments={appointments}
          invoices={invoices}
          transactions={transactions}
          activeCurrency={activeCurrency}
          onNavigate={onNavigate}
        />

        {financialInsights && (
          <FinancialPositionSection
            insights={financialInsights}
            period={period}
            referenceDate={referenceDate}
            onNavigate={onNavigate}
            canOpenFinancials={true}
          />
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-primary" />
                {tx('Cash Custody & Handovers', 'عهدة النقدية والتسليمات')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Active cash drawers and handover reconciliation flags',
                  'أدراج النقدية المفتوحة وتنبيهات مطابقة التسليم'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-line bg-canvas/70 p-3 dark:bg-surface">
                  <p className="typo-label text-ink-muted">{tx('Open Drawers', 'أدراج مفتوحة')}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-ink">
                    {custodyAccounts.filter((c) => c.status === 'Open').length}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-canvas/70 p-3 dark:bg-surface">
                  <p className="typo-label text-ink-muted">{tx('Variance Flags', 'فروقات مسجلة')}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-ink">
                    {handovers.filter((h) => Math.abs(h.variance) >= 0.01).length}
                  </p>
                </div>
              </div>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('custody')}>
                {tx('Inspect Custody Accounts', 'مراجعة حسابات العهدة')}
              </Button>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    {tx(
                      `Open Patient Receivables (${selectedCurrency})`,
                      `أرصدة المرضى المفتوحة (${selectedCurrency})`
                    )}
                  </CardTitle>
                  <CardDescription>
                    {tx(
                      'Unpaid and partially settled invoices requiring follow-up',
                      'الفواتير غير المسددة والجزئية التي تتطلب متابعة'
                    )}
                  </CardDescription>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('financials')}>
                  {tx('All Invoices', 'جميع الفواتير')}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx('Invoice', 'الفاتورة')}</TableHead>
                    <TableHead>{tx('Date', 'التاريخ')}</TableHead>
                    <TableHead>{tx('Billed', 'المفوتر')}</TableHead>
                    <TableHead>{tx('Remaining', 'المتبقي')}</TableHead>
                    <TableHead>{tx('Status', 'الحالة')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {openInvoices.length === 0 ? (
                    <TableEmpty colSpan={5}>
                      {tx(
                        `No open ${selectedCurrency} receivables.`,
                        `لا توجد أرصدة مفتوحة بعملة ${selectedCurrency}.`
                      )}
                    </TableEmpty>
                  ) : (
                    openInvoices.slice(0, 8).map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-mono-data">{inv.invoiceNumber}</TableCell>
                        <TableCell className="font-mono-data text-ink-muted">
                          {inv.issuedDate}
                        </TableCell>
                        <TableCell className="font-mono-data">
                          {formatCurrency(inv.totalAmount, selectedCurrency, locale)}
                        </TableCell>
                        <TableCell className="font-mono-data font-semibold text-[#A47D27] dark:text-[#E7CA7E]">
                          {formatCurrency(
                            Math.max(0, inv.totalAmount - inv.paidAmount),
                            selectedCurrency,
                            locale
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusPill
                            tone={inv.status === 'Partial' ? 'warning' : 'danger'}
                            label={inv.status}
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 6. HR OVERVIEW — Staff Directory, Role Headcount & Payroll Status Only
  //    Strictly respects HR permissions (zero financial revenue or EMR notes).
  // =========================================================================
  if (role === 'hr') {
    const staffSummary = computeOverviewStaffSummary({ staffUsers, therapists });

    return (
      <div className="space-y-6 pb-8" data-testid="overview-hr">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="typo-page-title text-ink">
              {tx('HR & Staff Overview', 'نظرة عامة للموارد البشرية والطاقم')}
            </h1>
            <p className="typo-helper text-ink-muted">
              {tx(
                `${currentUser.displayName} · Authorized staff directory, active headcount, and payroll status`,
                `${currentUser.displayName} · دليل الموظفين، القوى العاملة النشطة، وحالة الرواتب`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => onNavigate('users')}>
              <Users className="h-4 w-4" />
              {tx('Staff & Roles', 'الموظفون والأدوار')}
            </Button>
            <Button variant="secondary" onClick={() => onNavigate('audit')}>
              <ShieldCheck className="h-4 w-4" />
              {tx('Audit Log', 'سجل التدقيق')}
            </Button>
          </div>
        </div>

        <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <MetricCard
            label={tx('Total Staff Accounts', 'إجمالي حسابات الطاقم')}
            value={staffSummary.totalStaff}
            hint={tx('Clinic staff directory', 'دليل موظفي العيادة')}
            icon={<Users className="h-4 w-4" />}
          />
          <MetricCard
            label={tx('Active Staff', 'الموظفون النشطون')}
            value={staffSummary.activeStaff}
            hint={tx(`${staffSummary.inactiveStaff} inactive`, `${staffSummary.inactiveStaff} غير نشط`)}
            icon={<UserCheck className="h-4 w-4" />}
            tone="positive"
          />
          <MetricCard
            label={tx('Clinical Practitioners', 'الأخصائيون السريريون')}
            value={staffSummary.clinicalCount}
            hint={tx(`${therapists.length} therapist profiles`, `${therapists.length} ملف أخصائي`)}
            icon={<Stethoscope className="h-4 w-4" />}
            tone="info"
          />
          <MetricCard
            label={tx('Admin & Support Staff', 'الإدارة والاستقبال والدعم')}
            value={staffSummary.adminOperationsCount}
            hint={tx('Operations & front-desk roles', 'أدوار التشغيل والاستقبال')}
            icon={<ClipboardList className="h-4 w-4" />}
          />
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Staff Directory by Role', 'توزيع الموظفين حسب الدور')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Live staff accounts loaded from authorized HR permissions',
                  'حسابات الموظفين المحملة وفق صلاحيات الموارد البشرية'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {staffUsers.length === 0 ? (
                <EmptyState
                  title={tx('Staff accounts summary', 'ملخص حسابات الموظفين')}
                  description={tx(
                    'Open Staff & Roles to inspect the full clinic roster.',
                    'افتح شاشة الموظفين والأدوار لعرض القائمة الكاملة.'
                  )}
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tx('Staff Member', 'الموظف')}</TableHead>
                      <TableHead>{tx('Role', 'الدور')}</TableHead>
                      <TableHead>{tx('Title', 'المسمى الوظيفي')}</TableHead>
                      <TableHead className="text-end">{tx('Status', 'الحالة')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staffUsers.slice(0, 10).map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="typo-label font-semibold text-ink">
                          {u.displayName}
                        </TableCell>
                        <TableCell className="typo-helper text-ink-muted">
                          {translateUserRole(u.role, locale)}
                        </TableCell>
                        <TableCell className="typo-helper text-ink-muted">{u.title}</TableCell>
                        <TableCell className="text-end">
                          <StatusPill
                            tone={u.isActive !== false ? 'success' : 'neutral'}
                            label={
                              u.isActive !== false
                                ? tx('Active', 'نشط')
                                : tx('Inactive', 'غير نشط')
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {tx('Payroll & Compensation Status', 'حالة الرواتب والمستحقات')}
              </CardTitle>
              <CardDescription>
                {tx(
                  'Payroll ledger integration status',
                  'حالة تفعيل سجل الرواتب في النظام'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-xl border border-dashed border-[#D6DFEA] bg-[#FAFAF8] p-4 dark:border-white/12 dark:bg-[#0E1A2D]">
                <div className="flex items-start gap-2.5">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#5D6E85] dark:text-[#9AA9BE]" />
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {tx('Payroll Due: Not Configured', 'الرواتب المستحقة: غير مفعلة')}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {tx(
                        'No payroll ledger records exist in this database yet. No estimated salary liabilities are invented.',
                        'لا توجد سجلات رواتب في قاعدة البيانات حالياً. لا يتم عرض أي أرقام تقديرية غير حقيقية.'
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {staffSummary.roleBreakdown.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="typo-label font-semibold text-ink">
                    {tx('Headcount by Role', 'العدد حسب الدور')}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {staffSummary.roleBreakdown.map((item) => (
                      <div
                        key={item.role}
                        className="flex items-center justify-between rounded-lg border border-line bg-canvas/50 px-3 py-2 text-xs dark:bg-surface"
                      >
                        <span className="truncate text-ink-muted">
                          {translateUserRole(item.role as UserRole, locale)}
                        </span>
                        <span className="font-mono-data font-bold text-ink">{item.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 7. IT SUPPORT & FALLBACK WORKSPACE OVERVIEW
  // =========================================================================
  return (
    <div className="space-y-6 pb-8" data-testid="overview-secondary-role">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="typo-page-title text-ink">
            {tx('Workspace Overview', 'نظرة عامة على مساحة العمل')}
          </h1>
          <p className="typo-helper text-ink-muted">
            {currentUser.displayName} · {translateUserRole(role, locale)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {role === 'it_support' && (
            <Button onClick={() => onNavigate('monitoring')}>
              <ShieldCheck className="h-4 w-4" />
              {tx('Open Technical Monitoring', 'فتح المراقبة التقنية')}
            </Button>
          )}
          <Button variant="secondary" onClick={() => onNavigate('settings')}>
            {tx('Clinic Settings', 'إعدادات العيادة')}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {tx('Authorized Workspace Summary', 'ملخص مساحة العمل المصرح بها')}
          </CardTitle>
          <CardDescription>
            {tx(
              'Use the navigation menu or top header monitoring badge to open your authorized tools.',
              'استخدم قائمة التنقل أو أيقونة المراقبة في الشريط العلوي لفتح الأدوات المصرح لك بها.'
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {role === 'it_support' && (
            <Button variant="secondary" onClick={() => onNavigate('monitoring')}>
              {tx('Technical Monitoring Center', 'مركز المراقبة التقنية')}
            </Button>
          )}
          {canViewAuditSection && (
            <Button variant="secondary" onClick={() => onNavigate('audit')}>
              {tx('Audit Log', 'سجل التدقيق')}
            </Button>
          )}
          <Button variant="secondary" onClick={() => onNavigate('settings')}>
            {tx('Clinic Settings', 'إعدادات العيادة')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
