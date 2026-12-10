import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Scale,
  Search,
  Stethoscope,
  Users,
} from 'lucide-react';
import type {
  Appointment,
  AuthUser,
  BodyAnnotationRecord,
  Patient,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
  WeightMeasurement,
} from '../types/clinic';
import {
  canWriteClinicalRecords,
  formatHourTime,
  getRemainingPlanSessions,
} from '../utils/clinicLogic';
import type { SessionDocumentationPayload } from '../utils/sessionDocumentation';
import { computePatientWeightSummary } from '../utils/weightTracking';
import { TODAY_DATE } from '../data/clinicSeed';
import { translateRoom } from '../i18n/translations';
import { useI18n } from '../i18n/I18nContext';
import { StatusBadge } from './StatusBadge';
import { SessionDocumentationForm } from './SessionDocumentationForm';
import { Button, EmptyState, MetricCard } from './ui';

interface DoctorWorkspaceViewProps {
  currentRole: UserRole;
  currentUser: AuthUser;
  patients: Patient[];
  appointments: Appointment[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  bodyAnnotations: BodyAnnotationRecord[];
  weightMeasurements?: WeightMeasurement[];
  selectedPatientId?: string;
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
  onSelectPatient?: (patientId: string) => void;
  onUpdateSession: (
    sessionId: string,
    updates: Partial<TreatmentSession>
  ) => void;
  onSaveSessionDocumentation?: (
    sessionId: string,
    payload: SessionDocumentationPayload
  ) => Promise<void> | void;
  onOpenPatientEmr: (patientId: string) => void;
  onOpenAppointment?: (appointmentId: string) => void;
  onOpenSessionWorkspace?: (sessionId: string) => void;
}

type QueueMode = 'today' | 'active' | 'needs-docs' | 'upcoming' | 'completed';

export function DoctorWorkspaceView({
  currentRole,
  currentUser,
  patients,
  appointments,
  sessions,
  therapists,
  plans,
  weightMeasurements = [],
  selectedPatientId,
  selectedSessionId,
  onSelectSession,
  onSelectPatient,
  onUpdateSession,
  onSaveSessionDocumentation,
  onOpenPatientEmr,
  onOpenSessionWorkspace,
}: DoctorWorkspaceViewProps) {
  const { locale, tx } = useI18n();
  const readOnly = !canWriteClinicalRecords(currentRole);

  const [clinicianFilter, setClinicianFilter] = useState(
    () => currentUser.therapistId ?? 'all'
  );
  const [queueMode, setQueueMode] = useState<QueueMode>('today');
  const [patientQuery, setPatientQuery] = useState('');
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const [pendingSwitchSessionId, setPendingSwitchSessionId] = useState<string | null>(
    null
  );

  const scopeTherapistId =
    currentRole === 'therapist'
      ? currentUser.therapistId ?? ''
      : clinicianFilter;
  const isScoped =
    currentRole === 'therapist' ? true : clinicianFilter !== 'all';
  const inScope = (therapistId?: string) =>
    !isScoped || therapistId === scopeTherapistId;

  const patientsById = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );
  const therapistsById = useMemo(
    () => new Map(therapists.map((t) => [t.id, t])),
    [therapists]
  );
  const plansById = useMemo(
    () => new Map(plans.map((pl) => [pl.id, pl])),
    [plans]
  );

  const effectiveDate = useMemo(() => {
    if (sessions.some((s) => s.date === TODAY_DATE && inScope(s.therapistId))) {
      return TODAY_DATE;
    }
    const dates = Array.from(
      new Set(
        sessions
          .filter((s) => inScope(s.therapistId))
          .map((s) => s.date)
          .filter(Boolean)
      )
    ).sort();
    return dates[dates.length - 1] ?? TODAY_DATE;
  }, [sessions, scopeTherapistId, isScoped]);

  const scopedSessions = useMemo(
    () =>
      sessions
        .filter((s) => inScope(s.therapistId))
        .sort((a, b) =>
          b.date.localeCompare(a.date) || a.startTime.localeCompare(b.startTime)
        ),
    [sessions, scopeTherapistId, isScoped]
  );

  const scopedPatients = useMemo(
    () => patients.filter((p) => !isScoped || p.treatingTherapistId === scopeTherapistId),
    [patients, scopeTherapistId, isScoped]
  );

  const todaySessions = useMemo(
    () =>
      scopedSessions
        .filter((s) => s.date === effectiveDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scopedSessions, effectiveDate]
  );

  const waitingOrActiveSessions = useMemo(
    () =>
      scopedSessions.filter(
        (s) => s.status === 'checked-in' || s.status === 'in-session'
      ),
    [scopedSessions]
  );

  const needsDocsSessions = useMemo(
    () =>
      scopedSessions.filter(
        (s) =>
          s.status === 'in-session' ||
          s.documentationStatus === 'draft' ||
          (s.status === 'completed' && !s.treatmentDetails?.trim())
      ),
    [scopedSessions]
  );

  const filteredQueue = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    let list = scopedSessions;
    if (queueMode === 'today') {
      list = todaySessions;
    } else if (queueMode === 'active') {
      list = waitingOrActiveSessions;
    } else if (queueMode === 'needs-docs') {
      list = needsDocsSessions;
    } else if (queueMode === 'upcoming') {
      list = scopedSessions.filter(
        (s) => s.status !== 'completed' && s.date >= effectiveDate
      );
    } else if (queueMode === 'completed') {
      list = scopedSessions.filter((s) => s.status === 'completed');
    }

    if (!q) return list;
    return list.filter((s) => {
      const p = patientsById.get(s.patientId);
      return (
        p?.name.toLowerCase().includes(q) ||
        p?.patientCode.toLowerCase().includes(q) ||
        p?.diagnosis.toLowerCase().includes(q) ||
        s.date.includes(q)
      );
    });
  }, [
    scopedSessions,
    todaySessions,
    waitingOrActiveSessions,
    needsDocsSessions,
    queueMode,
    effectiveDate,
    patientQuery,
    patientsById,
  ]);

  // Preserve context from selectedSessionId or selectedPatientId
  const activeSession = useMemo(() => {
    const exact = scopedSessions.find((s) => s.id === selectedSessionId);
    if (exact) return exact;
    if (selectedPatientId) {
      const forPatient = scopedSessions.find(
        (s) => s.patientId === selectedPatientId
      );
      if (forPatient) return forPatient;
    }
    return filteredQueue[0] ?? scopedSessions[0] ?? null;
  }, [scopedSessions, selectedSessionId, selectedPatientId, filteredQueue]);

  useEffect(() => {
    if (activeSession && activeSession.id !== selectedSessionId) {
      onSelectSession(activeSession.id);
    }
  }, [activeSession?.id]);

  const activePatient = activeSession
    ? patientsById.get(activeSession.patientId)
    : selectedPatientId
      ? patientsById.get(selectedPatientId)
      : undefined;

  const activeTherapist = activeSession
    ? therapistsById.get(activeSession.therapistId)
    : undefined;

  const activeAppointment = activeSession
    ? appointments.find((a) => a.id === activeSession.appointmentId || a.sessionId === activeSession.id)
    : undefined;

  const activePlan = activeSession?.treatmentPlanId
    ? plansById.get(activeSession.treatmentPlanId)
    : activePatient
      ? plans.find(
          (pl) => pl.patientId === activePatient.id && pl.status === 'Active'
        )
      : undefined;

  const weightSummary = useMemo(
    () =>
      activePatient
        ? computePatientWeightSummary(weightMeasurements, activePatient.id)
        : null,
    [weightMeasurements, activePatient?.id]
  );

  const requestSelectSession = (nextId: string) => {
    if (nextId === activeSession?.id) return;
    if (hasUnsavedDraft) {
      setPendingSwitchSessionId(nextId);
      return;
    }
    const target = scopedSessions.find((s) => s.id === nextId);
    onSelectSession(nextId);
    if (target) onSelectPatient?.(target.patientId);
  };

  const confirmSwitchSession = () => {
    if (!pendingSwitchSessionId) return;
    const target = scopedSessions.find((s) => s.id === pendingSwitchSessionId);
    setPendingSwitchSessionId(null);
    setHasUnsavedDraft(false);
    onSelectSession(pendingSwitchSessionId);
    if (target) onSelectPatient?.(target.patientId);
  };

  const handleSaveDocumentation = async (
    sessionId: string,
    payload: SessionDocumentationPayload
  ) => {
    if (onSaveSessionDocumentation) {
      await onSaveSessionDocumentation(sessionId, payload);
      return;
    }
    onUpdateSession(sessionId, {
      painScoreBefore: payload.painScoreBefore,
      painScoreAfter: payload.painScoreAfter,
      currentComplaint: payload.currentComplaint,
      initialObservations: payload.initialObservations,
      functionalLimitations: payload.functionalLimitations,
      treatmentEntries: payload.treatmentEntries,
      treatmentDetails: payload.treatmentDetails,
      therapistNotes: payload.therapistNotes,
      patientTolerance: payload.patientTolerance,
      patientProgress: payload.patientProgress,
      progressStatus: payload.progressStatus,
      progressNote: payload.progressNote,
      adverseResponse: payload.adverseResponse,
      responseObservations: payload.responseObservations,
      homeExercises: payload.homeExercises,
      followUpRecommendation: payload.followUpRecommendation,
      nextSessionPlan: payload.nextSessionPlan,
      additionalRecommendations: payload.additionalRecommendations,
      documentationStatus: payload.completeSession ? 'finalized' : 'draft',
      ...(payload.completeSession ? { status: 'completed' } : {}),
      documentedBy: currentUser.displayName,
      documentedAt: new Date().toISOString(),
    });
  };

  const todayAppointmentCount = appointments.filter(
    (a) =>
      a.date === effectiveDate &&
      a.status !== 'cancelled' &&
      inScope(a.therapistId)
  ).length;

  return (
    <div className="space-y-5 pb-8" data-testid="doctor-workspace-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="typo-page-title flex items-center gap-2 text-ink">
            <Stethoscope className="h-5 w-5 text-primary" />
            {tx('Doctor Workspace', 'مساحة عمل الطبيب')}
          </h1>
          <p className="typo-helper text-ink-muted">
            {tx(
              'Daily clinical workbench: assigned patients, active queue, and progressive session documentation',
              'بيئة العمل السريرية اليومية: المرضى المسندون، قائمة الجلسات، وتوثيق الجلسات'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentRole !== 'therapist' && (
            <select
              aria-label={tx('Filter by clinician', 'تصفية حسب الأخصائي')}
              value={clinicianFilter}
              onChange={(e) => setClinicianFilter(e.target.value)}
              className="h-9 rounded-lg border border-line bg-white px-3 text-sm text-ink dark:bg-surface"
            >
              <option value="all">{tx('All Clinicians', 'جميع الأخصائيين')}</option>
              {therapists.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.name}
                </option>
              ))}
            </select>
          )}
          {activeSession && onOpenSessionWorkspace && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onOpenSessionWorkspace(activeSession.id)}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              {tx('All Sessions History', 'سجل جميع الجلسات')}
            </Button>
          )}
        </div>
      </div>

      {activeAppointment?.reason?.trim() && (
        <div
          role="status"
          aria-live="polite"
          data-testid="doctor-pre-session-note"
          className="rounded-xl border border-primary/20 bg-primary-soft/70 px-4 py-3 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-lg bg-white/80 p-2 text-primary dark:bg-surface/70">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                {tx('Pre-session note', 'ملاحظة قبل الجلسة')}
              </p>
              <p className="mt-1 text-sm font-medium leading-relaxed text-ink">
                {activeAppointment.reason}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Daily Workbench KPIs */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          label={tx('Appointments Today', 'مواعيد اليوم')}
          value={todayAppointmentCount}
          hint={effectiveDate}
          icon={<CalendarDays className="h-4 w-4" />}
        />
        <MetricCard
          label={tx('Waiting & In Session', 'بالانتظار وجاري العمل')}
          value={waitingOrActiveSessions.length}
          hint={tx('Immediate clinical focus', 'أولوية سريرية حالية')}
          icon={<Activity className="h-4 w-4" />}
          tone={waitingOrActiveSessions.length > 0 ? 'warning' : 'neutral'}
        />
        <MetricCard
          label={tx('Needs Documentation', 'تحتاج توثيق')}
          value={needsDocsSessions.length}
          hint={tx('Draft or incomplete notes', 'مسودة أو غير مكتملة')}
          icon={<FileText className="h-4 w-4" />}
          tone={needsDocsSessions.length > 0 ? 'info' : 'positive'}
        />
        <MetricCard
          label={tx('Assigned Patients', 'المرضى المسندون')}
          value={scopedPatients.length}
          hint={tx('Active care roster', 'الحالات النشطة')}
          icon={<Users className="h-4 w-4" />}
        />
      </section>

      {/* Unsaved-Change Switch Guard */}
      {pendingSwitchSessionId && (
        <div
          role="alert"
          data-testid="unsaved-switch-guard"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-line bg-warning-bg px-4 py-3"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
            <span>
              {tx(
                'You have unsaved documentation changes on the current session. Switch anyway?',
                'لديك تغييرات غير محفوظة في توثيق الجلسة الحالية. هل تريد التبديل على أي حال؟'
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setPendingSwitchSessionId(null)}
            >
              {tx('Stay & Save', 'البقاء للحفظ')}
            </Button>
            <Button size="sm" variant="danger" onClick={confirmSwitchSession}>
              {tx('Discard & Switch', 'تجاهل والتبديل')}
            </Button>
          </div>
        </div>
      )}

      {/* Main Two-Column Clinical Workbench */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Queue Column */}
        <aside className="space-y-3 lg:col-span-4">
          <div className="rounded-xl border border-line bg-white p-3.5 shadow-xs space-y-3 dark:bg-surface">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                placeholder={tx(
                  'Filter queue by patient or code...',
                  'بحث بالمريض أو رقم الملف...'
                )}
                className="h-9 w-full rounded-lg border border-line bg-white ps-8 pe-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'today', en: `Today (${todaySessions.length})`, ar: `اليوم (${todaySessions.length})` },
                  { id: 'active', en: `Active (${waitingOrActiveSessions.length})`, ar: `نشط (${waitingOrActiveSessions.length})` },
                  { id: 'needs-docs', en: `Needs Docs (${needsDocsSessions.length})`, ar: `يحتاج توثيق (${needsDocsSessions.length})` },
                  { id: 'upcoming', en: 'Upcoming', ar: 'قادم' },
                  { id: 'completed', en: 'Completed', ar: 'مكتمل' },
                ] as Array<{ id: QueueMode; en: string; ar: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueMode(tab.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    queueMode === tab.id
                      ? 'border-primary bg-primary text-white dark:text-[#0A1422]'
                      : 'border-line bg-canvas/60 text-ink-muted hover:text-ink dark:bg-surface'
                  }`}
                >
                  {locale === 'ar' ? tab.ar : tab.en}
                </button>
              ))}
            </div>

            <div className="max-h-[540px] space-y-2 overflow-y-auto pe-1">
              {filteredQueue.length === 0 ? (
                <EmptyState
                  title={tx('No sessions in this filter', 'لا توجد جلسات في هذه التصفية')}
                  description={tx(
                    'Switch queue tabs or clear your search filter.',
                    'بدّل التبويب أو امسح البحث لعرض الجلسات.'
                  )}
                />
              ) : (
                filteredQueue.map((sess) => {
                  const patient = patientsById.get(sess.patientId);
                  const selected = sess.id === activeSession?.id;
                  const linkedAppt = appointments.find(
                    (a) => a.id === sess.appointmentId || a.sessionId === sess.id
                  );
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      data-testid={`doctor-queue-session-${sess.id}`}
                      onClick={() => requestSelectSession(sess.id)}
                      className={`w-full rounded-xl border p-3 text-start transition-colors ${
                        selected
                          ? 'border-primary bg-primary-soft/60 shadow-xs'
                          : 'border-line bg-canvas/40 hover:border-primary/40 dark:bg-surface'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="typo-label font-semibold text-ink truncate">
                            {patient?.name ?? sess.patientId}
                          </p>
                          <p className="typo-helper font-mono-data text-ink-muted">
                            {sess.date} ·{' '}
                            {linkedAppt
                              ? formatHourTime(linkedAppt.startHour)
                              : sess.startTime}{' '}
                            · {translateRoom(sess.room, locale)}
                          </p>
                        </div>
                        <StatusBadge status={sess.status} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-ink-muted">
                        <span className="truncate">
                          {patient?.diagnosis ?? tx('Rehabilitation session', 'جلسة تأهيل')}
                        </span>
                        {sess.documentationStatus === 'draft' &&
                          sess.status !== 'completed' && (
                            <span className="shrink-0 font-semibold text-info">
                              {tx('Draft', 'مسودة')}
                            </span>
                          )}
                        {sess.status === 'completed' && sess.treatmentDetails?.trim() && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Right Documentation Workspace Column */}
        <div className="space-y-4 lg:col-span-8">
          {activePatient && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-xs dark:bg-surface">
              <div className="min-w-0 space-y-0.5">
                <p className="typo-helper text-ink-muted">
                  {tx('Active Patient Context', 'المريض النشط')} ·{' '}
                  <span className="font-mono-data">{activePatient.patientCode}</span>
                </p>
                <p className="typo-label font-semibold text-ink truncate">
                  {activePatient.name} — {activePatient.diagnosis}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                  {activePlan && (
                    <span>
                      {tx('Plan:', 'الخطة:')} {activePlan.title} (
                      {getRemainingPlanSessions(activePlan, sessions).remainingCount}{' '}
                      {tx('remaining', 'متبقية')})
                    </span>
                  )}
                  {weightSummary?.latest && (
                    <span className="inline-flex items-center gap-1 font-mono-data text-ink">
                      <Scale className="h-3 w-3 text-primary" />
                      {weightSummary.latest.weightKg.toFixed(1)} kg
                    </span>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onOpenPatientEmr(activePatient.id)}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {tx('Open Full EMR', 'فتح السجل الكامل')}
              </Button>
            </div>
          )}

          {activeSession ? (
            <SessionDocumentationForm
              session={activeSession}
              allSessions={sessions}
              patient={activePatient}
              therapist={activeTherapist}
              plan={activePlan}
              readOnly={readOnly}
              onSaveDocumentation={handleSaveDocumentation}
              onUpdateLifecycle={onUpdateSession}
              onOpenPatientEmr={onOpenPatientEmr}
              onDirtyChange={setHasUnsavedDraft}
              latestWeightLabel={
                weightSummary?.latest
                  ? `${weightSummary.latest.weightKg.toFixed(1)} kg`
                  : null
              }
            />
          ) : (
            <div className="rounded-xl border border-line bg-white p-8 dark:bg-surface">
              <EmptyState
                title={tx('No session selected', 'لم يتم اختيار جلسة')}
                description={tx(
                  'Choose a patient session from the queue on the left to start or continue clinical documentation.',
                  'اختر جلسة من القائمة لبدء أو استكمال التوثيق السريري.'
                )}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
