import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Minus,
  Play,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
  Patient,
  SessionProgressStatus,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
} from '../types/clinic';
import { getRemainingPlanSessions } from '../utils/clinicLogic';
import { BodyModel3D } from './BodyModel3D';
import { StatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nContext';
import {
  translatePackageName,
  translateRoom,
  translateVisitType,
} from '../i18n/translations';

interface TreatmentSessionsViewProps {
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
}

export function TreatmentSessionsView({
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
}: TreatmentSessionsViewProps) {
  const { locale, tx } = useI18n();
  const [statusFilter, setStatusFilter] = useState<
    TreatmentSession['status'] | 'all'
  >('all');
  const [showBodyMap, setShowBodyMap] = useState(false);

  const patientsById = Object.fromEntries(patients.map((p) => [p.id, p]));
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const plansById = Object.fromEntries(plans.map((pl) => [pl.id, pl]));

  const filtered = sessions.filter(
    (s) => statusFilter === 'all' || s.status === statusFilter
  );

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
    }
  }, [selected?.id]);

  const patientBodyAnnotations = useMemo(
    () =>
      selected
        ? bodyAnnotations.filter((ann) => ann.patientId === selected.patientId)
        : [],
    [bodyAnnotations, selected]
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
    });
    setSavedNotice(true);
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
        'border-[#168C83] bg-[#E8F0E8] text-[#176B67] dark:border-[#75C5B4] dark:bg-[#1D3732] dark:text-[#75C5B4]',
    },
    {
      value: 'unchanged',
      labelEn: 'Unchanged',
      labelAr: 'مستقر / بدون تغيير',
      Icon: Minus,
      activeClass:
        'border-[#D97706] bg-[#FFFBEB] text-[#92400E] dark:border-[#FCD34D] dark:bg-[#382A13] dark:text-[#FCD34D]',
    },
    {
      value: 'worsened',
      labelEn: 'Worsened',
      labelAr: 'تراجع / ازدياد الألم',
      Icon: TrendingDown,
      activeClass:
        'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left: Sessions List */}
      <aside
        aria-label={tx('Treatment sessions queue', 'قائمة جلسات العلاج')}
        className="xl:col-span-4 rounded-xl border border-[#E4EAE6] bg-white dark:border-[#36504A] dark:bg-[#213633] overflow-hidden self-start"
      >
        <div className="border-b border-[#E4EAE6] p-4 space-y-3 dark:border-[#36504A]">
          <h2 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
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
                    ? 'bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]'
                    : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[#E4EAE6] dark:divide-[#36504A] max-h-[540px] overflow-y-auto">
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
                    ? 'bg-[#E8F0E8]/70 dark:bg-[#1D3732]'
                    : 'hover:bg-[#F7F9F7] dark:hover:bg-[#29423D]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="typo-body font-semibold text-[#202B2A] dark:text-[#F2F7F4] truncate">
                    {pat?.name ?? tx('Patient', 'مريض')}
                  </span>
                  <span className="typo-helper font-mono-data text-[#64748B] dark:text-[#B3C3BD] shrink-0">
                    {translateRoom(sess.room, locale)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="typo-helper font-mono-data ltr-isolate text-[#64748B] dark:text-[#B3C3BD]">
                    {sess.date} · {sess.startTime}
                  </span>
                  <StatusBadge status={sess.status} />
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right: Session Execution & Documentation */}
      <div className="xl:col-span-8 min-w-0 space-y-5">
        <form
          onSubmit={(e) => handleSaveDocumentation(e)}
          className="rounded-xl border border-[#E4EAE6] bg-white p-5 sm:p-6 space-y-5 dark:border-[#36504A] dark:bg-[#213633]"
        >
          <div className="flex flex-col gap-3 border-b border-[#E4EAE6] pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-[#36504A]">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
                  {patient?.name}
                </h2>
                <StatusBadge status={selected.status} />
              </div>
              <div className="typo-helper mt-1 flex flex-wrap items-center gap-2 text-[#64748B] dark:text-[#B3C3BD]">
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
                <div className="typo-label mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg border border-[#A8BDA8] bg-[#E8F0E8] px-2.5 py-1 text-[#176B67] dark:border-[#36504A] dark:bg-[#1D3732] dark:text-[#75C5B4]">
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
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#168C83] px-3 text-[#168C83] hover:bg-[#E8F0E8] dark:border-[#75C5B4] dark:text-[#75C5B4]"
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
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-3.5 text-white hover:bg-[#176B67]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{tx('Start Session', 'بدء الجلسة')}</span>
                </button>
              )}
              {selected.status !== 'completed' && (
                <button
                  type="button"
                  onClick={(e) => handleSaveDocumentation(e, 'completed')}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#183B3A] px-3.5 text-white hover:bg-[#176B67] dark:bg-[#75C5B4] dark:text-[#172927]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{tx('Complete Session', 'إتمام الجلسة')}</span>
                </button>
              )}
              {selected.status === 'completed' && canOpenCashier && (
                <button
                  type="button"
                  onClick={() => onOpenCashier(selected.id)}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-3.5 text-white hover:bg-[#176B67]"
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
                className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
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
                onChange={(e) => {
                  setPainBefore(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 font-mono-data text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
              />
            </div>

            <div>
              <label
                htmlFor="sess-vas-after"
                className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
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
                onChange={(e) => {
                  setPainAfter(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={tx('Enter post-session VAS', 'أدخل مؤشر الألم بعد الجلسة')}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 font-mono-data text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
              />
            </div>
          </div>

          {/* Post-Session Clinical Progress Observation (3-State Radio Group) */}
          <div className="rounded-xl border border-[#E4EAE6] bg-[#F7F9F7] p-4 space-y-3 dark:border-[#36504A] dark:bg-[#172927]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                {tx(
                  'Post-Session Clinical Progress Observation',
                  'ملاحظة التقدم السريري بعد الجلسة'
                )}
              </span>
              <span className="typo-helper rounded border border-[#E4EAE6] bg-white px-2 py-0.5 text-[#64748B] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#B3C3BD]">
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
                    data-testid={`progress-radio-${value}`}
                    onClick={() => {
                      setProgressStatus(value);
                      setSavedNotice(false);
                    }}
                    className={`typo-btn flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 typo-control transition-colors ${
                      checked
                        ? activeClass
                        : 'border-[#E4EAE6] bg-white text-[#64748B] hover:border-[#168C83]/50 dark:border-[#36504A] dark:bg-[#213633] dark:text-[#B3C3BD]'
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
                className="typo-label block text-[#64748B] dark:text-[#B3C3BD]"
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
                onChange={(e) => {
                  setProgressNote(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={tx(
                  'Document clinician observation supporting the selected progress indicator...',
                  'وثّق الملاحظات السريرية الداعمة لمؤشر التقدم المختار...'
                )}
                className="typo-control mt-1.5 w-full rounded-lg border border-[#E4EAE6] bg-white p-2.5 font-normal text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="sess-details"
              className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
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
              onChange={(e) => {
                setTreatmentDetails(e.target.value);
                setSavedNotice(false);
              }}
              className="typo-control mt-1.5 w-full rounded-lg border border-[#E4EAE6] bg-white p-3 font-normal text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
            />
          </div>

          <div>
            <label
              htmlFor="sess-notes"
              className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
            >
              {tx('Therapist Notes', 'ملاحظات الأخصائي')}
            </label>
            <textarea
              id="sess-notes"
              rows={2}
              value={therapistNotes}
              onChange={(e) => {
                setTherapistNotes(e.target.value);
                setSavedNotice(false);
              }}
              className="typo-control mt-1.5 w-full rounded-lg border border-[#E4EAE6] bg-white p-3 font-normal text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="sess-progress"
                className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
              >
                {tx('Patient Progress Summary', 'ملخص تقدم حالة المريض')}
              </label>
              <input
                id="sess-progress"
                type="text"
                value={patientProgress}
                onChange={(e) => {
                  setPatientProgress(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
              />
            </div>

            <div>
              <label
                htmlFor="sess-followup"
                className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
              >
                {tx('Follow-Up Recommendations', 'توصيات المتابعة')}
              </label>
              <input
                id="sess-followup"
                type="text"
                value={followUp}
                onChange={(e) => {
                  setFollowUp(e.target.value);
                  setSavedNotice(false);
                }}
                className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E4EAE6] dark:border-[#36504A]">
            {savedNotice ? (
              <span className="typo-label text-[#176B67] dark:text-[#75C5B4]">
                {tx(
                  'Session documentation saved to patient chart.',
                  'تم حفظ توثيق الجلسة في ملف المريض.'
                )}
              </span>
            ) : (
              <span className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                {tx(
                  'Changes sync with Patient EMR & Package Session Counts',
                  'تتزامن التعديلات مع السجل الطبي وعدد جلسات الباقة'
                )}
              </span>
            )}
            <button
              type="submit"
              data-testid="save-session-notes-btn"
              className="typo-btn typo-control h-10 rounded-lg bg-[#168C83] px-5 text-white hover:bg-[#176B67]"
            >
              {tx('Save Session Notes', 'حفظ ملاحظات الجلسة')}
            </button>
          </div>
        </form>

        {/* Expandable 3D Anatomical Body Documentation for Session */}
        <section className="rounded-xl border border-[#E4EAE6] bg-white dark:border-[#36504A] dark:bg-[#213633] overflow-hidden">
          <button
            type="button"
            data-testid="session-3d-toggle"
            onClick={() => setShowBodyMap((v) => !v)}
            className="typo-btn flex w-full items-center justify-between gap-3 px-5 py-4 text-start hover:bg-[#F7F9F7] dark:hover:bg-[#172927]"
          >
            <div className="flex items-center gap-2.5">
              <Box className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
              <div>
                <h3 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
                  {tx(
                    '3D Anatomical Body Documentation',
                    'التوثيق التشريحي ثلاثي الأبعاد للجلسة'
                  )}
                </h3>
                <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                  {tx(
                    `${patientBodyAnnotations.length} recorded anatomical annotation(s) for this patient (Initial markers remain preserved)`,
                    `${patientBodyAnnotations.length} ملاحظة تشريحية مسجلة لهذا المريض (تبقى علامات الشكوى المبدئية محفوظة)`
                  )}
                </p>
              </div>
            </div>
            {showBodyMap ? (
              <ChevronUp className="h-4 w-4 text-[#64748B]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#64748B]" />
            )}
          </button>

          {showBodyMap && (
            <div className="border-t border-[#E4EAE6] p-5 dark:border-[#36504A]">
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
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
