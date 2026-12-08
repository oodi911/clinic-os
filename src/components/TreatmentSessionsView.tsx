import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CreditCard,
  Search,
  Send,
} from 'lucide-react';
import type {
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
  CollectionRequest,
  Patient,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
  WeightMeasurement,
} from '../types/clinic';
import { canWriteClinicalRecords } from '../utils/clinicLogic';
import type { SessionDocumentationPayload } from '../utils/sessionDocumentation';
import { computePatientWeightSummary } from '../utils/weightTracking';
import { BodyModel3D } from './BodyModel3D';
import { SessionDocumentationForm } from './SessionDocumentationForm';
import { StatusBadge } from './StatusBadge';
import { Button, EmptyState } from './ui';
import { useI18n } from '../i18n/I18nContext';
import { translateRoom } from '../i18n/translations';

interface TreatmentSessionsViewProps {
  currentRole: UserRole;
  currentUserName: string;
  sessions: TreatmentSession[];
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  weightMeasurements?: WeightMeasurement[];
  selectedBodyModelId: BodyModelId;
  bodyAnnotations: BodyAnnotationRecord[];
  onSaveBodyAnnotation: (input: {
    patientId: string;
    sessionId?: string;
    annotationType?: 'initial' | 'session';
    painScore?: number;
    modelId: BodyModelId;
    viewOrientation: BodyViewOrientation;
    selectedAreas: BodyAnatomicalRegionId[];
    note: string;
  }) => Promise<void> | void;
  onUpdateSession: (
    sessionId: string,
    updates: Partial<TreatmentSession>
  ) => void;
  onSaveSessionDocumentation?: (
    sessionId: string,
    payload: SessionDocumentationPayload
  ) => Promise<void> | void;
  onOpenPatientEmr?: (patientId: string) => void;
  canOpenCashier: boolean;
  onOpenCashier: (sessionId: string) => void;
  collectionRequests?: CollectionRequest[];
  onSubmitCollectionRequest?: (payload: {
    sessionId: string;
    amountDue: number;
    note: string;
  }) => Promise<CollectionRequest | null>;
}

export function TreatmentSessionsView({
  currentRole,
  currentUserName,
  sessions,
  selectedSessionId,
  onSelectSession,
  patients,
  therapists,
  plans,
  weightMeasurements = [],
  selectedBodyModelId,
  bodyAnnotations,
  onSaveBodyAnnotation,
  onUpdateSession,
  onSaveSessionDocumentation,
  onOpenPatientEmr,
  canOpenCashier,
  onOpenCashier,
  collectionRequests = [],
  onSubmitCollectionRequest,
}: TreatmentSessionsViewProps) {
  const { locale, tx } = useI18n();
  const readOnly = !canWriteClinicalRecords(currentRole);

  const [statusFilter, setStatusFilter] = useState<
    TreatmentSession['status'] | 'all'
  >('all');
  const [queueQuery, setQueueQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [therapistFilter, setTherapistFilter] = useState('all');
  const [showBodyMap, setShowBodyMap] = useState(false);

  // Unsaved-change guard
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const [pendingSwitchSessionId, setPendingSwitchSessionId] = useState<string | null>(
    null
  );

  // Billing hand-off (collection request for therapists)
  const [collectionAmount, setCollectionAmount] = useState('350');
  const [collectionNote, setCollectionNote] = useState('');
  const [submittingCollection, setSubmittingCollection] = useState(false);
  const [collectionFeedback, setCollectionFeedback] = useState('');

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

  const dateOptions = useMemo(
    () => Array.from(new Set(sessions.map((s) => s.date))).sort().reverse(),
    [sessions]
  );

  const filtered = useMemo(() => {
    const q = queueQuery.trim().toLowerCase();
    return sessions
      .filter((session) => {
        if (statusFilter !== 'all' && session.status !== statusFilter) return false;
        if (dateFilter !== 'all' && session.date !== dateFilter) return false;
        if (therapistFilter !== 'all' && session.therapistId !== therapistFilter) {
          return false;
        }
        if (q) {
          const patient = patientsById.get(session.patientId);
          const therapist = therapistsById.get(session.therapistId);
          return (
            patient?.name.toLowerCase().includes(q) ||
            patient?.patientCode.toLowerCase().includes(q) ||
            therapist?.name.toLowerCase().includes(q) ||
            session.date.includes(q)
          );
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime)
      );
  }, [
    sessions,
    statusFilter,
    dateFilter,
    therapistFilter,
    queueQuery,
    patientsById,
    therapistsById,
  ]);

  const activeSession = useMemo(
    () =>
      sessions.find((s) => s.id === selectedSessionId) ?? filtered[0] ?? null,
    [sessions, selectedSessionId, filtered]
  );

  useEffect(() => {
    if (activeSession && activeSession.id !== selectedSessionId) {
      onSelectSession(activeSession.id);
    }
  }, [activeSession?.id]);

  const activePatient = activeSession
    ? patientsById.get(activeSession.patientId)
    : undefined;
  const activeTherapist = activeSession
    ? therapistsById.get(activeSession.therapistId)
    : undefined;
  const activePlan = activeSession?.treatmentPlanId
    ? plansById.get(activeSession.treatmentPlanId)
    : undefined;

  const weightSummary = useMemo(
    () =>
      activePatient
        ? computePatientWeightSummary(weightMeasurements, activePatient.id)
        : null,
    [weightMeasurements, activePatient?.id]
  );

  const existingCollectionReq = activeSession
    ? collectionRequests.find(
        (r) => r.sessionId === activeSession.id && r.status === 'pending'
      )
    : undefined;

  const requestSelectSession = (nextId: string) => {
    if (nextId === activeSession?.id) return;
    if (hasUnsavedDraft) {
      setPendingSwitchSessionId(nextId);
      return;
    }
    onSelectSession(nextId);
  };

  const confirmSwitchSession = () => {
    if (!pendingSwitchSessionId) return;
    const next = pendingSwitchSessionId;
    setPendingSwitchSessionId(null);
    setHasUnsavedDraft(false);
    onSelectSession(next);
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
      documentedBy: currentUserName,
      documentedAt: new Date().toISOString(),
    });
  };

  const handleCollectionHandoff = async () => {
    if (!activeSession || !onSubmitCollectionRequest) return;
    const amountNum = Number(collectionAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setCollectionFeedback(
        tx('Enter a valid amount greater than 0.', 'أدخل مبلغاً صحيحاً أكبر من صفر.')
      );
      return;
    }
    setSubmittingCollection(true);
    setCollectionFeedback('');
    try {
      const created = await onSubmitCollectionRequest({
        sessionId: activeSession.id,
        amountDue: amountNum,
        note: collectionNote.trim() || tx('Completed physiotherapy session', 'جلسة علاج طبيعي مكتملة'),
      });
      if (created) {
        setCollectionFeedback(
          tx('Collection request sent to Cashier.', 'تم إرسال طلب التحصيل إلى الخزينة.')
        );
        setCollectionNote('');
      }
    } finally {
      setSubmittingCollection(false);
    }
  };

  return (
    <div className="space-y-5 pb-8" data-testid="treatment-sessions-view">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="typo-page-title flex items-center gap-2 text-ink">
            <ClipboardList className="h-5 w-5 text-primary" />
            {tx('Treatment Sessions', 'جلسات العلاج الطبيعي')}
          </h1>
          <p className="typo-helper text-ink-muted">
            {tx(
              'Structured session documentation, intervention history, body mapping, and billing hand-off',
              'التوثيق المنظم للجلسات، سجل الإجراءات العلاجية، خريطة الجسم، والتحويل للخزينة'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span className="rounded-lg border border-line bg-white px-2.5 py-1.5 font-mono-data dark:bg-surface">
            {filtered.length} / {sessions.length} {tx('sessions', 'جلسة')}
          </span>
        </div>
      </div>

      {/* Unsaved-Change Switch Guard */}
      {pendingSwitchSessionId && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-line bg-warning-bg px-4 py-3"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
            <span>
              {tx(
                'You have unsaved documentation changes on this session. Switch anyway?',
                'لديك تغييرات غير محفوظة في هذه الجلسة. هل تريد التبديل؟'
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Filterable Sessions List */}
        <aside className="space-y-3 lg:col-span-4">
          <div className="rounded-xl border border-line bg-white p-3.5 shadow-xs space-y-3 dark:bg-surface">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={queueQuery}
                onChange={(e) => setQueueQuery(e.target.value)}
                placeholder={tx('Search patient, code, or therapist...', 'بحث بالمريض أو الكود أو الأخصائي...')}
                className="h-9 w-full rounded-lg border border-line bg-white ps-8 pe-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label={tx('Filter by status', 'تصفية حسب الحالة')}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as TreatmentSession['status'] | 'all')
                }
                className="h-8 rounded-lg border border-line bg-white px-2 text-xs text-ink dark:bg-surface"
              >
                <option value="all">{tx('All Statuses', 'كل الحالات')}</option>
                <option value="booked">{tx('Booked', 'محجوز')}</option>
                <option value="checked-in">{tx('Checked In', 'وصل')}</option>
                <option value="in-session">{tx('In Session', 'جاري')}</option>
                <option value="completed">{tx('Completed', 'مكتمل')}</option>
                <option value="cancelled">{tx('Cancelled', 'ملغي')}</option>
              </select>

              <select
                aria-label={tx('Filter by date', 'تصفية حسب التاريخ')}
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="h-8 rounded-lg border border-line bg-white px-2 text-xs font-mono-data text-ink dark:bg-surface"
              >
                <option value="all">{tx('All Dates', 'كل التواريخ')}</option>
                {dateOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {therapists.length > 1 && (
              <select
                aria-label={tx('Filter by therapist', 'تصفية حسب الأخصائي')}
                value={therapistFilter}
                onChange={(e) => setTherapistFilter(e.target.value)}
                className="h-8 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink dark:bg-surface"
              >
                <option value="all">{tx('All Therapists', 'جميع الأخصائيين')}</option>
                {therapists.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
              </select>
            )}

            <div className="max-h-[560px] space-y-2 overflow-y-auto pe-1">
              {filtered.length === 0 ? (
                <EmptyState
                  title={tx('No matching sessions', 'لا توجد جلسات مطابقة')}
                  description={tx(
                    'Adjust your filters to see treatment sessions.',
                    'قم بتعديل عوامل التصفية لعرض الجلسات.'
                  )}
                />
              ) : (
                filtered.map((sess) => {
                  const patient = patientsById.get(sess.patientId);
                  const selected = sess.id === activeSession?.id;
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      data-testid={`session-list-item-${sess.id}`}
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
                            {sess.date} · {sess.startTime} ·{' '}
                            {translateRoom(sess.room, locale)}
                          </p>
                        </div>
                        <StatusBadge status={sess.status} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-ink-muted">
                        <span className="font-mono-data">
                          VAS: {sess.painScoreBefore}
                          {sess.painScoreAfter !== undefined
                            ? ` → ${sess.painScoreAfter}`
                            : ''}
                        </span>
                        {sess.documentationStatus === 'draft' &&
                        sess.status !== 'completed' ? (
                          <span className="font-semibold text-info">
                            {tx('Draft', 'مسودة')}
                          </span>
                        ) : sess.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1 text-success">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {tx('Documented', 'موثّق')}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Right: Shared Session Documentation Form + Optional Body Map + Billing Handoff */}
        <div className="space-y-4 lg:col-span-8">
          {activeSession ? (
            <>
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

              {/* Expandable 3D Body Map for Session Annotations */}
              {activePatient && (
                <div className="rounded-xl border border-line bg-white shadow-xs dark:bg-surface">
                  <button
                    type="button"
                    onClick={() => setShowBodyMap((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-start"
                  >
                    <span className="typo-label flex items-center gap-2 font-semibold text-ink">
                      <Box className="h-4 w-4 text-primary" />
                      {tx(
                        '3D Anatomical Body Map Annotations (Optional)',
                        'خريطة الجسم ثلاثية الأبعاد للجلسة (اختياري)'
                      )}
                    </span>
                    {showBodyMap ? (
                      <ChevronUp className="h-4 w-4 text-ink-muted" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-muted" />
                    )}
                  </button>
                  {showBodyMap && (
                    <div className="border-t border-line p-4">
                      <BodyModel3D
                        modelId={selectedBodyModelId}
                        patientId={activePatient.id}
                        sessionId={activeSession.id}
                        annotationType="session"
                        existingAnnotations={bodyAnnotations.filter(
                          (a) => a.patientId === activePatient.id
                        )}
                        readOnly={readOnly}
                        onSaveAnnotation={(payload) =>
                          onSaveBodyAnnotation({
                            patientId: activePatient.id,
                            sessionId: activeSession.id,
                            annotationType: 'session',
                            painScore:
                              activeSession.painScoreAfter ??
                              activeSession.painScoreBefore,
                            modelId: selectedBodyModelId,
                            viewOrientation: payload.viewOrientation,
                            selectedAreas: payload.selectedAreas,
                            note: payload.note,
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Billing Hand-off / Cashier Link (Completed Sessions) */}
              {activeSession.status === 'completed' && (
                <div className="rounded-xl border border-line bg-white p-4 shadow-xs dark:bg-surface">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="typo-label flex items-center gap-2 font-semibold text-ink">
                        <CreditCard className="h-4 w-4 text-primary" />
                        {tx('Post-Session Billing Hand-Off', 'تحويل الجلسة للخزينة')}
                      </h3>
                      <p className="typo-helper text-ink-muted">
                        {canOpenCashier
                          ? tx(
                              'Proceed to Cashier to generate or settle the invoice for this session.',
                              'انتقل إلى الخزينة لإصدار أو تحصيل فاتورة هذه الجلسة.'
                            )
                          : tx(
                              'Send a non-financial collection notice so Cashier can settle this session.',
                              'أرسل إشعار تحصيل للخزينة لتحصيل رسوم هذه الجلسة.'
                            )}
                      </p>
                    </div>

                    {canOpenCashier && (
                      <Button
                        size="sm"
                        onClick={() => onOpenCashier(activeSession.id)}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {tx('Open in Cashier', 'فتح في الخزينة')}
                      </Button>
                    )}
                  </div>

                  {!canOpenCashier && onSubmitCollectionRequest && (
                    <div className="mt-3 border-t border-line pt-3">
                      {existingCollectionReq ? (
                        <p className="typo-label text-success">
                          {tx(
                            'Collection request is already pending at the Cashier desk.',
                            'تم إرسال طلب التحصيل بالفعل وهو بانتظار الخزينة.'
                          )}
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-end gap-2">
                          <div className="w-32">
                            <label className="typo-helper mb-1 block text-ink-muted">
                              {tx('Suggested Fee', 'القيمة المقترحة')}
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={collectionAmount}
                              onChange={(e) => setCollectionAmount(e.target.value)}
                              className="h-9 w-full rounded-lg border border-line bg-white px-2.5 text-sm font-mono-data text-ink dark:bg-surface"
                            />
                          </div>
                          <div className="min-w-[200px] flex-1">
                            <label className="typo-helper mb-1 block text-ink-muted">
                              {tx('Service Note for Cashier', 'ملاحظة الخدمة للخزينة')}
                            </label>
                            <input
                              type="text"
                              value={collectionNote}
                              onChange={(e) => setCollectionNote(e.target.value)}
                              placeholder={tx(
                                'e.g., Standard physiotherapy session + modality',
                                'مثال: جلسة علاج طبيعي + أجهزة'
                              )}
                              className="h-9 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink dark:bg-surface"
                            />
                          </div>
                          <Button
                            size="sm"
                            disabled={submittingCollection}
                            onClick={() => void handleCollectionHandoff()}
                          >
                            <Send className="h-3.5 w-3.5" />
                            {tx('Send to Cashier', 'إرسال للخزينة')}
                          </Button>
                        </div>
                      )}
                      {collectionFeedback && (
                        <p className="typo-helper mt-2 text-primary">
                          {collectionFeedback}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="rounded-xl border border-line bg-white p-8 dark:bg-surface">
              <EmptyState
                title={tx('No session selected', 'لم يتم اختيار جلسة')}
                description={tx(
                  'Select any session from the list to view or complete its documentation.',
                  'اختر أي جلسة من القائمة لعرض أو استكمال توثيقها.'
                )}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
