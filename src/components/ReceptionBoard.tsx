import { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  DoorOpen,
  MoreHorizontal,
  Play,
  Search,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  CollectionRequest,
  DensityMode,
  Patient,
  Therapist,
  TherapistStatus,
  TreatmentPlan,
  TreatmentSession,
} from '../types/clinic';
import { StatusBadge } from './StatusBadge';
import { PractitionerAvatar } from './PractitionerAvatar';
import {
  formatHourTime,
  getRemainingPlanSessions,
  ReceptionSummary,
} from '../utils/clinicLogic';
import { getOperationalNow } from '../utils/appointmentStatus';
import { TODAY_DATE } from '../data/clinicSeed';
import { useI18n } from '../i18n/I18nContext';
import {
  getTherapistStatusHelper,
  translateRoom,
  translateTherapistStatus,
} from '../i18n/translations';

interface ReceptionBoardProps {
  appointments: Appointment[];
  patientsById: Record<string, Patient>;
  therapists: Therapist[];
  plansById: Record<string, TreatmentPlan>;
  sessions: TreatmentSession[];
  summary: ReceptionSummary;
  statusFilter: AppointmentStatus | 'all';
  onChangeStatusFilter: (status: AppointmentStatus | 'all') => void;
  density: DensityMode;
  onChangeDensity: (density: DensityMode) => void;
  onOpenQuickRegister: () => void;
  onOpenWalkIn: () => void;
  onUpdateAppointmentStatus: (apptId: string, status: AppointmentStatus) => void;
  onOpenPatientEmr: (patientId: string) => void;
  onOpenSessionWorkspace: (sessionId?: string) => void;
  canOpenCashier: boolean;
  canManageFlow: boolean;
  collectionRequests?: CollectionRequest[];
  onOpenCashier: (sessionId?: string) => void;
  onCancelCollectionRequest?: (requestId: string) => Promise<void> | void;
  onUpdateTherapistStatus: (therapistId: string, status: TherapistStatus) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

const FILTER_TABS: Array<{
  id: AppointmentStatus | 'all';
  labelEn: string;
  labelAr: string;
}> = [
  { id: 'all', labelEn: "Today's Queue", labelAr: 'قائمة اليوم' },
  { id: 'waiting', labelEn: 'Waiting', labelAr: 'الانتظار' },
  { id: 'checked-in', labelEn: 'Checked-in', labelAr: 'تم تسجيل الحضور' },
  { id: 'in-session', labelEn: 'In Session', labelAr: 'في الجلسة' },
  { id: 'scheduled', labelEn: 'Scheduled', labelAr: 'مجدول' },
  { id: 'confirmed', labelEn: 'Confirmed', labelAr: 'مؤكد' },
  { id: 'late', labelEn: 'Late', labelAr: 'متأخر' },
  { id: 'completed', labelEn: 'Completed', labelAr: 'مكتمل' },
];

export function ReceptionBoard({
  appointments = [],
  patientsById = {},
  therapists = [],
  plansById = {},
  sessions = [],
  summary,
  statusFilter,
  onChangeStatusFilter,
  density,
  onChangeDensity,
  onOpenQuickRegister,
  onOpenWalkIn,
  onUpdateAppointmentStatus,
  onOpenPatientEmr,
  onOpenSessionWorkspace,
  canOpenCashier,
  canManageFlow,
  collectionRequests = [],
  onOpenCashier,
  onCancelCollectionRequest,
  onUpdateTherapistStatus,
  onClearFilters,
  hasActiveFilters,
}: ReceptionBoardProps) {
  const { locale, tx } = useI18n();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [queueQuery, setQueueQuery] = useState('');
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const isCompact = density === 'compact';
  const clinicNow = getOperationalNow(TODAY_DATE);
  const pendingCollectionRequests = collectionRequests.filter(
    (request) => request.status === 'pending'
  );

  const normalizedQueueQuery = queueQuery.trim().toLowerCase();
  const visibleAppointments = appointments.filter((appointment) => {
    if (!normalizedQueueQuery) return true;
    const patient = patientsById[appointment.patientId];
    const therapist = therapistsById[appointment.therapistId];
    const plan = appointment.treatmentPlanId
      ? plansById[appointment.treatmentPlanId]
      : undefined;
    const haystack = [
      patient?.name,
      patient?.patientCode,
      patient?.phone,
      therapist?.name,
      plan?.title,
      appointment.reason,
      appointment.room,
      appointment.visitType,
      appointment.status,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQueueQuery);
  });

  return (
    <div className="space-y-5">
      {/* Therapist-submitted collection requests: review only. These are not
          invoices or payments and never change received revenue. */}
      {canOpenCashier && pendingCollectionRequests.length > 0 && (
        <section
          aria-label={tx(
            'Collection requests from therapists',
            'طلبات التحصيل من الأخصائيين'
          )}
          className="rounded-lg border border-line bg-white p-4 shadow-card dark:border-line dark:bg-surface"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="typo-section-title text-ink dark:text-ink">
              {tx('Collection Requests', 'طلبات التحصيل')}
            </h2>
            <span className="typo-helper text-ink-muted dark:text-ink-muted">
              {tx(
                'Review the amount and note, then continue in the cashier.',
                'راجع المبلغ والملاحظة، ثم أكمل في الماسح.'
              )}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {pendingCollectionRequests.map((request) => {
              const patient = patientsById[request.patientId];
              const hasCashierSession = sessions.some(
                (session) => session.id === request.sessionId
              );
              return (
                <div
                  key={request.id}
                  className="flex flex-col gap-2 rounded-md border border-line bg-canvas p-3 dark:border-line dark:bg-canvas"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-label font-semibold text-ink dark:text-ink">
                      {patient?.name ?? request.patientId}
                    </span>
                    <span className="typo-label font-mono-data font-semibold text-primary dark:text-accent-text">
                      {request.amountDue.toFixed(2)}
                    </span>
                  </div>
                  <p className="typo-helper text-ink-muted dark:text-ink-muted">
                    <span className="font-semibold">
                      {tx('Therapist note:', 'ملاحظة الأخصائي:')}
                    </span>{' '}
                    {request.note}
                  </p>
                  <p className="typo-helper text-ink-faint dark:text-ink-muted">
                    {request.requestedByName} ·{' '}
                    {new Date(request.requestedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US')}
                  </p>
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!hasCashierSession}
                      onClick={() => onOpenCashier(request.sessionId)}
                      className="typo-btn typo-label rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {tx('Open in Cashier', 'فتح في الماسح')}
                    </button>
                    {onCancelCollectionRequest && (
                      <button
                        type="button"
                        onClick={() => void onCancelCollectionRequest(request.id)}
                        className="typo-btn typo-label rounded-lg border border-line px-2.5 text-ink-muted hover:bg-canvas dark:border-line dark:text-ink-muted"
                      >
                        {tx('Cancel', 'إلغاء')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {/* Room & Therapist Availability Strip */}
      <section
        aria-label={tx(
          'Treatment room and therapist availability',
          'توفر غرف العلاج وأخصائيي العلاج الطبيعي'
        )}
        className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start"
      >
        {/* Two Treatment Rooms */}
        <div className="rounded-lg border border-line bg-white p-4 shadow-card xl:col-span-4 dark:border-line dark:bg-surface">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="typo-section-title text-ink dark:text-ink">
              {tx('Treatment Room Availability', 'توفر غرف العلاج')}
            </h2>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text">
              <DoorOpen className="h-4 w-4" />
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex min-h-[86px] flex-col justify-between rounded-md border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
              <div className="flex items-center justify-between gap-1">
                <span className="typo-label font-mono-data font-semibold text-ink dark:text-ink">
                  {translateRoom('Room 1', locale)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold whitespace-nowrap ${
                    summary.room1Busy
                      ? 'border-info-line bg-info-bg text-info dark:border-info-line/40 dark:bg-info-bg dark:text-info'
                      : 'border-line-strong/70 bg-success-bg text-accent-text dark:border-accent-text/40 dark:bg-success-bg dark:text-accent-text'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${summary.room1Busy ? 'bg-info dark:bg-info' : 'bg-primary'}`} />
                  {summary.room1Busy
                    ? tx('In Session', 'في جلسة')
                    : tx('Available', 'متاحة')}
                </span>
              </div>
              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                {tx('Orthopedic & Manual Bay', 'جناح العظام والعلاج اليدوي')}
              </p>
            </div>

            <div className="flex min-h-[86px] flex-col justify-between rounded-md border border-line bg-canvas p-3 dark:border-line dark:bg-canvas">
              <div className="flex items-center justify-between gap-1">
                <span className="typo-label font-mono-data font-semibold text-ink dark:text-ink">
                  {translateRoom('Room 2', locale)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold whitespace-nowrap ${
                    summary.room2Busy
                      ? 'border-info-line bg-info-bg text-info dark:border-info-line/40 dark:bg-info-bg dark:text-info'
                      : 'border-line-strong/70 bg-success-bg text-accent-text dark:border-accent-text/40 dark:bg-success-bg dark:text-accent-text'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${summary.room2Busy ? 'bg-info dark:bg-info' : 'bg-primary'}`} />
                  {summary.room2Busy
                    ? tx('In Session', 'في جلسة')
                    : tx('Available', 'متاحة')}
                </span>
              </div>
              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                {tx('Sports & Rehab Gym', 'صالة الرياضة وإعادة التأهيل')}
              </p>
            </div>
          </div>
        </div>

        {/* Therapist Availability */}
        <div className="rounded-lg border border-line bg-white p-4 shadow-card xl:col-span-8 dark:border-line dark:bg-surface">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="typo-section-title text-ink dark:text-ink">
              {tx('Therapist Availability', 'توفر أخصائيي العلاج الطبيعي')}
            </h2>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {therapists.map((t) => (
              <div
                key={t.id}
                className="flex min-w-0 flex-col gap-3 rounded-md border border-line bg-canvas p-3 dark:border-line dark:bg-canvas"
              >
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PractitionerAvatar
                      name={t.name}
                      initials={t.initials}
                      avatarUrl={t.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="typo-body truncate font-semibold text-ink dark:text-ink">
                        {t.name}
                      </p>
                      <p className="typo-helper truncate text-ink-muted dark:text-ink-muted">
                        {translateRoom(t.assignedRoom, locale)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold ${
                      t.status === 'available'
                        ? 'border-line-strong/70 bg-success-bg text-accent-text dark:border-accent-text/40 dark:bg-success-bg dark:text-accent-text'
                        : t.status === 'in-session'
                          ? 'border-info-line bg-info-bg text-info dark:border-info-line/40 dark:bg-info-bg dark:text-info'
                          : t.status === 'home-visit'
                            ? 'border-warning-line bg-warning-bg text-warning dark:border-warning-line/50 dark:bg-warning-bg dark:text-warning'
                            : 'border-line-strong bg-canvas text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        t.status === 'available'
                          ? 'bg-primary'
                          : t.status === 'in-session'
                            ? 'bg-info'
                            : t.status === 'home-visit'
                              ? 'bg-warning'
                              : 'bg-ink-muted'
                      }`}
                    />
                    {translateTherapistStatus(t.status, locale)}
                  </span>
                </div>
                <select
                  aria-label={tx(`Availability for ${t.name}`, `حالة توفر ${t.name}`)}
                  title={getTherapistStatusHelper(t.status, locale)}
                  value={t.status}
                  onChange={(e) =>
                    onUpdateTherapistStatus(
                      t.id,
                      e.target.value as TherapistStatus
                    )
                  }
                  className="typo-control h-10 w-full min-w-0 rounded-md border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-surface dark:text-ink"
                >
                  <option value="available">{translateTherapistStatus('available', locale)}</option>
                  <option value="in-session">{translateTherapistStatus('in-session', locale)}</option>
                  <option value="home-visit">{translateTherapistStatus('home-visit', locale)}</option>
                  <option value="off-duty">{translateTherapistStatus('off-duty', locale)}</option>
                </select>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {getTherapistStatusHelper(t.status, locale)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Main Reception Queue & Check-In Table */}
      <section
        aria-label={tx(
          "Today's appointments and reception queue",
          'مواعيد اليوم وقائمة الاستقبال'
        )}
        className="rounded-lg border border-line bg-white shadow-card dark:border-line dark:bg-surface"
      >
        <div className="flex flex-col gap-3 border-b border-line p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-between dark:border-line">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              aria-live="polite"
              className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted"
            >
              {tx(
                `Showing ${visibleAppointments.length} of ${summary.todaysTotal} appointments`,
                `عرض ${visibleAppointments.length} من ${summary.todaysTotal} موعد`
              )}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                {tx('Clear Filters', 'مسح التصفية')}
              </button>
            ) : null}
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">{tx('Search queue', 'ابحث في القائمة')}</span>
              <Search
                className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={queueQuery}
                onChange={(event) => setQueueQuery(event.target.value)}
                placeholder={tx('Search patient, therapist, or plan', 'ابحث بالمرض أو الأخصائي أو الخطة')}
                className="typo-label h-9 w-full rounded-lg border border-line bg-white ps-9 pe-2 text-ink placeholder:text-ink-muted dark:border-line dark:bg-canvas dark:text-ink"
              />
            </label>
            {normalizedQueueQuery ? (
              <button
                type="button"
                onClick={() => setQueueQuery('')}
                className="typo-btn typo-label h-8 rounded-lg border border-line px-2.5 text-ink-muted hover:text-ink dark:border-line dark:text-ink-muted"
              >
                {tx('Clear search', 'مسح البحث')}
              </button>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label={tx("Filter today's reception queue", 'تصفية قائمة استقبال اليوم')}
            className="flex w-full max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas xl:w-auto"
          >
            {FILTER_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeStatusFilter(tab.id)}
                  className={`typo-btn typo-label shrink-0 rounded-md px-3 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    active
                      ? 'bg-primary text-white shadow-xs dark:bg-primary-hover dark:text-white'
                      : 'text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-ink'
                  }`}
                >
                  {tx(tab.labelEn, tab.labelAr)}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5 xl:justify-end">
            <div
              className="flex shrink-0 items-center rounded-lg border border-line bg-canvas p-0.5 dark:border-line dark:bg-canvas"
              role="group"
              aria-label={tx('Table density', 'كثافة الجدول')}
            >
              <button
                type="button"
                onClick={() => onChangeDensity('standard')}
                aria-pressed={density === 'standard'}
                className={`typo-btn typo-label flex items-center gap-1.5 rounded-md px-2.5 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  density === 'standard'
                    ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tx('Standard', 'قياسي')}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeDensity('compact')}
                aria-pressed={density === 'compact'}
                className={`typo-btn typo-label rounded-md px-2.5 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  density === 'compact'
                    ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                }`}
              >
                {tx('Compact', 'مضغوط')}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenQuickRegister}
              className="typo-btn typo-control inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-primary px-3.5 text-primary whitespace-nowrap hover:bg-success-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-accent-text dark:text-accent-text dark:hover:bg-success-bg"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{tx('Quick Register', 'تسجيل سريع')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenWalkIn}
              className="typo-btn typo-control inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-white whitespace-nowrap hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-surface"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>{tx('Walk-In Check-In', 'تسجيل حضور فوري')}</span>
            </button>
          </div>
        </div>

        {visibleAppointments.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="typo-section-title text-ink dark:text-ink">
              {tx('No appointments match this filter', 'لا توجد مواعيد مطابقة للتصفية')}
            </p>
            <p className="typo-body mt-1 text-ink-muted dark:text-ink-muted">
              {hasActiveFilters
                ? tx(
                    'Clear your status filter or search query to view all appointments for today.',
                    'امسح تصفية الحالة أو نص البحث لعرض جميع مواعيد اليوم.'
                  )
                : tx(
                    'Register a walk-in patient or book a new appointment.',
                    'سجّل حالة حضور فوري أو احجز موعداً جديداً.'
                  )}
            </p>
            <div className="mt-4 flex items-center gap-3">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="typo-btn typo-control h-9 rounded-lg border border-primary px-4 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
                >
                  {tx('Clear Filters', 'مسح التصفية')}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenWalkIn}
                className="typo-btn typo-control h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
              >
                {tx('Walk-In Check-In', 'تسجيل حضور فوري')}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[1080px] border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-line bg-canvas/70 text-ink-muted dark:border-line dark:bg-canvas/60 dark:text-ink-muted">
                  <th className="py-3 ps-5 pe-3 text-start font-medium whitespace-nowrap">
                    {tx('Time', 'الوقت')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Patient & Plan', 'المريض والخطة')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Physiotherapist', 'أخصائي العلاج الطبيعي')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Status', 'الحالة')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Room / Type', 'الغرفة / النوع')}
                  </th>
                  <th className="py-3 ps-3 pe-5 text-end font-medium whitespace-nowrap">
                    {tx('Workflow Actions', 'إجراءات سير العمل')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line dark:divide-line">
                {visibleAppointments.map((appt) => {
                  const patient = patientsById[appt.patientId];
                  const therapist = therapistsById[appt.therapistId];
                  const plan = appt.treatmentPlanId
                    ? plansById[appt.treatmentPlanId]
                    : undefined;
                  const planProgress = plan
                    ? getRemainingPlanSessions(plan, sessions)
                    : null;
                  const cellPad = isCompact ? 'py-2' : 'py-3.5';
                  const menuOpen = openMenuId === appt.id;

                  return (
                    <tr
                      key={appt.id}
                      className="transition-colors hover:bg-canvas dark:hover:bg-surface-elevated/50"
                    >
                      <td className={`${cellPad} ps-5 pe-3 align-middle whitespace-nowrap`}>
                        <div className="typo-body font-mono-data ltr-isolate font-medium text-ink dark:text-ink inline-block">
                          {formatHourTime(appt.startHour)}
                        </div>
                        {!isCompact && (
                          <div className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
                            {appt.durationMinutes} {tx('min', 'دقيقة')}
                          </div>
                        )}
                      </td>

                      <td className={`${cellPad} px-3 align-middle`}>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => patient && onOpenPatientEmr(patient.id)}
                            className="typo-body text-start font-semibold text-ink decoration-primary/50 decoration-1 underline-offset-2 hover:text-primary hover:underline dark:text-ink dark:hover:text-accent-text"
                          >
                            {patient?.name ?? tx('Patient', 'مريض')}
                          </button>
                          {appt.isWalkIn && (
                            <span className="typo-label rounded border border-line-strong/60 bg-success-bg px-1.5 py-0.5 font-semibold text-accent-text dark:border-accent-text/40 dark:bg-success-bg dark:text-accent-text">
                              {tx('Walk-In', 'حضور فوري')}
                            </span>
                          )}
                        </div>
                        <div className="typo-helper mt-0.5 flex flex-wrap items-center gap-1.5 text-ink-muted dark:text-ink-muted">
                          <span className="font-mono-data ltr-isolate">
                            {patient?.patientCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[230px]">
                            {appt.reason}
                          </span>
                          {planProgress && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-data text-primary dark:text-accent-text">
                                {planProgress.remainingCount} {tx('left', 'متبقية')}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <div className="typo-body font-medium text-ink dark:text-ink">
                          {therapist?.name ?? tx('Assigned PT', 'الأخصائي المعين')}
                        </div>
                        {!isCompact && (
                          <div className="typo-helper text-ink-muted dark:text-ink-muted">
                            {therapist?.specialty}
                          </div>
                        )}
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <StatusBadge
                          status={appt.status}
                          appointment={appt}
                          now={clinicNow}
                        />
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <span className="typo-label font-mono-data rounded border border-line bg-canvas px-2 py-1 text-ink dark:border-line dark:bg-canvas dark:text-ink">
                          {translateRoom(appt.room, locale)}
                        </span>
                      </td>

                      <td className={`${cellPad} ps-3 pe-5 align-middle text-end whitespace-nowrap`}>
                        <div className="relative inline-flex items-center justify-end gap-2">
                          {canManageFlow && appt.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAppointmentStatus(appt.id, 'confirmed')
                              }
                              className={`typo-btn typo-label rounded-lg border border-appt-green-line bg-appt-green-bg px-2.5 text-appt-green ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              {tx('Confirm', 'تأكيد')}
                            </button>
                          )}

                          {canManageFlow &&
                            (appt.status === 'scheduled' ||
                              appt.status === 'confirmed') && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAppointmentStatus(appt.id, 'late')
                                }
                                className={`typo-btn typo-label rounded-lg border border-appt-yellow-line bg-appt-yellow-bg px-2.5 text-appt-yellow ${
                                  isCompact ? 'h-8' : 'h-9'
                                }`}
                              >
                                {tx('Mark Late', 'تسجيل تأخر')}
                              </button>
                            )}

                          {canManageFlow &&
                            (appt.status === 'scheduled' ||
                              appt.status === 'confirmed' ||
                              appt.status === 'late') && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAppointmentStatus(appt.id, 'checked-in')
                                }
                                className={`typo-btn typo-label rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text dark:hover:bg-success-bg ${
                                  isCompact ? 'h-8' : 'h-9'
                                }`}
                              >
                                {tx('Check In', 'تسجيل الحضور')}
                              </button>
                            )}

                          {canManageFlow &&
                            (appt.status === 'checked-in' ||
                              appt.status === 'waiting') && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAppointmentStatus(appt.id, 'in-session')
                                }
                                className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 text-white hover:bg-primary-hover ${
                                  isCompact ? 'h-8' : 'h-9'
                                }`}
                              >
                                <Play className="h-3 w-3" />
                                <span>{tx('Start Session', 'بدء الجلسة')}</span>
                              </button>
                            )}

                          {appt.status === 'in-session' && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSessionWorkspace(appt.sessionId)
                              }
                              className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{tx('Document & Complete', 'توثيق وإنهاء')}</span>
                            </button>
                          )}

                          {appt.status === 'completed' && canOpenCashier && (
                            <button
                              type="button"
                              onClick={() => onOpenCashier(appt.sessionId)}
                              className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 text-white hover:bg-primary-hover ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              <span>{tx('Open Cashier', 'فتح الكاشير')}</span>
                            </button>
                          )}

                          {appt.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() =>
                                patient && onOpenPatientEmr(patient.id)
                              }
                              className={`typo-btn typo-label rounded-lg border border-line px-2.5 text-ink-muted hover:text-ink dark:border-line dark:text-ink-muted ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              {tx('View EMR', 'عرض السجل')}
                            </button>
                          )}

                          <div className="relative">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMenuId(menuOpen ? null : appt.id)
                              }
                              aria-expanded={menuOpen}
                              aria-label={tx(
                                `More actions for ${patient?.name ?? 'appointment'}`,
                                `المزيد من الإجراءات لـ ${patient?.name ?? 'الموعد'}`
                              )}
                              className={`typo-btn flex items-center justify-center rounded-lg border border-line bg-white text-ink-muted hover:bg-canvas dark:border-line dark:bg-surface dark:text-ink-muted dark:hover:bg-surface-elevated ${
                                isCompact ? 'h-8 w-8' : 'h-9 w-9'
                              }`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {menuOpen && (
                              <div
                                role="menu"
                                className="absolute end-0 z-20 mt-1 w-48 rounded-lg border border-line bg-white p-1.5 text-start shadow-card dark:border-line dark:bg-surface-elevated"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    if (patient) onOpenPatientEmr(patient.id);
                                    setOpenMenuId(null);
                                  }}
                                  className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-ink hover:bg-canvas dark:text-ink dark:hover:bg-surface"
                                >
                                  {tx('Open Patient EMR', 'فتح السجل الطبي')}
                                </button>
                                {canManageFlow && appt.status === 'checked-in' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onUpdateAppointmentStatus(appt.id, 'waiting');
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-ink hover:bg-canvas dark:text-ink dark:hover:bg-surface"
                                  >
                                    {tx('Move to Waiting Queue', 'نقل لقائمة الانتظار')}
                                  </button>
                                )}
                                {appt.sessionId && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenSessionWorkspace(appt.sessionId);
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-ink hover:bg-canvas dark:text-ink dark:hover:bg-surface"
                                  >
                                    {tx('Open Treatment Session', 'فتح جلسة العلاج')}
                                  </button>
                                )}
                                {appt.status === 'completed' && canOpenCashier && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenCashier(appt.sessionId);
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-accent-text hover:bg-success-bg dark:text-accent-text dark:hover:bg-success-bg"
                                  >
                                    {tx('Open Cashier', 'فتح الكاشير')}
                                  </button>
                                )}
                                {canManageFlow &&
                                  appt.status !== 'completed' &&
                                  appt.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onUpdateAppointmentStatus(
                                          appt.id,
                                          'cancelled'
                                        );
                                        setOpenMenuId(null);
                                      }}
                                      className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-danger hover:bg-danger-bg dark:text-danger dark:hover:bg-danger-bg"
                                    >
                                      {tx('Cancel Appointment', 'إلغاء الموعد')}
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
