import React, { useEffect, useState } from 'react';
import {
  Activity,
  CalendarDays,
  CheckCircle2,
  FileText,
  Play,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Appointment,
  AuthUser,
  BodyAnnotationRecord,
  Patient,
  SessionProgressStatus,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canWriteClinicalRecords,
  formatHourTime,
  getRemainingPlanSessions,
} from '../utils/clinicLogic';
import { TODAY_DATE } from '../data/clinicSeed';
import { getRegionLabel } from '../data/bodyModels';
import {
  translatePackageName,
  translateRoom,
  translateVisitType,
} from '../i18n/translations';
import { useI18n } from '../i18n/I18nContext';
import { StatusBadge } from './StatusBadge';

interface DoctorWorkspaceViewProps {
  currentRole: UserRole;
  currentUser: AuthUser;
  patients: Patient[];
  appointments: Appointment[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  bodyAnnotations: BodyAnnotationRecord[];
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
  onUpdateSession: (
    sessionId: string,
    updates: Partial<TreatmentSession>
  ) => void;
  onOpenPatientEmr: (patientId: string) => void;
  onOpenAppointment?: (appointmentId: string) => void;
  onOpenSessionWorkspace?: (sessionId: string) => void;
}

type QueueMode = 'today' | 'upcoming' | 'completed';

function parseVas(value: string): number | undefined {
  if (value.trim() === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(10, Math.max(0, Math.round(parsed)));
}

/**
 * Dedicated clinical workspace. It reads the same authoritative state as
 * Patients & EMR and Treatment Sessions, and writes session documentation
 * through the existing session handler so no second clinical record is made.
 */
export function DoctorWorkspaceView({
  currentRole,
  currentUser,
  patients,
  appointments,
  sessions,
  therapists,
  plans,
  bodyAnnotations,
  selectedSessionId,
  onSelectSession,
  onUpdateSession,
  onOpenPatientEmr,
  onOpenAppointment,
  onOpenSessionWorkspace,
}: DoctorWorkspaceViewProps) {
  const { locale, tx } = useI18n();
  const [clinicianFilter, setClinicianFilter] = useState(
    () => currentUser.therapistId ?? 'all'
  );
  const [queueMode, setQueueMode] = useState<QueueMode>('today');
  const [patientQuery, setPatientQuery] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);

  const [painBefore, setPainBefore] = useState('4');
  const [painAfter, setPainAfter] = useState('');
  const [treatmentDetails, setTreatmentDetails] = useState('');
  const [therapistNotes, setTherapistNotes] = useState('');
  const [patientProgress, setPatientProgress] = useState('');
  const [progressStatus, setProgressStatus] = useState<SessionProgressStatus | ''>(
    ''
  );
  const [progressNote, setProgressNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [saveError, setSaveError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const scopeTherapistId =
    currentRole === 'therapist'
      ? currentUser.therapistId ?? ''
      : clinicianFilter;
  const isScoped =
    currentRole === 'therapist' ? true : clinicianFilter !== 'all';
  const inScope = (therapistId?: string) =>
    !isScoped || therapistId === scopeTherapistId;

  const assignedAppointments = appointments
    .filter((appt) => inScope(appt.therapistId))
    .sort((a, b) =>
      a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
    );
  const assignedSessions = sessions.filter((session) =>
    inScope(session.therapistId)
  );
  const assignedPlans = plans.filter((plan) => inScope(plan.therapistId));

  const assignedPatientIds = new Set<string>();
  for (const appt of assignedAppointments) assignedPatientIds.add(appt.patientId);
  for (const session of assignedSessions) assignedPatientIds.add(session.patientId);
  for (const plan of assignedPlans) assignedPatientIds.add(plan.patientId);
  for (const patient of patients) {
    if (patient.treatingTherapistId && inScope(patient.treatingTherapistId)) {
      assignedPatientIds.add(patient.id);
    }
  }

  const normalizedPatientQuery = patientQuery.trim().toLowerCase();
  const visiblePatients = patients
    .filter((patient) => !isScoped || assignedPatientIds.has(patient.id))
    .filter(
      (patient) =>
        !normalizedPatientQuery ||
        patient.name.toLowerCase().includes(normalizedPatientQuery) ||
        patient.patientCode.toLowerCase().includes(normalizedPatientQuery) ||
        patient.diagnosis.toLowerCase().includes(normalizedPatientQuery)
    );

  const todaysAppointments = assignedAppointments.filter(
    (appt) => appt.date === TODAY_DATE
  );
  const upcomingAppointments = assignedAppointments
    .filter((appt) => appt.date > TODAY_DATE)
    .slice(0, 8);

  const activeSessions = assignedSessions.filter(
    (session) => session.status !== 'completed'
  );
  const todaysSessions = activeSessions
    .filter((session) => session.date <= TODAY_DATE)
    .sort((a, b) =>
      a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)
    );
  const upcomingSessions = activeSessions
    .filter((session) => session.date > TODAY_DATE)
    .sort((a, b) =>
      a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)
    );
  const completedSessions = assignedSessions
    .filter((session) => session.status === 'completed')
    .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));

  const queue =
    queueMode === 'today'
      ? todaysSessions
      : queueMode === 'upcoming'
        ? upcomingSessions
        : completedSessions;

  const selectedSession =
    assignedSessions.find((session) => session.id === selectedSessionId) ??
    todaysSessions[0] ??
    upcomingSessions[0] ??
    assignedSessions[0] ??
    null;

  const selectedPatient =
    patients.find((patient) => patient.id === selectedPatientId) ??
    patients.find((patient) => patient.id === selectedSession?.patientId) ??
    visiblePatients[0] ??
    null;

  const canDocument =
    canWriteClinicalRecords(currentRole) &&
    Boolean(selectedSession) &&
    (!isScoped || selectedSession?.therapistId === scopeTherapistId);

  useEffect(() => {
    if (!selectedSession) return;
    setPainBefore(String(selectedSession.painScoreBefore));
    setPainAfter(
      selectedSession.painScoreAfter !== undefined
        ? String(selectedSession.painScoreAfter)
        : ''
    );
    setTreatmentDetails(selectedSession.treatmentDetails);
    setTherapistNotes(selectedSession.therapistNotes);
    setPatientProgress(selectedSession.patientProgress);
    setProgressStatus(selectedSession.progressStatus ?? '');
    setProgressNote(selectedSession.progressNote ?? '');
    setFollowUp(selectedSession.followUpRecommendation);
    setSaveError('');
    setSavedNotice(false);
    setSelectedPatientId(selectedSession.patientId);
  }, [selectedSession?.id]);

  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const selectedTherapist = selectedSession
    ? therapistsById[selectedSession.therapistId]
    : undefined;

  const selectedPlan = selectedSession?.treatmentPlanId
    ? plans.find((plan) => plan.id === selectedSession.treatmentPlanId)
    : undefined;
  const planStats = selectedPlan
    ? getRemainingPlanSessions(selectedPlan, sessions)
    : null;

  const linkedAppointment = selectedSession
    ? appointments.find(
        (appt) =>
          appt.id === selectedSession.appointmentId ||
          appt.sessionId === selectedSession.id
      )
    : undefined;

  const patientSessions = selectedPatient
    ? sessions
        .filter((session) => session.patientId === selectedPatient.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime))
    : [];
  const completedPatientSessionCount = patientSessions.filter(
    (session) => session.status === 'completed'
  ).length;
  const patientPlans = selectedPatient
    ? plans.filter((plan) => plan.patientId === selectedPatient.id)
    : [];
  const patientAnnotations = selectedPatient
    ? bodyAnnotations
        .filter((annotation) => annotation.patientId === selectedPatient.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const patientNotes = selectedPatient?.clinicalNotes ?? [];

  const handleSelectPatient = (patientId: string) => {
    setSelectedPatientId(patientId);
    const nextSession =
      assignedSessions.find(
        (session) => session.patientId === patientId && session.status !== 'completed'
      ) ?? assignedSessions.find((session) => session.patientId === patientId);
    if (nextSession) onSelectSession(nextSession.id);
  };

  const handleStatusOnlyChange = (status: TreatmentSession['status']) => {
    if (!selectedSession || !canDocument) return;
    onUpdateSession(selectedSession.id, { status });
  };

  const handleSaveDocumentation = (
    event: React.SyntheticEvent,
    nextStatus?: TreatmentSession['status']
  ) => {
    event.preventDefault();
    if (!selectedSession || !canDocument) return;
    setSaveError('');

    if (!treatmentDetails.trim()) {
      setSaveError(
        tx(
          'Treatment details are required before documenting this encounter.',
          'تفاصيل العلاج مطلوبة قبل توثيق هذه الجلسة.'
        )
      );
      return;
    }

    if (painBefore.trim() === '' || !Number.isFinite(Number(painBefore))) {
      setSaveError(
        tx(
          'Pre-session VAS must be a number from 0 to 10.',
          'مؤشر الألم قبل الجلسة يجب أن يكون رقماً من 0 إلى 10.'
        )
      );
      return;
    }
    if (painAfter.trim() !== '' && !Number.isFinite(Number(painAfter))) {
      setSaveError(
        tx(
          'Post-session VAS must be a number from 0 to 10.',
          'مؤشر الألم بعد الجلسة يجب أن يكون رقماً من 0 إلى 10.'
        )
      );
      return;
    }
    const before = parseVas(painBefore) ?? 0;
    const after = painAfter.trim() === '' ? undefined : parseVas(painAfter) ?? 0;

    onUpdateSession(selectedSession.id, {
      status: nextStatus ?? selectedSession.status,
      endTime:
        nextStatus === 'completed'
          ? selectedSession.endTime ?? new Date().toTimeString().slice(0, 5)
          : selectedSession.endTime,
      painScoreBefore: before,
      painScoreAfter: after,
      treatmentDetails: treatmentDetails.trim(),
      therapistNotes: therapistNotes.trim(),
      patientProgress: patientProgress.trim(),
      progressStatus: progressStatus || undefined,
      progressNote: progressNote.trim() || undefined,
      followUpRecommendation: followUp.trim(),
      documentedBy: currentUser.displayName,
      documentedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
  };

  const progressOptions: Array<{
    value: SessionProgressStatus;
    labelEn: string;
    labelAr: string;
  }> = [
    { value: 'improved', labelEn: 'Improved', labelAr: 'تحسّن' },
    { value: 'unchanged', labelEn: 'Unchanged', labelAr: 'مستقر / بدون تغيير' },
    { value: 'worsened', labelEn: 'Worsened', labelAr: 'تراجع / ازدياد الألم' },
  ];

  return (
    <div className="space-y-6">
      {/* Clinical scope summary */}
      <section
        aria-label={tx('Doctor workspace scope', 'نطاق مساحة عمل الطبيب')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <p className="typo-label text-ink-muted dark:text-ink-muted">
            {tx('Assigned patients', 'المرضى المسندون')}
          </p>
          <p className="mt-1 typo-section-title font-mono-data text-ink dark:text-ink">
            {isScoped ? assignedPatientIds.size : patients.length}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <p className="typo-label text-ink-muted dark:text-ink-muted">
            {tx("Today's appointments", 'مواعيد اليوم')}
          </p>
          <p className="mt-1 typo-section-title font-mono-data text-ink dark:text-ink">
            {todaysAppointments.length}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <p className="typo-label text-ink-muted dark:text-ink-muted">
            {tx("Today's active sessions", 'الجلسات النشطة اليوم')}
          </p>
          <p className="mt-1 typo-section-title font-mono-data text-ink dark:text-ink">
            {todaysSessions.length}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: assigned patients + schedule */}
        <aside className="space-y-5 xl:col-span-4">
          <section className="rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden">
            <div className="space-y-3 border-b border-line p-4 dark:border-line">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-clinical-teal" aria-hidden="true" />
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {tx('My Patients', 'مرضائي')}
                </h2>
              </div>

              {currentRole === 'therapist' ? (
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {tx(
                    'Scoped to your assigned clinician profile.',
                    'مقصور على ملف الأخصائي المسند إليك.'
                  )}
                </p>
              ) : (
                <label className="block">
                  <span className="sr-only">
                    {tx('Filter by clinician', 'تصفية حسب الأخصائي')}
                  </span>
                  <select
                    value={clinicianFilter}
                    onChange={(event) => setClinicianFilter(event.target.value)}
                    className="typo-control h-9 w-full rounded-lg border border-line bg-white px-2 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                  >
                    <option value="all">
                      {tx('All clinicians', 'كل الأخصائيين')}
                    </option>
                    {therapists.map((therapist) => (
                      <option key={therapist.id} value={therapist.id}>
                        {therapist.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="relative block">
                <span className="sr-only">
                  {tx('Search assigned patients', 'ابحث في مرضائك')}
                </span>
                <Search
                  className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  value={patientQuery}
                  onChange={(event) => setPatientQuery(event.target.value)}
                  placeholder={tx('Search patients', 'ابحث عن مريض')}
                  className="typo-control h-9 w-full rounded-lg border border-line bg-white ps-9 pe-3 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                />
              </label>
            </div>

            <div className="max-h-[320px] divide-y divide-line overflow-y-auto dark:divide-line">
              {visiblePatients.map((patient) => {
                const isActive = patient.id === selectedPatient?.id;
                const patientActiveSessions = activeSessions.filter(
                  (session) => session.patientId === patient.id
                ).length;
                return (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => handleSelectPatient(patient.id)}
                    className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                      isActive
                        ? 'bg-success-bg/70 dark:bg-success-bg'
                        : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="typo-body font-semibold text-ink dark:text-ink truncate">
                        {patient.name}
                      </span>
                      <span className="typo-helper font-mono-data ltr-isolate shrink-0 text-ink-muted dark:text-ink-muted">
                        {patient.patientCode}
                      </span>
                    </div>
                    <p className="typo-helper mt-1 line-clamp-1 text-ink-muted dark:text-ink-muted">
                      {patient.diagnosis}
                    </p>
                    <p className="typo-helper mt-1 font-mono-data text-accent-text dark:text-accent-text">
                      {tx(
                        `${patientActiveSessions} active session(s)`,
                        `${patientActiveSessions} جلسة نشطة`
                      )}
                    </p>
                  </button>
                );
              })}
              {visiblePatients.length === 0 ? (
                <p className="px-4 py-8 text-center typo-body text-ink-muted dark:text-ink-muted">
                  {tx(
                    'No assigned patients match this search.',
                    'لا يوجد مرضى مسندون يطابقون هذا البحث.'
                  )}
                </p>
              ) : null}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
            <div className="mb-3 flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-clinical-teal" aria-hidden="true" />
              <h2 className="typo-section-title text-ink dark:text-ink">
                {tx("Today's Schedule", 'جدول اليوم')}
              </h2>
            </div>
            <div className="space-y-2">
              {todaysAppointments.map((appt) => {
                const patient = patients.find((p) => p.id === appt.patientId);
                // One clinical status source per linked encounter: the session.
                // Appointment-only states keep their derived badge when no
                // treatment session is linked yet.
                const linkedSession = assignedSessions.find(
                  (session) =>
                    session.appointmentId === appt.id || appt.sessionId === session.id
                );
                return (
                  <div
                    key={appt.id}
                    className="rounded-lg border border-line bg-canvas p-3 dark:border-line dark:bg-canvas"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="typo-label font-semibold text-ink dark:text-ink truncate">
                        {patient?.name ?? tx('Patient', 'مريض')}
                      </span>
                      <StatusBadge
                        status={linkedSession?.status ?? appt.status}
                        appointment={linkedSession ? undefined : appt}
                      />
                    </div>
                    <p className="typo-helper mt-1 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                      {formatHourTime(appt.startHour)} · {translateRoom(appt.room, locale)} ·{' '}
                      {translateVisitType(appt.visitType, locale)}
                    </p>
                    {onOpenAppointment && (
                      <button
                        type="button"
                        onClick={() => onOpenAppointment(appt.id)}
                        className="typo-label mt-2 text-primary underline dark:text-accent-text"
                      >
                        {tx('Open in calendar', 'فتح في التقويم')}
                      </button>
                    )}
                  </div>
                );
              })}
              {todaysAppointments.length === 0 ? (
                <p className="typo-helper py-3 text-center text-ink-muted dark:text-ink-muted">
                  {tx('No appointments assigned today.', 'لا توجد مواعيد مسندة اليوم.')}
                </p>
              ) : null}
              {upcomingAppointments.length > 0 ? (
                <p className="typo-helper border-t border-line pt-2 text-ink-muted dark:border-line dark:text-ink-muted">
                  {tx(
                    `Next scheduled: ${upcomingAppointments[0].date} · ${formatHourTime(upcomingAppointments[0].startHour)}`,
                    `الموعد القادم: ${upcomingAppointments[0].date} · ${formatHourTime(upcomingAppointments[0].startHour)}`
                  )}
                </p>
              ) : null}
            </div>
          </section>
        </aside>

        {/* Middle: session queue */}
        <section className="xl:col-span-4 rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden self-start">
          <div className="space-y-3 border-b border-line p-4 dark:border-line">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-clinical-teal" aria-hidden="true" />
              <h2 className="typo-section-title text-ink dark:text-ink">
                {tx('Clinical Session Queue', 'قائمة الجلسات السريرية')}
              </h2>
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'today', labelEn: 'Today & overdue', labelAr: 'اليوم والمتأخرة' },
                  { id: 'upcoming', labelEn: 'Upcoming', labelAr: 'القادمة' },
                  { id: 'completed', labelEn: 'Completed', labelAr: 'المكتملة' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueMode(tab.id)}
                  className={`typo-btn typo-label rounded-md px-2.5 py-1 transition-colors ${
                    queueMode === tab.id
                      ? 'bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                      : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                  }`}
                >
                  {tx(tab.labelEn, tab.labelAr)}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[640px] divide-y divide-line overflow-y-auto dark:divide-line">
            {queue.map((session) => {
              const patient = patients.find((p) => p.id === session.patientId);
              const active = session.id === selectedSession?.id;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    setSelectedPatientId(session.patientId);
                  }}
                  className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                    active
                      ? 'bg-success-bg/70 dark:bg-success-bg'
                      : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-body font-semibold text-ink dark:text-ink truncate">
                      {patient?.name ?? tx('Patient', 'مريض')}
                    </span>
                    <StatusBadge status={session.status} />
                  </div>
                  <p className="typo-helper mt-1 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    {session.date} · {session.startTime} · {translateRoom(session.room, locale)}
                  </p>
                  <p className="typo-helper mt-1 line-clamp-1 text-ink-muted dark:text-ink-muted">
                    {session.treatmentDetails || tx('Not documented yet', 'لم يتم التوثيق بعد')}
                  </p>
                </button>
              );
            })}
            {queue.length === 0 ? (
              <p className="px-4 py-8 text-center typo-body text-ink-muted dark:text-ink-muted">
                {tx('No sessions in this queue.', 'لا توجد جلسات في هذه القائمة.')}
              </p>
            ) : null}
          </div>
        </section>

        {/* Right: patient chart + clinical documentation */}
        <div className="space-y-5 xl:col-span-4 min-w-0">
          {selectedPatient ? (
            <section className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="typo-section-title text-ink dark:text-ink">
                    {selectedPatient.name}
                  </h2>
                  <p className="typo-helper mt-1 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    {selectedPatient.patientCode} · {selectedPatient.age} ·{' '}
                    {selectedPatient.sex}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenPatientEmr(selectedPatient.id)}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary px-3 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {tx('Open EMR', 'فتح السجل الطبي')}
                </button>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-line pt-3 typo-helper dark:border-line sm:grid-cols-2">
                <div>
                  <dt className="text-ink-muted dark:text-ink-muted">
                    {tx('Diagnosis', 'التشخيص')}
                  </dt>
                  <dd className="text-ink dark:text-ink" dir="auto">
                    {selectedPatient.diagnosis}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted dark:text-ink-muted">
                    {tx('VAS baseline', 'مؤشر الألم الأساسي')}
                  </dt>
                  <dd className="font-mono-data text-ink dark:text-ink">
                    {selectedPatient.painBaselineVas ?? selectedPatient.clinicalNotes[0]?.painScore ?? '—'}/10
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-ink-muted dark:text-ink-muted">
                    {tx('Clinical assessment', 'التقييم السريري')}
                  </dt>
                  <dd className="text-ink dark:text-ink" dir="auto">
                    {selectedPatient.initialAssessment ||
                      tx('Not documented', 'غير موثق')}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-ink-muted dark:text-ink-muted">
                    {tx('Medical history', 'التاريخ الطبي')}
                  </dt>
                  <dd className="text-ink dark:text-ink" dir="auto">
                    {selectedPatient.medicalHistory ||
                      tx('Not documented', 'غير موثق')}
                  </dd>
                </div>
                {selectedPatient.precautions.length > 0 && (
                  <div className="sm:col-span-2">
                    <dt className="text-ink-muted dark:text-ink-muted">
                      {tx('Precautions', 'الاحتياطات')}
                    </dt>
                    <dd className="text-warning dark:text-warning" dir="auto">
                      {selectedPatient.precautions.join(' · ')}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 typo-helper dark:border-line">
                <p className="text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${completedPatientSessionCount} completed session(s)`,
                    `${completedPatientSessionCount} جلسة مكتملة`
                  )}
                </p>
                <p className="text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${patientPlans.length} treatment plan(s)`,
                    `${patientPlans.length} خطة علاجية`
                  )}
                </p>
                <p className="text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${patientNotes.length} clinical note(s)`,
                    `${patientNotes.length} ملاحظة سريرية`
                  )}
                </p>
                <p className="text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${patientAnnotations.length} body annotation(s)`,
                    `${patientAnnotations.length} تحديد على الجسم`
                  )}
                </p>
              </div>

              {patientAnnotations.length > 0 && (
                <div className="mt-3 border-t border-line pt-3 dark:border-line">
                  <p className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx('Saved 3D body regions', 'المناطق المحفوظة على الجسم ثلاثي الأبعاد')}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {Array.from(
                      new Set(
                        patientAnnotations.flatMap((annotation) => annotation.selectedAreas)
                      )
                    ).map((region) => (
                      <span
                        key={region}
                        className="typo-helper rounded border border-line-strong bg-success-bg px-2 py-0.5 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text"
                      >
                        {getRegionLabel(region, locale)}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPatientEmr(selectedPatient.id)}
                    className="typo-label mt-2 text-primary underline dark:text-accent-text"
                  >
                    {tx('Review full body map in EMR', 'مراجعة خريطة الجسم كاملة في السجل الطبي')}
                  </button>
                </div>
              )}

              {patientNotes.length > 0 && (
                <div className="mt-3 border-t border-line pt-3 dark:border-line">
                  <p className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx('Recent EMR notes', 'أحدث الملاحظات في السجل الطبي')}
                  </p>
                  <ul className="mt-2 space-y-2">
                    {patientNotes.slice(0, 3).map((note) => (
                      <li
                        key={note.id}
                        className="rounded-lg border border-line bg-canvas p-2.5 dark:border-line dark:bg-canvas"
                      >
                        <p className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                          {note.date} · {note.noteType} · {note.author}
                        </p>
                        <p className="typo-helper mt-1 text-ink dark:text-ink" dir="auto">
                          {note.content}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
              <p className="typo-body text-ink-muted dark:text-ink-muted">
                {tx(
                  'No patient is available in your clinical scope yet.',
                  'لا يوجد مريض متاح في نطاقك السريري بعد.'
                )}
              </p>
            </section>
          )}

          {selectedSession ? (
            <form
              onSubmit={(event) => handleSaveDocumentation(event)}
              className="rounded-xl border border-line bg-white p-4 sm:p-5 dark:border-line dark:bg-surface space-y-4"
            >
              <div className="border-b border-line pb-3 dark:border-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="typo-section-title text-ink dark:text-ink">
                      {tx('Clinical Encounter', 'المقابلة السريرية')}
                    </h2>
                    <p className="typo-helper mt-1 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                      {selectedSession.date} · {selectedSession.startTime} ·{' '}
                      {translateRoom(selectedSession.room, locale)}
                    </p>
                  </div>
                  <StatusBadge status={selectedSession.status} />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 typo-helper text-ink-muted dark:text-ink-muted">
                  <span>
                    {tx('Responsible clinician:', 'الأخصائي المسؤول:')}{' '}
                    {selectedTherapist?.name ?? tx('Unassigned', 'غير مسند')}
                  </span>
                  {linkedAppointment && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {tx('Appointment:', 'الموعد:')}{' '}
                        <span className="font-mono-data ltr-isolate">
                          {linkedAppointment.date} · {formatHourTime(linkedAppointment.startHour)}
                        </span>
                      </span>
                      {onOpenAppointment && (
                        <button
                          type="button"
                          onClick={() => onOpenAppointment(linkedAppointment.id)}
                          className="typo-label text-primary underline dark:text-accent-text"
                        >
                          {tx('View', 'عرض')}
                        </button>
                      )}
                    </>
                  )}
                </div>

                {selectedPlan && planStats && (
                  <p className="typo-label mt-2 rounded-lg border border-line-strong bg-success-bg px-2.5 py-1 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text">
                    {translatePackageName(selectedPlan.packageName, locale)} ·{' '}
                    {tx(
                      `${planStats.remainingCount} of ${selectedPlan.totalSessions} sessions remaining`,
                      `متبقي ${planStats.remainingCount} من ${selectedPlan.totalSessions} جلسات`
                    )}
                  </p>
                )}

                {(selectedSession.documentedBy || selectedSession.documentedAt) && (
                  <p className="typo-helper mt-2 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    {tx('Last documented by', 'آخر توثيق بواسطة')}{' '}
                    {selectedSession.documentedBy ?? tx('Clinical staff', 'طاقم سريري')}
                    {selectedSession.documentedAt
                      ? ` · ${selectedSession.documentedAt.slice(0, 16).replace('T', ' ')}`
                      : ''}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedSession.status === 'scheduled' && (
                    <button
                      type="button"
                      disabled={!canDocument}
                      onClick={() => handleStatusOnlyChange('checked-in')}
                      className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary px-3 text-primary hover:bg-success-bg disabled:opacity-50 dark:border-accent-text dark:text-accent-text"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {tx('Check In', 'تسجيل الحضور')}
                    </button>
                  )}
                  {(selectedSession.status === 'scheduled' ||
                    selectedSession.status === 'checked-in') && (
                    <button
                      type="button"
                      disabled={!canDocument}
                      onClick={() => handleStatusOnlyChange('in-session')}
                      className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {tx('Start Session', 'بدء الجلسة')}
                    </button>
                  )}
                  {selectedSession.status !== 'completed' && (
                    <button
                      type="submit"
                      disabled={!canDocument}
                      onClick={(event) => handleSaveDocumentation(event, 'completed')}
                      className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-overlay-base px-3.5 text-white hover:bg-primary-hover disabled:opacity-50 dark:bg-accent-text dark:text-canvas"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {tx('Document & Complete', 'توثيق وإتمام الجلسة')}
                    </button>
                  )}
                  {onOpenSessionWorkspace && (
                    <button
                      type="button"
                      onClick={() => onOpenSessionWorkspace(selectedSession.id)}
                      className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-ink-muted hover:text-ink dark:border-line dark:text-ink-muted"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      {tx('Operational session view', 'عرض الجلسة التشغيلي')}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="typo-label text-ink dark:text-ink">
                    {tx('VAS before session', 'مؤشر الألم قبل الجلسة')}
                  </span>
                  <input
                    type="number"
                    dir="ltr"
                    min="0"
                    max="10"
                    disabled={!canDocument}
                    value={painBefore}
                    onChange={(event) => {
                      setPainBefore(event.target.value);
                      setSavedNotice(false);
                    }}
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                  />
                </label>
                <label className="block">
                  <span className="typo-label text-ink dark:text-ink">
                    {tx('VAS after session', 'مؤشر الألم بعد الجلسة')}
                  </span>
                  <input
                    type="number"
                    dir="ltr"
                    min="0"
                    max="10"
                    disabled={!canDocument}
                    value={painAfter}
                    onChange={(event) => {
                      setPainAfter(event.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder={tx('Optional', 'اختياري')}
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                  />
                </label>
              </div>

              <label className="block">
                <span className="typo-label text-ink dark:text-ink">
                  {tx('Treatment documentation', 'التوثيق العلاجي')}
                </span>
                <textarea
                  rows={5}
                  disabled={!canDocument}
                  value={treatmentDetails}
                  onChange={(event) => {
                    setTreatmentDetails(event.target.value);
                    setSavedNotice(false);
                  }}
                  placeholder={tx(
                    'Document interventions, response, and clinical observations…',
                    'وثّق التدخلات والاستجابة والملاحظات السريرية…'
                  )}
                  className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-3 text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                />
              </label>

              <label className="block">
                <span className="typo-label text-ink dark:text-ink">
                  {tx('Therapist notes', 'ملاحظات الأخصائي')}
                </span>
                <textarea
                  rows={3}
                  disabled={!canDocument}
                  value={therapistNotes}
                  onChange={(event) => {
                    setTherapistNotes(event.target.value);
                    setSavedNotice(false);
                  }}
                  className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-3 text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="typo-label text-ink dark:text-ink">
                    {tx('Patient progress', 'تقدم المريض')}
                  </span>
                  <textarea
                    rows={3}
                    disabled={!canDocument}
                    value={patientProgress}
                    onChange={(event) => {
                      setPatientProgress(event.target.value);
                      setSavedNotice(false);
                    }}
                    className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-3 text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                  />
                </label>
                <div>
                  <span className="typo-label text-ink dark:text-ink">
                    {tx('Progress observation', 'ملاحظة التقدم')}
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {progressOptions.map((option) => {
                      const checked = progressStatus === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={!canDocument}
                          onClick={() => {
                            setProgressStatus(checked ? '' : option.value);
                            setSavedNotice(false);
                          }}
                          aria-pressed={checked}
                          className={`typo-btn typo-label rounded-lg border px-2.5 py-1.5 disabled:opacity-50 ${
                            checked
                              ? 'border-primary bg-success-bg text-accent-text dark:border-accent-text dark:bg-success-bg dark:text-accent-text'
                              : 'border-line text-ink-muted dark:border-line dark:text-ink-muted'
                          }`}
                        >
                          {tx(option.labelEn, option.labelAr)}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    disabled={!canDocument}
                    value={progressNote}
                    onChange={(event) => {
                      setProgressNote(event.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder={tx('Progress note', 'ملاحظة التقدم')}
                    className="typo-control mt-2 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                  />
                </div>
              </div>

              <label className="block">
                <span className="typo-label text-ink dark:text-ink">
                  {tx('Follow-up recommendation', 'التوصية بالمتابعة')}
                </span>
                <input
                  type="text"
                  disabled={!canDocument}
                  value={followUp}
                  onChange={(event) => {
                    setFollowUp(event.target.value);
                    setSavedNotice(false);
                  }}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink disabled:opacity-60"
                />
              </label>

              {saveError && (
                <p
                  role="alert"
                  className="typo-helper rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-danger dark:border-danger-line dark:bg-danger-bg dark:text-danger"
                >
                  {saveError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 dark:border-line">
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {savedNotice
                    ? tx(
                        'Session documentation saved with author and timestamp.',
                        'تم حفظ توثيق الجلسة مع اسم الموثق والتوقيت.'
                      )
                    : tx(
                        'Documentation is saved to the patient chart; audit history is retained.',
                        'يُحفظ التوثيق في ملف المريض مع الاحتفاظ بسجل التدقيق.'
                      )}
                </p>
                <button
                  type="submit"
                  disabled={!canDocument}
                  className="typo-btn typo-label inline-flex h-10 items-center rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {tx('Save Session Documentation', 'حفظ توثيق الجلسة')}
                </button>
              </div>
            </form>
          ) : (
            <section className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
              <p className="typo-body text-ink-muted dark:text-ink-muted">
                {tx(
                  'No treatment session is available in your clinical scope.',
                  'لا توجد جلسة علاجية متاحة في نطاقك السريري.'
                )}
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
