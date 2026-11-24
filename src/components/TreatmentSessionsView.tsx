import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Minus,
  Play,
  Search,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
  CollectionRequest,
  Patient,
  SessionProgressStatus,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canWriteClinicalRecords,
  getRemainingPlanSessions,
} from '../utils/clinicLogic';
import { BodyModel3D } from './BodyModel3D';
import { StatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nContext';
import {
  translatePackageName,
  translateRoom,
  translateVisitType,
} from '../i18n/translations';

interface TreatmentSessionsViewProps {
  currentRole: UserRole;
  currentUserName: string;
  sessions: TreatmentSession[];
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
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
  selectedBodyModelId,
  bodyAnnotations,
  onSaveBodyAnnotation,
  onUpdateSession,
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

  const patientsById = Object.fromEntries(patients.map((p) => [p.id, p]));
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const plansById = Object.fromEntries(plans.map((pl) => [pl.id, pl]));

  const dateOptions = useMemo(
    () => Array.from(new Set(sessions.map((session) => session.date))).sort(),
    [sessions]
  );
  const normalizedQueueQuery = queueQuery.trim().toLowerCase();
  const hasQueueFilters =
    statusFilter !== 'all' ||
    dateFilter !== 'all' ||
    therapistFilter !== 'all' ||
    normalizedQueueQuery.length > 0;

  const filtered = sessions.filter((session) => {
    if (statusFilter !== 'all' && session.status !== statusFilter) return false;
    if (dateFilter !== 'all' && session.date !== dateFilter) return false;
    if (therapistFilter !== 'all' && session.therapistId !== therapistFilter) return false;
    if (!normalizedQueueQuery) return true;

    const patient = patientsById[session.patientId];
    const therapist = therapistsById[session.therapistId];
    const haystack = [
      patient?.name,
      patient?.patientCode,
      therapist?.name,
      session.id,
      session.room,
      session.treatmentDetails,
      session.therapistNotes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQueueQuery);
  });

  const clearQueueFilters = () => {
    setStatusFilter('all');
    setQueueQuery('');
    setDateFilter('all');
    setTherapistFilter('all');
  };

  const selected =
    sessions.find((s) => s.id === selectedSessionId) ?? filtered[0] ?? sessions[0];

  const [painBefore, setPainBefore] = useState('4');
  const [painAfter, setPainAfter] = useState('2');
  const [treatmentDetails, setTreatmentDetails] = useState('');
  const [therapistNotes, setTherapistNotes] = useState('');
  const [patientProgress, setPatientProgress] = useState('');
  const [progressStatus, setProgressStatus] = useState<SessionProgressStatus | ''>('');
  const [progressNote, setProgressNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [collectionAmount, setCollectionAmount] = useState('');
  const [collectionNote, setCollectionNote] = useState('');
  const [collectionSubmitting, setCollectionSubmitting] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [collectionSubmitted, setCollectionSubmitted] = useState(false);

  useEffect(() => {
    if (selected) {
      setPainBefore(String(selected.painScoreBefore));
      setPainAfter(
        selected.painScoreAfter !== undefined ? String(selected.painScoreAfter) : ''
      );
      setTreatmentDetails(selected.treatmentDetails);
      setTherapistNotes(selected.therapistNotes);
      setPatientProgress(selected.patientProgress);
      setProgressStatus(selected.progressStatus ?? '');
      setProgressNote(selected.progressNote ?? '');
      setFollowUp(selected.followUpRecommendation);
      setSavedNotice(false);
      setCollectionAmount('');
      setCollectionNote('');
      setCollectionError(null);
      setCollectionSubmitted(false);
    }
  }, [selected?.id]);

  const patientBodyAnnotations = useMemo(
    () =>
      selected
        ? bodyAnnotations.filter((ann) => ann.patientId === selected.patientId)
        : [],
    [bodyAnnotations, selected]
  );

  const pendingCollectionRequest = collectionRequests.find(
    (request) => request.sessionId === selected?.id && request.status === 'pending'
  );

  if (!selected) return null;

  const patient = patientsById[selected.patientId];
  const therapist = therapistsById[selected.therapistId];
  const plan = selected.treatmentPlanId
    ? plansById[selected.treatmentPlanId]
    : undefined;
  const planStats = plan ? getRemainingPlanSessions(plan, sessions) : null;

  const handleSaveDocumentation = (
    e: React.FormEvent,
    nextStatus?: TreatmentSession['status']
  ) => {
    e.preventDefault();
    const nowTime = new Date().toTimeString().slice(0, 5);
    onUpdateSession(selected.id, {
      status: nextStatus ?? selected.status,
      endTime:
        nextStatus === 'completed' ? selected.endTime ?? nowTime : selected.endTime,
      painScoreBefore: Math.min(10, Math.max(0, Number(painBefore) || 0)),
      painScoreAfter:
        painAfter.trim() !== ''
          ? Math.min(10, Math.max(0, Number(painAfter) || 0))
          : undefined,
      treatmentDetails,
      therapistNotes,
      patientProgress,
      progressStatus: progressStatus || undefined,
      progressNote: progressNote.trim() || undefined,
      followUpRecommendation: followUp,
      documentedBy: currentUserName,
      documentedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
  };

  const submitCollectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitCollectionRequest || !selected || collectionSubmitting) return;
    setCollectionSubmitting(true);
    setCollectionError(null);
    try {
      await onSubmitCollectionRequest({
        sessionId: selected.id,
        amountDue: Number(collectionAmount),
        note: collectionNote,
      });
      setCollectionSubmitted(true);
    } catch (err) {
      setCollectionError(
        err instanceof Error
          ? err.message
          : tx('Could not submit the request.', 'تعذر إرسال الطلب.')
      );
    } finally {
      setCollectionSubmitting(false);
    }
  };

  const progressOptions: Array<{
    value: SessionProgressStatus;
    labelEn: string;
    labelAr: string;
    Icon: typeof TrendingUp;
    activeClass: string;
  }> = [
    {
      value: 'improved',
      labelEn: 'Improved',
      labelAr: 'تحسّن',
      Icon: TrendingUp,
      activeClass:
        'border-primary bg-success-bg text-accent-text dark:border-accent-text dark:bg-success-bg dark:text-accent-text',
    },
    {
      value: 'unchanged',
      labelEn: 'Unchanged',
      labelAr: 'مستقر / بدون تغيير',
      Icon: Minus,
      activeClass:
        'border-warning bg-warning-bg text-warning dark:border-warning-line dark:bg-warning-bg dark:text-warning',
    },
    {
      value: 'worsened',
      labelEn: 'Worsened',
      labelAr: 'تراجع / ازدياد الألم',
      Icon: TrendingDown,
      activeClass:
        'border-danger bg-danger-bg text-danger dark:border-danger-line dark:bg-danger-bg dark:text-danger',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left: Sessions List */}
      <aside
        aria-label={tx('Treatment sessions queue', 'قائمة جلسات العلاج')}
        className="xl:col-span-4 rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden self-start"
      >
        <div className="border-b border-line p-4 space-y-3 dark:border-line">
          <h2 className="typo-section-title text-ink dark:text-ink">
            {tx(
              `Treatment Sessions (${filtered.length})`,
              `جلسات العلاج (${filtered.length})`
            )}
          </h2>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: tx('All', 'الكل') },
                { id: 'scheduled', label: tx('Scheduled', 'مجدول') },
                { id: 'checked-in', label: tx('Checked-in', 'تم تسجيل الحضور') },
                { id: 'in-session', label: tx('In Session', 'في الجلسة') },
                { id: 'completed', label: tx('Completed', 'مكتمل') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`typo-btn typo-label rounded-md px-2.5 py-1 transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="relative block">
              <span className="sr-only">
                {tx('Search sessions', 'ابحث في الجلسات')}
              </span>
              <Search
                className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={queueQuery}
                onChange={(event) => setQueueQuery(event.target.value)}
                placeholder={tx('Search patient or session', 'ابحث بالمرض أو الجلسة')}
                className="typo-label h-9 w-full rounded-md border border-line bg-white ps-9 pe-2 text-ink placeholder:text-ink-muted dark:border-line dark:bg-canvas dark:text-ink"
              />
            </label>
            <label className="block">
              <span className="sr-only">{tx('Filter by date', 'تصفية حسب التاريخ')}</span>
              <select
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
                className="typo-label h-9 w-full rounded-md border border-line bg-white px-2 text-ink dark:border-line dark:bg-canvas dark:text-ink"
              >
                <option value="all">{tx('All dates', 'كل التواريخ')}</option>
                {dateOptions.map((date) => (
                  <option key={date} value={date} className="font-mono-data ltr-isolate">
                    {date}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">
                {tx('Filter by therapist', 'تصفية حسب الأخصائي')}
              </span>
              <select
                value={therapistFilter}
                onChange={(event) => setTherapistFilter(event.target.value)}
                className="typo-label h-9 w-full rounded-md border border-line bg-white px-2 text-ink dark:border-line dark:bg-canvas dark:text-ink"
              >
                <option value="all">{tx('All therapists', 'كل الأخصائيين')}</option>
                {therapists.map((therapist) => (
                  <option key={therapist.id} value={therapist.id}>
                    {therapist.name}
                  </option>
                ))}
              </select>
            </label>
            {hasQueueFilters ? (
              <button
                type="button"
                onClick={clearQueueFilters}
                className="typo-btn typo-label h-8 rounded-md border border-primary px-2 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text sm:col-span-3"
              >
                {tx('Clear queue filters', 'مسح تصفية الجلسات')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="divide-y divide-line dark:divide-line max-h-[540px] overflow-y-auto">
          {filtered.map((sess) => {
            const pat = patientsById[sess.patientId];
            const active = sess.id === selected.id;
            return (
              <button
                key={sess.id}
                type="button"
                onClick={() => onSelectSession(sess.id)}
                className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                  active
                    ? 'bg-success-bg/70 dark:bg-success-bg'
                    : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="typo-body font-semibold text-ink dark:text-ink truncate">
                    {pat?.name ?? tx('Patient', 'مريض')}
                  </span>
                  <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted shrink-0">
                    {translateRoom(sess.room, locale)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    {sess.date} · {sess.startTime}
                  </span>
                  <StatusBadge status={sess.status} />
                </div>
              </button>
            );
          })}
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center typo-body text-ink-muted dark:text-ink-muted">
              {tx('No sessions match these filters.', 'لا توجد جلسات مطابقة لهذه التصفية.')}
            </p>
          ) : null}
        </div>
      </aside>

      {/* Right: Session Execution & Documentation */}
      <div className="xl:col-span-8 min-w-0 space-y-5">
        <form
          onSubmit={(e) => handleSaveDocumentation(e)}
          className="rounded-xl border border-line bg-white p-5 sm:p-6 space-y-5 dark:border-line dark:bg-surface"
        >
          <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-line">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {patient?.name}
                </h2>
                <StatusBadge status={selected.status} />
              </div>
              <div className="typo-helper mt-1 flex flex-wrap items-center gap-2 text-ink-muted dark:text-ink-muted">
                <span className="font-mono-data ltr-isolate">
                  {patient?.patientCode}
                </span>
                <span aria-hidden="true">·</span>
                <span>{therapist?.name}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {translateRoom(selected.room, locale)} (
                  {translateVisitType(selected.visitType, locale)})
                </span>
              </div>
              {plan && planStats && (
                <div className="typo-label mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-success-bg px-2.5 py-1 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text">
                  <span>{translatePackageName(plan.packageName, locale)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-data font-semibold">
                    {tx(
                      `${planStats.remainingCount} of ${plan.totalSessions} sessions remaining`,
                      `متبقي ${planStats.remainingCount} من ${plan.totalSessions} جلسات`
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selected.status === 'scheduled' && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSession(selected.id, { status: 'checked-in' })
                  }
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary px-3 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>{tx('Check In', 'تسجيل الحضور')}</span>
                </button>
              )}
              {(selected.status === 'scheduled' ||
                selected.status === 'checked-in') && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSession(selected.id, { status: 'in-session' })
                  }
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{tx('Start Session', 'بدء الجلسة')}</span>
                </button>
              )}
              {selected.status !== 'completed' && (
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={(e) => handleSaveDocumentation(e, 'completed')}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-overlay-base px-3.5 text-white hover:bg-primary-hover dark:bg-accent-text dark:text-canvas"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{tx('Complete Session', 'إتمام الجلسة')}</span>
                </button>
              )}
              {selected.status === 'completed' && canOpenCashier && (
                <button
                  type="button"
                  onClick={() => onOpenCashier(selected.id)}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>{tx('Open Cashier', 'فتح الكاشير')}</span>
                </button>
              )}
            </div>
          </div>

          {/* VAS Pain Score Before & After */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="sess-vas-before"
                className="typo-label block text-ink dark:text-ink"
              >
                {tx(
                  'Pain Score Before Session (VAS 0–10)',
                  'مؤشر الألم قبل الجلسة (VAS 0–10)'
                )}
              </label>
              <input
                id="sess-vas-before"
                type="number"
                dir="ltr"
                min="0"
                max="10"
                value={painBefore}
                disabled={readOnly}
                onChange={(e) => {
                  setPainBefore(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="sess-vas-after"
                className="typo-label block text-ink dark:text-ink"
              >
                {tx(
                  'Pain Score After Session (VAS 0–10)',
                  'مؤشر الألم بعد الجلسة (VAS 0–10)'
                )}
              </label>
              <input
                id="sess-vas-after"
                type="number"
                dir="ltr"
                min="0"
                max="10"
                value={painAfter}
                disabled={readOnly}
                onChange={(e) => {
                  setPainAfter(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={tx('Enter post-session VAS', 'أدخل مؤشر الألم بعد الجلسة')}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink"
              />
            </div>
          </div>

          {/* Post-Session Clinical Progress Observation (3-State Radio Group) */}
          <div className="rounded-xl border border-line bg-canvas p-4 space-y-3 dark:border-line dark:bg-canvas">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="typo-label font-semibold text-ink dark:text-ink">
                {tx(
                  'Post-Session Clinical Progress Observation',
                  'ملاحظة التقدم السريري بعد الجلسة'
                )}
              </span>
              <span className="typo-helper rounded border border-line bg-white px-2 py-0.5 text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted">
                {tx(
                  'Observation indicator only — not an automated diagnosis',
                  'مؤشر ملاحظة سريرية فقط — وليس تشخيصاً آلياً'
                )}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label={tx(
                'Post-Session Clinical Progress Observation',
                'ملاحظة التقدم السريري بعد الجلسة'
              )}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
            >
              {progressOptions.map(({ value, labelEn, labelAr, Icon, activeClass }) => {
                const checked = progressStatus === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={readOnly}
                    data-testid={`progress-radio-${value}`}
                    onClick={() => {
                      setProgressStatus(value);
                      setSavedNotice(false);
                    }}
                    className={`typo-btn flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 typo-control transition-colors ${
                      checked
                        ? activeClass
                        : 'border-line bg-white text-ink-muted hover:border-primary/50 dark:border-line dark:bg-surface dark:text-ink-muted'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{locale === 'ar' ? labelAr : labelEn}</span>
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="sess-progress-note"
                className="typo-label block text-ink-muted dark:text-ink-muted"
              >
                {tx(
                  'Explanatory Progress Note',
                  'ملاحظة توضيحية للتقدم السريري'
                )}
              </label>
              <textarea
                id="sess-progress-note"
                rows={2}
                value={progressNote}
                disabled={readOnly}
                onChange={(e) => {
                  setProgressNote(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={tx(
                  'Document clinician observation supporting the selected progress indicator...',
                  'وثّق الملاحظات السريرية الداعمة لمؤشر التقدم المختار...'
                )}
                className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-2.5 font-normal text-ink dark:border-line dark:bg-surface dark:text-ink"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="sess-details"
              className="typo-label block text-ink dark:text-ink"
            >
              {tx(
                'Treatment Details (Modalities, Manual Therapy & Exercises)',
                'تفاصيل العلاج (الأجهزة، العلاج اليدوي، والتمارين)'
              )}
            </label>
            <textarea
              id="sess-details"
              rows={2}
              value={treatmentDetails}
              disabled={readOnly}
              onChange={(e) => {
                setTreatmentDetails(e.target.value);
                setSavedNotice(false);
              }}
              className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-3 font-normal text-ink dark:border-line dark:bg-canvas dark:text-ink"
            />
          </div>

          <div>
            <label
              htmlFor="sess-notes"
              className="typo-label block text-ink dark:text-ink"
            >
              {tx('Therapist Notes', 'ملاحظات الأخصائي')}
            </label>
            <textarea
              id="sess-notes"
              rows={2}
              value={therapistNotes}
              disabled={readOnly}
              onChange={(e) => {
                setTherapistNotes(e.target.value);
                setSavedNotice(false);
              }}
              className="typo-control mt-1.5 w-full rounded-lg border border-line bg-white p-3 font-normal text-ink dark:border-line dark:bg-canvas dark:text-ink"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="sess-progress"
                className="typo-label block text-ink dark:text-ink"
              >
                {tx('Patient Progress Summary', 'ملخص تقدم حالة المريض')}
              </label>
              <input
                id="sess-progress"
                type="text"
                value={patientProgress}
                disabled={readOnly}
                onChange={(e) => {
                  setPatientProgress(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="sess-followup"
                className="typo-label block text-ink dark:text-ink"
              >
                {tx('Follow-Up Recommendations', 'توصيات المتابعة')}
              </label>
              <input
                id="sess-followup"
                type="text"
                value={followUp}
                disabled={readOnly}
                onChange={(e) => {
                  setFollowUp(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-canvas dark:text-ink"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line dark:border-line">
            {savedNotice ? (
              <span className="typo-label text-accent-text dark:text-accent-text">
                {tx(
                  'Session documentation saved to patient chart.',
                  'تم حفظ توثيق الجلسة في ملف المريض.'
                )}
              </span>
            ) : selected.documentedBy || selected.documentedAt ? (
              <span className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                {tx('Last documented by', 'آخر توثيق بواسطة')}{' '}
                {selected.documentedBy ?? tx('Clinical staff', 'طاقم سريري')}
                {selected.documentedAt ? ` · ${selected.documentedAt.slice(0, 16).replace('T', ' ')}` : ''}
              </span>
            ) : (
              <span className="typo-helper text-ink-muted dark:text-ink-muted">
                {tx(
                  'Changes sync with Patient EMR & Package Session Counts',
                  'تتزامن التعديلات مع السجل الطبي وعدد جلسات الباقة'
                )}
              </span>
            )}
            <button
              type="submit"
              disabled={readOnly}
              data-testid="save-session-notes-btn"
              className="typo-btn typo-control h-10 rounded-lg bg-primary px-5 text-white hover:bg-primary-hover"
            >
              {tx('Save Session Notes', 'حفظ ملاحظات الجلسة')}
            </button>
          </div>
        </form>

        {/* Therapist clinical closeout hand-off. This never records a payment. */}
        {currentRole === 'therapist' &&
          selected.status === 'completed' &&
          onSubmitCollectionRequest && (
            <section
              aria-label={tx('Collection request', 'طلب تحصيل')}
              className="rounded-lg border border-line bg-canvas p-4 dark:border-line dark:bg-canvas"
            >
              <div className="mb-3">
                <h3 className="typo-section-title text-ink dark:text-ink">
                  {tx('Request collection from Reception', 'طلب تحصيل من الاستقبال')}
                </h3>
                <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                  {tx(
                    'This sends the amount and a short note only. Do not enter or confirm any payment here.',
                    'يُرسل المبلغ وملاحظة قصيرة فقط. لا تُدخل أو تؤكد أي دفعة هنا.'
                  )}
                </p>
              </div>

              {pendingCollectionRequest ? (
                <div className="typo-helper rounded-md border border-primary/30 bg-white p-3 text-primary dark:bg-surface dark:text-accent-text">
                  {tx(
                    `Collection request already submitted: ${pendingCollectionRequest.amountDue.toFixed(2)}. Reception will review it.`,
                    `تم إرسال طلب تحصيل بالفعل: ${pendingCollectionRequest.amountDue.toFixed(2)}. سيراجعه الاستقبال.`
                  )}
                </div>
              ) : collectionSubmitted ? (
                <div className="typo-helper rounded-md border border-primary/30 bg-white p-3 text-primary dark:bg-surface dark:text-accent-text">
                  {tx(
                    'Collection request submitted to Reception.',
                    'تم إرسال طلب التحصيل إلى الاستقبال.'
                  )}
                </div>
              ) : (
                <form
                  onSubmit={submitCollectionRequest}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  <div>
                    <label
                      htmlFor="collection-amount"
                      className="typo-label block text-ink dark:text-ink"
                    >
                      {tx('Amount Due', 'المبلغ المستحق')}
                    </label>
                    <input
                      id="collection-amount"
                      type="number"
                      dir="ltr"
                      min="0.01"
                      step="0.01"
                      required
                      value={collectionAmount}
                      onChange={(e) => setCollectionAmount(e.target.value)}
                      className="typo-label mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="collection-note"
                      className="typo-label block text-ink dark:text-ink"
                    >
                      {tx('Note for Reception', 'ملاحظة للاستقبال')}
                    </label>
                    <input
                      id="collection-note"
                      type="text"
                      minLength={3}
                      maxLength={500}
                      required
                      value={collectionNote}
                      onChange={(e) => setCollectionNote(e.target.value)}
                      className="typo-label mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-ink dark:border-line dark:bg-surface dark:text-ink"
                    />
                  </div>
                  {collectionError && (
                    <p className="typo-helper col-span-full text-red-600 dark:text-red-400">
                      {collectionError}
                    </p>
                  )}
                  <div className="col-span-full">
                    <button
                      type="submit"
                      disabled={collectionSubmitting}
                      className="typo-btn typo-label inline-flex h-9 items-center rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover disabled:opacity-50"
                    >
                      {collectionSubmitting
                        ? tx('Submitting…', 'جارٍ الإرسال…')
                        : tx('Submit Collection Request', 'إرسال طلب التحصيل')}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

        {/* Expandable 3D Anatomical Body Documentation for Session */}
        <section className="rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden">
          <button
            type="button"
            data-testid="session-3d-toggle"
            onClick={() => setShowBodyMap((v) => !v)}
            className="typo-btn flex w-full items-center justify-between gap-3 px-5 py-4 text-start hover:bg-canvas dark:hover:bg-canvas"
          >
            <div className="flex items-center gap-2.5">
              <Box className="h-4 w-4 text-primary dark:text-accent-text" />
              <div>
                <h3 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    '3D Anatomical Body Documentation',
                    'التوثيق التشريحي ثلاثي الأبعاد للجلسة'
                  )}
                </h3>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${patientBodyAnnotations.length} recorded anatomical annotation(s) for this patient (Initial markers remain preserved)`,
                    `${patientBodyAnnotations.length} ملاحظة تشريحية مسجلة لهذا المريض (تبقى علامات الشكوى المبدئية محفوظة)`
                  )}
                </p>
              </div>
            </div>
            {showBodyMap ? (
              <ChevronUp className="h-4 w-4 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 text-ink-muted" />
            )}
          </button>

          {showBodyMap && (
            <div className="border-t border-line p-5 dark:border-line">
              <BodyModel3D
                modelId={selectedBodyModelId}
                patientId={selected.patientId}
                sessionId={selected.id}
                annotationType="session"
                painScore={
                  painAfter.trim() !== ''
                    ? Math.min(10, Math.max(0, Number(painAfter) || 0))
                    : Math.min(10, Math.max(0, Number(painBefore) || 0))
                }
                existingAnnotations={patientBodyAnnotations}
                onSaveAnnotation={onSaveBodyAnnotation}
                readOnly={readOnly}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
