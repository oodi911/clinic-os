import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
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
  Search,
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
  WeightMeasurement,
} from '../types/clinic';
import {
  canViewPatientBilling,
  canWriteClinicalRecords,
  getPatientTodaysSessions,
  getRemainingPlanSessions,
} from '../utils/clinicLogic';
import { formatCurrency } from '../utils/money';
import { isListNavigationKey, moveListIndex } from '../utils/listNavigation';
import { createEntityId } from '../utils/syncEngine';
import { EGP_TREATMENT_PACKAGES, TODAY_DATE } from '../data/clinicSeed';
import { getRegionLabel } from '../data/bodyModels';
const BodyModel3D = lazy(() =>
  import('./BodyModel3D').then((module) => ({ default: module.BodyModel3D }))
);
import { PatientWeightSection } from './PatientWeightSection';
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

const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface AttachmentDraft {
  name: string;
  size: number;
  mimeType: string;
  dataUrl: string;
}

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
  weightMeasurements?: WeightMeasurement[];
  onRecordWeight?: (input: {
    patientId: string;
    weightKg: number;
    recordedDate: string;
    notes?: string;
  }) => Promise<void>;
  onCorrectWeight?: (input: {
    patientId: string;
    weightId: string;
    weightKg: number;
    recordedDate: string;
    reason: string;
    notes?: string;
  }) => Promise<void>;
  onOpenSessionWorkspace?: (sessionId: string) => void;
  onOpenDoctorWorkspace?: (patientId: string) => void;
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
  weightMeasurements = [],
  onRecordWeight,
  onCorrectWeight,
  onOpenSessionWorkspace,
  onOpenDoctorWorkspace,
}: PatientsEmrViewProps) {
  const { locale, tx } = useI18n();
  const notDoc = tx('Not documented', 'غير موثق');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [activeDirectoryIndex, setActiveDirectoryIndex] = useState(-1);
  const directoryOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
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
  const [docFile, setDocFile] = useState<AttachmentDraft | null>(null);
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
  const canWriteClinical = canWriteClinicalRecords(currentRole);

  const filteredDirectory = patients.filter(
    (p) =>
      p.name.toLowerCase().includes(directoryQuery.toLowerCase()) ||
      p.patientCode.toLowerCase().includes(directoryQuery.toLowerCase()) ||
      p.diagnosis.toLowerCase().includes(directoryQuery.toLowerCase())
  );

  useEffect(() => {
    setActiveDirectoryIndex((current) =>
      current >= filteredDirectory.length ? -1 : current
    );
  }, [directoryQuery, filteredDirectory.length]);

  useEffect(() => {
    if (activeDirectoryIndex >= 0) {
      directoryOptionRefs.current[activeDirectoryIndex]?.scrollIntoView({
        block: 'nearest',
      });
    }
  }, [activeDirectoryIndex]);

  const handleDirectoryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && directoryQuery) {
      event.preventDefault();
      setDirectoryQuery('');
      setActiveDirectoryIndex(-1);
      return;
    }

    if (event.key === 'Enter' && activeDirectoryIndex >= 0) {
      const patient = filteredDirectory[activeDirectoryIndex];
      if (patient) {
        event.preventDefault();
        onSelectPatient(patient.id);
      }
      return;
    }

    if (!isListNavigationKey(event.key)) return;
    event.preventDefault();
    setActiveDirectoryIndex(
      moveListIndex(activeDirectoryIndex, filteredDirectory.length, event.key)
    );
  };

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

  const handleDocumentFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDocError('');
    const file = e.target.files?.[0];
    if (!file) {
      setDocFile(null);
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      setDocFile(null);
      setDocError(
        tx('File is too large (maximum 4 MB).', 'الملف كبير جداً (الحد الأقصى 4 ميغابايت).')
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocFile({
        name: file.name,
        size: file.size,
        mimeType: file.type,
        dataUrl: typeof reader.result === 'string' ? reader.result : '',
      });
    };
    reader.onerror = () => {
      setDocFile(null);
      setDocError(
        tx('Could not read the selected file.', 'تعذّر قراءة الملف المحدد.')
      );
    };
    reader.readAsDataURL(file);
  };

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setDocError(tx('Document title is required.', 'عنوان المستند مطلوب.'));
      return;
    }
    if (!docFile?.dataUrl) {
      setDocError(tx('Choose a file to attach.', 'اختر ملفاً لإرفاقه.'));
      return;
    }
    onAddDocument(selected.id, {
      id: createEntityId('doc'),
      title: docTitle.trim(),
      category: docCategory,
      uploadedAt: TODAY_DATE,
      fileSize: formatFileSize(docFile.size),
      mimeType: docFile.mimeType || undefined,
      dataUrl: docFile.dataUrl,
      notes:
        docNotes.trim() ||
        `${docFile.name} · ${tx(
          'Attached to physiotherapy chart.',
          'مرفق بملف العلاج الطبيعي.'
        )}`,
    });
    setDocTitle('');
    setDocNotes('');
    setDocFile(null);
    setDocError('');
    const fileInput = document.getElementById('doc-file') as HTMLInputElement | null;
    if (fileInput) fileInput.value = '';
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
        className="xl:col-span-4 rounded-xl border border-line bg-white dark:border-line dark:bg-surface overflow-hidden self-start"
      >
        <div className="border-b border-line p-4 space-y-3 dark:border-line">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="typo-section-title text-ink dark:text-ink">
                {tx(
                  `Patient Directory (${filteredDirectory.length})`,
                  `دليل المرضى (${filteredDirectory.length})`
                )}
              </h2>
              {directoryQuery ? (
                <p className="typo-helper mt-0.5 text-ink-muted dark:text-ink-muted">
                  {tx(
                    `${filteredDirectory.length} of ${patients.length} patients`,
                    `${filteredDirectory.length} من ${patients.length} مريض`
                  )}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onOpenRegisterPatient}
              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-white hover:bg-primary-hover"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{tx('Register', 'تسجيل')}</span>
            </button>
          </div>
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted dark:text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={filteredDirectory.length > 0}
              aria-controls="patient-directory-results"
              aria-activedescendant={
                activeDirectoryIndex >= 0
                  ? `patient-directory-option-${activeDirectoryIndex}`
                  : undefined
              }
              aria-label={tx('Filter patient directory', 'تصفية دليل المرضى')}
              value={directoryQuery}
              onChange={(e) => setDirectoryQuery(e.target.value)}
              onKeyDown={handleDirectoryKeyDown}
              placeholder={tx(
                'Filter by name, ID, or diagnosis...',
                'تصفية بالاسم أو رقم الملف أو التشخيص...'
              )}
              className="typo-control h-9 w-full rounded-lg border border-line bg-canvas ps-9 pe-9 font-normal text-ink dark:border-line dark:bg-canvas dark:text-ink"
            />
            {directoryQuery ? (
              <button
                type="button"
                onClick={() => {
                  setDirectoryQuery('');
                  setActiveDirectoryIndex(-1);
                }}
                aria-label={tx('Clear patient filter', 'مسح تصفية المرضى')}
                className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div
          id="patient-directory-results"
          role="listbox"
          aria-label={tx('Matching patients', 'المرضى المطابقون')}
          className="divide-y divide-line dark:divide-line max-h-[540px] overflow-y-auto"
        >
          {filteredDirectory.length === 0 ? (
            <p className="typo-helper px-4 py-8 text-center text-ink-muted dark:text-ink-muted">
              {tx('No matching patients.', 'لا يوجد مرضى مطابقون.')}
            </p>
          ) : null}
          {filteredDirectory.map((pat, index) => {
            const active = pat.id === selected.id;
            const highlighted = activeDirectoryIndex === index;
            return (
              <button
                key={pat.id}
                ref={(node) => {
                  directoryOptionRefs.current[index] = node;
                }}
                id={`patient-directory-option-${index}`}
                type="button"
                role="option"
                aria-selected={active}
                data-highlighted={highlighted ? 'true' : undefined}
                onMouseEnter={() => setActiveDirectoryIndex(index)}
                onClick={() => {
                  onSelectPatient(pat.id);
                  setActiveDirectoryIndex(-1);
                }}
                className={`typo-btn w-full px-4 py-3 text-start transition-colors ${
                  active
                    ? 'bg-success-bg/70 dark:bg-success-bg'
                    : highlighted
                      ? 'bg-canvas dark:bg-surface-elevated/60'
                      : 'hover:bg-canvas dark:hover:bg-surface-elevated/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="typo-body font-semibold text-ink dark:text-ink truncate">
                    {pat.name}
                  </span>
                  <span className="typo-label font-mono-data ltr-isolate text-primary dark:text-accent-text shrink-0">
                    {pat.patientCode}
                  </span>
                </div>
                <p className="typo-helper mt-0.5 text-ink-muted dark:text-ink-muted truncate">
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
        <div className="rounded-xl border border-line bg-white p-5 space-y-4 dark:border-line dark:bg-surface">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {selected.name}
                </h2>
                <span className="typo-label font-mono-data ltr-isolate rounded border border-line-strong bg-success-bg px-2 py-0.5 font-semibold text-accent-text dark:bg-success-bg dark:text-accent-text">
                  {selected.patientCode}
                </span>
              </div>
              <div className="typo-helper mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink-muted dark:text-ink-muted">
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

              <div className="typo-helper mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-3 text-ink-muted dark:text-ink-muted">
                <div>
                  <strong>{tx('Occupation:', 'المهنة:')}</strong>{' '}
                  {selected.occupation || notDoc}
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

              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                <strong>{tx('Address:', 'العنوان:')}</strong>{' '}
                <span dir="auto" className="inline-block">
                  {selected.address || notDoc}
                </span>
              </p>

              {/* Clinical Workflow Continuity Actions */}
              {canWriteClinical && (onOpenDoctorWorkspace || (onOpenSessionWorkspace && patientSessions[0])) && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {onOpenDoctorWorkspace && (
                    <button
                      type="button"
                      data-testid="emr-open-doctor-workspace-btn"
                      onClick={() => onOpenDoctorWorkspace(selected.id)}
                      className="typo-btn typo-label inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      <span>{tx('Open in Doctor Workspace', 'فتح في مساحة الطبيب')}</span>
                    </button>
                  )}
                  {onOpenSessionWorkspace && patientSessions[0] && (
                    <button
                      type="button"
                      data-testid="emr-open-latest-session-btn"
                      onClick={() => onOpenSessionWorkspace(patientSessions[0].id)}
                      className="typo-btn typo-label inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-ink hover:bg-canvas dark:bg-surface"
                    >
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      <span>
                        {patientSessions[0].status === 'completed'
                          ? tx('View Latest Session', 'عرض آخر جلسة')
                          : tx('Document Latest Session', 'توثيق آخر جلسة')}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {selected.precautions.length > 0 && (
              <div className="typo-label rounded-lg border border-warning-line bg-warning-bg px-3 py-2 font-normal text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning">
                <span className="font-semibold">{tx('Precautions:', 'احتياطات سريرية:')} </span>
                <span dir="auto">{selected.precautions.join(' · ')}</span>
              </div>
            )}
          </div>

          {/* Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-t border-line pt-3 dark:border-line">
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
                className={`typo-btn typo-label inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted'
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
          className="rounded-xl border border-line-strong bg-white p-5 space-y-3 dark:border-line dark:bg-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary dark:text-accent-text" />
              <h3 className="typo-section-title text-ink dark:text-ink">
                {tx(
                  `Today's Treatment Sessions (${todaysSessions.length})`,
                  `جلسات العلاج اليوم (${todaysSessions.length})`
                )}
              </h3>
            </div>
            <span className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
              {TODAY_DATE}
            </span>
          </div>

          {todaysSessions.length === 0 ? (
            <p className="typo-helper rounded-lg border border-dashed border-line px-4 py-3 text-ink-muted dark:border-line dark:text-ink-muted">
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
                    className="rounded-xl border border-line bg-canvas p-4 space-y-2.5 dark:border-line dark:bg-canvas"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="typo-label font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
                          {sess.startTime}
                          {sess.endTime ? `–${sess.endTime}` : ''}
                        </span>
                        <StatusBadge status={sess.status} />
                        <span className="typo-helper text-ink-muted dark:text-ink-muted">
                          {translateRoom(sess.room, locale)} (
                          {translateVisitType(sess.visitType, locale)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="typo-label font-mono-data text-primary dark:text-accent-text">
                          {tx('VAS:', 'مؤشر الألم:')}{' '}
                          <span className="ltr-isolate">{sess.painScoreBefore}/10</span>
                          {sess.painScoreAfter !== undefined
                            ? ` → ${sess.painScoreAfter}/10`
                            : ''}
                        </span>
                        {canWriteClinical && onOpenSessionWorkspace && (
                          <button
                            type="button"
                            onClick={() => onOpenSessionWorkspace(sess.id)}
                            className="typo-btn typo-helper rounded-md border border-line bg-white px-2 py-1 font-medium text-primary hover:border-primary dark:bg-surface"
                          >
                            {sess.status === 'completed'
                              ? tx('View Note', 'عرض التوثيق')
                              : tx('Document', 'توثيق')}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="typo-helper text-ink-muted dark:text-ink-muted">
                      <strong>{tx('Treating Physiotherapist:', 'الأخصائي المعالج:')}</strong>{' '}
                      {therapist?.name ?? tx('Assigned PT', 'أخصائي معيّن')}
                    </div>

                    <p className="typo-body text-ink dark:text-ink">
                      <strong>{tx('Clinical Notes / Treatment:', 'التوثيق العلاجي:')}</strong>{' '}
                      {sess.treatmentDetails}
                      {sess.therapistNotes ? ` — ${sess.therapistNotes}` : ''}
                    </p>

                    {uniqueRegionIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="typo-helper font-medium text-accent-text dark:text-accent-text">
                          {tx('Treated 3D Areas:', 'المناطق التشريحية:')}
                        </span>
                        {uniqueRegionIds.map((rid) => (
                          <span
                            key={rid}
                            className="typo-helper rounded border border-line-strong bg-success-bg px-2 py-0.5 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text"
                          >
                            {getRegionLabel(rid, locale)}
                          </span>
                        ))}
                      </div>
                    )}

                    {showBilling && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 dark:border-line">
                        <div className="typo-helper text-ink-muted dark:text-ink-muted">
                          {linkedInvoice ? (
                            <>
                              <span className="font-mono-data ltr-isolate font-semibold text-ink dark:text-ink">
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
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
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
            <div className="rounded-xl border border-line bg-white p-5 space-y-4 dark:border-line dark:bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 dark:border-line">
                <h3 className="typo-section-title text-ink dark:text-ink">
                  {tx('Clinical Intake Summary', 'ملخص التقييم السريري المبدئي')}
                </h3>
                <span className="typo-label font-mono-data rounded bg-success-bg px-2.5 py-0.5 font-semibold text-accent-text dark:bg-success-bg dark:text-accent-text">
                  {tx('Pain Baseline VAS:', 'الألم المبدئي:')}{' '}
                  {selected.painBaselineVas !== undefined
                    ? `${selected.painBaselineVas}/10`
                    : notDoc}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx('Initial Diagnosis', 'التشخيص الأساسي')}
                  </h4>
                  <p
                    dir="auto"
                    className="typo-body mt-1 font-medium text-ink dark:text-ink"
                  >
                    {selected.diagnosis || notDoc}
                  </p>
                </div>

                <div>
                  <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx('Preserved Initial 3D Regions', 'مناطق الشكوى المبدئية المحفوظة (3D)')}
                  </h4>
                  {initialRegions.length === 0 ? (
                    <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                      {notDoc}
                    </p>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {initialRegions.map((rid) => (
                        <span
                          key={rid}
                          className="typo-helper rounded border border-line-strong bg-success-bg px-2 py-0.5 text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text"
                        >
                          {getRegionLabel(rid, locale)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Structured Medical History */}
              <div className="border-t border-line pt-3 space-y-2 dark:border-line">
                <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                  {tx('Structured Medical History', 'التاريخ الطبي المهيكل')}
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 typo-helper text-ink dark:text-ink">
                  <div>
                    <strong className="text-ink-muted dark:text-ink-muted">
                      {tx('Chronic Conditions:', 'الأمراض المزمنة:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.chronicDiseases?.length
                      ? selected.structuredMedicalHistory.chronicDiseases.join(', ')
                      : tx('None documented', 'لا يوجد موثق')}
                  </div>
                  <div>
                    <strong className="text-ink-muted dark:text-ink-muted">
                      {tx('Medications:', 'الأدوية الحالية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.medications || notDoc}
                  </div>
                  <div>
                    <strong className="text-ink-muted dark:text-ink-muted">
                      {tx('Allergies:', 'الحساسية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.allergies || notDoc}
                  </div>
                  <div>
                    <strong className="text-ink-muted dark:text-ink-muted">
                      {tx('Surgeries:', 'العمليات الجراحية:')}{' '}
                    </strong>
                    {selected.structuredMedicalHistory?.surgeries || notDoc}
                  </div>
                </div>
                {selected.medicalHistory && (
                  <p dir="auto" className="typo-helper text-ink-muted dark:text-ink-muted">
                    {selected.medicalHistory}
                  </p>
                )}
              </div>

              {/* Editable Chief Complaint */}
              <div className="border-t border-line pt-3 dark:border-line">
                <div className="flex items-center justify-between">
                  <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx('Chief Complaint & History of Present Illness', 'الشكوى الرئيسية وتاريخ المرض الحالي')}
                  </h4>
                  {canWriteClinical && (
                    <button
                      type="button"
                      data-testid="edit-chief-complaint-btn"
                      onClick={() => {
                        setComplaintDraft(
                          selected.chiefComplaint ?? { complaint: selected.diagnosis }
                        );
                        setEditingComplaint((v) => !v);
                      }}
                      className="typo-btn typo-label text-primary hover:underline dark:text-accent-text"
                    >
                      {editingComplaint
                        ? tx('Cancel', 'إلغاء')
                        : tx('Edit Complaint', 'تعديل الشكوى')}
                    </button>
                  )}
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
                      className="typo-control h-9 w-full rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-canvas"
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
                        className="typo-control h-9 w-full rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-canvas"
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
                        className="typo-control h-9 w-full rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-canvas"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="save-chief-complaint-btn"
                      disabled={savingPatient}
                      onClick={() => void handleSaveChiefComplaint()}
                      className="typo-btn typo-label h-9 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                    >
                      {tx('Save Complaint', 'حفظ الشكوى')}
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 space-y-1 typo-body text-ink dark:text-ink">
                    <p dir="auto">{selected.chiefComplaint?.complaint || notDoc}</p>
                    {(selected.chiefComplaint?.aggravatingFactors ||
                      selected.chiefComplaint?.relievingFactors) && (
                      <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
              <div className="border-t border-line pt-3 dark:border-line">
                <div className="flex items-center justify-between">
                  <h4 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                    {tx(
                      'Initial Physiotherapy Assessment',
                      'التقييم المبدئي للعلاج الطبيعي'
                    )}
                  </h4>
                  {canWriteClinical && (
                    <button
                      type="button"
                      onClick={() => {
                        setAssessmentDraft(selected.initialAssessment);
                        setEditingAssessment((v) => !v);
                      }}
                      className="typo-btn typo-label text-primary hover:underline dark:text-accent-text"
                    >
                      {editingAssessment
                        ? tx('Cancel', 'إلغاء')
                        : tx('Edit Assessment', 'تعديل التقييم')}
                    </button>
                  )}
                </div>
                {editingAssessment ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={3}
                      value={assessmentDraft}
                      onChange={(e) => setAssessmentDraft(e.target.value)}
                      className="typo-control w-full rounded-lg border border-line bg-white p-2.5 font-normal text-ink dark:border-line dark:bg-canvas dark:text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateInitialAssessment(selected.id, assessmentDraft);
                        setEditingAssessment(false);
                      }}
                      className="typo-btn typo-label h-9 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                    >
                      {tx('Save Assessment', 'حفظ التقييم')}
                    </button>
                  </div>
                ) : (
                  <p
                    dir="auto"
                    className="typo-body mt-1 text-ink dark:text-ink"
                  >
                    {selected.initialAssessment || notDoc}
                  </p>
                )}
              </div>
            </div>

            {/* Patient Weight Tracking & Chronological History (Authorized Clinical Roles Only) */}
            {canWriteClinical && onRecordWeight && onCorrectWeight && (
              <PatientWeightSection
                patientId={selected.id}
                measurements={weightMeasurements}
                canWrite={canWriteClinical}
                onRecordWeight={onRecordWeight}
                onCorrectWeight={onCorrectWeight}
              />
            )}

            {/* Active Treatment Plans with Versioned History */}
            <div className="rounded-xl border border-line bg-white p-5 space-y-4 dark:border-line dark:bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Treatment Plans & Package Progress',
                    'خطط العلاج وتقدم الباقات'
                  )}
                </h3>
                {canWriteClinical && (
                  <button
                    type="button"
                    data-testid="new-treatment-plan-btn"
                    onClick={handleOpenNewPlanModal}
                    className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{tx('New Plan', 'خطة جديدة')}</span>
                  </button>
                )}
              </div>

              {patientPlans.length === 0 ? (
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                        className="rounded-xl border border-line bg-canvas p-4 space-y-2.5 dark:border-line dark:bg-canvas"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="typo-body font-semibold text-ink dark:text-ink">
                                {pl.title}
                              </p>
                              <span className="typo-label font-mono-data rounded bg-violet-bg px-1.5 py-0.5 font-semibold text-violet-accent dark:bg-violet-bg/40 dark:text-violet-accent">
                                v{pl.currentVersion ?? 1}
                              </span>
                            </div>
                            <p className="typo-helper text-ink-muted dark:text-ink-muted">
                              {translatePackageName(pl.packageName, locale)} · {pl.frequency ?? '3x weekly'} ·{' '}
                              {tx('Lead:', 'المشرف:')} {therapistsById[pl.therapistId]?.name}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="typo-label font-mono-data rounded bg-success-bg px-2.5 py-1 font-semibold text-accent-text dark:bg-success-bg dark:text-accent-text">
                              {tx(
                                `${stats.remainingCount} of ${pl.totalSessions} remaining`,
                                `متبقي ${stats.remainingCount} من ${pl.totalSessions}`
                              )}
                            </span>
                            {canWriteClinical && (
                              <button
                                type="button"
                                data-testid={`edit-plan-btn-${pl.id}`}
                                onClick={() => handleOpenEditPlanModal(pl)}
                                className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-ink hover:border-primary dark:border-line dark:bg-surface dark:text-ink"
                              >
                                <Edit3 className="h-3.5 w-3.5 text-primary" />
                                <span>{tx('Edit Plan', 'تعديل الخطة')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`plan-history-btn-${pl.id}`}
                              onClick={() => setHistoryPlan(pl)}
                              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-ink hover:border-primary dark:border-line dark:bg-surface dark:text-ink"
                            >
                              <History className="h-3.5 w-3.5 text-primary" />
                              <span>
                                {tx(`History (${verCount || 1})`, `السجل (${verCount || 1})`)}
                              </span>
                            </button>
                          </div>
                        </div>

                        <p className="typo-helper text-ink dark:text-ink">
                          <strong>{tx('Goals:', 'الأهداف:')}</strong>{' '}
                          <span dir="auto" className="inline-block">
                            {pl.goals}
                          </span>
                        </p>
                        {pl.plannedInterventions && (
                          <p className="typo-helper text-ink-muted dark:text-ink-muted">
                            <strong>{tx('Interventions:', 'التدخلات العلاجية:')}</strong>{' '}
                            {pl.plannedInterventions}
                          </p>
                        )}
                        <div className="h-2 w-full rounded-full bg-line dark:bg-line overflow-hidden">
                          <div
                            className="h-full bg-primary dark:bg-accent-text"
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
            <div className="rounded-xl border border-line bg-white p-5 dark:border-line dark:bg-surface">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="typo-section-title text-ink dark:text-ink">
                    {tx(
                      'Pain Score Progress (VAS 0–10)',
                      'تطور مؤشر الألم (VAS 0–10)'
                    )}
                  </h3>
                  <p className="typo-helper text-ink-muted dark:text-ink-muted">
                    {tx(
                      'Lower scores indicate pain reduction across treatment milestones',
                      'تشير القيم الأقل إلى انخفاض الألم عبر مراحل الخطة العلاجية'
                    )}
                  </p>
                </div>
              </div>
              {vasSeries.length === 0 ? (
                <p className="typo-helper py-4 text-ink-muted dark:text-ink-muted">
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
                      className="text-ink-faint dark:text-ink-faint"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1="16"
                      y1={chartH - 22}
                      x2={chartW - 16}
                      y2={chartH - 22}
                      stroke="currentColor"
                      className="text-ink-faint dark:text-ink-faint"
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
                            className="fill-ink dark:fill-ink text-[12px] font-mono-data font-semibold"
                          >
                            {pt.score}/10
                          </text>
                          <text
                            x={x}
                            y={chartH - 4}
                            textAnchor="middle"
                            className="fill-ink-muted dark:fill-ink-muted text-[12px] font-mono-data"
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
          <div className="rounded-xl border border-line bg-white p-5 space-y-3 dark:border-line dark:bg-surface">
            <h3 className="typo-section-title text-ink dark:text-ink">
              {tx('Treatment Session History', 'سجل جلسات العلاج')}
            </h3>
            {patientSessions.length === 0 ? (
              <p className="typo-helper py-6 text-center text-ink-muted dark:text-ink-muted">
                {tx(
                  'No sessions recorded for this patient yet.',
                  'لم يتم تسجيل جلسات علاجية لهذا المريض بعد.'
                )}
              </p>
            ) : (
              patientSessions.map((sess) => (
                <article
                  key={sess.id}
                  className="rounded-xl border border-line bg-canvas p-4 space-y-2 dark:border-line dark:bg-canvas"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="typo-label font-mono-data font-semibold text-ink dark:text-ink">
                      <span className="ltr-isolate">{sess.date}</span> ·{' '}
                      <span className="ltr-isolate">{sess.startTime}</span> ·{' '}
                      {translateRoom(sess.room, locale)}
                    </span>
                    <span className="typo-label font-mono-data text-primary dark:text-accent-text">
                      {tx('VAS Before:', 'VAS قبل:')}{' '}
                      <span className="ltr-isolate">{sess.painScoreBefore}/10</span>
                      {sess.painScoreAfter !== undefined
                        ? ` → ${tx('After:', 'بعد:')} ${sess.painScoreAfter}/10`
                        : ''}
                    </span>
                  </div>
                  <p className="typo-body text-ink dark:text-ink">
                    <strong>{tx('Treatment:', 'الإجراء العلاجي:')}</strong> {sess.treatmentDetails}
                  </p>
                  <p className="typo-helper text-ink-muted dark:text-ink-muted">
                    <strong>{tx('Progress:', 'التقدم:')}</strong> {sess.patientProgress}
                    {sess.progressStatus ? ` (${sess.progressStatus})` : ''}
                    {sess.progressNote ? ` — ${sess.progressNote}` : ''}
                  </p>
                  {(sess.documentedBy || sess.documentedAt) ? (
                    <p className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                      {tx('Documented by', 'وثّقه')}{' '}
                      {sess.documentedBy ?? tx('Clinical staff', 'طاقم سريري')}
                      {sess.documentedAt ? ` · ${sess.documentedAt.slice(0, 16).replace('T', ' ')}` : ''}
                    </p>
                  ) : null}
                </article>
              ))
            )}
          </div>
        )}

        {/* 3D Body Map & Anatomical Documentation Tab */}
        {activeTab === 'bodymap' && (
          <div className="rounded-xl border border-line bg-white p-5 space-y-4 dark:border-line dark:bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Interactive 3D Anatomical Pain & Rehab Map',
                    'خريطة الجسم ثلاثية الأبعاد لتوثيق الألم والتأهيل'
                  )}
                </h3>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {tx(
                    `Initial Complaint Markers (${initialAnnotations.length}) remain preserved separately from Session Follow-Ups (${sessionAnnotations.length}).`,
                    `تبقى علامات الشكوى المبدئية (${initialAnnotations.length}) محفوظة بشكل مستقل عن متابعات الجلسات (${sessionAnnotations.length}).`
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
                <button
                  type="button"
                  onClick={() => setEmrBodyMode('initial')}
                  className={`typo-btn typo-label rounded px-2.5 py-1 ${
                    emrBodyMode === 'initial'
                      ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                      : 'text-ink-muted'
                  }`}
                >
                  {tx('Initial Complaint', 'الشكوى المبدئية')}
                </button>
                <button
                  type="button"
                  onClick={() => setEmrBodyMode('session')}
                  className={`typo-btn typo-label rounded px-2.5 py-1 ${
                    emrBodyMode === 'session'
                      ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                      : 'text-ink-muted'
                  }`}
                >
                  {tx('Follow-Up Marker', 'علامة متابعة')}
                </button>
              </div>
            </div>
            <Suspense fallback={<div className="grid min-h-[320px] place-items-center rounded-xl border border-line bg-canvas typo-helper text-ink-muted dark:border-line dark:bg-canvas">{tx('Loading 3D body map…', 'جارٍ تحميل خريطة الجسم ثلاثية الأبعاد…')}</div>}>
            <BodyModel3D
              modelId={selectedBodyModelId}
              patientId={selected.id}
              annotationType={emrBodyMode}
              painScore={selected.painBaselineVas}
              existingAnnotations={patientAnnotations}
              onSaveAnnotation={onSaveBodyAnnotation}
              readOnly={!canWriteClinical}
            />
            </Suspense>
          </div>
        )}

        {/* Clinical Notes Tab */}
        {activeTab === 'notes' && (
          <div className="rounded-xl border border-line bg-white p-5 space-y-5 dark:border-line dark:bg-surface">
            <div className="space-y-3">
              {selected.clinicalNotes.map((cn) => (
                <article
                  key={cn.id}
                  className="rounded-xl border border-line bg-canvas p-4 space-y-1.5 dark:border-line dark:bg-canvas"
                >
                  <div className="typo-helper flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink dark:text-ink">
                      {translateNoteType(cn.noteType, locale)} · {cn.author}
                    </span>
                    <div className="flex items-center gap-2 font-mono-data text-ink-muted dark:text-ink-muted">
                      {cn.painScore !== undefined && (
                        <span className="ltr-isolate">VAS {cn.painScore}/10</span>
                      )}
                      <span className="ltr-isolate">{cn.date}</span>
                    </div>
                  </div>
                  <p className="typo-body text-ink dark:text-ink">
                    {cn.content}
                  </p>
                </article>
              ))}
            </div>

            {canWriteClinical && (
            <form
              onSubmit={handleAddNote}
              className="rounded-xl border border-line p-4 space-y-3 dark:border-line"
            >
              <h4 className="typo-label flex items-center gap-1.5 font-semibold text-ink dark:text-ink">
                <FileText className="h-3.5 w-3.5 text-primary" />
                <span>{tx('Add Clinical Note', 'إضافة ملاحظة سريرية')}</span>
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cn-type"
                    className="typo-label block text-ink-muted dark:text-ink-muted"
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
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-canvas dark:text-ink"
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
                    className="typo-label block text-ink-muted dark:text-ink-muted"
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
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 font-mono-data text-ink dark:border-line dark:bg-canvas dark:text-ink"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="cn-content"
                  className="typo-label block text-ink-muted dark:text-ink-muted"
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
                  className="typo-control mt-1 w-full rounded-lg border border-line bg-white p-2.5 font-normal text-ink dark:border-line dark:bg-canvas dark:text-ink"
                />
                {noteError && (
                  <p className="typo-helper mt-1 text-danger dark:text-danger">
                    {noteError}
                  </p>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="typo-btn typo-control h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
                >
                  {tx('Save Clinical Note', 'حفظ الملاحظة السريرية')}
                </button>
              </div>
            </form>
            )}
          </div>
        )}

        {/* Medical Documents & Attachments Tab */}
        {activeTab === 'documents' && (
          <div className="rounded-xl border border-line bg-white p-5 space-y-5 dark:border-line dark:bg-surface">
            {visibleDocuments.length === 0 ? (
              <div className="typo-helper py-6 text-center text-ink-muted dark:text-ink-muted">
                <FolderOpen className="mx-auto h-6 w-6 mb-2 opacity-60" />
                {tx(
                  'No medical referrals, MRI reports, or attachments uploaded yet.',
                  'لم يتم إرفاق تحويلات طبية أو تقارير أشعة بعد.'
                )}
              </div>
            ) : (
              <div className="divide-y divide-line dark:divide-line">
                {visibleDocuments.map((doc) => {
                  const matchedAtt = attachmentsByDocId[doc.id];
                  const imageUrl = matchedAtt?.dataUrl ?? doc.dataUrl;
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Paperclip className="mt-0.5 h-4 w-4 text-primary dark:text-accent-text shrink-0" />
                        <div className="min-w-0">
                          <p className="typo-body font-medium text-ink dark:text-ink">
                            {doc.title}
                          </p>
                          <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                            className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-primary px-2.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{tx('Preview Proof', 'معاينة الإثبات')}</span>
                          </button>
                        )}
                        <span className="typo-helper font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                          {doc.uploadedAt} · {doc.fileSize}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {canWriteClinical && (
            <form
              onSubmit={handleAddDocument}
              className="rounded-xl border border-line p-4 space-y-3 dark:border-line"
            >
              <h4 className="typo-label flex items-center gap-1.5 font-semibold text-ink dark:text-ink">
                <Plus className="h-3.5 w-3.5 text-primary" />
                <span>{tx('Attach Medical Document', 'إرفاق مستند طبي')}</span>
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="doc-title"
                    className="typo-label block text-ink-muted dark:text-ink-muted"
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
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="doc-cat"
                    className="typo-label block text-ink-muted dark:text-ink-muted"
                  >
                    {tx('Category', 'التصنيف')}
                  </label>
                  <select
                    id="doc-cat"
                    value={docCategory}
                    onChange={(e) =>
                      setDocCategory(e.target.value as MedicalDocument['category'])
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-canvas dark:text-ink"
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
                  htmlFor="doc-file"
                  className="typo-label block text-ink-muted dark:text-ink-muted"
                >
                  {tx('Document File', 'ملف المستند')}
                </label>
                <input
                  id="doc-file"
                  type="file"
                  accept="image/*,application/pdf,.doc,.docx,.txt"
                  onChange={handleDocumentFileChange}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                />
                {docFile && (
                  <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                    {docFile.name} · {formatFileSize(docFile.size)}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor="doc-notes"
                  className="typo-label block text-ink-muted dark:text-ink-muted"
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
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-2.5 text-ink dark:border-line dark:bg-canvas dark:text-ink"
                />
              </div>
              {docError && (
                <p className="typo-helper text-danger dark:text-danger">
                  {docError}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="typo-btn typo-control h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover"
                >
                  {tx('Attach to Record', 'إرفاق بالسجل')}
                </button>
              </div>
            </form>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Versioned Treatment Plan Modal */}
      {planModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-editor-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-line/15 bg-white shadow-xl dark:border-line dark:bg-surface-elevated max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
              <h2 id="plan-editor-title" className="typo-section-title">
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
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handlePlanSubmit(e)} className="p-6 space-y-4">
              {planError && (
                <p
                  role="alert"
                  className="rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger"
                >
                  {planError}
                </p>
              )}

              <div>
                <label className="typo-label block text-ink dark:text-ink">
                  {tx('Plan Title *', 'عنوان الخطة *')}
                </label>
                <input
                  type="text"
                  data-testid="plan-title-input"
                  value={planForm.title}
                  onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="typo-label block text-ink dark:text-ink">
                    {tx('Package / Protocol', 'الباقة / البروتوكول')}
                  </label>
                  <select
                    value={planForm.packageName}
                    onChange={(e) => setPlanForm({ ...planForm, packageName: e.target.value })}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                  >
                    {EGP_TREATMENT_PACKAGES.map((pkg) => (
                      <option key={pkg.id} value={pkg.name}>
                        {translatePackageName(pkg.name, locale)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="typo-label block text-ink dark:text-ink">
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
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data dark:border-line dark:bg-surface"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="typo-label block text-ink dark:text-ink">
                    {tx('Frequency', 'التكرار الأسبوعي')}
                  </label>
                  <input
                    type="text"
                    value={planForm.frequency}
                    onChange={(e) => setPlanForm({ ...planForm, frequency: e.target.value })}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                  />
                </div>

                <div>
                  <label className="typo-label block text-ink dark:text-ink">
                    {tx('Lead Therapist', 'الأخصائي المسؤول')}
                  </label>
                  <select
                    value={planForm.therapistId}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, therapistId: e.target.value })
                    }
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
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
                <label className="typo-label block text-ink dark:text-ink">
                  {tx('Rehabilitation Goals', 'أهداف التأهيل')}
                </label>
                <textarea
                  rows={2}
                  value={planForm.goals}
                  onChange={(e) => setPlanForm({ ...planForm, goals: e.target.value })}
                  className="typo-control mt-1 w-full rounded-lg border border-line bg-white p-2.5 dark:border-line dark:bg-surface"
                />
              </div>

              <div>
                <label className="typo-label block text-ink dark:text-ink">
                  {tx('Planned Interventions', 'التدخلات العلاجية المخططة')}
                </label>
                <input
                  type="text"
                  value={planForm.plannedInterventions}
                  onChange={(e) =>
                    setPlanForm({ ...planForm, plannedInterventions: e.target.value })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                />
              </div>

              {planModal.editingPlan && (
                <div>
                  <label className="typo-label block text-ink dark:text-ink">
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
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-surface"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-line dark:border-line">
                <button
                  type="button"
                  onClick={() => setPlanModal({ open: false, editingPlan: null })}
                  className="typo-btn h-10 rounded-lg border border-line px-4 typo-label dark:border-line"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  data-testid="save-plan-version-btn"
                  disabled={savingPlan}
                  className="typo-btn h-10 rounded-lg bg-primary px-4 typo-label text-white hover:bg-primary-hover disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-history-modal-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-line bg-white p-6 shadow-xl dark:border-line dark:bg-surface max-h-[88vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3 dark:border-line">
              <div>
                <h2 id="plan-history-modal-title" className="typo-section-title">
                  {tx('Treatment Plan Version History', 'سجل إصدارات الخطة العلاجية')}
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {historyPlan.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPlan(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {historyVersions.length === 0 ? (
              <div className="rounded-xl border border-line bg-canvas p-4 dark:border-line dark:bg-canvas">
                <span className="typo-label font-mono-data font-bold text-primary">
                  v{historyPlan.currentVersion ?? 1}
                </span>
                <p className="typo-body mt-1 font-medium">{historyPlan.title}</p>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {historyPlan.totalSessions} {tx('sessions', 'جلسات')} · {historyPlan.goals}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {historyVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="rounded-xl border border-line bg-canvas p-4 space-y-1.5 dark:border-line dark:bg-canvas"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="typo-label font-mono-data rounded bg-success-bg px-2 py-0.5 font-bold text-accent-text dark:bg-success-bg dark:text-accent-text">
                        v{ver.version}
                      </span>
                      <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
                        {ver.updatedBy} · {ver.updatedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="typo-body font-semibold text-ink dark:text-ink">
                      {ver.changeSummary}
                    </p>
                    <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-line bg-white p-5 shadow-xl dark:border-line dark:bg-surface">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line dark:border-line">
              <h3 className="typo-section-title truncate">{previewImage.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label={tx('Close preview', 'إغلاق المعاينة')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line dark:border-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-canvas dark:border-line dark:bg-canvas">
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
