import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCheck2,
  FileText,
  Minus,
  Play,
  Plus,
  Save,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserCheck,
  UserRound,
} from 'lucide-react';
import type {
  Patient,
  SessionPatientTolerance,
  SessionProgressStatus,
  SessionTreatmentEntry,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
} from '../types/clinic';
import {
  computeSessionSequenceNumber,
  createEmptyTreatmentEntry,
  isSessionDraftDirty,
  SessionDocumentationDraft,
  SessionDocumentationPayload,
  sessionToDraft,
  validateAndBuildSessionDocumentation,
} from '../utils/sessionDocumentation';
import { getRemainingPlanSessions } from '../utils/clinicLogic';
import { StatusBadge } from './StatusBadge';
import { Button } from './ui';
import { useI18n } from '../i18n/I18nContext';
import {
  translatePackageName,
  translateRoom,
  translateVisitType,
} from '../i18n/translations';

export interface SessionDocumentationFormProps {
  session: TreatmentSession;
  allSessions: TreatmentSession[];
  patient?: Patient;
  therapist?: Therapist;
  plan?: TreatmentPlan;
  readOnly?: boolean;
  onSaveDocumentation: (
    sessionId: string,
    payload: SessionDocumentationPayload
  ) => Promise<void> | void;
  onUpdateLifecycle?: (
    sessionId: string,
    updates: Partial<TreatmentSession>
  ) => void;
  onOpenPatientEmr?: (patientId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  latestWeightLabel?: string | null;
}

const HOME_EXERCISE_SUGGESTIONS = [
  { en: 'Diaphragmatic breathing', ar: 'التنفس الحجابي' },
  { en: 'Pelvic tilts', ar: 'إمالة الحوض' },
  { en: 'Cat-cow mobility', ar: 'تمرين القطة والبقرة' },
  { en: 'Glute bridge', ar: 'تمرين الجسر' },
  { en: 'Bird-dog', ar: 'تمرين الطائر والكلب' },
  { en: 'Knee-to-chest stretch', ar: 'إطالة الركبة نحو الصدر' },
] as const;

const TOLERANCE_OPTIONS: Array<{
  value: SessionPatientTolerance;
  en: string;
  ar: string;
}> = [
  { value: 'well_tolerated', en: 'Well Tolerated', ar: 'استجابة جيدة' },
  { value: 'mild_discomfort', en: 'Mild Discomfort', ar: 'انزعاج خفيف' },
  { value: 'moderate_difficulty', en: 'Moderate Difficulty', ar: 'صعوبة متوسطة' },
  { value: 'poor_tolerance', en: 'Poor Tolerance', ar: 'تحمل ضعيف' },
];

const PROGRESS_OPTIONS: Array<{
  value: SessionProgressStatus;
  en: string;
  ar: string;
}> = [
  { value: 'improved', en: 'Improved', ar: 'تحسن' },
  { value: 'unchanged', en: 'Unchanged', ar: 'بدون تغيير' },
  { value: 'worsened', en: 'Worsened', ar: 'تراجع' },
];

export function SessionDocumentationForm({
  session,
  allSessions,
  patient,
  therapist,
  plan,
  readOnly = false,
  onSaveDocumentation,
  onUpdateLifecycle,
  onOpenPatientEmr,
  onDirtyChange,
  latestWeightLabel,
}: SessionDocumentationFormProps) {
  const { locale, tx } = useI18n();

  const [draft, setDraft] = useState<SessionDocumentationDraft>(() =>
    sessionToDraft(session)
  );
  const [showAssessmentDetails, setShowAssessmentDetails] = useState(
    () =>
      Boolean(
        session.initialObservations?.trim() || session.functionalLimitations?.trim()
      )
  );
  const [showResponseDetails, setShowResponseDetails] = useState(
    () =>
      Boolean(
        session.adverseResponse?.trim() || session.responseObservations?.trim()
      )
  );
  const [showPlanDetails, setShowPlanDetails] = useState(
    () =>
      Boolean(
        session.nextSessionPlan?.trim() || session.additionalRecommendations?.trim()
      )
  );
  const [savingMode, setSavingMode] = useState<'draft' | 'complete' | null>(null);
  const [saveError, setSaveError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);

  // Sync draft whenever switching to a different session or when server updates documentedAt
  useEffect(() => {
    setDraft(sessionToDraft(session));
    setShowAssessmentDetails(
      Boolean(
        session.initialObservations?.trim() || session.functionalLimitations?.trim()
      )
    );
    setShowResponseDetails(
      Boolean(
        session.adverseResponse?.trim() || session.responseObservations?.trim()
      )
    );
    setShowPlanDetails(
      Boolean(
        session.nextSessionPlan?.trim() || session.additionalRecommendations?.trim()
      )
    );
    setSaveError('');
    setConfirmCompleteOpen(false);
  }, [session.id, session.documentedAt, session.status]);

  const dirty = useMemo(
    () => isSessionDraftDirty(sessionToDraft(session), draft),
    [draft, session]
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const sessionNumber = useMemo(
    () => computeSessionSequenceNumber(session, allSessions),
    [session, allSessions]
  );

  const remainingPlanSessions = plan
    ? getRemainingPlanSessions(plan, allSessions)
    : null;

  const updateField = <K extends keyof SessionDocumentationDraft>(
    key: K,
    value: SessionDocumentationDraft[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setSaveError('');
    setSaveNotice('');
  };

  const addHomeExerciseSuggestion = (exercise: string) => {
    const current = draft.homeExercises.trim();
    const existing = current.split(/\\r?\\n/).map((item) => item.trim().toLowerCase());
    if (existing.includes(exercise.toLowerCase())) return;
    updateField('homeExercises', current ? `${current}\\n${exercise}` : exercise);
  };

  const addTreatmentEntry = () => {
    const nextId = `te-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setDraft((prev) => ({
      ...prev,
      treatmentEntries: [...prev.treatmentEntries, createEmptyTreatmentEntry(nextId)],
    }));
    setSaveError('');
    setSaveNotice('');
  };

  const updateTreatmentEntry = (
    entryId: string,
    patch: Partial<SessionTreatmentEntry>
  ) => {
    setDraft((prev) => ({
      ...prev,
      treatmentEntries: prev.treatmentEntries.map((entry) =>
        entry.id === entryId ? { ...entry, ...patch } : entry
      ),
    }));
    setSaveError('');
    setSaveNotice('');
  };

  const removeTreatmentEntry = (entryId: string) => {
    setDraft((prev) => ({
      ...prev,
      treatmentEntries: prev.treatmentEntries.filter((entry) => entry.id !== entryId),
    }));
    setSaveError('');
    setSaveNotice('');
  };

  const executeSave = async (completeSession: boolean) => {
    if (readOnly || savingMode) return;
    setSaveError('');
    setSaveNotice('');

    const validated = validateAndBuildSessionDocumentation(draft, completeSession);
    if (!validated.valid || !validated.payload) {
      setSaveError(validated.error ?? tx('Please review required fields.', 'يرجى مراجعة الحقول المطلوبة.'));
      setConfirmCompleteOpen(false);
      return;
    }

    setSavingMode(completeSession ? 'complete' : 'draft');
    try {
      await onSaveDocumentation(session.id, validated.payload);
      setConfirmCompleteOpen(false);
      setSaveNotice(
        completeSession
          ? tx(
              'Session documentation saved and session marked completed.',
              'تم حفظ التوثيق وإتمام الجلسة بنجاح.'
            )
          : tx(
              'Draft saved. Session status was not changed.',
              'تم حفظ المسودة دون تغيير حالة الجلسة.'
            )
      );
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : tx('Could not save session documentation.', 'تعذر حفظ توثيق الجلسة.')
      );
    } finally {
      setSavingMode(null);
    }
  };

  const isCompleted = session.status === 'completed';

  return (
    <div
      data-testid="session-documentation-form"
      className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5 shadow-xs dark:bg-surface"
    >
      {/* SECTION A: Session Information Header */}
      <section
        aria-label={tx('Session information', 'معلومات الجلسة')}
        className="rounded-xl border border-line bg-canvas/70 p-3.5 dark:bg-surface-elevated/40"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-ink">
                {patient?.name ?? tx('Patient', 'مريض')}
              </h2>
              {patient?.patientCode && (
                <span className="rounded-md border border-line bg-white px-2 py-0.5 font-mono-data text-xs text-ink-muted dark:bg-surface">
                  {patient.patientCode}
                </span>
              )}
              <StatusBadge status={session.status} />
              {session.documentationStatus === 'draft' && !isCompleted && (
                <span className="rounded-md border border-info-line bg-info-bg px-2 py-0.5 text-xs font-medium text-info">
                  {tx('Draft Saved', 'مسودة محفوظة')}
                </span>
              )}
              {latestWeightLabel && (
                <span className="rounded-md border border-line bg-white px-2 py-0.5 font-mono-data text-xs text-ink-muted dark:bg-surface">
                  {tx('Weight:', 'الوزن:')} {latestWeightLabel}
                </span>
              )}
            </div>
            <p className="typo-helper text-ink-muted">
              {tx('Session', 'جلسة')} #{sessionNumber.number}
              {plan ? ` / ${plan.totalSessions}` : ''} · {session.date} · {session.startTime}
              {session.endTime ? `–${session.endTime}` : ''} ·{' '}
              {translateRoom(session.room, locale)} ·{' '}
              {translateVisitType(session.visitType, locale)}
            </p>
            <p className="typo-helper text-ink-muted">
              {tx('Therapist:', 'الأخصائي:')}{' '}
              <span className="font-medium text-ink">
                {therapist?.name ?? tx('Unassigned', 'غير محدد')}
              </span>
              {plan && (
                <>
                  {' '}
                  · {tx('Plan:', 'الخطة:')}{' '}
                  <span className="font-medium text-ink">
                    {plan.title} ({translatePackageName(plan.packageName, locale)})
                  </span>
                  {remainingPlanSessions !== null && (
                    <span className="ms-1.5 font-mono-data text-primary">
                      ({remainingPlanSessions.remainingCount} {tx('left', 'متبقية')})
                    </span>
                  )}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPatientEmr && patient && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onOpenPatientEmr(patient.id)}
                data-testid="session-open-emr-button"
              >
                <UserRound className="h-3.5 w-3.5" />
                {tx('Open Patient EMR', 'فتح السجل الطبي')}
              </Button>
            )}
            {!readOnly && onUpdateLifecycle && session.status === 'scheduled' && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onUpdateLifecycle(session.id, { status: 'checked-in' })
                }
              >
                <UserCheck className="h-3.5 w-3.5" />
                {tx('Check In', 'تسجيل الحضور')}
              </Button>
            )}
            {!readOnly &&
              onUpdateLifecycle &&
              (session.status === 'scheduled' || session.status === 'checked-in') && (
                <Button
                  size="sm"
                  onClick={() =>
                    onUpdateLifecycle(session.id, {
                      status: 'in-session',
                      startTime:
                        session.startTime || new Date().toTimeString().slice(0, 5),
                    })
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {tx('Start Session', 'بدء الجلسة')}
                </Button>
              )}
          </div>
        </div>
      </section>

      {/* Save Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas/50 px-3 py-2 text-xs dark:bg-surface">
        <div className="flex items-center gap-2">
          {savingMode ? (
            <span className="font-medium text-primary">
              {savingMode === 'complete'
                ? tx('Finalizing & completing session…', 'جاري حفظ التوثيق وإتمام الجلسة…')
                : tx('Saving draft…', 'جاري حفظ المسودة…')}
            </span>
          ) : dirty ? (
            <span
              data-testid="session-unsaved-indicator"
              className="flex items-center gap-1.5 font-semibold text-warning"
            >
              <Clock className="h-3.5 w-3.5" />
              {tx('Unsaved changes', 'تغييرات غير محفوظة')}
            </span>
          ) : session.documentedAt ? (
            <span className="flex items-center gap-1.5 text-success font-medium">
              <FileCheck2 className="h-3.5 w-3.5" />
              {isCompleted
                ? tx('Finalized & synced', 'مكتمل ومتزامن')
                : tx('Draft saved', 'المسودة محفوظة')}
            </span>
          ) : (
            <span className="text-ink-muted">
              {tx('Not yet documented', 'لم يتم التوثيق بعد')}
            </span>
          )}
        </div>
        {session.documentedBy && session.documentedAt && (
          <span className="font-mono-data text-ink-muted">
            {tx('Last updated by', 'آخر تحديث بواسطة')} {session.documentedBy} ·{' '}
            {session.documentedAt.slice(0, 16).replace('T', ' ')}
          </span>
        )}
      </div>

      {/* SECTION B: Initial Assessment */}
      <section className="space-y-3 rounded-xl border border-line p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="typo-section-title flex items-center gap-2 text-sm text-ink">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-soft text-xs font-bold text-primary">
              1
            </span>
            {tx('Initial Assessment', 'التقييم المبدئي')}
          </h3>
          <button
            type="button"
            onClick={() => setShowAssessmentDetails((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {showAssessmentDetails
              ? tx('Hide extra assessment fields', 'إخفاء الحقول الإضافية')
              : tx('Add observations / limitations', 'إضافة ملاحظات / قيود وظيفية')}
            {showAssessmentDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label
              htmlFor="session-pain-before"
              className="typo-label mb-1 block text-ink"
            >
              {tx('Pain Before Session (VAS 0–10)', 'الألم قبل الجلسة (0–10)')}
            </label>
            <input
              id="session-pain-before"
              type="number"
              min={0}
              max={10}
              step={1}
              disabled={readOnly}
              value={draft.painScoreBefore}
              onChange={(e) => updateField('painScoreBefore', e.target.value)}
              className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
          <div className="sm:col-span-8">
            <label
              htmlFor="session-current-complaint"
              className="typo-label mb-1 block text-ink"
            >
              {tx('Current Complaint', 'الشكوى الحالية')}
            </label>
            <input
              id="session-current-complaint"
              type="text"
              disabled={readOnly}
              value={draft.currentComplaint}
              onChange={(e) => updateField('currentComplaint', e.target.value)}
              placeholder={tx(
                'e.g., Localized lumbar stiffness on flexion, morning tightness...',
                'مثال: تيبّس أسفل الظهر عند الانحناء، شد عضلي صباحي...'
              )}
              className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
        </div>

        {showAssessmentDetails && (
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div>
              <label
                htmlFor="session-initial-observations"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Relevant Clinical Observations', 'الملاحظات السريرية المبدئية')}
              </label>
              <textarea
                id="session-initial-observations"
                rows={2}
                disabled={readOnly}
                value={draft.initialObservations}
                onChange={(e) => updateField('initialObservations', e.target.value)}
                placeholder={tx(
                  'Posture, gait, ROM, swelling, tenderness...',
                  'الوضعية، المشي، المدى الحركي، التورم...'
                )}
                className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
            <div>
              <label
                htmlFor="session-functional-limitations"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Functional Limitations / Changes', 'القيود الوظيفية أو التغيرات')}
              </label>
              <textarea
                id="session-functional-limitations"
                rows={2}
                disabled={readOnly}
                value={draft.functionalLimitations}
                onChange={(e) =>
                  updateField('functionalLimitations', e.target.value)
                }
                placeholder={tx(
                  'Difficulty climbing stairs, overhead reach limitation...',
                  'صعوبة صعود الدرج، محدودية رفع الذراع...'
                )}
                className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
          </div>
        )}
      </section>

      {/* SECTION C: Treatment Provided (Multi-entry structured list) */}
      <section className="space-y-3 rounded-xl border border-line p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="typo-section-title flex items-center gap-2 text-sm text-ink">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-soft text-xs font-bold text-primary">
              2
            </span>
            {tx('Treatment Provided', 'العلاج والإجراءات المقدمة')}
          </h3>
          {!readOnly && (
            <Button
              size="sm"
              variant="secondary"
              type="button"
              data-testid="add-treatment-entry-button"
              onClick={addTreatmentEntry}
            >
              <Plus className="h-3.5 w-3.5" />
              {tx('Add Treatment Entry', 'إضافة إجراء علاجي')}
            </Button>
          )}
        </div>

        {draft.treatmentEntries.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center">
            <p className="typo-helper text-ink-muted">
              {tx(
                'No structured procedures added yet. Click "Add Treatment Entry" or enter a summary below.',
                'لم يتم إضافة إجراءات مفصلة بعد. اضغط "إضافة إجراء علاجي" أو اكتب ملخص العلاج أدناه.'
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="treatment-entries-list">
            {draft.treatmentEntries.map((entry, idx) => (
              <div
                key={entry.id}
                data-testid={`treatment-entry-${idx}`}
                className="rounded-xl border border-line bg-canvas/50 p-3 space-y-2.5 dark:bg-surface-elevated/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-muted">
                    {tx(`Intervention #${idx + 1}`, `إجراء #${idx + 1}`)}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => removeTreatmentEntry(entry.id)}
                      aria-label={tx('Remove treatment entry', 'حذف الإجراء')}
                      className="rounded p-1 text-ink-muted hover:bg-danger-bg hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Procedure / Technique', 'الإجراء / التقنية')}
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={entry.procedure}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, { procedure: e.target.value })
                      }
                      placeholder={tx('e.g., Manual mobilization', 'مثال: علاج يدوي')}
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Exercise (optional)', 'التمرين (اختياري)')}
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={entry.exercise ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, { exercise: e.target.value })
                      }
                      placeholder={tx('e.g., Glute bridge', 'مثال: تمرين الجسر')}
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Equipment / Modality', 'الجهاز / الوسيلة')}
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={entry.equipmentOrModality ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, {
                          equipmentOrModality: e.target.value,
                        })
                      }
                      placeholder={tx('e.g., Ultrasound, TENS', 'مثال: موجات صوتية، TENS')}
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Duration (min)', 'المدة (دقيقة)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={360}
                      disabled={readOnly}
                      value={entry.durationMinutes ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, {
                          durationMinutes:
                            e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Sets', 'المجموعات')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={readOnly}
                      value={entry.sets ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, {
                          sets:
                            e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                  <div>
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Reps', 'التكرارات')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      disabled={readOnly}
                      value={entry.reps ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, {
                          reps:
                            e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="typo-helper mb-0.5 block text-ink-muted">
                      {tx('Intensity / Resistance / Notes', 'الشدة / المقاومة / ملاحظة')}
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={entry.intensityOrResistance ?? ''}
                      onChange={(e) =>
                        updateTreatmentEntry(entry.id, {
                          intensityOrResistance: e.target.value,
                        })
                      }
                      placeholder={tx('e.g., Green band, Grade III', 'مثال: مقاومة متوسطة')}
                      className="h-8 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="session-treatment-summary"
              className="typo-label mb-1 block text-ink-muted"
            >
              {tx('Treatment Summary Notes (optional)', 'ملخص العلاج (اختياري)')}
            </label>
            <textarea
              id="session-treatment-summary"
              rows={2}
              disabled={readOnly}
              value={draft.treatmentDetails}
              onChange={(e) => updateField('treatmentDetails', e.target.value)}
              placeholder={tx(
                'Overall treatment narrative or summary if not itemized above...',
                'ملخص عام للجلسة إذا لم يتم التفصيل أعلاه...'
              )}
              className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
          <div>
            <label
              htmlFor="session-therapist-notes"
              className="typo-label mb-1 block text-ink-muted"
            >
              {tx('Therapist Clinical Notes (optional)', 'ملاحظات الأخصائي (اختياري)')}
            </label>
            <textarea
              id="session-therapist-notes"
              rows={2}
              disabled={readOnly}
              value={draft.therapistNotes}
              onChange={(e) => updateField('therapistNotes', e.target.value)}
              placeholder={tx(
                'Clinical reasoning, guarding, ROM milestones...',
                'التقييم المهني، استجابة العضلات، تطور المدى الحركي...'
              )}
              className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
        </div>
      </section>

      {/* SECTION D: Patient Response */}
      <section className="space-y-3 rounded-xl border border-line p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="typo-section-title flex items-center gap-2 text-sm text-ink">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-soft text-xs font-bold text-primary">
              3
            </span>
            {tx('Patient Response', 'استجابة المريض')}
          </h3>
          <button
            type="button"
            onClick={() => setShowResponseDetails((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {showResponseDetails
              ? tx('Hide extra response fields', 'إخفاء الحقول الإضافية')
              : tx('Add adverse response / observations', 'إضافة مضاعفات / ملاحظات الاستجابة')}
            {showResponseDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label
              htmlFor="session-pain-after"
              className="typo-label mb-1 block text-ink"
            >
              {tx('Pain After (VAS 0–10)', 'الألم بعد (0–10)')}
            </label>
            <input
              id="session-pain-after"
              type="number"
              min={0}
              max={10}
              step={1}
              disabled={readOnly}
              value={draft.painScoreAfter}
              onChange={(e) => updateField('painScoreAfter', e.target.value)}
              placeholder="—"
              className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>

          <div className="sm:col-span-5">
            <span className="typo-label mb-1 block text-ink">
              {tx('Clinical Outcome', 'التحسن السريري')}
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {PROGRESS_OPTIONS.map((opt) => {
                const active = draft.progressStatus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      updateField(
                        'progressStatus',
                        active ? '' : opt.value
                      )
                    }
                    className={`flex h-9 items-center justify-center gap-1 rounded-lg border text-xs font-medium transition-colors ${
                      active
                        ? opt.value === 'improved'
                          ? 'border-success bg-success-bg text-success'
                          : opt.value === 'worsened'
                            ? 'border-danger bg-danger-bg text-danger'
                            : 'border-primary bg-primary-soft text-primary'
                        : 'border-line bg-white text-ink-muted hover:text-ink dark:bg-surface'
                    }`}
                  >
                    {opt.value === 'improved' && <TrendingUp className="h-3.5 w-3.5" />}
                    {opt.value === 'unchanged' && <Minus className="h-3.5 w-3.5" />}
                    {opt.value === 'worsened' && <TrendingDown className="h-3.5 w-3.5" />}
                    <span>{locale === 'ar' ? opt.ar : opt.en}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:col-span-4">
            <label
              htmlFor="session-tolerance"
              className="typo-label mb-1 block text-ink"
            >
              {tx('Treatment Tolerance', 'تحمل العلاج')}
            </label>
            <select
              id="session-tolerance"
              disabled={readOnly}
              value={draft.patientTolerance}
              onChange={(e) =>
                updateField(
                  'patientTolerance',
                  e.target.value as SessionPatientTolerance | ''
                )
              }
              className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            >
              <option value="">{tx('Select tolerance…', 'اختر مستوى التحمل…')}</option>
              {TOLERANCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {locale === 'ar' ? opt.ar : opt.en}
                </option>
              ))}
            </select>
          </div>
        </div>

        {showResponseDetails && (
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div>
              <label
                htmlFor="session-adverse-response"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Adverse Response / Complications', 'مضاعفات أو استجابة سلبية')}
              </label>
              <input
                id="session-adverse-response"
                type="text"
                disabled={readOnly}
                value={draft.adverseResponse}
                onChange={(e) => updateField('adverseResponse', e.target.value)}
                placeholder={tx('None reported, or specify...', 'لا يوجد، أو اذكر التفاصيل...')}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
            <div>
              <label
                htmlFor="session-response-observations"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Response Observations', 'ملاحظات الاستجابة')}
              </label>
              <input
                id="session-response-observations"
                type="text"
                disabled={readOnly}
                value={draft.responseObservations}
                onChange={(e) =>
                  updateField('responseObservations', e.target.value)
                }
                placeholder={tx(
                  'e.g., Immediate ROM gain +15 deg...',
                  'مثال: تحسن فوري في المدى الحركي...'
                )}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
          </div>
        )}
      </section>

      {/* SECTION E: Plan */}
      <section className="space-y-3 rounded-xl border border-line p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="typo-section-title flex items-center gap-2 text-sm text-ink">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-soft text-xs font-bold text-primary">
              4
            </span>
            {tx('Follow-Up & Plan', 'خطة المتابعة والتمارين المنزلية')}
          </h3>
          <button
            type="button"
            onClick={() => setShowPlanDetails((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {showPlanDetails
              ? tx('Hide extra plan fields', 'إخفاء الحقول الإضافية')
              : tx('Add next session plan / recommendations', 'إضافة خطة الجلسة القادمة')}
            {showPlanDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="session-home-exercises"
              className="typo-label mb-1 block text-ink-muted"
            >
              {tx('Home Exercises', 'التمارين المنزلية')}
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5" aria-label={tx('Suggested exercises', 'تمارين مقترحة')}>
              {HOME_EXERCISE_SUGGESTIONS.map((exercise) => {
                const label = locale === 'ar' ? exercise.ar : exercise.en;
                return (
                  <button
                    key={exercise.en}
                    type="button"
                    disabled={readOnly}
                    onClick={() => addHomeExerciseSuggestion(label)}
                    className="rounded-full border border-line bg-soft-surface px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="me-1 inline h-3 w-3" aria-hidden="true" />{label}
                  </button>
                );
              })}
            </div>
            <textarea
              id="session-home-exercises"
              rows={2}
              disabled={readOnly}
              value={draft.homeExercises}
              onChange={(e) => updateField('homeExercises', e.target.value)}
              placeholder={tx(
                'Daily stretching routine, ice application 15 min...',
                'تمارين إطالة يومية، كمادات باردة 15 دقيقة...'
              )}
              className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
          <div>
            <label
              htmlFor="session-follow-up"
              className="typo-label mb-1 block text-ink-muted"
            >
              {tx('Follow-Up Instructions', 'تعليمات المتابعة')}
            </label>
            <textarea
              id="session-follow-up"
              rows={2}
              disabled={readOnly}
              value={draft.followUpRecommendation}
              onChange={(e) =>
                updateField('followUpRecommendation', e.target.value)
              }
              placeholder={tx(
                'Next visit in 3 days, avoid heavy lifting...',
                'المتابعة بعد 3 أيام، تجنب حمل الأوزان...'
              )}
              className="w-full rounded-lg border border-line bg-white p-2.5 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-lg border border-dashed border-line bg-soft-surface/50 p-3 sm:grid-cols-2">
          <div>
            <label htmlFor="exercise-follow-up-at" className="typo-label mb-1 block text-ink-muted">
              {tx('Exercise follow-up reminder', 'موعد تذكير متابعة التمارين')}
            </label>
            <input
              id="exercise-follow-up-at"
              type="datetime-local"
              disabled={readOnly}
              value={draft.exerciseFollowUpAt}
              onChange={(event) => updateField('exerciseFollowUpAt', event.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
            />
            <p className="mt-1 text-xs text-ink-muted">
              {tx('A reminder will appear in your Overview at the selected time.', 'سيظهر التذكير للطبيب في النظرة العامة عند الموعد المحدد.')}
            </p>
          </div>
          <label className="flex items-center gap-2 self-center text-sm font-medium text-ink">
            <input
              type="checkbox"
              disabled={readOnly || !draft.exerciseFollowUpAt}
              checked={draft.exerciseFollowUpCompleted}
              onChange={(event) => updateField('exerciseFollowUpCompleted', event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            {tx('Follow-up completed', 'تمت المتابعة')}
          </label>
        </div>

        {showPlanDetails && (
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div>
              <label
                htmlFor="session-next-plan"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Next Session Plan', 'خطة الجلسة القادمة')}
              </label>
              <input
                id="session-next-plan"
                type="text"
                disabled={readOnly}
                value={draft.nextSessionPlan}
                onChange={(e) => updateField('nextSessionPlan', e.target.value)}
                placeholder={tx(
                  'Progress to closed-chain stability exercises...',
                  'الانتقال لتمارين الثبات والمقاومة...'
                )}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
            <div>
              <label
                htmlFor="session-additional-recs"
                className="typo-label mb-1 block text-ink-muted"
              >
                {tx('Additional Recommendations', 'توصيات إضافية')}
              </label>
              <input
                id="session-additional-recs"
                type="text"
                disabled={readOnly}
                value={draft.additionalRecommendations}
                onChange={(e) =>
                  updateField('additionalRecommendations', e.target.value)
                }
                placeholder={tx(
                  'Ergonomic workstation adjustments, supportive brace...',
                  'تعديل وضعية الجلوس، استخدام دعامة...'
                )}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
          </div>
        )}
      </section>

      {/* Feedback & Errors */}
      {saveError && (
        <div
          role="alert"
          data-testid="session-doc-error"
          className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-xs font-medium text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}
      {saveNotice && (
        <div
          role="status"
          data-testid="session-doc-notice"
          className="flex items-center gap-2 rounded-lg border border-success-line bg-success-bg px-3 py-2 text-xs font-medium text-success"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{saveNotice}</span>
        </div>
      )}

      {/* Explicit Save Draft vs Complete Session Footer */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <p className="typo-helper text-ink-muted">
            {tx(
              'Saving a draft stores your clinical notes without completing the session.',
              'حفظ المسودة يحفظ الملاحظات السريرية دون إتمام الجلسة.'
            )}
          </p>

          {confirmCompleteOpen ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-line bg-warning-bg px-3 py-2">
              <span className="typo-label font-medium text-ink">
                {tx(
                  'Finalize notes and mark this session Completed?',
                  'هل تريد اعتماد التوثيق وتحديد الجلسة كمكتملة؟'
                )}
              </span>
              <Button
                size="sm"
                type="button"
                data-testid="confirm-complete-session-button"
                disabled={Boolean(savingMode)}
                onClick={() => void executeSave(true)}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {tx('Confirm & Complete', 'تأكيد وإتمام')}
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                disabled={Boolean(savingMode)}
                onClick={() => setConfirmCompleteOpen(false)}
              >
                {tx('Cancel', 'إلغاء')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                data-testid="save-session-draft-button"
                disabled={Boolean(savingMode)}
                onClick={() => void executeSave(false)}
              >
                <Save className="h-4 w-4" />
                {isCompleted
                  ? tx('Update Notes', 'تحديث الملاحظات')
                  : tx('Save Draft', 'حفظ مسودة')}
              </Button>

              {!isCompleted && (
                <Button
                  type="button"
                  data-testid="complete-session-button"
                  disabled={Boolean(savingMode)}
                  onClick={() => setConfirmCompleteOpen(true)}
                >
                  <FileText className="h-4 w-4" />
                  {tx('Save & Complete Session', 'حفظ وإتمام الجلسة')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
