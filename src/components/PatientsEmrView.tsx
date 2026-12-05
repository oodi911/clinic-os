import React, { useMemo, useState } from 'react';
import {
  Activity,
  Box,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  FolderOpen,
  History,
  Paperclip,
  Plus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AuthUser,
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
  ChiefComplaintDetails,
  ClinicalProgressNote,
  Invoice,
  MedicalAttachmentRecord,
  MedicalDocument,
  Patient,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import {
  canViewPatientBilling,
  getPatientTodaysSessions,
  getRemainingPlanSessions,
} from '../utils/clinicLogic';
import { formatCurrency } from '../utils/money';
import { createEntityId } from '../utils/syncEngine';
import { EGP_TREATMENT_PACKAGES, TODAY_DATE } from '../data/clinicSeed';
import { getRegionLabel } from '../data/bodyModels';
import { BodyModel3D } from './BodyModel3D';
import { StatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nContext';
import {
  translateDocCategory,
  translateInvoiceStatus,
  translateNoteType,
  translatePackageName,
  translateRoom,
  translateSex,
  translateVisitType,
} from '../i18n/translations';

interface PatientsEmrViewProps {
  currentRole: UserRole;
  currentUser: AuthUser;
  patients: Patient[];
  selectedPatientId: string;
  onSelectPatient: (id: string) => void;
  plans: TreatmentPlan[];
  planVersions: TreatmentPlanVersion[];
  sessions: TreatmentSession[];
  therapists: Therapist[];
  invoices: Invoice[];
  attachments: MedicalAttachmentRecord[];
  bodyAnnotations: BodyAnnotationRecord[];
  selectedBodyModelId: BodyModelId;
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
  onUpdatePatient: (patient: Patient) => Promise<void> | void;
  onSavePlan: (plan: TreatmentPlan, changeSummary: string) => Promise<void> | void;
  onOpenCashier?: (sessionId: string) => void;
  onOpenRegisterPatient: () => void;
  onAddClinicalNote: (patientId: string, note: ClinicalProgressNote) => void;
  onAddDocument: (patientId: string, doc: MedicalDocument) => void;
  onUpdateInitialAssessment: (patientId: string, assessment: string) => void;
}

type PatientEmrTab = 'overview' | 'sessions' | 'bodymap' | 'notes' | 'documents';

export function PatientsEmrView({
  currentRole,
  currentUser,
  patients,
  selectedPatientId,
  onSelectPatient,
  plans,
  planVersions,
  sessions,
  therapists,
  invoices,
  attachments,
  bodyAnnotations,
  selectedBodyModelId,
  onSaveBodyAnnotation,
  onUpdatePatient,
  onSavePlan,
  onOpenCashier,
  onOpenRegisterPatient,
  onAddClinicalNote,
  onAddDocument,
  onUpdateInitialAssessment,
}: PatientsEmrViewProps) {
  const { locale, tx } = useI18n();
  const notDoc = tx('Not documented', 'غير موثق');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [activeTab, setActiveTab] = useState<PatientEmrTab>('overview');

  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] =
    useState<ClinicalProgressNote['noteType']>('Progress Review');
  const [noteVas, setNoteVas] = useState('4');
  const [noteError, setNoteError] = useState('');

  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] =
    useState<MedicalDocument['category']>('Imaging / X-Ray');
  const [docNotes, setDocNotes] = useState('');
  const [docError, setDocError] = useState('');
  const [previewImage, setPreviewImage] = useState<{
    title: string;
    dataUrl: string;
  } | null>(null);

  const [editingAssessment, setEditingAssessment] = useState(false);
  const [assessmentDraft, setAssessmentDraft] = useState('');

  const [editingComplaint, setEditingComplaint] = useState(false);
  const [complaintDraft, setComplaintDraft] = useState<ChiefComplaintDetails>({
    complaint: '',
  });
  const [savingPatient, setSavingPatient] = useState(false);

  const [planModal, setPlanModal] = useState<{
    open: boolean;
    editingPlan: TreatmentPlan | null;
  }>({ open: false, editingPlan: null });
  const [planForm, setPlanForm] = useState({
    title: '',
    diagnosis: '',
    packageName: EGP_TREATMENT_PACKAGES[1]?.name ?? '8-Session Spine & Posture Rehab',
    totalSessions: '8',
    frequency: '3x weekly',
    therapistId: therapists[0]?.id ?? 'ther-1',
    goals: '',
    plannedInterventions: '',
    status: 'Active' as 'Active' | 'Completed',
    changeSummary: '',
  });
  const [planError, setPlanError] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const [historyPlan, setHistoryPlan] = useState<TreatmentPlan | null>(null);
  const [emrBodyMode, setEmrBodyMode] = useState<'initial' | 'session'>('initial');

  const showBilling = canViewPatientBilling(currentRole);

  const filteredDirectory = patients.filter(
    (p) =>
      p.name.toLowerCase().includes(directoryQuery.toLowerCase()) ||
      p.patientCode.toLowerCase().includes(directoryQuery.toLowerCase()) ||
      p.diagnosis.toLowerCase().includes(directoryQuery.toLowerCase())
  );

  const selected =
    patients.find((p) => p.id === selectedPatientId) ?? patients[0];

  const patientAnnotations = useMemo(
    () =>
      selected
        ? bodyAnnotations.filter((ann) => ann.patientId === selected.id)
        : [],
    [bodyAnnotations, selected]
  );

  const initialAnnotations = useMemo(
    () =>
      patientAnnotations.filter(
        (ann) => ann.annotationType === 'initial' || !ann.sessionId
      ),
    [patientAnnotations]
  );

  const sessionAnnotations = useMemo(
    () =>
      patientAnnotations.filter(
        (ann) => ann.annotationType === 'session' || Boolean(ann.sessionId)
      ),
    [patientAnnotations]
  );

  const initialRegions = useMemo(
    () =>
      Array.from(new Set(initialAnnotations.flatMap((ann) => ann.selectedAreas))),
    [initialAnnotations]
  );

  if (!selected) return null;

  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const patientPlans = plans.filter((pl) => pl.patientId === selected.id);
  const patientSessions = sessions.filter((s) => s.patientId === selected.id);
  const todaysSessions = getPatientTodaysSessions(sessions, selected.id, TODAY_DATE);
  const treatingTherapist = selected.treatingTherapistId
    ? therapistsById[selected.treatingTherapistId]
    : undefined;

  const patientAttachments = attachments.filter(
    (att) => att.patientId === selected.id
  );
  const attachmentsByDocId = Object.fromEntries(
    patientAttachments
      .filter((att) => att.dataUrl)
      .map((att) => [att.id, att])
  );

  const seenDocIds = new Set<string>();
  const mergedDocuments: MedicalDocument[] = [];
  for (const doc of [...patientAttachments, ...selected.documents]) {
    if (seenDocIds.has(doc.id)) continue;
    seenDocIds.add(doc.id);
    mergedDocuments.push(doc);
  }

  const visibleDocuments = mergedDocuments.filter(
    (doc) => showBilling || doc.category !== 'InstaPay Refund Proof'
  );

  const vasSeries = [
    ...selected.clinicalNotes
      .filter((n) => n.painScore !== undefined)
      .map((n) => ({ label: n.date.slice(5), score: n.painScore as number })),
    ...patientSessions
      .filter((s) => s.status === 'completed' && s.painScoreAfter !== undefined)
      .map((s) => ({ label: s.date.slice(5), score: s.painScoreAfter as number })),
  ].slice(-6);

  const chartW = 400;
  const chartH = 104;
  const vasPolyline = vasSeries
    .map((pt, idx) => {
      const x =
        vasSeries.length === 1
          ? chartW / 2
          : 24 + (idx / (vasSeries.length - 1)) * (chartW - 48);
      const y = chartH - 22 - (pt.score / 10) * (chartH - 42);
      return `${x},${y}`;
    })
    .join(' ');

  const handleOpenNewPlanModal = () => {
    setPlanModal({ open: true, editingPlan: null });
    setPlanForm({
      title: `${selected.diagnosis} Rehab Plan`,
      diagnosis: selected.diagnosis,
      packageName:
        EGP_TREATMENT_PACKAGES[1]?.name ?? '8-Session Spine & Posture Rehab',
      totalSessions: '8',
      frequency: '3x weekly',
      therapistId: selected.treatingTherapistId ?? therapists[0]?.id ?? 'ther-1',
      goals: '',
      plannedInterventions: '',
      status: 'Active',
      changeSummary: 'Initial treatment plan created in EMR',
    });
    setPlanError('');
  };

  const handleOpenEditPlanModal = (pl: TreatmentPlan) => {
    setPlanModal({ open: true, editingPlan: pl });
    setPlanForm({
      title: pl.title,
      diagnosis: pl.diagnosis,
      packageName: pl.packageName,
      totalSessions: String(pl.totalSessions),
      frequency: pl.frequency ?? '3x weekly',
      therapistId: pl.therapistId,
      goals: pl.goals,
      plannedInterventions: pl.plannedInterventions ?? '',
      status: pl.status,
      changeSummary: '',
    });
    setPlanError('');
  };

  const handlePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPlan) return;
    const isEdit = Boolean(planModal.editingPlan);
    if (!planForm.title.trim()) {
      setPlanError(tx('Plan title is required.', 'عنوان الخطة مطلوب.'));
      return;
    }
    if (isEdit && !planForm.changeSummary.trim()) {
      setPlanError(
        tx(
          'A Change Summary note is mandatory when updating an existing Treatment Plan.',
          'يجب إدخال ملخص التغيير عند تعديل خطة علاجية قائمة.'
        )
      );
      return;
    }

    const totalSessions = Math.max(1, Number(planForm.totalSessions) || 1);
    const nextPlan: TreatmentPlan = planModal.editingPlan
      ? {
          ...planModal.editingPlan,
          title: planForm.title.trim(),
          diagnosis: planForm.diagnosis.trim() || selected.diagnosis,
          packageName: planForm.packageName,
          totalSessions,
          frequency: planForm.frequency.trim() || '3x weekly',
          therapistId: planForm.therapistId,
          goals: planForm.goals.trim(),
          plannedInterventions: planForm.plannedInterventions.trim(),
          status: planForm.status,
        }
      : {
          id: createEntityId('plan'),
          patientId: selected.id,
          therapistId: planForm.therapistId,
          title: planForm.title.trim(),
          diagnosis: planForm.diagnosis.trim() || selected.diagnosis,
          packageName: planForm.packageName,
          totalSessions,
          frequency: planForm.frequency.trim() || '3x weekly',
          goals: planForm.goals.trim() || 'Restore functional mobility and reduce pain.',
          plannedInterventions:
            planForm.plannedInterventions.trim() ||
            'Manual therapy & progressive therapeutic exercise',
          currentVersion: 1,
          status: planForm.status,
          startDate: TODAY_DATE,
        };

    setSavingPlan(true);
    setPlanError('');
    try {
      await onSavePlan(
        nextPlan,
        planForm.changeSummary.trim() || 'Initial treatment plan created in EMR'
      );
      setPlanModal({ open: false, editingPlan: null });
    } catch (err) {
      setPlanError(
        err instanceof Error
          ? err.message
          : tx('Unable to save treatment plan.', 'تعذر حفظ الخطة العلاجية.')
      );
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveChiefComplaint = async () => {
    if (savingPatient) return;
    setSavingPatient(true);
    try {
      await onUpdatePatient({
        ...selected,
        chiefComplaint: {
          ...complaintDraft,
          complaint: complaintDraft.complaint.trim() || selected.diagnosis,
        },
      });
      setEditingComplaint(false);
    } finally {
      setSavingPatient(false);
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) {
      setNoteError(tx('Enter clinical note content.', 'أدخل نص الملاحظة السريرية.'));
      return;
    }
    const vasNum = Number(noteVas);
    onAddClinicalNote(selected.id, {
      id: createEntityId('cn'),
      date: TODAY_DATE,
      author: currentUser.displayName,
      noteType,
      content: noteContent.trim(),
      painScore: Number.isNaN(vasNum) ? undefined : Math.min(10, Math.max(0, vasNum)),
    });
    setNoteContent('');
    setNoteError('');
  };

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setDocError(tx('Document title is required.', 'عنوان المستند مطلوب.'));
      return;
    }
    onAddDocument(selected.id, {
      id: createEntityId('doc'),
      title: docTitle.trim(),
      category: docCategory,
      uploadedAt: TODAY_DATE,
      fileSize: '1.2 MB',
      notes:
        docNotes.trim() ||
        tx('Attached to physiotherapy chart.', 'مرفق بملف العلاج الطبيعي.'),
    });
    setDocTitle('');
    setDocNotes('');
    setDocError('');
  };

  const historyVersions = historyPlan
    ? planVersions
        .filter((v) => v.planId === historyPlan.id)
        .sort((a, b) => b.version - a.version)
    : [];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Start: Patient Directory */}
      <aside
        aria-label={tx('Patient directory', 'دليل المرضى')}
        className="xl:col-span-4 glass-surface rounded-2xl overflow-hidden self-start"
      >
        <div className="border-b border-[#E6ECF4] p-4 space-y-3 dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                `Patient Directory (${patients.length})`,
                `دليل المرضى (${patients.length})`
              )}
            </h2>
            <button
              type="button"
              onClick={onOpenRegisterPatient}
              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg bg-[#168C83] px-2.5 text-white shadow-xs transition-colors hover:bg-[#176B67]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{tx('Register', 'تسجيل')}</span>
            </button>
          </div>
          <input
            type="text"
            aria-label={tx('Filter patient directory', 'تصفية دليل المرضى')}
            value={directoryQuery}
            onChange={(e) => setDirectoryQuery(e.target.value)}
            placeholder={tx(
              'Filter by name, ID, or diagnosis...',
              'تصفية بالاسم أو رقم الملف أو التشخيص...'
            )}
            className="typo-control h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-normal text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
          />
        </div>

        <div className="divide-y divide-[#E6ECF4] dark:divide-white/8 max-h-[540px] overflow-y-auto">
          {filteredDirectory.map((pat) => {
            const active = pat.id === selected.id;
            return (
              <button
                key={pat.id}
                type="button"
                onClick={() => onSelectPatient(pat.id)}
                className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                  active
                    ? 'bg-[#F1F5FA] dark:bg-[#294F7F]/25'
                    : 'hover:bg-[#F4F7FB]/80 dark:hover:bg-[#162740]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                    {pat.name}
                  </span>
                  <span className="typo-label font-mono-data ltr-isolate text-[#294F7F] dark:text-[#93B8E8] shrink-0">
                    {pat.patientCode}
                  </span>
                </div>
                <p className="typo-helper mt-0.5 text-[#52637A] dark:text-[#B8C4D5] truncate">
                  {pat.diagnosis}
                </p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* End: Complete Patient EMR Profile */}
      <div className="xl:col-span-8 min-w-0 space-y-6">
        {/* Profile Header + Full Demographics */}
        <div className="glass-surface rounded-2xl p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {selected.name}
                </h2>
                <span className="typo-label font-mono-data ltr-isolate rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                  {selected.patientCode}
                </span>
              </div>
              <div className="typo-helper mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#52637A] dark:text-[#B8C4D5]">
                <span>
                  {locale === 'ar'
                    ? `${selected.age} سنة · ${translateSex(selected.sex, locale)}`
                    : `${selected.age}y ${selected.sex}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {tx('DOB:', 'تاريخ الميلاد:')}{' '}
                  <span className="font-mono-data ltr-isolate inline-block">
                    {selected.dob || notDoc}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {tx('Height:', 'الطول:')}{' '}
                  <span className="font-mono-data ltr-isolate inline-block">
                    {selected.heightCm ? `${selected.heightCm} cm` : notDoc}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-data ltr-isolate inline-block">
                  {selected.phone}
                </span>
                {selected.altPhone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-data ltr-isolate inline-block">
                      {tx('Alt:', 'بديل:')} {selected.altPhone}
                    </span>
                  </>
                )}
              </div>

              <div className="typo-helper mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 text-[#52637A] dark:text-[#B8C4D5]">
                <div>
                  <strong>{tx('Occupation:', 'المهنة:')}</strong>{' '}
                  {selected.occupation || notDoc}
                </div>
                <div>
                  <strong>{tx('Marital Status:', 'الحالة الاجتماعية:')}</strong>{' '}
                  {selected.maritalStatus || notDoc}
                </div>
                <div>
                  <strong>{tx('Registration Date:', 'تاريخ التسجيل:')}</strong>{' '}
                  <span className="font-mono-data ltr-isolate">
                    {selected.registeredAt || notDoc}
                  </span>
                </div>
                <div>
                  <strong>{tx('Treating Therapist:', 'الأخصائي المعالج:')}</strong>{' '}
                  {treatingTherapist?.name || notDoc}
                </div>
              </div>

              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                <strong>{tx('Address:', 'العنوان:')}</strong>{' '}
                <span dir="auto" className="inline-block">
                  {selected.address || notDoc}
                </span>
              </p>
            </div>

            {selected.precautions.length > 0 && (
              <div className="typo-label rounded-xl border border-[#D6B978]/60 bg-[#FDF8EC] px-3 py-2 font-normal text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
                <span className="font-semibold">{tx('Precautions:', 'احتياطات سريرية:')} </span>
                <span dir="auto">{selected.precautions.join(' · ')}</span>
              </div>
            )}
          </div>

          {/* Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            {(
              [
                { id: 'overview', label: tx('Assessment & Plan', 'التقييم والخطة') },
                {
                  id: 'sessions',
                  label: tx(
                    `Session History (${patientSessions.length})`,
                    `سجل الجلسات (${patientSessions.length})`
                  ),
                },
                {
                  id: 'bodymap',
                  label: tx(
                    `3D Body Map (${patientAnnotations.length})`,
                    `الخريطة ثلاثية الأبعاد (${patientAnnotations.length})`
                  ),
                },
                {
                  id: 'notes',
                  label: tx(
                    `Clinical Notes (${selected.clinicalNotes.length})`,
                    `الملاحظات السريرية (${selected.clinicalNotes.length})`
                  ),
                },
                {
                  id: 'documents',
                  label: tx(
                    `Documents (${visibleDocuments.length})`,
                    `المستندات (${visibleDocuments.length})`
                  ),
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`typo-btn typo-label inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-all ${
                  activeTab === tab.id
                    ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                }`}
              >
                {tab.id === 'bodymap' && <Box className="h-3.5 w-3.5" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Dedicated Today's Treatment Sessions Card */}
        <section
          aria-label={tx("Today's Treatment Sessions", 'جلسات اليوم')}
          className="glass-surface relative overflow-hidden rounded-2xl p-5 space-y-3"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] via-[#294F7F] to-[#D6B978]" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
              <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {tx(
                  `Today's Treatment Sessions (${todaysSessions.length})`,
                  `جلسات العلاج اليوم (${todaysSessions.length})`
                )}
              </h3>
            </div>
            <span className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
              {TODAY_DATE}
            </span>
          </div>

          {todaysSessions.length === 0 ? (
            <p className="typo-helper rounded-xl border border-dashed border-[#DDE4EE] bg-[#F8F7F4]/70 px-4 py-3 text-[#52637A] dark:border-white/12 dark:bg-[#0E1B2F]/60 dark:text-[#B8C4D5]">
              {tx(
                'No treatment sessions scheduled for this patient today.',
                'لا توجد جلسات علاجية مجدولة لهذا المريض اليوم.'
              )}
            </p>
          ) : (
            <div className="space-y-3">
              {todaysSessions.map((sess) => {
                const therapist = therapistsById[sess.therapistId];
                const sessionBodyRegions = patientAnnotations
                  .filter((ann) => ann.sessionId === sess.id)
                  .flatMap((ann) => ann.selectedAreas);
                const uniqueRegionIds = Array.from(new Set(sessionBodyRegions));
                const linkedInvoice = showBilling
                  ? invoices.find((inv) => inv.sessionId === sess.id)
                  : undefined;

                return (
                  <article
                    key={sess.id}
                    className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="typo-label font-mono-data ltr-isolate font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                          {sess.startTime}
                          {sess.endTime ? `–${sess.endTime}` : ''}
                        </span>
                        <StatusBadge status={sess.status} />
                        <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                          {translateRoom(sess.room, locale)} (
                          {translateVisitType(sess.visitType, locale)})
                        </span>
                      </div>
                      <span className="typo-label font-mono-data text-[#168C83] dark:text-[#75C5B4]">
                        {tx('VAS:', 'مؤشر الألم:')}{' '}
                        <span className="ltr-isolate">{sess.painScoreBefore}/10</span>
                        {sess.painScoreAfter !== undefined
                          ? ` → ${sess.painScoreAfter}/10`
                          : ''}
                      </span>
                    </div>

                    <div className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                      <strong>{tx('Treating Physiotherapist:', 'الأخصائي المعالج:')}</strong>{' '}
                      {therapist?.name ?? tx('Assigned PT', 'أخصائي معيّن')}
                    </div>

                    <p className="typo-body text-[#101D31] dark:text-[#F4F6FA]">
                      <strong>{tx('Clinical Notes / Treatment:', 'التوثيق العلاجي:')}</strong>{' '}
                      {sess.treatmentDetails}
                      {sess.therapistNotes ? ` — ${sess.therapistNotes}` : ''}
                    </p>

                    {uniqueRegionIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="typo-helper font-medium text-[#176B67] dark:text-[#75C5B4]">
                          {tx('Treated 3D Areas:', 'المناطق التشريحية:')}
                        </span>
                        {uniqueRegionIds.map((rid) => (
                          <span
                            key={rid}
                            className="typo-helper rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
                          >
                            {getRegionLabel(rid, locale)}
                          </span>
                        ))}
                      </div>
                    )}

                    {showBilling && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6ECF4] pt-2 dark:border-white/10">
                        <div className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                          {linkedInvoice ? (
                            <>
                              <span className="font-mono-data ltr-isolate font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                                {linkedInvoice.invoiceNumber}
                              </span>{' '}
                              · {translateInvoiceStatus(linkedInvoice.status, locale)} ·{' '}
                              <span className="font-mono-data ltr-isolate">
                                {formatCurrency(
                                  linkedInvoice.paidAmount,
                                  linkedInvoice.currency ?? 'USD',
                                  locale
                                )}{' '}
                                /{' '}
                                {formatCurrency(
                                  linkedInvoice.totalAmount,
                                  linkedInvoice.currency ?? 'USD',
                                  locale
                                )}
                              </span>
                            </>
                          ) : (
                            tx(
                              'No dedicated session invoice linked yet',
                              'لم تُربط فاتورة مخصصة للجلسة بعد'
                            )
                          )}
                        </div>
                        {onOpenCashier && (
                          <button
                            type="button"
                            onClick={() => onOpenCashier(sess.id)}
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            <span>{tx('Open Cashier', 'فتح الكاشير')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Clinical Summary Card */}
            <div className="glass-surface rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6ECF4] pb-3 dark:border-white/10">
                <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Clinical Intake Summary', 'ملخص التقييم السريري المبدئي')}
                </h3>
                <span className="typo-label font-mono-data rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-0.5 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                  {tx('Pain Baseline VAS:', 'الألم المبدئي:')}{' '}
                  {selected.painBaselineVas !== undefined
                    ? `${selected.painBaselineVas}/10`
                    : notDoc}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Initial Diagnosis', 'التشخيص الأساسي')}
                  </h4>
                  <p
                    dir="auto"
                    className="typo-body mt-1 font-medium text-[#101D31] dark:text-[#F4F6FA]"
                  >
                    {selected.diagnosis || notDoc}
                  </p>
                </div>

                <div>
                  <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Preserved Initial 3D Regions', 'مناطق الشكوى المبدئية المحفوظة (3D)')}
                  </h4>
                  {initialRegions.length === 0 ? (
                    <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                      {notDoc}
                    </p>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {initialRegions.map((rid) => (
                        <span
                          key={rid}
                          className="typo-helper rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
                        >
                          {getRegionLabel(rid, locale)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Structured Medical History */}
              <div className="border-t border-[#E6ECF4] pt-3 space-y-2 dark:border-white/10">
                <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('Structured Medical History', 'التاريخ الطبي المهيكل')}
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 typo-helper text-[#101D31] dark:text-[#F4F6FA]">
                  <div>
                    <strong className="text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Chronic Conditions:', 'الأمراض المزمنة:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.chronicDiseases?.length
                      ? selected.structuredMedicalHistory.chronicDiseases.join(', ')
                      : tx('None documented', 'لا يوجد موثق')}
                  </div>
                  <div>
                    <strong className="text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Medications:', 'الأدوية الحالية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.medications || notDoc}
                  </div>
                  <div>
                    <strong className="text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Allergies:', 'الحساسية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.allergies || notDoc}
                  </div>
                  <div>
                    <strong className="text-[#52637A] dark:text-[#B8C4D5]">
                      {tx('Surgeries:', 'العمليات الجراحية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.surgeries || notDoc}
                  </div>
                </div>
                {selected.medicalHistory && (
                  <p dir="auto" className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {selected.medicalHistory}
                  </p>
                )}
              </div>

              {/* Editable Chief Complaint */}
              <div className="border-t border-[#E6ECF4] pt-3 dark:border-white/10">
                <div className="flex items-center justify-between">
                  <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Chief Complaint & History of Present Illness', 'الشكوى الرئيسية وتاريخ المرض الحالي')}
                  </h4>
                  <button
                    type="button"
                    data-testid="edit-chief-complaint-btn"
                    onClick={() => {
                      setComplaintDraft(
                        selected.chiefComplaint ?? { complaint: selected.diagnosis }
                      );
                      setEditingComplaint((v) => !v);
                    }}
                    className="typo-btn typo-label text-[#294F7F] hover:underline dark:text-[#93B8E8]"
                  >
                    {editingComplaint
                      ? tx('Cancel', 'إلغاء')
                      : tx('Edit Complaint', 'تعديل الشكوى')}
                  </button>
                </div>
                {editingComplaint ? (
                  <div className="mt-2 space-y-2.5">
                    <input
                      type="text"
                      data-testid="chief-complaint-input"
                      value={complaintDraft.complaint}
                      onChange={(e) =>
                        setComplaintDraft({ ...complaintDraft, complaint: e.target.value })
                      }
                      placeholder={tx('Chief complaint...', 'الشكوى الرئيسية...')}
                      className="typo-control h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={complaintDraft.aggravatingFactors ?? ''}
                        onChange={(e) =>
                          setComplaintDraft({
                            ...complaintDraft,
                            aggravatingFactors: e.target.value,
                          })
                        }
                        placeholder={tx('Aggravating factors...', 'العوامل المثيرة للألم...')}
                        className="typo-control h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                      <input
                        type="text"
                        value={complaintDraft.relievingFactors ?? ''}
                        onChange={(e) =>
                          setComplaintDraft({
                            ...complaintDraft,
                            relievingFactors: e.target.value,
                          })
                        }
                        placeholder={tx('Relieving factors...', 'العوامل المخففة للألم...')}
                        className="typo-control h-9 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="save-chief-complaint-btn"
                      disabled={savingPatient}
                      onClick={() => void handleSaveChiefComplaint()}
                      className="typo-btn typo-label h-9 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                    >
                      {tx('Save Complaint', 'حفظ الشكوى')}
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 space-y-1 typo-body text-[#101D31] dark:text-[#F4F6FA]">
                    <p dir="auto">{selected.chiefComplaint?.complaint || notDoc}</p>
                    {(selected.chiefComplaint?.aggravatingFactors ||
                      selected.chiefComplaint?.relievingFactors) && (
                      <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                        {selected.chiefComplaint?.aggravatingFactors && (
                          <span>
                            {tx('Aggravating:', 'مثيرة:')}{' '}
                            {selected.chiefComplaint.aggravatingFactors}{' '}
                          </span>
                        )}
                        {selected.chiefComplaint?.relievingFactors && (
                          <span>
                            · {tx('Relieving:', 'مخففة:')}{' '}
                            {selected.chiefComplaint.relievingFactors}
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Editable Initial Assessment */}
              <div className="border-t border-[#E6ECF4] pt-3 dark:border-white/10">
                <div className="flex items-center justify-between">
                  <h4 className="typo-label font-semibold text-[#52637A] dark:text-[#B8C4D5]">
                    {tx(
                      'Initial Physiotherapy Assessment',
                      'التقييم المبدئي للعلاج الطبيعي'
                    )}
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setAssessmentDraft(selected.initialAssessment);
                      setEditingAssessment((v) => !v);
                    }}
                    className="typo-btn typo-label text-[#294F7F] hover:underline dark:text-[#93B8E8]"
                  >
                    {editingAssessment
                      ? tx('Cancel', 'إلغاء')
                      : tx('Edit Assessment', 'تعديل التقييم')}
                  </button>
                </div>
                {editingAssessment ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={3}
                      value={assessmentDraft}
                      onChange={(e) => setAssessmentDraft(e.target.value)}
                      className="typo-control w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 font-normal text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateInitialAssessment(selected.id, assessmentDraft);
                        setEditingAssessment(false);
                      }}
                      className="typo-btn typo-label h-9 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                    >
                      {tx('Save Assessment', 'حفظ التقييم')}
                    </button>
                  </div>
                ) : (
                  <p
                    dir="auto"
                    className="typo-body mt-1 text-[#101D31] dark:text-[#F4F6FA]"
                  >
                    {selected.initialAssessment || notDoc}
                  </p>
                )}
              </div>
            </div>

            {/* Active Treatment Plans with Versioned History */}
            <div className="glass-surface rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Treatment Plans & Package Progress',
                    'خطط العلاج وتقدم الباقات'
                  )}
                </h3>
                <button
                  type="button"
                  data-testid="new-treatment-plan-btn"
                  onClick={handleOpenNewPlanModal}
                  className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tx('New Plan', 'خطة جديدة')}</span>
                </button>
              </div>

              {patientPlans.length === 0 ? (
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'No multi-session treatment plan assigned yet.',
                    'لم يتم تعيين خطة علاج متعددة الجلسات بعد.'
                  )}
                </p>
              ) : (
                <div className="space-y-3">
                  {patientPlans.map((pl) => {
                    const stats = getRemainingPlanSessions(pl, sessions);
                    const pct = Math.min(
                      100,
                      Math.round((stats.completedCount / pl.totalSessions) * 100)
                    );
                    const verCount = planVersions.filter(
                      (v) => v.planId === pl.id
                    ).length;
                    return (
                      <div
                        key={pl.id}
                        className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                                {pl.title}
                              </p>
                              <span className="typo-label font-mono-data rounded-md border border-[#294F7F]/25 bg-[#F1F5FA] px-1.5 py-0.5 font-semibold text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                                v{pl.currentVersion ?? 1}
                              </span>
                            </div>
                            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                              {translatePackageName(pl.packageName, locale)} · {pl.frequency ?? '3x weekly'} ·{' '}
                              {tx('Lead:', 'المشرف:')} {therapistsById[pl.therapistId]?.name}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="typo-label font-mono-data rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-1 font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                              {tx(
                                `${stats.remainingCount} of ${pl.totalSessions} remaining`,
                                `متبقي ${stats.remainingCount} من ${pl.totalSessions}`
                              )}
                            </span>
                            <button
                              type="button"
                              data-testid={`edit-plan-btn-${pl.id}`}
                              onClick={() => handleOpenEditPlanModal(pl)}
                              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-[#294F7F] dark:text-[#93B8E8]" />
                              <span>{tx('Edit Plan', 'تعديل الخطة')}</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`plan-history-btn-${pl.id}`}
                              onClick={() => setHistoryPlan(pl)}
                              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                            >
                              <History className="h-3.5 w-3.5 text-[#294F7F] dark:text-[#93B8E8]" />
                              <span>
                                {tx(`History (${verCount || 1})`, `السجل (${verCount || 1})`)}
                              </span>
                            </button>
                          </div>
                        </div>

                        <p className="typo-helper text-[#101D31] dark:text-[#F4F6FA]">
                          <strong>{tx('Goals:', 'الأهداف:')}</strong>{' '}
                          <span dir="auto" className="inline-block">
                            {pl.goals}
                          </span>
                        </p>
                        {pl.plannedInterventions && (
                          <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                            <strong>{tx('Interventions:', 'التدخلات العلاجية:')}</strong>{' '}
                            {pl.plannedInterventions}
                          </p>
                        )}
                        <div className="h-2 w-full rounded-full bg-[#DDE4EE] dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#168C83] to-[#294F7F] dark:from-[#75C5B4] dark:to-[#93B8E8]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* VAS Pain Score Trend */}
            <div className="glass-surface rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                    {tx(
                      'Pain Score Progress (VAS 0–10)',
                      'تطور مؤشر الألم (VAS 0–10)'
                    )}
                  </h3>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx(
                      'Lower scores indicate pain reduction across treatment milestones',
                      'تشير القيم الأقل إلى انخفاض الألم عبر مراحل الخطة العلاجية'
                    )}
                  </p>
                </div>
              </div>
              {vasSeries.length === 0 ? (
                <p className="typo-helper py-4 text-[#52637A] dark:text-[#B8C4D5]">
                  {tx('No VAS pain scores recorded yet.', 'لا توجد درجات ألم (VAS) مسجلة بعد.')}
                </p>
              ) : (
                <div dir="ltr">
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="h-32 w-full"
                    role="img"
                    aria-label={tx('VAS pain score trend chart', 'مخطط تطور مؤشر الألم VAS')}
                  >
                    <line
                      x1="16"
                      y1="20"
                      x2={chartW - 16}
                      y2="20"
                      stroke="currentColor"
                      className="text-[#DDE4EE] dark:text-white/15"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1="16"
                      y1={chartH - 22}
                      x2={chartW - 16}
                      y2={chartH - 22}
                      stroke="currentColor"
                      className="text-[#DDE4EE] dark:text-white/15"
                    />
                    {vasSeries.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#168C83"
                        strokeWidth="2.2"
                        points={vasPolyline}
                      />
                    )}
                    {vasSeries.map((pt, idx) => {
                      const x =
                        vasSeries.length === 1
                          ? chartW / 2
                          : 24 + (idx / (vasSeries.length - 1)) * (chartW - 48);
                      const y = chartH - 22 - (pt.score / 10) * (chartH - 42);
                      return (
                        <g key={`${pt.label}-${idx}`}>
                          <circle cx={x} cy={y} r="4" fill="#168C83" />
                          <text
                            x={x}
                            y={y - 8}
                            textAnchor="middle"
                            className="fill-[#101D31] dark:fill-[#F4F6FA] text-[12px] font-mono-data font-semibold"
                          >
                            {pt.score}/10
                          </text>
                          <text
                            x={x}
                            y={chartH - 4}
                            textAnchor="middle"
                            className="fill-[#52637A] dark:fill-[#B8C4D5] text-[12px] font-mono-data"
                          >
                            {pt.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Session History Tab */}
        {activeTab === 'sessions' && (
          <div className="glass-surface rounded-2xl p-5 space-y-3">
            <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Treatment Session History', 'سجل جلسات العلاج')}
            </h3>
            {patientSessions.length === 0 ? (
              <p className="typo-helper py-6 text-center text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  'No sessions recorded for this patient yet.',
                  'لم يتم تسجيل جلسات علاجية لهذا المريض بعد.'
                )}
              </p>
            ) : (
              patientSessions.map((sess) => (
                <article
                  key={sess.id}
                  className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-2 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="typo-label font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      <span className="ltr-isolate">{sess.date}</span> ·{' '}
                      <span className="ltr-isolate">{sess.startTime}</span> ·{' '}
                      {translateRoom(sess.room, locale)}
                    </span>
                    <span className="typo-label font-mono-data text-[#168C83] dark:text-[#75C5B4]">
                      {tx('VAS Before:', 'VAS قبل:')}{' '}
                      <span className="ltr-isolate">{sess.painScoreBefore}/10</span>
                      {sess.painScoreAfter !== undefined
                        ? ` → ${tx('After:', 'بعد:')} ${sess.painScoreAfter}/10`
                        : ''}
                    </span>
                  </div>
                  <p className="typo-body text-[#101D31] dark:text-[#F4F6FA]">
                    <strong>{tx('Treatment:', 'الإجراء العلاجي:')}</strong> {sess.treatmentDetails}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong>{tx('Progress:', 'التقدم:')}</strong> {sess.patientProgress}
                    {sess.progressStatus ? ` (${sess.progressStatus})` : ''}
                    {sess.progressNote ? ` — ${sess.progressNote}` : ''}
                  </p>
                </article>
              ))
            )}
          </div>
        )}

        {/* 3D Body Map & Anatomical Documentation Tab */}
        {activeTab === 'bodymap' && (
          <div className="glass-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Interactive 3D Anatomical Pain & Rehab Map',
                    'خريطة الجسم ثلاثية الأبعاد لتوثيق الألم والتأهيل'
                  )}
                </h3>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    `Initial Complaint Markers (${initialAnnotations.length}) remain preserved separately from Session Follow-Ups (${sessionAnnotations.length}).`,
                    `تبقى علامات الشكوى المبدئية (${initialAnnotations.length}) محفوظة بشكل مستقل عن متابعات الجلسات (${sessionAnnotations.length}).`
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
                <button
                  type="button"
                  onClick={() => setEmrBodyMode('initial')}
                  className={`typo-btn typo-label rounded-lg px-2.5 py-1 transition-all ${
                    emrBodyMode === 'initial'
                      ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                      : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                  }`}
                >
                  {tx('Initial Complaint', 'الشكوى المبدئية')}
                </button>
                <button
                  type="button"
                  onClick={() => setEmrBodyMode('session')}
                  className={`typo-btn typo-label rounded-lg px-2.5 py-1 transition-all ${
                    emrBodyMode === 'session'
                      ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                      : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                  }`}
                >
                  {tx('Follow-Up Marker', 'علامة متابعة')}
                </button>
              </div>
            </div>
            <BodyModel3D
              modelId={selectedBodyModelId}
              patientId={selected.id}
              annotationType={emrBodyMode}
              painScore={selected.painBaselineVas}
              existingAnnotations={patientAnnotations}
              onSaveAnnotation={onSaveBodyAnnotation}
            />
          </div>
        )}

        {/* Clinical Notes Tab */}
        {activeTab === 'notes' && (
          <div className="glass-surface rounded-2xl p-5 space-y-5">
            <div className="space-y-3">
              {selected.clinicalNotes.map((cn) => (
                <article
                  key={cn.id}
                  className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                >
                  <div className="typo-helper flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {translateNoteType(cn.noteType, locale)} · {cn.author}
                    </span>
                    <div className="flex items-center gap-2 font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                      {cn.painScore !== undefined && (
                        <span className="ltr-isolate">VAS {cn.painScore}/10</span>
                      )}
                      <span className="ltr-isolate">{cn.date}</span>
                    </div>
                  </div>
                  <p className="typo-body text-[#101D31] dark:text-[#F4F6FA]">
                    {cn.content}
                  </p>
                </article>
              ))}
            </div>

            <form
              onSubmit={handleAddNote}
              className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/60 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/60"
            >
              <h4 className="typo-label flex items-center gap-1.5 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                <FileText className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
                <span>{tx('Add Clinical Note', 'إضافة ملاحظة سريرية')}</span>
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cn-type"
                    className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                  >
                    {tx('Note Type', 'نوع الملاحظة')}
                  </label>
                  <select
                    id="cn-type"
                    value={noteType}
                    onChange={(e) =>
                      setNoteType(
                        e.target.value as ClinicalProgressNote['noteType']
                      )
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    <option value="Progress Review">
                      {translateNoteType('Progress Review', locale)}
                    </option>
                    <option value="Session Note">
                      {translateNoteType('Session Note', locale)}
                    </option>
                    <option value="Initial Assessment">
                      {translateNoteType('Initial Assessment', locale)}
                    </option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="cn-vas"
                    className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                  >
                    {tx('Pain Score (VAS 0–10)', 'مؤشر الألم (VAS 0–10)')}
                  </label>
                  <input
                    id="cn-vas"
                    type="number"
                    dir="ltr"
                    min="0"
                    max="10"
                    value={noteVas}
                    onChange={(e) => setNoteVas(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="cn-content"
                  className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                >
                  {tx('Clinical Observations & Plan', 'الملاحظات السريرية والخطة')}
                </label>
                <textarea
                  id="cn-content"
                  rows={2}
                  value={noteContent}
                  onChange={(e) => {
                    setNoteContent(e.target.value);
                    setNoteError('');
                  }}
                  placeholder={tx(
                    'Document ROM gains, functional milestones, or home program updates...',
                    'وثّق تحسن المدى الحركي أو المراحل الوظيفية أو تحديثات التمارين المنزلية...'
                  )}
                  className="typo-control mt-1 w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 font-normal text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                {noteError && (
                  <p className="typo-helper mt-1 text-[#991B1B] dark:text-[#FCA5A5]">
                    {noteError}
                  </p>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="typo-btn typo-control h-9 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                >
                  {tx('Save Clinical Note', 'حفظ الملاحظة السريرية')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Medical Documents & Attachments Tab */}
        {activeTab === 'documents' && (
          <div className="glass-surface rounded-2xl p-5 space-y-5">
            {visibleDocuments.length === 0 ? (
              <div className="typo-helper rounded-xl border border-dashed border-[#DDE4EE] bg-[#F8F7F4]/70 py-8 text-center text-[#52637A] dark:border-white/12 dark:bg-[#0E1B2F]/60 dark:text-[#B8C4D5]">
                <FolderOpen className="mx-auto h-6 w-6 mb-2 opacity-60" />
                {tx(
                  'No medical referrals, MRI reports, or attachments uploaded yet.',
                  'لم يتم إرفاق تحويلات طبية أو تقارير أشعة بعد.'
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E6ECF4] dark:divide-white/8">
                {visibleDocuments.map((doc) => {
                  const matchedAtt = attachmentsByDocId[doc.id];
                  const imageUrl = matchedAtt?.dataUrl ?? doc.dataUrl;
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Paperclip className="mt-0.5 h-4 w-4 text-[#168C83] dark:text-[#75C5B4] shrink-0" />
                        <div className="min-w-0">
                          <p className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
                            {doc.title}
                          </p>
                          <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                            {translateDocCategory(doc.category, locale)} · {doc.notes}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {showBilling && imageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({
                                title: doc.title,
                                dataUrl: imageUrl,
                              })
                            }
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#294F7F]/30 bg-white px-2.5 text-[#294F7F] transition-colors hover:bg-[#F1F5FA] dark:border-[#294F7F]/50 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{tx('Preview Proof', 'معاينة الإثبات')}</span>
                          </button>
                        )}
                        <span className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
                          {doc.uploadedAt} · {doc.fileSize}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={handleAddDocument}
              className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/60 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/60"
            >
              <h4 className="typo-label flex items-center gap-1.5 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                <Plus className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
                <span>{tx('Attach Medical Document', 'إرفاق مستند طبي')}</span>
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="doc-title"
                    className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                  >
                    {tx('Document Title', 'عنوان المستند')}
                  </label>
                  <input
                    id="doc-title"
                    type="text"
                    value={docTitle}
                    onChange={(e) => {
                      setDocTitle(e.target.value);
                      setDocError('');
                    }}
                    placeholder={tx(
                      'e.g. Knee X-Ray Alignment Report',
                      'مثال: تقرير أشعة الركبة'
                    )}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="doc-cat"
                    className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                  >
                    {tx('Category', 'التصنيف')}
                  </label>
                  <select
                    id="doc-cat"
                    value={docCategory}
                    onChange={(e) =>
                      setDocCategory(e.target.value as MedicalDocument['category'])
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    <option value="Imaging / X-Ray">
                      {translateDocCategory('Imaging / X-Ray', locale)}
                    </option>
                    <option value="MRI Report">
                      {translateDocCategory('MRI Report', locale)}
                    </option>
                    <option value="Referral">
                      {translateDocCategory('Referral', locale)}
                    </option>
                    <option value="Consent Form">
                      {translateDocCategory('Consent Form', locale)}
                    </option>
                    <option value="Discharge Summary">
                      {translateDocCategory('Discharge Summary', locale)}
                    </option>
                  </select>
                </div>
              </div>
              <div>
                <label
                  htmlFor="doc-notes"
                  className="typo-label block text-[#52637A] dark:text-[#B8C4D5]"
                >
                  {tx('Summary / Findings', 'ملخص / نتائج التقرير')}
                </label>
                <input
                  id="doc-notes"
                  type="text"
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  placeholder={tx(
                    'Key clinical takeaway for treating physiotherapist',
                    'الملاحظات السريرية الأساسية لأخصائي العلاج الطبيعي'
                  )}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
              {docError && (
                <p className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">
                  {docError}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="typo-btn typo-control h-9 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                >
                  {tx('Attach to Record', 'إرفاق بالسجل')}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Create / Edit Versioned Treatment Plan Modal */}
      {planModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-editor-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E6ECF4] px-6 py-4 dark:border-white/10">
              <h2 id="plan-editor-title" className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {planModal.editingPlan
                  ? tx(
                      `Edit Treatment Plan (creates v${(planModal.editingPlan.currentVersion ?? 1) + 1})`,
                      `تعديل الخطة العلاجية (ينشئ v${(planModal.editingPlan.currentVersion ?? 1) + 1})`
                    )
                  : tx('Create Treatment Plan (v1)', 'إنشاء خطة علاجية (v1)')}
              </h2>
              <button
                type="button"
                onClick={() => setPlanModal({ open: false, editingPlan: null })}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handlePlanSubmit(e)} className="p-6 space-y-4">
              {planError && (
                <p
                  role="alert"
                  className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
                >
                  {planError}
                </p>
              )}

              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Plan Title *', 'عنوان الخطة *')}
                </label>
                <input
                  type="text"
                  data-testid="plan-title-input"
                  value={planForm.title}
                  onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Package / Protocol', 'الباقة / البروتوكول')}
                  </label>
                  <select
                    value={planForm.packageName}
                    onChange={(e) => setPlanForm({ ...planForm, packageName: e.target.value })}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    {EGP_TREATMENT_PACKAGES.map((pkg) => (
                      <option key={pkg.id} value={pkg.name}>
                        {translatePackageName(pkg.name, locale)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Total Sessions', 'إجمالي الجلسات')}
                  </label>
                  <input
                    type="number"
                    data-testid="plan-sessions-input"
                    dir="ltr"
                    min="1"
                    max="60"
                    value={planForm.totalSessions}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, totalSessions: e.target.value })
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Frequency', 'التكرار الأسبوعي')}
                  </label>
                  <input
                    type="text"
                    value={planForm.frequency}
                    onChange={(e) => setPlanForm({ ...planForm, frequency: e.target.value })}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>

                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Lead Therapist', 'الأخصائي المسؤول')}
                  </label>
                  <select
                    value={planForm.therapistId}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, therapistId: e.target.value })
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Rehabilitation Goals', 'أهداف التأهيل')}
                </label>
                <textarea
                  rows={2}
                  value={planForm.goals}
                  onChange={(e) => setPlanForm({ ...planForm, goals: e.target.value })}
                  className="typo-control mt-1 w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div>
                <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Planned Interventions', 'التدخلات العلاجية المخططة')}
                </label>
                <input
                  type="text"
                  value={planForm.plannedInterventions}
                  onChange={(e) =>
                    setPlanForm({ ...planForm, plannedInterventions: e.target.value })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              {planModal.editingPlan && (
                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#F4F6FA]">
                    {tx(
                      'Mandatory Change Summary (Audit Trail) *',
                      'ملخص التغيير الإلزامي (سجل المراجعة) *'
                    )}
                  </label>
                  <input
                    type="text"
                    data-testid="plan-change-summary-input"
                    value={planForm.changeSummary}
                    onChange={(e) => {
                      setPlanForm({ ...planForm, changeSummary: e.target.value });
                      setPlanError('');
                    }}
                    placeholder={tx(
                      'e.g. Extended plan by 1 session for lumbar endurance progression',
                      'مثال: تمديد الخطة بجلسة إضافية لتقوية تحمل الفقرات القطنية'
                    )}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E6ECF4] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setPlanModal({ open: false, editingPlan: null })}
                  className="typo-btn h-10 rounded-lg border border-[#DDE4EE] bg-white px-4 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  data-testid="save-plan-version-btn"
                  disabled={savingPlan}
                  className="typo-btn h-10 rounded-lg bg-[#168C83] px-4 typo-label text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
                >
                  {savingPlan
                    ? tx('Saving...', 'جارٍ الحفظ...')
                    : tx('Save Treatment Plan', 'حفظ الخطة العلاجية')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Immutable Treatment Plan Version History Modal */}
      {historyPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-history-modal-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-[#DDE4EE] bg-white/95 p-6 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[88vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6ECF4] pb-3 dark:border-white/10">
              <div>
                <h2 id="plan-history-modal-title" className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Treatment Plan Version History', 'سجل إصدارات الخطة العلاجية')}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {historyPlan.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPlan(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {historyVersions.length === 0 ? (
              <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <span className="typo-label font-mono-data font-bold text-[#168C83] dark:text-[#75C5B4]">
                  v{historyPlan.currentVersion ?? 1}
                </span>
                <p className="typo-body mt-1 font-medium text-[#101D31] dark:text-[#F4F6FA]">
                  {historyPlan.title}
                </p>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {historyPlan.totalSessions} {tx('sessions', 'جلسات')} · {historyPlan.goals}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {historyVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="typo-label font-mono-data rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 font-bold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                        v{ver.version}
                      </span>
                      <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                        {ver.updatedBy} · {ver.updatedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {ver.changeSummary}
                    </p>
                    <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                      <span className="font-mono-data">{ver.totalSessions}</span>{' '}
                      {tx('sessions', 'جلسات')} · {ver.frequency} · {ver.goals}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Proof Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#DDE4EE] bg-white/95 p-5 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6ECF4] dark:border-white/10">
              <h3 className="typo-section-title truncate text-[#101D31] dark:text-[#F4F6FA]">
                {previewImage.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label={tx('Close preview', 'إغلاق المعاينة')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 overflow-hidden rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <img
                src={previewImage.dataUrl}
                alt={previewImage.title}
                className="max-h-[420px] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
