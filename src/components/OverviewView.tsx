import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  Clock,
  FileText,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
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
  TechnicalIssue,
  Therapist,
  TherapistStatus,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canAccessCashier,
  canAccessFinancials,
  canAccessTechnicalMonitoring,
  computeFinancialSummaryByCurrency,
  getRemainingPlanSessions,
  ReceptionSummary,
  formatHourTime,
} from '../utils/clinicLogic';
import {
  APPOINTMENT_TONE_CLASSES,
  canManageAppointmentFlow,
  getAppointmentPresentation,
  getAppointmentPresentationLabel,
  getAppointmentTone,
  getOperationalNow,
  isAppointmentMovable,
  type AppointmentPresentation,
  type AppointmentTone,
} from '../utils/appointmentStatus';
import { buildDashboardModel } from '../utils/dashboardData';
import {
  buildAppointmentHourHistogram,
  buildAppointmentOutcomeSummary,
  buildCollectionHistogram,
  buildCustomDashboardRangeWindow,
  buildDashboardRangeSummary,
  buildDashboardRangeWindow,
  buildDoctorPerformanceSummary,
  buildOpenCapacitySummary,
  buildRecordCountHistogram,
  formatRangeLabel,
  isDateInWindow,
  isHistogramEmpty,
  type DashboardHistogramBucket,
  type DashboardRangeKey,
} from '../utils/dashboardRanges';
import { formatCurrency } from '../utils/money';
import {
  CLINIC_DAY_END_HOUR,
  CLINIC_DAY_START_HOUR,
} from '../utils/calendar';
import { TODAY_DATE } from '../data/clinicSeed';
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
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  MetricCard,
  type MetricTone,
  Money,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from './ui';
import { TopDoctorsCard } from './TopDoctorsCard';

/**
 * Read-only, role-aware Overview dashboards.
 *
 * All figures come from selectors in utils/dashboardData.ts, which only
 * count/filter records already present in application state. No new financial,
 * scheduling or clinical rules are introduced, and UI visibility never replaces
 * server-side authorization.
 */

export interface OverviewViewProps {
  role: UserRole;
  currentUser: AuthUser;
  patients: Patient[];
  therapists: Therapist[];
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
  summary: ReceptionSummary;
  connectivityStatus: ConnectivityStatus;
  pendingSyncCount: number;
  conflictCount: number;
  liveStatus: TherapistStatus;
  onNavigate: (screen: ScreenId) => void;
  onQuickRegister: () => void;
  onWalkIn: () => void;
  onOpenSession: (sessionId: string) => void;
  onJumpToPatient: (patientId: string) => void;
  onChangeLiveStatus: (status: TherapistStatus) => void;
  /** Open an appointment's detail view in the calendar. */
  onOpenAppointment: (appointmentId: string) => void;
  /** Reception flow updates (confirm / late / arrival / check-in). */
  onUpdateAppointmentStatus: (appointmentId: string, status: AppointmentStatus) => void;
  /** Cashier navigation is gated by the same RBAC used throughout the app. */
  canOpenCashier: boolean;
  onOpenCashier: (sessionId?: string) => void;
  /** Present only when the current role is allowed to resolve collection requests. */
  onCancelCollectionRequest?: (requestId: string) => Promise<void>;
}

interface MetricDef {
  id: string;
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: MetricTone;
}

function MetricGrid({ items, className }: { items: MetricDef[]; className?: string }) {
  const { tx } = useI18n();
  return (
    <section
      aria-label={tx('Overview metrics', 'مؤشرات نظرة عامة')}
      className={`grid grid-cols-2 gap-3 xl:grid-cols-4${className ? ` ${className}` : ''}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <MetricCard
            key={item.id}
            label={item.label}
            value={item.value}
            hint={item.hint}
            icon={<Icon className="h-4 w-4" />}
            tone={item.tone}
          />
        );
      })}
    </section>
  );
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function QuickActions({
  actions,
}: {
  actions: Array<{ id: string; label: string; onClick: () => void }>;
}) {
  const { tx } = useI18n();
  return (
    <Panel title={tx('Quick Actions', 'إجراءات سريعة')}>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button key={action.id} variant="secondary" size="sm" onClick={action.onClick}>
            {action.label}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function AppointmentTable({
  items,
  patientsById,
  therapistsById,
  showTherapist,
  emptyLabel,
  onOpenPatient,
  now,
}: {
  items: Appointment[];
  patientsById: Record<string, Patient>;
  therapistsById: Record<string, Therapist>;
  showTherapist: boolean;
  emptyLabel: string;
  onOpenPatient: (patientId: string) => void;
  now: Date;
}) {
  const { locale, tx } = useI18n();
  const columns = showTherapist ? 5 : 4;
  return (
    <Table>
      <caption className="sr-only">
        {tx('Appointment list', 'قائمة المواعيد')}
      </caption>
      <TableHeader>
        <TableRow>
          <TableHead>{tx('Time', 'الوقت')}</TableHead>
          <TableHead>{tx('Patient', 'المريض')}</TableHead>
          {showTherapist ? (
            <TableHead>{tx('Therapist', 'الأخصائي')}</TableHead>
          ) : null}
          <TableHead>{tx('Room', 'الغرفة')}</TableHead>
          <TableHead>{tx('Status', 'الحالة')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.length === 0 ? (
          <TableEmpty colSpan={columns}>{emptyLabel}</TableEmpty>
        ) : (
          items.map((appt) => {
            const patient = patientsById[appt.patientId];
            const therapist = therapistsById[appt.therapistId];
            return (
              <TableRow key={appt.id}>
                <TableCell className="font-mono-data ltr-isolate whitespace-nowrap">
                  <span className="block">{appt.date}</span>
                  <span className="typo-helper text-ink-muted">
                    {formatHourTime(appt.startHour)}
                  </span>
                </TableCell>
                <TableCell>
                  <button
                    type="button"
                    onClick={() => onOpenPatient(appt.patientId)}
                    className="typo-btn text-start font-medium text-accent-text hover:underline"
                  >
                    {patient?.name ?? tx('Patient', 'مريض')}
                  </button>
                  <span className="typo-helper ms-2 font-mono-data ltr-isolate text-ink-muted">
                    {patient?.patientCode ?? ''}
                  </span>
                </TableCell>
                {showTherapist ? (
                  <TableCell className="text-ink-muted">
                    {therapist?.name ?? '—'}
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap text-ink-muted">
                  {translateRoom(appt.room, locale)}
                </TableCell>
                <TableCell>
                  <StatusPill
                    label={getAppointmentPresentationLabel(appt, now, locale)}
                    tone={getAppointmentTone(appt, now)}
                    dot
                  />
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}

interface ReceptionFlowRowProps {
  appt: Appointment;
  patient?: Patient;
  therapist?: Therapist;
  now: Date;
  canManageFlow: boolean;
  onOpenPatient: (patientId: string) => void;
  onOpenAppointment: (appointmentId: string) => void;
  onStatusChange: (appointmentId: string, status: AppointmentStatus) => void;
  onOpenCashier?: (sessionId?: string) => void;
}

/**
 * One appointment in the receptionist workflow. Patient and appointment are
 * always reachable; status buttons only appear for permitted roles and valid
 * lifecycle transitions. The pill uses the same derived tone as the calendar.
 */
function ReceptionFlowRow({
  appt,
  patient,
  therapist,
  now,
  canManageFlow,
  onOpenPatient,
  onOpenAppointment,
  onStatusChange,
  onOpenCashier,
}: ReceptionFlowRowProps) {
  const { locale, tx } = useI18n();
  const presentation: AppointmentPresentation = getAppointmentPresentation(appt, now);
  const canAdvance =
    canManageFlow &&
    (appt.status === 'scheduled' ||
      appt.status === 'confirmed' ||
      appt.status === 'late');

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 border-b border-line py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPatient(appt.patientId)}
            className="typo-btn text-start font-medium text-accent-text hover:underline"
          >
            {patient?.name ?? tx('Patient', 'مريض')}
          </button>
          <button
            type="button"
            onClick={() => onOpenAppointment(appt.id)}
            className="typo-helper font-mono-data ltr-isolate text-ink-muted hover:text-accent-text hover:underline"
            aria-label={tx('Open appointment details', 'فتح تفاصيل الموعد')}
          >
            {formatHourTime(appt.startHour)}
          </button>
          <StatusPill
            label={getAppointmentPresentationLabel(appt, now, locale)}
            tone={getAppointmentTone(appt, now)}
            dot
          />
        </div>
        <p className="typo-helper mt-0.5 text-ink-muted">
          {translateRoom(appt.room, locale)} · {therapist?.name ?? '—'}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {canManageFlow && appt.status === 'scheduled' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onStatusChange(appt.id, 'confirmed')}
            >
              {tx('Confirm', 'تأكيد')}
            </Button>
          ) : null}
          {canAdvance && appt.status !== 'late' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onStatusChange(appt.id, 'late')}
            >
              {tx('Mark Late', 'تسجيل تأخر')}
            </Button>
          ) : null}
          {canAdvance ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onStatusChange(appt.id, 'checked-in')}
            >
              {tx('Mark Arrived', 'تسجيل الوصول')}
            </Button>
          ) : null}
          {(canAdvance || appt.status === 'checked-in') ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onStatusChange(appt.id, 'waiting')}
            >
              {tx('Check In', 'تسجيل الحضور')}
            </Button>
          ) : null}
          {isAppointmentMovable(appt.status) ? (
            <Button size="sm" variant="ghost" onClick={() => onOpenAppointment(appt.id)}>
              {tx('Reschedule', 'إعادة جدولة')}
            </Button>
          ) : null}
          {presentation === 'completed' && onOpenCashier && appt.sessionId ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onOpenCashier(appt.sessionId)}
            >
              {tx('Open Cashier', 'فتح الكاشير')}
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

interface ReceptionFlowLaneProps extends Omit<ReceptionFlowRowProps, 'appt' | 'patient' | 'therapist'> {
  title: ReactNode;
  description?: ReactNode;
  tone: AppointmentTone;
  items: Appointment[];
  patientsById: Record<string, Patient>;
  therapistsById: Record<string, Therapist>;
  emptyLabel: string;
}

/** A colour-coded, action-oriented lane in the receptionist workflow. */
function ReceptionFlowLane({
  title,
  description,
  tone,
  items,
  patientsById,
  therapistsById,
  emptyLabel,
  ...rowProps
}: ReceptionFlowLaneProps) {
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${APPOINTMENT_TONE_CLASSES[tone]}`}
          />
          {title}
        </span>
      }
      description={description}
    >
      {items.length === 0 ? (
        <EmptyState title={emptyLabel} />
      ) : (
        <ul className="divide-line">
          {items.map((appt) => (
            <ReceptionFlowRow
              key={appt.id}
              appt={appt}
              patient={patientsById[appt.patientId]}
              therapist={therapistsById[appt.therapistId]}
              {...rowProps}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function BarStrip({
  items,
  emptyLabel,
  valueFormatter,
}: {
  items: Array<{ label: string; value: number }>;
  emptyLabel: string;
  valueFormatter?: (value: number) => string;
}) {
  if (items.every((item) => item.value === 0)) {
    return <EmptyState title={emptyLabel} />;
  }
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div
          key={item.label}
          className="grid grid-cols-[minmax(92px,140px)_minmax(60px,1fr)_44px] items-center gap-2"
        >
          <span
            title={item.label}
            className="typo-helper block truncate font-mono-data ltr-isolate text-ink-muted"
          >
            {item.label}
          </span>
          <div className="h-2 overflow-hidden rounded-full bg-canvas">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${(item.value / max) * 100}%` }}
            />
          </div>
          <span className="typo-helper text-end font-mono-data ltr-isolate text-ink">
            {valueFormatter ? valueFormatter(item.value) : item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function Histogram({
  buckets,
  valueFormatter,
  emptyLabel,
  ariaLabel,
}: {
  buckets: DashboardHistogramBucket[];
  valueFormatter: (value: number) => string;
  emptyLabel: string;
  ariaLabel: string;
}) {
  if (isHistogramEmpty(buckets)) {
    return <EmptyState title={emptyLabel} />;
  }

  const max = Math.max(...buckets.map((bucket) => bucket.value), 1);
  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="flex h-44 items-end gap-1.5 overflow-x-auto pb-1"
    >
      {buckets.map((bucket) => {
        const height = Math.max(bucket.value > 0 ? 4 : 0, (bucket.value / max) * 100);
        return (
          <div
            key={bucket.key}
            className="flex min-w-[34px] flex-1 flex-col items-center gap-1"
            title={`${bucket.startDate}: ${valueFormatter(bucket.value)}`}
          >
            <span className="typo-helper h-4 text-center font-mono-data ltr-isolate text-ink">
              {bucket.count > 0 ? valueFormatter(bucket.value) : ''}
            </span>
            <div className="flex h-24 w-full items-end">
              <div
                className="w-full rounded-t-md bg-primary transition-[height] duration-300"
                style={{ height: `${height}%` }}
              />
            </div>
            <span className="typo-helper max-w-[54px] truncate font-mono-data text-ink-muted">
              {bucket.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function OverviewView({
  role,
  currentUser,
  patients,
  therapists,
  plans,
  sessions,
  appointments,
  invoices,
  transactions,
  custodyAccounts,
  handovers,
  auditLogs,
  technicalIssues,
  collectionRequests,
  activeCurrency,
  summary,
  connectivityStatus,
  pendingSyncCount,
  conflictCount,
  liveStatus,
  onNavigate,
  onQuickRegister,
  onWalkIn,
  onOpenSession,
  onJumpToPatient,
  onChangeLiveStatus,
  onOpenAppointment,
  onUpdateAppointmentStatus,
  canOpenCashier,
  onOpenCashier,
  onCancelCollectionRequest,
}: OverviewViewProps) {
  const { locale, tx } = useI18n();
  const [selectedDate, setSelectedDate] = useState(TODAY_DATE);
  const [rangeKey, setRangeKey] = useState<DashboardRangeKey>('week');
  const [useCustomRange, setUseCustomRange] = useState(false);
  const [customRangeStart, setCustomRangeStart] = useState(TODAY_DATE);
  const [customRangeEnd, setCustomRangeEnd] = useState(TODAY_DATE);
  const [cancellingRequestId, setCancellingRequestId] = useState<string | null>(null);
  const [collectionRequestError, setCollectionRequestError] = useState<string | null>(null);
  const clinicNow = useMemo(() => getOperationalNow(TODAY_DATE), []);
  const currency: CurrencyCode = activeCurrency ?? 'EGP';
  const safePatients = Array.isArray(patients) ? patients : [];
  const safeTherapists = Array.isArray(therapists) ? therapists : [];
  const safePlans = Array.isArray(plans) ? plans : [];
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const safeAppointments = Array.isArray(appointments) ? appointments : [];
  const safeInvoices = Array.isArray(invoices) ? invoices : [];
  const safeTransactions = Array.isArray(transactions) ? transactions : [];
  const safeCustodyAccounts = Array.isArray(custodyAccounts) ? custodyAccounts : [];
  const safeHandovers = Array.isArray(handovers) ? handovers : [];
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const safeTechnicalIssues = Array.isArray(technicalIssues) ? technicalIssues : [];
  const safeCollectionRequests = Array.isArray(collectionRequests) ? collectionRequests : [];

  const model = useMemo(
    () =>
      buildDashboardModel(role, {
        todayDate: TODAY_DATE,
        now: clinicNow,
        currentUser,
        patients: safePatients,
        therapists: safeTherapists,
        plans: safePlans,
        sessions: safeSessions,
        appointments: safeAppointments,
        invoices: safeInvoices,
        transactions: safeTransactions,
        custodyAccounts: safeCustodyAccounts,
        handovers: safeHandovers,
        auditLogs: safeAuditLogs,
        technicalIssues: safeTechnicalIssues,
        pendingSyncCount,
        conflictCount,
      }),
    [
      role,
      clinicNow,
      currentUser,
      patients,
      therapists,
      plans,
      sessions,
      appointments,
      invoices,
      transactions,
      custodyAccounts,
      handovers,
      auditLogs,
      technicalIssues,
      pendingSyncCount,
      conflictCount,
    ]
  );

  const patientsById = useMemo(
    () => Object.fromEntries(patients.map((p) => [p.id, p])),
    [patients]
  );
  const therapistsById = useMemo(
    () => Object.fromEntries(therapists.map((t) => [t.id, t])),
    [therapists]
  );

  const customWindow = useMemo(
    () => buildCustomDashboardRangeWindow(customRangeStart, customRangeEnd),
    [customRangeStart, customRangeEnd]
  );
  const rangeWindow = useMemo(
    () =>
      useCustomRange
        ? customWindow ?? buildDashboardRangeWindow('week', TODAY_DATE)
        : buildDashboardRangeWindow(rangeKey, TODAY_DATE),
    [customWindow, rangeKey, useCustomRange]
  );
  const customRangeError =
    useCustomRange && !customWindow
      ? tx('Choose a valid start and end date.', 'اختر تاريخ بداية ونهاية صحيحين.')
      : null;
  const collectionBuckets = useMemo(
    () =>
      canAccessFinancials(role)
        ? buildCollectionHistogram(safeTransactions, safeInvoices, rangeWindow, currency, locale)
        : [],
    [role, safeTransactions, safeInvoices, rangeWindow, currency, locale]
  );
  const appointmentBuckets = useMemo(
    () => buildRecordCountHistogram(safeAppointments, rangeWindow, locale),
    [safeAppointments, rangeWindow, locale]
  );
  const rangeSummary = useMemo(
    () =>
      buildDashboardRangeSummary({
        appointments: safeAppointments,
        sessions: safeSessions,
        patients: safePatients,
        transactions: safeTransactions,
        invoices: safeInvoices,
        window: rangeWindow,
        currency,
      }),
    [safeAppointments, safeSessions, safePatients, safeTransactions, safeInvoices, rangeWindow, currency]
  );
  const appointmentOutcomeSummary = useMemo(
    () => buildAppointmentOutcomeSummary(safeAppointments, rangeWindow),
    [safeAppointments, rangeWindow]
  );
  const appointmentHourBuckets = useMemo(
    () => buildAppointmentHourHistogram(safeAppointments, rangeWindow),
    [appointments, rangeWindow]
  );
  const busiestDays = useMemo(
    () =>
      appointmentBuckets
        .filter((bucket) => bucket.value > 0)
        .sort((a, b) => b.value - a.value || a.startDate.localeCompare(b.startDate))
        .slice(0, 5),
    [appointmentBuckets]
  );
  const busiestHours = useMemo(
    () =>
      appointmentHourBuckets
        .filter((bucket) => bucket.value > 0)
        .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
        .slice(0, 5),
    [appointmentHourBuckets]
  );
  const openCapacity = useMemo(
    () => buildOpenCapacitySummary(safeAppointments, rangeWindow),
    [appointments, rangeWindow]
  );
  const recentAppointments = useMemo(
    () =>
      safeAppointments
        .filter((appointment) => isDateInWindow(appointment.date, rangeWindow))
        .sort((a, b) =>
          a.date === b.date ? b.startHour - a.startHour : b.date.localeCompare(a.date)
        )
        .slice(0, 6),
    [appointments, rangeWindow]
  );
  const doctorPerformance = useMemo(
    () =>
      canAccessFinancials(role)
        ? buildDoctorPerformanceSummary({
            therapists: safeTherapists,
            sessions: safeSessions,
            invoices: safeInvoices,
            transactions: safeTransactions,
            window: rangeWindow,
            currency,
          })
        : null,
    [role, safeTherapists, safeSessions, safeInvoices, safeTransactions, rangeWindow, currency]
  );
  const attributedDoctors = useMemo(
    () =>
      doctorPerformance?.entries.filter(
        (entry) => entry.hasLinkedFinancialData || entry.completedSessions > 0
      ) ?? [],
    [doctorPerformance]
  );

  const selectedAppointments = useMemo(
    () =>
      model.appointments.today.filter(
        (a) => selectedDate === TODAY_DATE || a.date === selectedDate
      ),
    [model.appointments.today, selectedDate]
  );
  const myAppointments = model.appointments.today;
  const myActiveSession = safeSessions.find(
    (s) =>
      s.therapistId === currentUser.therapistId && s.status === 'in-session'
  );
  const myPatients = safePatients.filter((p) => model.scope.patientIds.has(p.id));
  const showFinancials = canAccessFinancials(role);
  const showMonitoring = canAccessTechnicalMonitoring(role);

  const financialSummary = useMemo(
    () =>
      showFinancials
        ? computeFinancialSummaryByCurrency(
            safeInvoices,
            safeTransactions,
            TODAY_DATE,
            TODAY_DATE.slice(0, 7)
          )[currency]
        : null,
    [showFinancials, safeInvoices, safeTransactions, currency]
  );

  const attendanceCount =
    model.appointments.byStatus['checked-in'] +
    model.appointments.byStatus.waiting +
    model.appointments.byStatus['in-session'] +
    model.appointments.byStatus.completed;
  const attendanceRate = model.appointments.today.length
    ? Math.round((attendanceCount / model.appointments.today.length) * 100)
    : 0;
  const remainingPlanSessions = useMemo(
    () =>
      safePlans
        .filter((plan) => plan.status === 'Active')
        .reduce(
          (total, plan) => total + getRemainingPlanSessions(plan, safeSessions).remainingCount,
          0
        ),
    [safePlans, safeSessions]
  );
  const pendingCollectionRequests = useMemo(
    () => safeCollectionRequests.filter((request) => request.status === 'pending'),
    [safeCollectionRequests]
  );

  const operationalAlerts: Array<{
    id: string;
    label: string;
    detail: string;
    tone: 'danger' | 'warning' | 'info';
    actionLabel: string;
    onAction: () => void;
  }> = [];
  if (model.operations.conflictCount > 0) {
    operationalAlerts.push({
      id: 'sync-conflicts',
      label: tx('Sync conflicts', 'تعارضات المزامنة'),
      detail: tx(
        `${model.operations.conflictCount} conflict(s) require explicit resolution.`,
        `يتطلب ${model.operations.conflictCount} تعارض حلاً صريحاً.`
      ),
      tone: 'danger',
      actionLabel: tx('Resolve', 'حل'),
      onAction: () => onNavigate('monitoring'),
    });
  }
  if (showMonitoring && connectivityStatus === 'offline') {
    operationalAlerts.push({
      id: 'offline',
      label: tx('Clinic is offline', 'العيادة غير متصلة'),
      detail: tx(
        'New work is stored locally and will sync when the server is available.',
        'يُحفظ العمل الجديد محلياً وسيُزامن عند توفر الخادم.'
      ),
      tone: 'warning',
      actionLabel: tx('Monitoring', 'المراقبة'),
      onAction: () => onNavigate('monitoring'),
    });
  }
  if (showMonitoring && model.operations.openIssues > 0) {
    operationalAlerts.push({
      id: 'open-issues',
      label: tx('Open technical issues', 'أعطال تقنية مفتوحة'),
      detail: `${model.operations.openIssues} ${tx('issue(s)', 'عطل/أعطال')}`,
      tone: 'warning',
      actionLabel: tx('Review', 'مراجعة'),
      onAction: () => onNavigate('monitoring'),
    });
  }
  if (model.custody && model.custody.handoversWithVariance > 0) {
    operationalAlerts.push({
      id: 'custody-variance',
      label: tx('Cash handover variance', 'فرق في تسليم النقد'),
      detail: `${model.custody.handoversWithVariance} ${tx('handover(s) need review', 'تسليم/تسليمات تحتاج مراجعة')}`,
      tone: 'warning',
      actionLabel: tx('Review', 'مراجعة'),
      onAction: () => onNavigate('custody'),
    });
  }
  if (pendingCollectionRequests.length > 0) {
    operationalAlerts.push({
      id: 'collection-handoffs',
      label: tx('Pending collection hand-offs', 'ملاحظات تحصيل معلقة'),
      detail: tx(
        `${pendingCollectionRequests.length} clinical hand-off note(s) are awaiting review. They are not revenue.`,
        `${pendingCollectionRequests.length} ملاحظة تسليم سريري بانتظار المراجعة. ليست إيراداً.`
      ),
      tone: 'info',
      actionLabel: tx('Open Cashier', 'فتح الكاشير'),
      onAction: () => (canOpenCashier ? onOpenCashier() : onNavigate('cashier')),
    });
  }
  if (model.appointments.waiting.length > 3) {
    operationalAlerts.push({
      id: 'waiting-queue',
      label: tx('Waiting queue is building', 'قائمة الانتظار تتزايد'),
      detail: `${model.appointments.waiting.length} ${tx('patient(s) checked in or waiting', 'مريض/مرضى تم تسجيل حضورهم أو بالانتظار')}`,
      tone: 'warning',
      actionLabel: tx('Reception', 'الاستقبال'),
      onAction: () => onNavigate('reception'),
    });
  }
  if (canOpenCashier && model.appointments.completedAwaitingPayment.length > 0) {
    const firstUnpaid = model.appointments.completedAwaitingPayment[0];
    operationalAlerts.push({
      id: 'awaiting-payment',
      label: tx('Completed sessions awaiting payment', 'جلسات مكتملة بانتظار الدفع'),
      detail: `${model.appointments.completedAwaitingPayment.length} ${tx('session(s) have an open invoice', 'جلسة/جلسات عليها فاتورة مفتوحة')}`,
      tone: 'info',
      actionLabel: tx('Open Cashier', 'فتح الكاشير'),
      onAction: () => onOpenCashier(firstUnpaid?.sessionId),
    });
  }

  const clinicDayMinutes = (CLINIC_DAY_END_HOUR - CLINIC_DAY_START_HOUR) * 60;
  const utilizationLabel = (bookedMinutes: number) =>
    `${Math.round((bookedMinutes / clinicDayMinutes) * 100)}%`;

  const handleCancelCollectionRequest = async (requestId: string) => {
    if (!onCancelCollectionRequest || cancellingRequestId) return;
    setCancellingRequestId(requestId);
    setCollectionRequestError(null);
    try {
      await onCancelCollectionRequest(requestId);
    } catch (error) {
      setCollectionRequestError(
        error instanceof Error
          ? error.message
          : tx('Could not cancel the collection request.', 'تعذر إلغاء طلب التحصيل.')
      );
    } finally {
      setCancellingRequestId(null);
    }
  };

  const greeting = tx(
    `Welcome back, ${currentUser.displayName}`,
    `مرحباً بعودتك، ${currentUser.displayName}`
  );
  const roleLabel = translateUserRole(role, locale);

  /** Shared row behaviour for every reception workflow lane. */
  const flowRowProps = {
    now: clinicNow,
    canManageFlow: canManageAppointmentFlow(role),
    onOpenPatient: onJumpToPatient,
    onOpenAppointment,
    onStatusChange: onUpdateAppointmentStatus,
    onOpenCashier: canOpenCashier ? onOpenCashier : undefined,
  };

  const actionsByRole: Record<UserRole, Array<{ id: string; label: string; onClick: () => void }>> = {
    owner: [
      { id: 'users', label: tx('Staff & Roles', 'الموظفون والصلاحيات'), onClick: () => onNavigate('users') },
      { id: 'audit', label: tx('Audit Log', 'سجل التدقيق'), onClick: () => onNavigate('audit') },
      { id: 'financials', label: tx('Financials', 'المالية'), onClick: () => onNavigate('financials') },
      { id: 'monitoring', label: tx('Monitoring', 'المراقبة'), onClick: () => onNavigate('monitoring') },
    ],
    admin: [
      { id: 'reception', label: tx('Reception', 'الاستقبال'), onClick: () => onNavigate('reception') },
      { id: 'financials', label: tx('Financials', 'المالية'), onClick: () => onNavigate('financials') },
      { id: 'audit', label: tx('Audit Log', 'سجل التدقيق'), onClick: () => onNavigate('audit') },
      { id: 'monitoring', label: tx('Monitoring', 'المراقبة'), onClick: () => onNavigate('monitoring') },
    ],
    receptionist: [
      { id: 'register', label: tx('Quick Register', 'تسجيل سريع'), onClick: onQuickRegister },
      { id: 'walkin', label: tx('Walk-In Intake', 'استقبال فوري'), onClick: onWalkIn },
      { id: 'calendar', label: tx('Book Appointment', 'حجز موعد'), onClick: () => onNavigate('appointments') },
      { id: 'reception', label: tx('Reception Board', 'لوحة الاستقبال'), onClick: () => onNavigate('reception') },
      ...(canOpenCashier
        ? [{ id: 'cashier', label: tx('Open Cashier', 'فتح الكاشير'), onClick: () => onOpenCashier() }]
        : []),
    ],
    therapist: [
      {
        id: 'session',
        label: tx('Open Session Workspace', 'فتح مساحة الجلسات'),
        onClick: () => onNavigate('sessions'),
      },
      { id: 'patients', label: tx('My Patients', 'مرضاي'), onClick: () => onNavigate('patients') },
      { id: 'appointments', label: tx('My Schedule', 'جدولي'), onClick: () => onNavigate('appointments') },
      { id: 'settings', label: tx('Preferences', 'التفضيلات'), onClick: () => onNavigate('settings') },
    ],
    hr: [
      { id: 'users', label: tx('Staff Directory', 'دليل الموظفين'), onClick: () => onNavigate('users') },
      { id: 'settings', label: tx('Preferences', 'التفضيلات'), onClick: () => onNavigate('settings') },
    ],
    it_support: [
      { id: 'monitoring', label: tx('Monitoring', 'المراقبة'), onClick: () => onNavigate('monitoring') },
      { id: 'settings', label: tx('Preferences', 'التفضيلات'), onClick: () => onNavigate('settings') },
    ],
    doctor: [
      { id: 'doctor-workspace', label: tx('Doctor Workspace', 'مساحة الطبيب'), onClick: () => onNavigate('doctor-workspace') },
      { id: 'sessions', label: tx('Open Session Workspace', 'فتح مساحة الجلسات'), onClick: () => onNavigate('sessions') },
      { id: 'patients', label: tx('Patients', 'المرضى'), onClick: () => onNavigate('patients') },
    ],
    doctor_assistant: [
      { id: 'doctor-workspace', label: tx('Doctor Workspace', 'مساحة الطبيب'), onClick: () => onNavigate('doctor-workspace') },
      { id: 'appointments', label: tx('Book Appointment', 'حجز موعد'), onClick: () => onNavigate('appointments') },
      { id: 'patients', label: tx('Patients', 'المرضى'), onClick: () => onNavigate('patients') },
    ],
    accountant: [
      { id: 'financials', label: tx('Financials', 'المالية'), onClick: () => onNavigate('financials') },
      { id: 'settings', label: tx('Preferences', 'التفضيلات'), onClick: () => onNavigate('settings') },
    ],
  };

  const rangeOptions: Array<{ key: DashboardRangeKey; label: string }> = [
    { key: 'week', label: tx('Week', 'أسبوع') },
    { key: 'month', label: tx('Month', 'شهر') },
    { key: 'four-months', label: tx('Last 4 months', 'آخر 4 أشهر') },
  ];
  const appointmentOutcomeStatuses: AppointmentStatus[] = [
    'scheduled',
    'confirmed',
    'late',
    'checked-in',
    'waiting',
    'in-session',
    'completed',
    'cancelled',
  ];
  const appointmentOutcomeLabels: Record<AppointmentStatus, string> = {
    scheduled: tx('Unconfirmed', 'بانتظار التأكيد'),
    confirmed: tx('Confirmed', 'مؤكد'),
    late: tx('Late', 'متأخر'),
    'checked-in': tx('Arrived', 'حضر'),
    waiting: tx('Waiting', 'انتظار'),
    'in-session': tx('In Session', 'في الجلسة'),
    completed: tx('Completed', 'مكتمل'),
    cancelled: tx('Cancelled', 'ملغي'),
  };
  const rangeSelector = (
    <div
      role="group"
      aria-label={tx('Analytics range', 'نطاق التحليلات')}
      className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-canvas p-1"
    >
      {rangeOptions.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={!useCustomRange && rangeKey === option.key}
          onClick={() => {
            setUseCustomRange(false);
            setRangeKey(option.key);
          }}
          className={`typo-btn typo-label h-8 rounded-control px-3 transition-colors ${
            !useCustomRange && rangeKey === option.key
              ? 'bg-primary text-white shadow-sm'
              : 'text-ink-muted hover:bg-surface hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
      <button
        type="button"
        aria-pressed={useCustomRange}
        onClick={() => setUseCustomRange(true)}
        className={`typo-btn typo-label h-8 rounded-control px-3 transition-colors ${
          useCustomRange
            ? 'bg-primary text-white shadow-sm'
            : 'text-ink-muted hover:bg-surface hover:text-ink'
        }`}
      >
        {tx('Custom', 'مخصص')}
      </button>
    </div>
  );

  const customRangeInputs = useCustomRange ? (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 typo-label text-ink-muted">
        {tx('From', 'من')}
        <input
          type="date"
          value={customRangeStart}
          onChange={(event) => setCustomRangeStart(event.target.value)}
          className="typo-control h-9 rounded-control border border-line bg-surface px-2 text-ink"
        />
      </label>
      <label className="flex items-center gap-2 typo-label text-ink-muted">
        {tx('To', 'إلى')}
        <input
          type="date"
          value={customRangeEnd}
          onChange={(event) => setCustomRangeEnd(event.target.value)}
          className="typo-control h-9 rounded-control border border-line bg-surface px-2 text-ink"
        />
      </label>
      {customRangeError ? (
        <p role="alert" className="typo-helper text-danger">
          {customRangeError}
        </p>
      ) : null}
    </div>
  ) : null;

  const dateFilter = (
    <label className="flex items-center gap-2 typo-label text-ink-muted">
      {tx('Schedule date', 'تاريخ الجدول')}
      <input
        type="date"
        value={selectedDate}
        onChange={(event) => setSelectedDate(event.target.value || TODAY_DATE)}
        className="typo-control h-9 rounded-control border border-line bg-surface px-2 text-ink"
      />
    </label>
  );

  return (
    <div className="space-y-3">
      <Card className="bg-surface-elevated">
        <CardContent className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="typo-helper text-accent-text">{roleLabel}</p>
            <h2 className="typo-section-title text-ink">{greeting}</h2>
            <p className="typo-helper mt-1 text-ink-muted">
              {tx(
                'A concise view of what matters for your role today.',
                'لمحة مختصر عما يهم دورك اليوم.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              label={
                connectivityStatus === 'online'
                  ? tx('Connected', 'متصل')
                  : connectivityStatus === 'offline'
                    ? tx('Offline', 'غير متصل')
                    : tx('Sync Pending', 'بانتظار المزامنة')
              }
              tone={
                connectivityStatus === 'online'
                  ? 'success'
                  : connectivityStatus === 'offline'
                    ? 'neutral'
                    : 'warning'
              }
              dot
            />
            <span className="font-mono-data ltr-isolate typo-helper text-ink-muted">
              {TODAY_DATE}
            </span>
          </div>
        </CardContent>
      </Card>

      <Panel
        title={tx('Operational Alerts', 'تنبيهات التشغيل')}
        description={tx(
          'Actionable indicators from recorded clinic state.',
          'مؤشرات قابلة للإجراء مستمدة من حالة العيادة المسجلة.'
        )}
        action={
          <StatusPill
            label={`${operationalAlerts.length} ${tx('open', 'مفتوح')}`}
            tone={operationalAlerts.length === 0 ? 'success' : operationalAlerts.some((a) => a.tone === 'danger') ? 'danger' : 'warning'}
            dot
          />
        }
      >
        {operationalAlerts.length === 0 ? (
          <div className="flex items-center gap-2 rounded-control border border-success-line bg-success-bg px-3 py-2 typo-helper text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {tx('No operational alerts in the authorized data.', 'لا توجد تنبيهات تشغيل في البيانات المصرح بها.')}
          </div>
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">
            {operationalAlerts.map((alert) => (
              <li
                key={alert.id}
                className={`flex flex-col gap-2 rounded-control border px-3 py-2 ${
                  alert.tone === 'danger'
                    ? 'border-danger-line bg-danger-bg'
                    : alert.tone === 'warning'
                      ? 'border-warning-line bg-warning-bg'
                      : 'border-info-line bg-info-bg'
                }`}
              >
                <div className="min-w-0">
                  <p className="typo-label font-medium text-ink">{alert.label}</p>
                  <p className="typo-helper mt-0.5 text-ink-muted">{alert.detail}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={alert.onAction} className="self-start">
                  {alert.actionLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {role === 'therapist' && !model.scope.therapistId ? (
        <EmptyState
          icon={<Stethoscope className="h-5 w-5" />}
          title={tx('No linked therapist profile', 'لا يوجد ملف أخصائي مرتبط')}
          description={tx(
            'Link this account to a therapist profile to view assigned work.',
            'اربط هذا الحساب بملف أخصائي لعرض الأعمال المخصصة.'
          )}
        />
      ) : null}

      {role === 'therapist' ? (
        <>
          <MetricGrid
            items={[
              {
                id: 'my-appointments',
                label: tx('My Appointments Today', 'مواعيدي اليوم'),
                value: String(myAppointments.length),
                icon: CalendarCheck,
              },
              {
                id: 'my-patients',
                label: tx('My Patients', 'مرضاي'),
                value: String(myPatients.length),
                icon: Users,
              },
              {
                id: 'my-active',
                label: tx('Active Session', 'الجلسة النشطة'),
                value: myActiveSession ? '1' : '0',
                icon: Stethoscope,
                tone: myActiveSession ? 'info' : 'neutral',
              },
              {
                id: 'my-status',
                label: tx('Availability', 'حالة التوفر'),
                value: translateTherapistLiveStatus(liveStatus, locale),
                icon: Activity,
              },
            ]}
          />

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel
              title={tx('Current Session', 'الجلسة الحالية')}
              description={tx('Your in-progress treatment session', 'جلسة العلاج الجارية لديك')}
            >
              {myActiveSession ? (
                <div className="space-y-2">
                  <p className="typo-control font-medium text-ink">
                    {patientsById[myActiveSession.patientId]?.name ??
                      tx('Patient', 'مريض')}
                  </p>
                  <p className="typo-helper text-ink-muted">
                    {translateRoom(myActiveSession.room, locale)}
                  </p>
                  <Button size="sm" onClick={() => onOpenSession(myActiveSession.id)}>
                    {tx('Open Workspace', 'فتح مساحة العمل')}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <EmptyState
                  title={tx('No active session', 'لا توجد جلسة نشطة')}
                  description={tx(
                    'Your in-progress sessions will appear here.',
                    'ستظهر جلساتك الجارية هنا.'
                  )}
                />
              )}
            </Panel>

            <Panel
              title={tx('Availability', 'حالة التوفر')}
              description={tx('Update your clinical availability', 'حدّث حالة توفرك')}
            >
              <div className="flex flex-wrap gap-2">
                {(['available', 'in-session', 'home-visit', 'off-duty'] as TherapistStatus[]).map(
                  (status) => (
                    <Button
                      key={status}
                      size="sm"
                      variant={status === liveStatus ? 'primary' : 'secondary'}
                      aria-pressed={status === liveStatus}
                      onClick={() => onChangeLiveStatus(status)}
                    >
                      {translateTherapistLiveStatus(status, locale)}
                    </Button>
                  )
                )}
              </div>
            </Panel>
          </div>

          <Panel
            title={tx("Today's Schedule", 'جدول اليوم')}
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate('appointments')}>
                {tx('Open Calendar', 'فتح التقويم')}
              </Button>
            }
          >
            <AppointmentTable
              items={myAppointments}
              patientsById={patientsById}
              therapistsById={therapistsById}
              showTherapist={false}
              emptyLabel={tx(
                'No appointments assigned to you today.',
                'لا توجد مواعيد مخصصة لك اليوم.'
              )}
              onOpenPatient={onJumpToPatient}
              now={clinicNow}
            />
          </Panel>

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel
              title={tx('Treatment Plan Progress', 'تقدم خطط العلاج')}
              description={tx(
                'Completed sessions recorded against active plans',
                'الجلسات المكتملة المسجلة مقابل الخطط النشطة'
              )}
            >
              {model.planProgress.length === 0 ? (
                <EmptyState title={tx('No active plans', 'لا توجد خطط نشطة')} />
              ) : (
                <BarStrip
                  items={model.planProgress.map((item) => ({
                    label: item.patientName || item.plan.title,
                    value: item.completedSessions,
                  }))}
                  emptyLabel={tx('No completed sessions yet', 'لا توجد جلسات مكتملة بعد')}
                />
              )}
            </Panel>

            <Panel
              title={tx('Clinical Follow-ups & Documentation', 'المتابعات والتوثيق')}
              description={tx(
                'Only sessions linked to your account',
                'الجلسات المرتبطة بحسابك فقط'
              )}
            >
              {model.documentationPending.length === 0 &&
              model.followUps.length === 0 ? (
                <EmptyState
                  title={tx('Nothing pending', 'لا توجد مهام معلقة')}
                  description={tx(
                    'Documentation and follow-up items will appear here.',
                    'ستظهر هنا مهام التوثيق والمتابعة.'
                  )}
                />
              ) : (
                <ul className="divide-y divide-line">
                  {model.documentationPending.slice(0, 3).map((session) => (
                    <li key={session.id} className="py-2">
                      <p className="typo-label text-ink">
                        {tx('Progress note required', 'مطلوب ملاحظة تقدم')} ·{' '}
                        {patientsById[session.patientId]?.name ?? ''}
                      </p>
                      <p className="typo-helper text-ink-muted">{session.date}</p>
                    </li>
                  ))}
                  {model.followUps.slice(0, 3).map((session) => (
                    <li key={session.id} className="py-2">
                      <p className="typo-label text-ink">
                        {session.followUpRecommendation}
                      </p>
                      <p className="typo-helper text-ink-muted">
                        {patientsById[session.patientId]?.name ?? ''} · {session.date}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <QuickActions actions={actionsByRole.therapist} />
        </>
      ) : (
        <>
          {(() => {
            const analyticsRangePanel = (
              <div className="flex flex-col gap-3 rounded-card border border-line bg-soft-surface/60 p-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="typo-label text-ink">
                    {tx('Analytics range', 'نطاق التحليلات')}
                  </p>
                  <p className="typo-helper mt-0.5 font-mono-data ltr-isolate text-ink-muted">
                    {formatRangeLabel(rangeWindow, locale)}
                  </p>
                  <p className="typo-helper mt-0.5 text-ink-muted">
                    {tx(
                      'All figures are derived from recorded clinic activity.',
                      'جميع الأرقام مستمدة من نشاط العيادة المسجل.'
                    )}
                  </p>
                  {role === 'owner' ? (
                    <p className="typo-helper mt-0.5 text-ink-muted">
                      {tx(
                        'Demo workspace: figures reflect the seeded dataset, not live production activity.',
                        'مساحة تجريبية: تعكس الأرقام البيانات الأولية وليس نشاطاً إنتاجياً مباشراً.'
                      )}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col items-start gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {rangeSelector}
                    {dateFilter}
                  </div>
                  {customRangeInputs}
                </div>
              </div>
            );

            const rangeSnapshotPanel = (
              <Panel
                title={tx('Range Snapshot', 'ملخص الفترة')}
                description={tx(
                  'Counts from the selected range, never estimates.',
                  'عد من الفترة المحددة دون تقديرات.'
                )}
              >
                <MetricGrid
                  items={[
                    ...(showFinancials
                      ? [
                          {
                            id: 'range-collected',
                            label: tx('Actual Collections', 'التحصيل الفعلي'),
                            value: (
                              <Money
                                amount={rangeSummary.collected}
                                currency={currency}
                                locale={locale}
                              />
                            ),
                            hint: tx(
                              `${rangeSummary.paymentCount} recorded payment(s)`,
                              `${rangeSummary.paymentCount} دفعة مسجلة`
                            ),
                            icon: CircleDollarSign,
                            tone: 'positive' as const,
                          },
                        ]
                      : []),
                    {
                      id: 'range-appointments',
                      label: tx('Appointments', 'المواعيد'),
                      value: String(rangeSummary.appointments),
                      icon: CalendarCheck,
                    },
                    {
                      id: 'range-sessions',
                      label: tx('Completed Sessions', 'الجلسات المكتملة'),
                      value: String(rangeSummary.completedSessions),
                      icon: CheckCircle2,
                    },
                    {
                      id: 'range-new-returning-patients',
                      label: tx('New / Returning Patients', 'مرضى جدد / عائدون'),
                      value: `${rangeSummary.newPatients} / ${rangeSummary.returningPatients}`,
                      hint: tx(
                        'Registered in range / registered earlier with recorded activity',
                        'مسجلون في الفترة / مسجلون سابقاً مع نشاط مسجل'
                      ),
                      icon: UserPlus,
                    },
                  ]}
                />
              </Panel>
            );

            const appointmentOutcomePanel = (
              <Panel
                title={tx('Appointment Outcome Breakdown', 'توزيع نتائج المواعيد')}
                description={tx(
                  'Recorded statuses in the selected range, outside the clinic day snapshot.',
                  'الحالات المسجلة في الفترة المحددة، خارج لمحة يوم العمل.'
                )}
              >
                <BarStrip
                  items={appointmentOutcomeStatuses.map((status) => ({
                    label: appointmentOutcomeLabels[status],
                    value: appointmentOutcomeSummary.byStatus[status],
                  }))}
                  emptyLabel={tx('No appointments in this range.', 'لا توجد مواعيد في هذه الفترة.')}
                />
                <div className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-3">
                  <div>
                    <p className="typo-helper text-ink-muted">
                      {tx('Total appointments', 'إجمالي المواعيد')}
                    </p>
                    <p className="typo-label font-mono-data ltr-isolate text-ink">
                      {appointmentOutcomeSummary.total}
                    </p>
                  </div>
                  <div>
                    <p className="typo-helper text-ink-muted">
                      {tx('Attendance rate', 'معدل الحضور')}
                    </p>
                    <p className="typo-label font-mono-data ltr-isolate text-ink">
                      {appointmentOutcomeSummary.attendanceRate}%
                    </p>
                    <p className="typo-helper text-ink-muted">
                      {tx(
                        'Reached check-in or later, excluding cancellations',
                        'وصل إلى تسجيل الحضور أو ما بعده، باستثناء الملغية'
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="typo-helper text-ink-muted">
                      {tx('Cancellation rate', 'معدل الإلغاء')}
                    </p>
                    <p className="typo-label font-mono-data ltr-isolate text-ink">
                      {appointmentOutcomeSummary.cancellationRate}%
                    </p>
                  </div>
                </div>
              </Panel>
            );

            const topDoctorsPanel =
              role === 'owner' && doctorPerformance ? (
                <TopDoctorsCard
                  entries={attributedDoctors}
                  therapists={safeTherapists}
                  currency={currency}
                  rangeLabel={formatRangeLabel(rangeWindow, locale)}
                />
              ) : null;

            const busiestCapacityPanels = (
              <div className="grid gap-3 xl:grid-cols-3">
                <Panel
                  title={tx('Busiest Days', 'الأيام الأكثر ازدحاماً')}
                  description={tx('Top appointment dates in the selected range', 'أعلى تواريخ المواعيد في الفترة المحددة')}
                >
                  <BarStrip
                    items={busiestDays.map((bucket) => ({
                      label: bucket.label,
                      value: bucket.value,
                    }))}
                    emptyLabel={tx('No appointments in this range.', 'لا توجد مواعيد في هذه الفترة.')}
                  />
                </Panel>

                <Panel
                  title={tx('Busiest Hours', 'أوقات الذروة')}
                  description={tx('Appointment start times within clinic hours', 'أوقات بدء المواعيد داخل ساعات العمل')}
                >
                  <BarStrip
                    items={busiestHours.map((bucket) => ({
                      label: bucket.label,
                      value: bucket.value,
                    }))}
                    emptyLabel={tx('No appointments in this range.', 'لا توجد مواعيد في هذه الفترة.')}
                  />
                </Panel>

                <Panel
                  title={tx('Unbooked Schedule Capacity', 'السعة غير المحجوزة')}
                  description={tx(
                    'Open minutes on room-days with recorded appointments',
                    'الدقائق المتاحة في أيام الغرف التي سُجلت فيها مواعيد'
                  )}
                >
                  {openCapacity.byRoom.length === 0 ? (
                    <EmptyState
                      title={tx('No capacity baseline', 'لا يوجد أساس للسعة')}
                      description={tx(
                        'Recorded appointments are required before open capacity can be calculated.',
                        'يلزم وجود مواعيد مسجلة قبل حساب السعة المتاحة.'
                      )}
                    />
                  ) : (
                    <>
                      <div className="mb-3 grid grid-cols-2 gap-2">
                        <div className="rounded-control border border-line bg-canvas px-3 py-2">
                          <p className="typo-helper text-ink-muted">{tx('Open minutes', 'دقائق متاحة')}</p>
                          <p className="typo-label font-mono-data ltr-isolate text-ink">
                            {openCapacity.freeMinutes}
                          </p>
                        </div>
                        <div className="rounded-control border border-line bg-canvas px-3 py-2">
                          <p className="typo-helper text-ink-muted">{tx('Booked', 'محجوز')}</p>
                          <p className="typo-label font-mono-data ltr-isolate text-ink">
                            {openCapacity.utilizationRate}%
                          </p>
                        </div>
                      </div>
                      <BarStrip
                        items={openCapacity.byRoom.map((room) => ({
                          label: `${translateRoom(room.room, locale)} · ${room.utilizationRate}%`,
                          value: room.freeMinutes,
                        }))}
                        valueFormatter={(value) => `${value} ${tx('min', 'د')}`}
                        emptyLabel={tx('No open capacity', 'لا توجد سعة متاحة')}
                      />
                      <p className="typo-helper mt-2 text-ink-muted">
                        {tx(
                          'Calculated from clinic hours and non-cancelled appointments. It is not staff availability.',
                          'محسوبة من ساعات العمل والمواعيد غير الملغية. ليست مؤشراً على توفر الأخصائيين.'
                        )}
                      </p>
                    </>
                  )}
                </Panel>
              </div>
            );

            const doctorPerformancePanel = showFinancials && doctorPerformance ? (
              <Panel
                title={tx('Doctor Performance', 'أداء الأخصائيين')}
                description={tx(
                  'Values are attributed only through invoices linked to recorded sessions.',
                  'القيم تُنسب فقط عبر الفواتير المرتبطة بجلسات مسجلة.'
                )}
              >
                {attributedDoctors.length === 0 ? (
                  <EmptyState
                    icon={<Stethoscope className="h-5 w-5" />}
                    title={tx('No attributable performance data', 'لا توجد بيانات أداء قابلة للنسبة')}
                    description={tx(
                      'Invoices without a recorded session link are excluded instead of being estimated.',
                      'تُستبعد الفواتير غير المرتبطة بجلسة مسجلة بدلاً من تقديرها.'
                    )}
                  />
                ) : (
                  <>
                    <Table>
                      <caption className="sr-only">
                        {tx('Doctor performance table', 'جدول أداء الأخصائيين')}
                      </caption>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tx('Doctor', 'الأخصائي')}</TableHead>
                          <TableHead>{tx('Sessions', 'الجلسات')}</TableHead>
                          <TableHead>{tx('Invoiced Sales', 'مبيعات فواتير')}</TableHead>
                          <TableHead>{tx('Collected', 'المحصل')}</TableHead>
                          <TableHead>{tx('Net Recorded', 'الصافي المسجل')}</TableHead>
                          <TableHead>{tx('Outstanding', 'المستحق')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {attributedDoctors.map((entry) => (
                          <TableRow key={entry.therapistId}>
                            <TableCell className="font-medium text-ink">{entry.name}</TableCell>
                            <TableCell className="font-mono-data ltr-isolate">
                              {entry.completedSessions}
                            </TableCell>
                            <TableCell className="font-mono-data ltr-isolate">
                              <Money amount={entry.invoicedSales} currency={currency} locale={locale} />
                            </TableCell>
                            <TableCell className="font-mono-data ltr-isolate">
                              <Money amount={entry.collected} currency={currency} locale={locale} />
                            </TableCell>
                            <TableCell className="font-mono-data ltr-isolate">
                              <Money amount={entry.netRecorded} currency={currency} locale={locale} />
                            </TableCell>
                            <TableCell className="font-mono-data ltr-isolate">
                              <Money amount={entry.outstanding} currency={currency} locale={locale} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <p className="typo-helper mt-3 text-ink-muted">
                      {tx(
                        'Sales = invoice totals. Collected = recorded payments. Net recorded = payments minus refunds. Outstanding = unpaid invoice balances.',
                        'المبيعات = إجمالي الفواتير. المحصل = المدفوعات المسجلة. الصافي المسجل = المدفوعات مطروحاً منها المستردات. المستحق = أرصدة الفواتير غير المدفوعة.'
                      )}
                    </p>
                    {doctorPerformance.excludedInvoiceCount > 0 ? (
                      <p className="typo-helper mt-1 text-warning">
                        {tx(
                          `${doctorPerformance.excludedInvoiceCount} in-range invoice(s) could not be attributed without a session link and were excluded.`,
                          `تعذرت نسبة ${doctorPerformance.excludedInvoiceCount} فاتورة/فواتير ضمن الفترة دون رابط جلسة، لذا استُبعدت.`
                        )}
                      </p>
                    ) : null}
                  </>
                )}
              </Panel>
            ) : null;

            return (
              <>
                {role === 'owner' ? (
                  <>
                    {/* Daily operating indicators — top of Owner dashboard */}
                <MetricGrid
              items={[
                {
                  id: 'appointments',
                  label: tx("Today's Appointments", 'مواعيد اليوم'),
                  value: String(model.appointments.today.length),
                  hint: tx(
                    `${model.patients.active} active patients`,
                    `${model.patients.active} مريض نشط`
                  ),
                  icon: CalendarCheck,
                },
                {
                  id: 'patients',
                  label: tx('Total Patients', 'إجمالي المرضى'),
                  value: String(model.patients.total),
                  icon: Users,
                },
                {
                  id: 'waiting',
                  label: tx('Waiting Queue', 'قائمة الانتظار'),
                  value: String(model.appointments.waiting.length),
                  tone: model.appointments.waiting.length > 3 ? 'warning' : 'neutral',
                  icon: Clock,
                },
                {
                  id: 'attendance',
                  label: tx('Attendance', 'الحضور'),
                  value: `${attendanceCount}/${model.appointments.today.length}`,
                  hint: tx(
                    `${attendanceRate}% of today's appointments reached check-in`,
                    `${attendanceRate}% من مواعيد اليوم وصلت إلى تسجيل الحضور`
                  ),
                  icon: Activity,
                },
              ]}
            />
            <MetricGrid
              className="xl:grid-cols-3"
              items={[
                {
                  id: 'remaining-sessions',
                  label: tx('Remaining Sessions', 'الجلسات المتبقية'),
                  value: String(remainingPlanSessions),
                  hint: tx(
                    'Counted from active treatment plans',
                    'محسوبة من خطط العلاج النشطة'
                  ),
                  icon: ClipboardList,
                },
                {
                  id: 'net-revenue',
                  label: tx('Net Revenue', 'صافي الإيراد'),
                  value: (
                    <Money
                      amount={financialSummary?.netRevenue ?? 0}
                      currency={currency}
                      locale={locale}
                    />
                  ),
                  hint: tx(
                    'Recorded payments minus recorded refunds',
                    'المدفوعات المسجلة مطروحاً منها المبالغ المستردة المسجلة'
                  ),
                  icon: Wallet,
                  tone: 'positive',
                },
                {
                  id: 'collected',
                  label: tx('Collected Today', 'المحصل اليوم'),
                  value: (
                    <Money
                      amount={model.financial?.collectedToday ?? 0}
                      currency={currency}
                      locale={locale}
                    />
                  ),
                  icon: CircleDollarSign,
                  tone: 'positive',
                },
              ]}
            />
              </>
            ) : null}

            {analyticsRangePanel}
            {rangeSnapshotPanel}

            {appointmentOutcomePanel}
            {busiestCapacityPanels}
            {doctorPerformancePanel}

          {role === 'admin' ? (
            <MetricGrid
              items={[
                {
                  id: 'appointments',
                  label: tx("Today's Appointments", 'مواعيد اليوم'),
                  value: String(model.appointments.today.length),
                  icon: CalendarCheck,
                },
                {
                  id: 'waiting',
                  label: tx('Waiting Patients', 'المرضى في الانتظار'),
                  value: String(model.appointments.waiting.length),
                  icon: Clock,
                  tone: model.appointments.waiting.length > 3 ? 'warning' : 'neutral',
                },
                {
                  id: 'therapists',
                  label: tx('Available Therapists', 'الأخصائيون المتاحون'),
                  value: String(summary.availableTherapistsCount),
                  icon: Stethoscope,
                },
                {
                  id: 'issues',
                  label: tx('Open Issues', 'أعطال مفتوحة'),
                  value: String(model.operations.openIssues),
                  icon: HardDrive,
                  tone: model.operations.openIssues > 0 ? 'warning' : 'neutral',
                },
              ]}
            />
          ) : null}

          {role === 'receptionist' ? (
            <MetricGrid
              items={[
                {
                  id: 'appointments',
                  label: tx("Today's Appointments", 'مواعيد اليوم'),
                  value: String(model.appointments.today.length),
                  icon: CalendarCheck,
                },
                {
                  id: 'waiting',
                  label: tx('Waiting / Checked-in', 'بالانتظار / تم الحضور'),
                  value: String(model.appointments.waiting.length),
                  icon: Clock,
                },
                {
                  id: 'upcoming',
                  label: tx('Upcoming Arrivals', 'الزيارات القادمة'),
                  value: String(model.appointments.upcoming.length),
                  icon: CalendarClock,
                },
                {
                  id: 'registered',
                  label: tx('Registered Today', 'مسجلون اليوم'),
                  value: String(model.patients.todayRegistered),
                  icon: UserPlus,
                },
              ]}
            />
          ) : null}

          {role === 'owner' ? (
            <>
              <div className="grid gap-3 xl:grid-cols-3">
                <Panel
                  title={tx('Collections Histogram', 'مدرج التحصيلات')}
                  description={tx(
                    `Recorded ${currency} payments in the selected range`,
                    `مدفوعات ${currency} المسجلة في الفترة المحددة`
                  )}
                >
                  <Histogram
                    buckets={collectionBuckets}
                    valueFormatter={(value) => formatCurrency(value, currency, locale)}
                    emptyLabel={tx(
                      'No recorded payments in this range.',
                      'لا توجد مدفوعات مسجلة في هذه الفترة.'
                    )}
                    ariaLabel={tx(
                      'Histogram of collected payments by date',
                      'مدرج المدفوعات المحصلة حسب التاريخ'
                    )}
                  />
                </Panel>

                <Panel
                  title={tx('Appointment Volume', 'حجم المواعيد')}
                  description={tx(
                    'Scheduled appointments in the selected range',
                    'المواعيد المجدولة في الفترة المحددة'
                  )}
                >
                  <Histogram
                    buckets={appointmentBuckets}
                    valueFormatter={(value) => String(value)}
                    emptyLabel={tx(
                      'No appointments in this range.',
                      'لا توجد مواعيد في هذه الفترة.'
                    )}
                    ariaLabel={tx(
                      'Histogram of appointments by date',
                      'مدرج المواعيد حسب التاريخ'
                    )}
                  />
                </Panel>

                {topDoctorsPanel}

                <Panel
                  className="xl:col-span-3"
                  title={tx('Session Status Breakdown', 'توزيع حالات الجلسات')}
                  description={tx('Today’s recorded sessions', 'جلسات اليوم المسجلة')}
                >
                  <BarStrip
                    items={Object.entries(model.sessions.byStatus).map(([status, count]) => ({
                      label: status,
                      value: count,
                    }))}
                    emptyLabel={tx('No sessions recorded', 'لا توجد جلسات مسجلة')}
                  />
                </Panel>
              </div>
            </>
          ) : null}

          {role === 'owner' ? (
              <div className="grid gap-3 xl:grid-cols-2">
                <Panel title={tx('Therapist Workload', 'عبء الأخصائيين')}>
                  <div className="space-y-2">
                    {model.therapists.map((item) => (
                      <div
                        key={item.therapist.id}
                        className="flex items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="typo-label truncate font-medium text-ink">
                            {item.therapist.name}
                          </p>
                          <p className="typo-helper text-ink-muted">
                            {translateTherapistLiveStatus(item.therapist.status, locale)}
                          </p>
                        </div>
                        <span className="typo-helper shrink-0 font-mono-data ltr-isolate text-ink">
                          {item.todayAppointments} {tx('appts', 'مواعيد')} ·{' '}
                          {item.todayCompletedSessions} {tx('done', 'منجز')} ·{' '}
                          {item.todayBookedMinutes} {tx('min', 'د')} ·{' '}
                          {utilizationLabel(item.todayBookedMinutes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </Panel>

                <Panel
                  title={tx('Room Utilization', 'استخدام الغرف')}
                  description={tx(
                    `Booked minutes against the ${clinicDayMinutes}-minute clinic day`,
                    `الدقائق المحجوزة مقابل يوم عمل من ${clinicDayMinutes} دقيقة`
                  )}
                >
                  <BarStrip
                    items={model.rooms.map((room) => ({
                      label: `${translateRoom(room.room, locale)} · ${utilizationLabel(
                        room.bookedMinutes
                      )}`,
                      value: room.bookedMinutes,
                    }))}
                    emptyLabel={tx('No booked rooms', 'لا توجد غرف محجوزة')}
                  />
                </Panel>
              </div>
          ) : null}

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel
              title={tx('Waiting Patients', 'المرضى في الانتظار')}
              description={tx('Checked-in and waiting queue', 'المسجلون وقائمة الانتظار')}
            >
              <AppointmentTable
                items={model.appointments.waiting}
                patientsById={patientsById}
                therapistsById={therapistsById}
                showTherapist={role !== 'receptionist'}
                emptyLabel={tx('No patients waiting right now.', 'لا يوجد مرضى بالانتظار الآن.')}
                onOpenPatient={onJumpToPatient}
                now={clinicNow}
              />
            </Panel>

            <Panel
              title={role === 'receptionist' ? tx('Today’s Schedule', 'جدول اليوم') : tx('Selected Date Schedule', 'جدول التاريخ المحدد')}
              action={
                <Button size="sm" variant="ghost" onClick={() => onNavigate('appointments')}>
                  {tx('Open Calendar', 'فتح التقويم')}
                </Button>
              }
            >
              <AppointmentTable
                items={selectedAppointments.slice(0, 8)}
                patientsById={patientsById}
                therapistsById={therapistsById}
                showTherapist
                emptyLabel={tx('No appointments for this date.', 'لا توجد مواعيد لهذا التاريخ.')}
                onOpenPatient={onJumpToPatient}
                now={clinicNow}
              />
            </Panel>
          </div>

          <Panel
            title={tx('Recent Appointments', 'المواعيد الأخيرة')}
            description={tx(
              'Latest recorded appointments in the selected analytics range.',
              'أحدث المواعيد المسجلة في نطاق التحليلات المحدد.'
            )}
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate('appointments')}>
                {tx('Open Calendar', 'فتح التقويم')}
              </Button>
            }
          >
            <AppointmentTable
              items={recentAppointments}
              patientsById={patientsById}
              therapistsById={therapistsById}
              showTherapist
              emptyLabel={tx('No appointments in this range.', 'لا توجد مواعيد في هذه الفترة.')}
              onOpenPatient={onJumpToPatient}
              now={clinicNow}
            />
          </Panel>

          {role === 'owner' ? (
              <Panel
                title={tx('Upcoming Appointments', 'المواعيد القادمة')}
                description={tx('After the selected date', 'بعد التاريخ المحدد')}
              >
                <AppointmentTable
                  items={model.appointments.upcoming.slice(0, 6)}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  showTherapist
                  emptyLabel={tx('No upcoming appointments.', 'لا توجد مواعيد قادمة.')}
                  onOpenPatient={onJumpToPatient}
                  now={clinicNow}
                />
              </Panel>
          ) : null}

          {role === 'admin' ? (
            <div className="grid gap-3 xl:grid-cols-2">
              <Panel title={tx('Therapist Availability & Workload', 'توفر الأخصائيين وعبء العمل')}>
                <div className="space-y-2">
                  {model.therapists.map((item) => (
                    <div
                      key={item.therapist.id}
                      className="flex items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="typo-label truncate font-medium text-ink">
                          {item.therapist.name}
                        </p>
                        <p className="typo-helper text-ink-muted">
                          {translateRoom(item.therapist.assignedRoom, locale)}
                        </p>
                      </div>
                      <StatusPill
                        label={translateTherapistLiveStatus(item.therapist.status, locale)}
                        tone={item.therapist.status === 'available' ? 'success' : 'neutral'}
                        dot
                      />
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel title={tx('Treatment Rooms', 'غرف العلاج')}>
                <BarStrip
                  items={model.rooms.map((room) => ({
                    label: translateRoom(room.room, locale),
                    value: room.appointmentCount,
                  }))}
                  emptyLabel={tx('No rooms in use', 'لا توجد غرف مستخدمة')}
                />
              </Panel>
            </div>
          ) : null}
          {role === 'receptionist' ? (
            <>
              <div className="grid gap-3 xl:grid-cols-2">
                <Panel
                  title={tx('Upcoming Arrivals', 'الزيارات القادمة')}
                  description={tx('After the selected date', 'بعد التاريخ المحدد')}
                >
                  <AppointmentTable
                    items={model.appointments.upcoming.slice(0, 5)}
                    patientsById={patientsById}
                    therapistsById={therapistsById}
                    showTherapist
                    emptyLabel={tx('No upcoming arrivals.', 'لا توجد زيارات قادمة.')}
                    onOpenPatient={onJumpToPatient}
                    now={clinicNow}
                  />
                </Panel>

                <Panel
                  title={tx('Patient Demographics', 'بيانات المرضى الأساسية')}
                  description={tx('Registered sex distribution', 'توزيع المسجلين حسب الجنس')}
                >
                  <BarStrip
                    items={[
                      { label: tx('Female', 'إناث'), value: model.patients.demographics.female },
                      { label: tx('Male', 'ذكور'), value: model.patients.demographics.male },
                      { label: tx('Other', 'أخرى'), value: model.patients.demographics.other },
                    ]}
                    emptyLabel={tx('No registered patients', 'لا يوجد مرضى مسجلون')}
                  />
                </Panel>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-2 border-t border-line pt-4">
                <div>
                  <h3 className="typo-section-title text-ink">
                    {tx('Reception Workflow', 'سير عمل الاستقبال')}
                  </h3>
                  <p className="typo-helper mt-0.5 text-ink-muted">
                    {tx(
                      'Move each appointment from arrival through check-in and payment.',
                      'انتقل بكل موعد من الوصول حتى تسجيل الحضور والتحصيل.'
                    )}
                  </p>
                </div>
                <span className="typo-helper font-mono-data ltr-isolate text-ink-muted">
                  {tx('As of', 'حتى')} {clinicNow.toTimeString().slice(0, 5)}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <ReceptionFlowLane
                  title={tx('Awaiting Confirmation', 'بانتظار التأكيد')}
                  description={tx('Blue — not yet confirmed', 'أزرق — لم يتم تأكيده بعد')}
                  tone="blue"
                  items={model.appointments.awaitingConfirmation}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('Nothing awaiting confirmation.', 'لا شيء بانتظار التأكيد.')}
                  {...flowRowProps}
                />
                <ReceptionFlowLane
                  title={tx('Confirmed', 'مؤكد')}
                  description={tx('Green — patient expected', 'أخضر — المريض متوقع حضوره')}
                  tone="green"
                  items={model.appointments.confirmed}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('No confirmed appointments.', 'لا توجد مواعيد مؤكدة.')}
                  {...flowRowProps}
                />
                <ReceptionFlowLane
                  title={tx('Late / Not Arrived', 'متأخر / لم يحضر')}
                  description={tx(
                    'Yellow — arriving late; red — start passed without arrival',
                    'أصفر — متأخر وقادم؛ أحمر — مر الوقت دون حضور'
                  )}
                  tone="yellow"
                  items={[
                    ...model.appointments.late,
                    ...model.appointments.notArrived,
                  ]}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('No late or missed appointments.', 'لا توجد مواعيد متأخرة أو فائتة.')}
                  {...flowRowProps}
                />
                <ReceptionFlowLane
                  title={tx('Checked-in / Waiting', 'تم الحضور / بالانتظار')}
                  description={tx('Teal — arrived at the clinic', 'تركواز — وصل إلى العيادة')}
                  tone="teal"
                  items={model.appointments.checkedIn}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('No patients checked in.', 'لا يوجد مرضى مسجلون الحضور.')}
                  {...flowRowProps}
                />
                <ReceptionFlowLane
                  title={tx('Active Sessions', 'جلسات نشطة')}
                  description={tx('Teal — currently in treatment', 'تركواز — تحت العلاج حالياً')}
                  tone="teal"
                  items={model.appointments.inSession}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('No active sessions.', 'لا توجد جلسات نشطة.')}
                  {...flowRowProps}
                />
                <ReceptionFlowLane
                  title={tx('Completed — Awaiting Payment', 'مكتملة — بانتظار الدفع')}
                  description={tx('Open the cashier for these sessions', 'افتح الكاشير لهذه الجلسات')}
                  tone="teal"
                  items={model.appointments.completedAwaitingPayment}
                  patientsById={patientsById}
                  therapistsById={therapistsById}
                  emptyLabel={tx('Nothing awaiting payment.', 'لا شيء بانتظار الدفع.')}
                  {...flowRowProps}
                />
              </div>
            </>
          ) : null}

          {role === 'owner' || role === 'admin' ? (
            <Panel
              title={tx('Pending Collection Requests', 'طلبات التحصيل المعلقة')}
              description={tx(
                'Clinical hand-off notes only — never counted as revenue.',
                'ملاحظات تسليم سريرية فقط — لا تُحسب كإيراد.'
              )}
            >
              {collectionRequestError ? (
                <p role="alert" className="typo-helper mb-3 text-danger">
                  {collectionRequestError}
                </p>
              ) : null}
              {pendingCollectionRequests.length === 0 ? (
                <EmptyState
                  icon={<Clock className="h-5 w-5" />}
                  title={tx('No pending requests', 'لا توجد طلبات معلقة')}
                />
              ) : (
                <ul className="divide-y divide-line">
                  {pendingCollectionRequests.map((request) => (
                    <li
                      key={request.id}
                      className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="typo-label text-ink">
                          {patientsById[request.patientId]?.name ?? request.patientId}
                          <span className="ms-2 font-mono-data ltr-isolate text-ink-muted">
                            <Money amount={request.amountDue} currency={currency} locale={locale} />
                          </span>
                        </p>
                        <p className="typo-helper text-ink-muted">
                          {therapistsById[request.therapistId]?.name ?? request.therapistId} ·{' '}
                          {request.requestedByName} ·{' '}
                          <span className="font-mono-data ltr-isolate">
                            {request.requestedAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </p>
                        <p className="typo-helper text-ink-muted">{request.note}</p>
                      </div>
                      {onCancelCollectionRequest ? (
                        <button
                          type="button"
                          disabled={cancellingRequestId === request.id}
                          onClick={() => void handleCancelCollectionRequest(request.id)}
                          className="typo-btn typo-label h-8 shrink-0 rounded-lg border border-line px-2.5 text-ink-muted hover:text-ink disabled:opacity-50"
                        >
                          {cancellingRequestId === request.id
                            ? tx('Cancelling…', 'جارٍ الإلغاء…')
                            : tx('Cancel request', 'إلغاء الطلب')}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : null}
          {showFinancials ? (
            <Panel
              title={tx('Financial Snapshot', 'لمحة مالية')}
              description={tx(
                'Derived from recorded transactions and invoices',
                'مستمدة من المعاملات والفواتير المسجلة'
              )}
              action={
                role === 'receptionist' ? undefined : (
                  <Button size="sm" variant="ghost" onClick={() => onNavigate('financials')}>
                    {tx('Open Financials', 'فتح الإدارة المالية')}
                  </Button>
                )
              }
            >
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Collected Today', 'المحصل اليوم')}</p>
                  <p className="typo-section-title mt-1 ltr-isolate text-ink">
                    <Money amount={model.financial?.collectedToday ?? 0} currency={currency} locale={locale} />
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Refunds Today', 'المسترد اليوم')}</p>
                  <p className="typo-section-title mt-1 ltr-isolate text-ink">
                    <Money amount={model.financial?.refundsToday ?? 0} currency={currency} locale={locale} />
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Outstanding', 'المستحق')}</p>
                  <p className="typo-section-title mt-1 ltr-isolate text-ink">
                    <Money amount={model.financial?.outstanding ?? 0} currency={currency} locale={locale} />
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Open Drawers', 'أدراج مفتوحة')}</p>
                  <p className="typo-section-title mt-1 ltr-isolate text-ink">
                    {model.custody?.openAccounts ?? 0}
                  </p>
                </div>
              </div>
              {role === 'owner' && model.financial ? (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="typo-label mb-2 text-ink-muted">
                    {tx('Five-Day Collection Trend', 'اتجاه التحصيل لخمسة أيام')}
                  </p>
                  <BarStrip
                    items={model.financial.dailyCollections.map((entry) => ({
                      label: entry.date,
                      value: entry.amount,
                    }))}
                    valueFormatter={(value) => formatCurrency(value, currency, locale)}
                    emptyLabel={tx('No recorded collections', 'لا توجد تحصيلات مسجلة')}
                  />
                </div>
              ) : null}
              {role === 'owner' ? (
                <p className="typo-helper mt-3 text-ink-muted">
                  {tx(
                    'Expense and profit figures are omitted: no reliable expense records are available in the authorized data.',
                    'تم حذف أرقام المصروفات والرباح: لا توجد سجلات مصروفات موثوقة في البيانات المصرح بها.'
                  )}
                </p>
              ) : null}
            </Panel>
          ) : null}

          {role === 'owner' || role === 'admin' ? (
            <Panel
              title={tx('Cash Custody & Handover', 'الإيداع النقدي والتسليم')}
              description={tx('Status from recorded custody records', 'الحالة من سجلات الإيداع المسجلة')}
            >
              {model.custody && model.custody.openAccounts + model.custody.handoversToday > 0 ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-card border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">{tx('Open Accounts', 'حسابات مفتوحة')}</p>
                    <p className="typo-kpi mt-1 ltr-isolate text-ink">{model.custody.openAccounts}</p>
                  </div>
                  <div className="rounded-card border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">{tx('Handovers Today', 'تسليمات اليوم')}</p>
                    <p className="typo-kpi mt-1 ltr-isolate text-ink">{model.custody.handoversToday}</p>
                  </div>
                  <div className="rounded-card border border-line bg-canvas p-3">
                    <p className="typo-label text-ink-muted">{tx('Variances', 'فروق')}</p>
                    <p className="typo-kpi mt-1 ltr-isolate text-ink">
                      {model.custody.handoversWithVariance}
                    </p>
                  </div>
                </div>
              ) : (
                <EmptyState title={tx('No custody activity', 'لا يوجد نشاط إيداع')} />
              )}
            </Panel>
          ) : null}

          {showMonitoring ? (
            <Panel
              title={tx('System Health & Pending Actions', 'حالة النظام والإجراءات المعلقة')}
              description={tx('Synchronization and technical monitoring', 'المزامنة والمراقبة التقنية')}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Connectivity', 'حالة الاتصال')}</p>
                  <div className="mt-1">
                    <StatusPill
                      label={
                        connectivityStatus === 'online'
                          ? tx('Online', 'متصل')
                          : connectivityStatus === 'offline'
                            ? tx('Offline', 'غير متصل')
                            : tx('Needs Attention', 'يحتاج انتباهاً')
                      }
                      tone={
                        connectivityStatus === 'online'
                          ? 'success'
                          : model.operations.conflictCount > 0
                            ? 'danger'
                            : 'warning'
                      }
                      dot
                    />
                  </div>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Pending Sync', 'بانتظار المزامنة')}</p>
                  <p className="typo-kpi mt-1 ltr-isolate text-ink">
                    {model.operations.pendingSyncCount}
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Open Issues', 'أعطال مفتوحة')}</p>
                  <p className="typo-kpi mt-1 ltr-isolate text-ink">
                    {model.operations.openIssues}
                  </p>
                </div>
              </div>
              {model.operations.conflictCount > 0 ? (
                <div className="mt-3 flex items-center gap-2 rounded-card border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {tx(
                    `${model.operations.conflictCount} sync conflict(s) require explicit resolution.`,
                    `يتطلب ${model.operations.conflictCount} تعارض في المزامنة حلاً صريحاً.`
                  )}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => onNavigate('monitoring')}>
                  {tx('Open Monitoring', 'فتح المراقبة')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onNavigate('custody')}>
                  {tx('Open Custody', 'فتح الإيداع')}
                </Button>
              </div>
            </Panel>
          ) : null}

          {role === 'owner' || role === 'admin' ? (
            <Panel
              title={tx('Recent Activity', 'النشاط الأخير')}
              description={tx(
                'Recorded audit events and open technical issues.',
                'أحداث التدقيق المسجلة والأعطال التقنية المفتوحة.'
              )}
            >
              {model.auditLogs.length === 0 ? (
                <EmptyState
                  icon={<FileText className="h-5 w-5" />}
                  title={tx('No recent activity', 'لا يوجد نشاط حديث')}
                  description={tx('Recorded actions will appear here.', 'ستظهر الإجراءات المسجلة هنا.')}
                />
              ) : (
                <ul className="divide-y divide-line">
                  {model.auditLogs.map((entry) => (
                    <li key={entry.id} className="flex items-start gap-3 py-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="typo-label text-ink">{entry.summary}</p>
                        <p className="typo-helper text-ink-muted">
                          {entry.actor} · {entry.entityType}
                          {entry.result ? ` · ${entry.result}` : ''}
                          <span className="ms-2 font-mono-data ltr-isolate">
                            {entry.timestamp.slice(0, 16).replace('T', ' ')}
                          </span>
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {safeTechnicalIssues.filter(
                (issue) => issue.status === 'Open' || issue.status === 'Investigating'
              ).length > 0 ? (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="typo-label mb-2 text-ink-muted">
                    {tx('Open Technical Issues', 'الأعطال التقنية المفتوحة')}
                  </p>
                  <ul className="space-y-1.5">
                    {safeTechnicalIssues
                      .filter((issue) => issue.status === 'Open' || issue.status === 'Investigating')
                      .slice(0, 3)
                      .map((issue) => (
                        <li key={issue.id} className="typo-helper text-ink">
                          <span className="font-medium">{issue.category}</span>
                          <span className="text-ink-muted"> · {issue.severity} · {issue.module}</span>
                          <span className="mt-0.5 block text-ink-muted">{issue.description}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
            </Panel>
          ) : null}
                <QuickActions actions={actionsByRole[role]} />
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}
