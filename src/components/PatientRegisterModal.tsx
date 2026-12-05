import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileHeart,
  RotateCcw,
  Stethoscope,
  User,
  X,
} from 'lucide-react';
import {
  Appointment,
  BodyAnatomicalRegionId,
  BodyModelId,
  BodyViewOrientation,
  Patient,
  PatientRegistrationPayload,
  Therapist,
  TreatmentRoom,
  VisitType,
} from '../types/clinic';
import {
  calculateAgeFromDob,
  detectAppointmentConflict,
} from '../utils/clinicLogic';
import { EGP_TREATMENT_PACKAGES, TODAY_DATE } from '../data/clinicSeed';
import { createEntityId } from '../utils/syncEngine';
import { formatCurrency } from '../utils/money';
import { useI18n } from '../i18n/I18nContext';
import {
  getTherapistStatusHelper,
  translatePackageName,
  translateRoom,
  translateTherapistLiveStatus,
  translateVisitType,
} from '../i18n/translations';
import { BodyModel3D } from './BodyModel3D';
import { getRegionLabel } from '../data/bodyModels';
import {
  decryptSensitiveJson,
  EncryptedEnvelope,
  encryptSensitiveJson,
  getOrCreateLocalMasterKey,
} from '../security/localCrypto';

const DRAFT_STORAGE_KEY = 'clinic_os_intake_draft_v1';

const CHRONIC_DISEASE_OPTIONS = [
  { id: 'diabetes', en: 'Diabetes Mellitus', ar: 'داء السكري' },
  { id: 'hypertension', en: 'Hypertension', ar: 'ارتفاع ضغط الدم' },
  { id: 'asthma', en: 'Asthma / Respiratory', ar: 'الربو / أمراض الجهاز التنفسي' },
  { id: 'cardiac', en: 'Cardiac Condition', ar: 'أمراض القلب' },
  { id: 'arthritis', en: 'Arthritis / Osteoporosis', ar: 'التهاب المفاصل / هشاشة العظام' },
  { id: 'thyroid', en: 'Thyroid Disorder', ar: 'اضطراب الغدة الدرقية' },
  { id: 'neuro', en: 'Neurological Condition', ar: 'حالة عصبية' },
  { id: 'ortho_surgery', en: 'Previous Orthopedic Surgery', ar: 'جراحة عظام سابقة' },
] as const;

interface PatientRegisterModalProps {
  open: boolean;
  mode: 'quick' | 'walk-in';
  onClose: () => void;
  therapists: Therapist[];
  appointments: Appointment[];
  selectedBodyModelId: BodyModelId;
  enableLifestyleIntake: boolean;
  onRegister: (payload: PatientRegistrationPayload) => void;
}

export function PatientRegisterModal({
  open,
  mode,
  onClose,
  therapists,
  appointments,
  selectedBodyModelId,
  enableLifestyleIntake,
  onRegister,
}: PatientRegisterModalProps) {
  const { locale, tx } = useI18n();
  const isAr = locale === 'ar';

  const [step, setStep] = useState<number>(1);
  const [generatedCode, setGeneratedCode] = useState(
    () => `PT-${Math.floor(10500 + Math.random() * 89000)}`
  );

  // Step 1: Personal Info
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<'F' | 'M' | 'X'>('M');
  const [heightCm, setHeightCm] = useState('');
  const [phone, setPhone] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [occupation, setOccupation] = useState('');
  const [maritalStatus, setMaritalStatus] = useState('');
  const [address, setAddress] = useState('');
  const [registeredAt, setRegisteredAt] = useState(TODAY_DATE);

  // Step 2: Medical History (ALL checkboxes unchecked by default, ALL fields empty)
  const [chronicDiseases, setChronicDiseases] = useState<string[]>([]);
  const [medications, setMedications] = useState('');
  const [allergies, setAllergies] = useState('');
  const [familyHistory, setFamilyHistory] = useState('');
  const [surgeries, setSurgeries] = useState('');
  const [historyNotes, setHistoryNotes] = useState('');

  // Step 3: Chief Complaint & Optional Lifestyle
  const [complaint, setComplaint] = useState('');
  const [presentHistory, setPresentHistory] = useState('');
  const [onsetDate, setOnsetDate] = useState('');
  const [duration, setDuration] = useState('');
  const [aggravatingFactors, setAggravatingFactors] = useState('');
  const [relievingFactors, setRelievingFactors] = useState('');
  const [functionalLimitations, setFunctionalLimitations] = useState('');
  const [smokingStatus, setSmokingStatus] = useState('');
  const [exerciseFrequency, setExerciseFrequency] = useState('');
  const [sleepQuality, setSleepQuality] = useState('');
  const [nutritionNotes, setNutritionNotes] = useState('');
  const [hydration, setHydration] = useState('');

  // Step 4: 3D Body Map (Initial Complaint)
  const [bodyView, setBodyView] = useState<BodyViewOrientation>('front');
  const [bodyAreas, setBodyAreas] = useState<BodyAnatomicalRegionId[]>([]);
  const [bodyNote, setBodyNote] = useState('');
  const [painBaselineVas, setPainBaselineVas] = useState<number>(5);

  // Step 5: Clinician Diagnosis, Treatment Plan v1 & Walk-In Queue
  const [diagnosis, setDiagnosis] = useState('');
  const [treatingTherapistId, setTreatingTherapistId] = useState(
    therapists[0]?.id ?? 'ther-1'
  );
  const [evaluationSummary, setEvaluationSummary] = useState('');
  const [referringDoctor, setReferringDoctor] = useState('');
  const [precautionsText, setPrecautionsText] = useState('');

  const [createInitialPlan, setCreateInitialPlan] = useState(true);
  const [planPackageId, setPlanPackageId] = useState(EGP_TREATMENT_PACKAGES[1].id);
  const [planTitle, setPlanTitle] = useState('');
  const [planTotalSessions, setPlanTotalSessions] = useState(
    String(EGP_TREATMENT_PACKAGES[1].sessionsIncluded)
  );
  const [planFrequency, setPlanFrequency] = useState('3x weekly');
  const [planGoals, setPlanGoals] = useState('');
  const [planInterventions, setPlanInterventions] = useState('');

  const [enableWalkIn, setEnableWalkIn] = useState(mode === 'walk-in');
  const [walkInTherapistId, setWalkInTherapistId] = useState(
    therapists[0]?.id ?? 'ther-1'
  );
  const [visitType, setVisitType] = useState<VisitType>('In-Clinic');
  const [room, setRoom] = useState<TreatmentRoom>('Room 1');
  const [startHour, setStartHour] = useState('11.5');

  const [stepError, setStepError] = useState<string | null>(null);
  const [draftLoadedNotice, setDraftLoadedNotice] = useState(false);

  // Hydrate encrypted session draft once when opening & purge any legacy plaintext localStorage draft
  useEffect(() => {
    if (!open) return;
    setEnableWalkIn(mode === 'walk-in');
    let cancelled = false;
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore storage cleanup errors
    }
    const hydrateDraft = async () => {
      try {
        const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as EncryptedEnvelope;
        if (!parsed || typeof parsed !== 'object' || !('ciphertext' in parsed)) {
          sessionStorage.removeItem(DRAFT_STORAGE_KEY);
          return;
        }
        const key = await getOrCreateLocalMasterKey();
        const d = await decryptSensitiveJson<Record<string, unknown>>(parsed, key);
        if (cancelled) return;
        if (typeof d.firstName === 'string' && d.firstName.trim()) {
          setFirstName(d.firstName);
          setMiddleName(String(d.middleName ?? ''));
          setLastName(String(d.lastName ?? ''));
          setDob(String(d.dob ?? ''));
          if (d.sex === 'F' || d.sex === 'M' || d.sex === 'X') setSex(d.sex);
          setHeightCm(String(d.heightCm ?? ''));
          setPhone(String(d.phone ?? ''));
          setAltPhone(String(d.altPhone ?? ''));
          setOccupation(String(d.occupation ?? ''));
          setMaritalStatus(String(d.maritalStatus ?? ''));
          setAddress(String(d.address ?? ''));
          setRegisteredAt(String(d.registeredAt ?? TODAY_DATE));
          if (Array.isArray(d.chronicDiseases)) {
            setChronicDiseases(d.chronicDiseases.map(String));
          }
          setMedications(String(d.medications ?? ''));
          setAllergies(String(d.allergies ?? ''));
          setFamilyHistory(String(d.familyHistory ?? ''));
          setSurgeries(String(d.surgeries ?? ''));
          setHistoryNotes(String(d.historyNotes ?? ''));
          setComplaint(String(d.complaint ?? ''));
          setPresentHistory(String(d.presentHistory ?? ''));
          setOnsetDate(String(d.onsetDate ?? ''));
          setDuration(String(d.duration ?? ''));
          setAggravatingFactors(String(d.aggravatingFactors ?? ''));
          setRelievingFactors(String(d.relievingFactors ?? ''));
          setFunctionalLimitations(String(d.functionalLimitations ?? ''));
          setSmokingStatus(String(d.smokingStatus ?? ''));
          setExerciseFrequency(String(d.exerciseFrequency ?? ''));
          setSleepQuality(String(d.sleepQuality ?? ''));
          setNutritionNotes(String(d.nutritionNotes ?? ''));
          setHydration(String(d.hydration ?? ''));
          if (Array.isArray(d.bodyAreas)) {
            setBodyAreas(d.bodyAreas as BodyAnatomicalRegionId[]);
          }
          setBodyNote(String(d.bodyNote ?? ''));
          if (typeof d.painBaselineVas === 'number') setPainBaselineVas(d.painBaselineVas);
          setDiagnosis(String(d.diagnosis ?? ''));
          setEvaluationSummary(String(d.evaluationSummary ?? ''));
          setDraftLoadedNotice(true);
        }
      } catch {
        // ignore decryption or storage errors; fail safely without plaintext fallback
      }
    };
    void hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, [open, mode]);

  // Auto-save encrypted draft in sessionStorage (never plaintext localStorage)
  useEffect(() => {
    if (!open) return;
    if (!firstName && !phone && !complaint && !diagnosis && chronicDiseases.length === 0) {
      return;
    }
    let cancelled = false;
    const persistDraft = async () => {
      try {
        const key = await getOrCreateLocalMasterKey();
        const envelope = await encryptSensitiveJson(
          {
            firstName,
            middleName,
            lastName,
            dob,
            sex,
            heightCm,
            phone,
            altPhone,
            occupation,
            maritalStatus,
            address,
            registeredAt,
            chronicDiseases,
            medications,
            allergies,
            familyHistory,
            surgeries,
            historyNotes,
            complaint,
            presentHistory,
            onsetDate,
            duration,
            aggravatingFactors,
            relievingFactors,
            functionalLimitations,
            smokingStatus,
            exerciseFrequency,
            sleepQuality,
            nutritionNotes,
            hydration,
            bodyAreas,
            bodyNote,
            painBaselineVas,
            diagnosis,
            evaluationSummary,
          },
          key
        );
        if (!cancelled) {
          sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(envelope));
        }
      } catch {
        // fail safely without writing plaintext PHI
      }
    };
    void persistDraft();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    firstName,
    middleName,
    lastName,
    dob,
    sex,
    heightCm,
    phone,
    altPhone,
    occupation,
    maritalStatus,
    address,
    registeredAt,
    chronicDiseases,
    medications,
    allergies,
    familyHistory,
    surgeries,
    historyNotes,
    complaint,
    presentHistory,
    onsetDate,
    duration,
    aggravatingFactors,
    relievingFactors,
    functionalLimitations,
    smokingStatus,
    exerciseFrequency,
    sleepQuality,
    nutritionNotes,
    hydration,
    bodyAreas,
    bodyNote,
    painBaselineVas,
    diagnosis,
    evaluationSummary,
  ]);

  const calculatedAge = useMemo(
    () => calculateAgeFromDob(dob, TODAY_DATE),
    [dob]
  );

  const fullName = useMemo(
    () => [firstName.trim(), middleName.trim(), lastName.trim()].filter(Boolean).join(' '),
    [firstName, middleName, lastName]
  );

  const effectiveRoom: TreatmentRoom =
    visitType === 'Home Visit' ? 'Home Visit' : room;
  const selectedWalkInTherapist = therapists.find((t) => t.id === walkInTherapistId);

  const liveWalkInConflict = enableWalkIn
    ? detectAppointmentConflict(
        appointments,
        {
          date: TODAY_DATE,
          startHour: Number(startHour),
          durationMinutes: 45,
          therapistId: walkInTherapistId,
          room: effectiveRoom,
          visitType,
        },
        undefined,
        locale,
        selectedWalkInTherapist?.status
      )
    : null;

  if (!open) return null;

  const resetForm = () => {
    setStep(1);
    setGeneratedCode(`PT-${Math.floor(10500 + Math.random() * 89000)}`);
    setFirstName('');
    setMiddleName('');
    setLastName('');
    setDob('');
    setSex('M');
    setHeightCm('');
    setPhone('');
    setAltPhone('');
    setOccupation('');
    setMaritalStatus('');
    setAddress('');
    setRegisteredAt(TODAY_DATE);
    setChronicDiseases([]);
    setMedications('');
    setAllergies('');
    setFamilyHistory('');
    setSurgeries('');
    setHistoryNotes('');
    setComplaint('');
    setPresentHistory('');
    setOnsetDate('');
    setDuration('');
    setAggravatingFactors('');
    setRelievingFactors('');
    setFunctionalLimitations('');
    setSmokingStatus('');
    setExerciseFrequency('');
    setSleepQuality('');
    setNutritionNotes('');
    setHydration('');
    setBodyAreas([]);
    setBodyNote('');
    setPainBaselineVas(5);
    setDiagnosis('');
    setEvaluationSummary('');
    setReferringDoctor('');
    setPrecautionsText('');
    setPlanTitle('');
    setPlanGoals('');
    setPlanInterventions('');
    setStepError(null);
    setDraftLoadedNotice(false);
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const validateCurrentStep = (targetStep: number): string | null => {
    if (targetStep === 1) {
      if (!firstName.trim() || !lastName.trim()) {
        return tx(
          'Enter at least First Name and Last Name (three-part patient name recommended).',
          'أدخل الاسم الأول والأخير على الأقل (يوصى بالاسم الثلاثي).'
        );
      }
      if (!dob || calculatedAge === null) {
        return tx(
          'Enter a valid Date of Birth to calculate patient age.',
          'أدخل تاريخ ميلاد صحيح لحساب عمر المريض تلقائياً.'
        );
      }
      if (!phone.trim() || phone.trim().length < 6) {
        return tx('Enter a valid phone number.', 'أدخل رقم هاتف تواصل صحيح.');
      }
    }
    if (targetStep === 3) {
      if (!complaint.trim()) {
        return tx(
          'Document the patient chief complaint before proceeding.',
          'وثّق الشكوى الرئيسية للمريض قبل المتابعة.'
        );
      }
    }
    if (targetStep === 5) {
      if (!diagnosis.trim() || diagnosis.trim().length < 3) {
        return tx(
          'Clinician-entered Initial Diagnosis is required (no automated diagnosis).',
          'التشخيص المبدئي المدخل من الطبيب/الأخصائي مطلوب (بدون تشخيص آلي).'
        );
      }
      if (enableWalkIn && liveWalkInConflict?.hasConflict) {
        return liveWalkInConflict.message;
      }
    }
    return null;
  };

  const handleNext = () => {
    const err = validateCurrentStep(step);
    if (err) {
      setStepError(err);
      return;
    }
    setStepError(null);
    setStep((s) => Math.min(6, s + 1));
  };

  const handleBack = () => {
    setStepError(null);
    setStep((s) => Math.max(1, s - 1));
  };

  const handleStepClick = (num: number) => {
    if (num <= step) {
      setStepError(null);
      setStep(num);
      return;
    }
    // Validate intermediate required steps if jumping forward
    for (let s = step; s < num; s += 1) {
      const err = validateCurrentStep(s);
      if (err) {
        setStepError(err);
        return;
      }
    }
    setStepError(null);
    setStep(num);
  };

  const handlePackageChange = (pkgId: string) => {
    setPlanPackageId(pkgId);
    const pkg = EGP_TREATMENT_PACKAGES.find((p) => p.id === pkgId);
    if (pkg) {
      setPlanTotalSessions(String(pkg.sessionsIncluded));
    }
  };

  const handleSubmitFinal = () => {
    const err1 = validateCurrentStep(1);
    if (err1) {
      setStep(1);
      setStepError(err1);
      return;
    }
    const err3 = validateCurrentStep(3);
    if (err3) {
      setStep(3);
      setStepError(err3);
      return;
    }
    const err5 = validateCurrentStep(5);
    if (err5) {
      setStep(5);
      setStepError(err5);
      return;
    }

    const notDocLabel = 'Not documented';
    const historyParts: string[] = [];
    if (chronicDiseases.length > 0) {
      historyParts.push(`Conditions: ${chronicDiseases.join(', ')}`);
    }
    if (surgeries.trim()) historyParts.push(`Surgeries: ${surgeries.trim()}`);
    if (medications.trim()) historyParts.push(`Medications: ${medications.trim()}`);
    if (allergies.trim()) historyParts.push(`Allergies: ${allergies.trim()}`);
    if (familyHistory.trim()) historyParts.push(`Family: ${familyHistory.trim()}`);
    if (historyNotes.trim()) historyParts.push(historyNotes.trim());

    const compiledHistory =
      historyParts.length > 0 ? historyParts.join(' · ') : notDocLabel;

    const compiledAssessment =
      evaluationSummary.trim() ||
      `Chief Complaint: ${complaint.trim()} · Baseline VAS ${painBaselineVas}/10`;

    const selectedPkg =
      EGP_TREATMENT_PACKAGES.find((p) => p.id === planPackageId) ??
      EGP_TREATMENT_PACKAGES[3];

    const newPatient: Patient = {
      id: createEntityId('pat'),
      patientCode: generatedCode,
      name: fullName,
      firstName: firstName.trim(),
      middleName: middleName.trim() || undefined,
      lastName: lastName.trim(),
      age: calculatedAge ?? 30,
      sex,
      heightCm: heightCm.trim() ? Number(heightCm) : undefined,
      phone: phone.trim(),
      altPhone: altPhone.trim() || undefined,
      occupation: occupation.trim() || undefined,
      maritalStatus: maritalStatus.trim() || undefined,
      dob,
      address: address.trim() || notDocLabel,
      diagnosis: diagnosis.trim(),
      medicalHistory: compiledHistory,
      structuredMedicalHistory: {
        chronicDiseases,
        surgeries: surgeries.trim() || undefined,
        medications: medications.trim() || undefined,
        allergies: allergies.trim() || undefined,
        familyHistory: familyHistory.trim() || undefined,
        notes: historyNotes.trim() || undefined,
      },
      chiefComplaint: {
        complaint: complaint.trim(),
        presentHistory: presentHistory.trim() || undefined,
        onsetDate: onsetDate || undefined,
        duration: duration.trim() || undefined,
        aggravatingFactors: aggravatingFactors.trim() || undefined,
        relievingFactors: relievingFactors.trim() || undefined,
        functionalLimitations: functionalLimitations.trim() || undefined,
      },
      lifestyleIntake: enableLifestyleIntake
        ? {
            smokingStatus: smokingStatus.trim() || undefined,
            exerciseFrequency: exerciseFrequency.trim() || undefined,
            sleepQuality: sleepQuality.trim() || undefined,
            nutritionNotes: nutritionNotes.trim() || undefined,
            hydration: hydration.trim() || undefined,
          }
        : undefined,
      initialAssessment: compiledAssessment,
      clinicalEvaluationSummary: evaluationSummary.trim() || undefined,
      painBaselineVas,
      treatingTherapistId,
      referringDoctor: referringDoctor.trim() || undefined,
      precautions: precautionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      branch: 'Main Physiotherapy Clinic',
      registeredAt,
      documents: [],
      clinicalNotes: [
        {
          id: createEntityId('cn'),
          date: registeredAt,
          author:
            therapists.find((t) => t.id === treatingTherapistId)?.name ??
            'Clinician',
          noteType: 'Initial Assessment',
          content: compiledAssessment,
          painScore: painBaselineVas,
        },
      ],
    };

    const payload: PatientRegistrationPayload = {
      patient: newPatient,
      initialBodyAnnotation:
        bodyAreas.length > 0
          ? {
              modelId: selectedBodyModelId,
              viewOrientation: bodyView,
              selectedAreas: bodyAreas,
              note:
                bodyNote.trim() ||
                `Initial complaint pain mapping (VAS ${painBaselineVas}/10)`,
              painScore: painBaselineVas,
            }
          : undefined,
      initialPlan: createInitialPlan
        ? {
            title:
              planTitle.trim() ||
              `${diagnosis.trim().slice(0, 42)} Protocol`,
            packageName: selectedPkg.name,
            totalSessions: Math.max(
              1,
              Number(planTotalSessions) || selectedPkg.sessionsIncluded
            ),
            frequency: planFrequency.trim() || '3x weekly',
            goals:
              planGoals.trim() ||
              'Pain reduction and functional mobility restoration',
            plannedInterventions:
              planInterventions.trim() ||
              'Manual therapy, therapeutic exercise & modality progression',
            startDate: registeredAt,
            therapistId: treatingTherapistId,
          }
        : undefined,
      walkInAppointment: enableWalkIn
        ? {
            therapistId: walkInTherapistId,
            visitType,
            room: effectiveRoom,
            startHour: Number(startHour),
            durationMinutes: 45,
          }
        : undefined,
    };

    onRegister(payload);
    resetForm();
    onClose();
  };

  const steps = [
    { num: 1, labelEn: 'Personal Info', labelAr: 'البيانات الشخصية', icon: User },
    { num: 2, labelEn: 'Medical History', labelAr: 'التاريخ الطبي', icon: FileHeart },
    { num: 3, labelEn: 'Complaint & Diet', labelAr: 'الشكوى ونمط الحياة', icon: Activity },
    { num: 4, labelEn: '3D Body Map', labelAr: 'خريطة الجسم 3D', icon: Box },
    { num: 5, labelEn: 'Diagnosis & Plan', labelAr: 'التشخيص والخطة', icon: Stethoscope },
    { num: 6, labelEn: 'Review & Save', labelAr: 'المراجعة والحفظ', icon: ClipboardCheck },
  ];

  const notDocumentedText = tx('Not documented', 'غير موثق');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-3 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-modal-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#DDE4EE] px-5 py-4 dark:border-white/10">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="register-modal-title"
                className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
              >
                {tx(
                  'Clinical Patient Intake & Registration',
                  'استمارة تسجيل وتقييم المريض السريري'
                )}
              </h2>
              <span className="font-mono-data ltr-isolate rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 typo-helper font-semibold text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                {generatedCode}
              </span>
            </div>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                `Step ${step} of 6 · Guided multi-step physiotherapy clinical intake`,
                `الخطوة ${step} من 6 · تسجيل سريري موجه متعدد المراحل`
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {draftLoadedNotice && (
              <button
                type="button"
                onClick={resetForm}
                className="typo-btn inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 typo-helper text-[#52637A] transition-colors hover:bg-[#F4F7FB] hover:text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49] dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{tx('Reset Draft', 'مسح المسودة')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tx('Close registration modal', 'إغلاق نافذة التسجيل')}
              className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] hover:text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Stepper */}
        <div className="border-b border-[#DDE4EE] bg-[#F4F6FA]/90 px-5 py-2.5 dark:border-white/10 dark:bg-[#0D1A2D]">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
            {steps.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.num;
              const isDone = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => handleStepClick(s.num)}
                  className={`typo-btn flex items-center gap-2 rounded-lg px-2.5 py-2 text-start transition-colors ${
                    isActive
                      ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                      : isDone
                        ? 'border border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                        : 'border border-[#DDE4EE] bg-white/90 text-[#52637A] hover:text-[#101D31] dark:border-white/10 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate typo-helper font-semibold">
                    {s.num}. {isAr ? s.labelAr : s.labelEn}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {stepError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-4 py-3 typo-label text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{stepError}</span>
            </div>
          )}

          {/* STEP 1: PERSONAL INFORMATION */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="intake-first-name" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('First Name *', 'الاسم الأول *')}
                  </label>
                  <input
                    id="intake-first-name"
                    type="text"
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      setStepError(null);
                    }}
                    placeholder={tx('e.g. Kareem', 'مثال: كريم')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-middle-name" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Middle Name', 'الاسم الأوسط')}
                  </label>
                  <input
                    id="intake-middle-name"
                    type="text"
                    value={middleName}
                    onChange={(e) => setMiddleName(e.target.value)}
                    placeholder={tx('e.g. Tarek', 'مثال: طارق')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-last-name" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Last Name *', 'اسم العائلة *')}
                  </label>
                  <input
                    id="intake-last-name"
                    type="text"
                    value={lastName}
                    onChange={(e) => {
                      setLastName(e.target.value);
                      setStepError(null);
                    }}
                    placeholder={tx('e.g. Mansour', 'مثال: منصور')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="intake-dob" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Date of Birth *', 'تاريخ الميلاد *')}
                  </label>
                  <input
                    id="intake-dob"
                    type="date"
                    dir="ltr"
                    value={dob}
                    onChange={(e) => {
                      setDob(e.target.value);
                      setStepError(null);
                    }}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Calculated Age', 'العمر المحسوب')}
                  </label>
                  <div
                    data-testid="calculated-age-display"
                    className="typo-control mt-1 flex h-10 items-center rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 px-3 font-mono-data font-semibold text-[#176B67] dark:border-white/10 dark:bg-[#0E1B2F]/80 dark:text-[#75C5B4]"
                  >
                    {calculatedAge !== null
                      ? isAr
                        ? `${calculatedAge} سنة`
                        : `${calculatedAge} yrs`
                      : tx('From DOB', 'من تاريخ الميلاد')}
                  </div>
                </div>
                <div>
                  <label htmlFor="intake-sex" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Gender', 'النوع')}
                  </label>
                  <select
                    id="intake-sex"
                    value={sex}
                    onChange={(e) => setSex(e.target.value as 'F' | 'M' | 'X')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    <option value="M">{tx('Male', 'ذكر')}</option>
                    <option value="F">{tx('Female', 'أنثى')}</option>
                    <option value="X">{tx('Other', 'أخرى')}</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="intake-height" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Height (cm)', 'الطول (سم)')}
                  </label>
                  <input
                    id="intake-height"
                    type="number"
                    dir="ltr"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    placeholder="178"
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="intake-phone" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Phone Number *', 'رقم الهاتف *')}
                  </label>
                  <input
                    id="intake-phone"
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setStepError(null);
                    }}
                    placeholder="+20 100 555 0192"
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-alt-phone" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Alternative Contact Number', 'رقم تواصل بديل')}
                  </label>
                  <input
                    id="intake-alt-phone"
                    type="tel"
                    dir="ltr"
                    value={altPhone}
                    onChange={(e) => setAltPhone(e.target.value)}
                    placeholder={tx('Optional', 'اختياري')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-reg-date" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Registration Date', 'تاريخ التسجيل')}
                  </label>
                  <input
                    id="intake-reg-date"
                    type="date"
                    dir="ltr"
                    value={registeredAt}
                    onChange={(e) => setRegisteredAt(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="intake-occupation" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Occupation', 'المهنة')}
                  </label>
                  <input
                    id="intake-occupation"
                    type="text"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    placeholder={tx('e.g. Architect', 'مثال: مهندس معماري')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-marital" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Marital Status', 'الحالة الاجتماعية')}
                  </label>
                  <select
                    id="intake-marital"
                    value={maritalStatus}
                    onChange={(e) => setMaritalStatus(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    <option value="">{tx('Select...', 'اختر...')}</option>
                    <option value="Single">{tx('Single', 'أعزب / عزباء')}</option>
                    <option value="Married">{tx('Married', 'متزوج / متزوجة')}</option>
                    <option value="Other">{tx('Other', 'أخرى')}</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="intake-address" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Address', 'العنوان')}
                  </label>
                  <input
                    id="intake-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={tx('District / Street', 'الحي / الشارع')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: MEDICAL HISTORY */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <p className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Chronic Conditions & Relevant Medical History (Leave unchecked if none)',
                    'الأمراض المزمنة والتاريخ الطبي ذو الصلة (تترك غير محددة إذا لم توجد)'
                  )}
                </p>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {CHRONIC_DISEASE_OPTIONS.map((opt) => {
                    const checked = chronicDiseases.includes(opt.en);
                    return (
                      <label
                        key={opt.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 typo-label transition-colors ${
                          checked
                            ? 'border-[#168C83]/45 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/40 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                            : 'border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#101D31] dark:border-white/10 dark:bg-[#0E1B2F]/80 dark:text-[#F4F6FA]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setChronicDiseases((prev) =>
                              checked
                                ? prev.filter((item) => item !== opt.en)
                                : [...prev, opt.en]
                            )
                          }
                          className="h-4 w-4 accent-[#168C83]"
                        />
                        <span>{isAr ? opt.ar : opt.en}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="intake-meds" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Current Medications', 'الأدوية الحالية')}
                  </label>
                  <input
                    id="intake-meds"
                    type="text"
                    value={medications}
                    onChange={(e) => setMedications(e.target.value)}
                    placeholder={tx('Leave blank if none', 'اتركه فارغاً إذا لا يوجد')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-allergies" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Allergies', 'الحساسية')}
                  </label>
                  <input
                    id="intake-allergies"
                    type="text"
                    value={allergies}
                    onChange={(e) => setAllergies(e.target.value)}
                    placeholder={tx('Leave blank if none', 'اتركه فارغاً إذا لا يوجد')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-surgeries" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Prior Surgeries / Hospitalizations', 'العمليات الجراحية السابقة')}
                  </label>
                  <input
                    id="intake-surgeries"
                    type="text"
                    value={surgeries}
                    onChange={(e) => setSurgeries(e.target.value)}
                    placeholder={tx('Document only if reported', 'وثّق فقط في حال الإبلاغ عنها')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-family" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Family History', 'التاريخ العائلي')}
                  </label>
                  <input
                    id="intake-family"
                    type="text"
                    value={familyHistory}
                    onChange={(e) => setFamilyHistory(e.target.value)}
                    placeholder={tx('Optional family history', 'اختياري')}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="intake-history-notes" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                  {tx('Additional Medical Notes', 'ملاحظات طبية إضافية')}
                </label>
                <textarea
                  id="intake-history-notes"
                  rows={2}
                  value={historyNotes}
                  onChange={(e) => setHistoryNotes(e.target.value)}
                  className="typo-control mt-1 w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
            </div>
          )}

          {/* STEP 3: CHIEF COMPLAINT & OPTIONAL LIFESTYLE / DIET */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="space-y-3">
                <h3 className="typo-control font-semibold text-[#176B67] dark:text-[#75C5B4]">
                  {tx('Chief Complaint & Present Illness', 'الشكوى الرئيسية وتاريخ المرض الحالي')}
                </h3>
                <div>
                  <label htmlFor="intake-complaint" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Chief Complaint *', 'الشكوى الرئيسية *')}
                  </label>
                  <textarea
                    id="intake-complaint"
                    rows={2}
                    value={complaint}
                    onChange={(e) => {
                      setComplaint(e.target.value);
                      setStepError(null);
                    }}
                    placeholder={tx(
                      'e.g. Radiating lower back pain into left leg when sitting > 20 mins',
                      'مثال: ألم أسفل الظهر يمتد للساق اليسرى عند الجلوس أكثر من 20 دقيقة'
                    )}
                    className="typo-control mt-1 w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="intake-onset" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                      {tx('Onset Date', 'تاريخ بداية الأعراض')}
                    </label>
                    <input
                      id="intake-onset"
                      type="date"
                      dir="ltr"
                      value={onsetDate}
                      onChange={(e) => setOnsetDate(e.target.value)}
                      className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                  </div>
                  <div>
                    <label htmlFor="intake-duration" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                      {tx('Duration / Course', 'المدة والتطور')}
                    </label>
                    <input
                      id="intake-duration"
                      type="text"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      placeholder={tx('e.g. 3 weeks progressive', 'مثال: 3 أسابيع')}
                      className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                  </div>
                  <div>
                    <label htmlFor="intake-aggravating" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                      {tx('Aggravating Factors', 'العوامل المفاقمة للألم')}
                    </label>
                    <input
                      id="intake-aggravating"
                      type="text"
                      value={aggravatingFactors}
                      onChange={(e) => setAggravatingFactors(e.target.value)}
                      className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                  </div>
                  <div>
                    <label htmlFor="intake-relieving" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                      {tx('Relieving Factors', 'العوامل المخففة للألم')}
                    </label>
                    <input
                      id="intake-relieving"
                      type="text"
                      value={relievingFactors}
                      onChange={(e) => setRelievingFactors(e.target.value)}
                      className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="intake-limitations" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Functional Limitations / ADL Impact', 'القيود الوظيفية وتأثيرها اليومي')}
                  </label>
                  <input
                    id="intake-limitations"
                    type="text"
                    value={functionalLimitations}
                    onChange={(e) => setFunctionalLimitations(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              {enableLifestyleIntake && (
                <div
                  data-testid="lifestyle-intake-section"
                  className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                >
                  <h3 className="typo-control font-semibold text-[#176B67] dark:text-[#75C5B4]">
                    {tx(
                      'Lifestyle, Activity & Nutrition Intake (Clinic Form Section)',
                      'بيانات نمط الحياة والنشاط والتغذية (قسم الاستمارة الاختياري)'
                    )}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="intake-smoking" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                        {tx('Smoking Status', 'حالة التدخين')}
                      </label>
                      <input
                        id="intake-smoking"
                        type="text"
                        value={smokingStatus}
                        onChange={(e) => setSmokingStatus(e.target.value)}
                        placeholder={tx('Non-smoker / Former / Active', 'غير مدخن / سابق / حالي')}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                    <div>
                      <label htmlFor="intake-exercise" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                        {tx('Exercise Frequency', 'معدل النشاط الرياضي')}
                      </label>
                      <input
                        id="intake-exercise"
                        type="text"
                        value={exerciseFrequency}
                        onChange={(e) => setExerciseFrequency(e.target.value)}
                        placeholder={tx('e.g. Walking 2x/week', 'مثال: مشي مرتين أسبوعياً')}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                    <div>
                      <label htmlFor="intake-sleep" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                        {tx('Sleep Quality', 'جودة النوم')}
                      </label>
                      <input
                        id="intake-sleep"
                        type="text"
                        value={sleepQuality}
                        onChange={(e) => setSleepQuality(e.target.value)}
                        placeholder={tx('e.g. 6 hrs, disturbed by pain', 'مثال: 6 ساعات')}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="intake-nutrition" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                        {tx('Diet & Nutrition Notes', 'ملاحظات التغذية')}
                      </label>
                      <input
                        id="intake-nutrition"
                        type="text"
                        value={nutritionNotes}
                        onChange={(e) => setNutritionNotes(e.target.value)}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                    <div>
                      <label htmlFor="intake-hydration" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                        {tx('Daily Hydration / Supplements', 'الترطيب اليومي / المكملات')}
                      </label>
                      <input
                        id="intake-hydration"
                        type="text"
                        value={hydration}
                        onChange={(e) => setHydration(e.target.value)}
                        className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: 3D BODY MAP LOCALIZATION */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <div>
                  <p className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                    {tx(
                      'Initial Pain Baseline & Complaint Localization',
                      'تحديد موضع الشكوى ومؤشر الألم المبدئي'
                    )}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx(
                      'Saved separately as an Initial Complaint marker so future sessions never overwrite it.',
                      'يُحفظ كعلامة شكوى مبدئية مستقلة لا تُستبدل بتوثيقات الجلسات اللاحقة.'
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="intake-vas" className="typo-label font-semibold text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Initial VAS (0–10):', 'مؤشر الألم المبدئي:')}
                  </label>
                  <input
                    id="intake-vas"
                    type="number"
                    dir="ltr"
                    min="0"
                    max="10"
                    value={painBaselineVas}
                    onChange={(e) =>
                      setPainBaselineVas(
                        Math.min(10, Math.max(0, Number(e.target.value) || 0))
                      )
                    }
                    className="typo-control h-9 w-20 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <BodyModel3D
                modelId={selectedBodyModelId}
                patientId="draft-intake"
                annotationType="initial"
                painScore={painBaselineVas}
                existingAnnotations={[]}
                onSaveAnnotation={() => {}}
                hideSaveButton
                controlledSelectedAreas={bodyAreas}
                onChangeSelectedAreas={setBodyAreas}
                controlledViewOrientation={bodyView}
                onChangeViewOrientation={setBodyView}
                controlledNote={bodyNote}
                onChangeNote={setBodyNote}
              />
            </div>
          )}

          {/* STEP 5: MANUAL DIAGNOSIS, TREATMENT PLAN v1 & WALK-IN */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#168C83]/30 bg-[#E9F5F2]/80 p-3 typo-helper text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/15 dark:text-[#75C5B4]">
                {tx(
                  'Clinician Diagnosis Rule: Initial diagnosis is strictly manual entry by the evaluating clinician.',
                  'قاعدة التوثيق: التشخيص المبدئي يُدخل يدوياً بواسطة الأخصائي المعالج ولا يُنشأ آلياً.'
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="intake-diagnosis" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Initial Clinical Diagnosis *', 'التشخيص السريري المبدئي *')}
                  </label>
                  <input
                    id="intake-diagnosis"
                    type="text"
                    value={diagnosis}
                    onChange={(e) => {
                      setDiagnosis(e.target.value);
                      setStepError(null);
                    }}
                    placeholder={tx(
                      'e.g. Lumbar Disc Herniation L4-L5',
                      'مثال: انزلاق غضروفي قطني L4-L5'
                    )}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-treating-pt" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Treating Physiotherapist', 'أخصائي العلاج الطبيعي المعالج')}
                  </label>
                  <select
                    id="intake-treating-pt"
                    value={treatingTherapistId}
                    onChange={(e) => setTreatingTherapistId(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.specialty})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="intake-eval-summary" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                  {tx('Evaluation & Clinical Findings Summary', 'ملخص التقييم والنتائج السريرية')}
                </label>
                <textarea
                  id="intake-eval-summary"
                  rows={2}
                  value={evaluationSummary}
                  onChange={(e) => setEvaluationSummary(e.target.value)}
                  placeholder={tx(
                    'ROM measurements, special orthopedic tests, neurological screen...',
                    'قياسات المدى الحركي، الاختبارات التقويمية الخاصة، الفحص العصبي...'
                  )}
                  className="typo-control mt-1 w-full rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="intake-ref-doc" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Referring Physician (Optional)', 'الطبيب المحوِّل (اختياري)')}
                  </label>
                  <input
                    id="intake-ref-doc"
                    type="text"
                    value={referringDoctor}
                    onChange={(e) => setReferringDoctor(e.target.value)}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="intake-precautions" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                    {tx('Clinical Precautions (comma separated)', 'الاحتياطات السريرية (مفصولة بفاصلة)')}
                  </label>
                  <input
                    id="intake-precautions"
                    type="text"
                    value={precautionsText}
                    onChange={(e) => setPrecautionsText(e.target.value)}
                    placeholder={tx(
                      'e.g. Avoid loaded spinal flexion',
                      'مثال: تجنب ثني العمود الفقري مع أحمال'
                    )}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              {/* Treatment Plan v1 Builder */}
              <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <label className="flex cursor-pointer items-center gap-2 typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  <input
                    type="checkbox"
                    checked={createInitialPlan}
                    onChange={(e) => setCreateInitialPlan(e.target.checked)}
                    className="h-4 w-4 accent-[#168C83]"
                  />
                  <span>
                    {tx(
                      'Initialize Treatment Plan (Version v1)',
                      'إنشاء الخطة العلاجية الأولية (الإصدار v1)'
                    )}
                  </span>
                </label>

                {createInitialPlan && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="intake-plan-pkg" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Clinical Package / Protocol (EGP)', 'الباقة العلاجية / البروتوكول (ج.م)')}
                        </label>
                        <select
                          id="intake-plan-pkg"
                          value={planPackageId}
                          onChange={(e) => handlePackageChange(e.target.value)}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        >
                          {EGP_TREATMENT_PACKAGES.map((pkg) => (
                            <option key={pkg.id} value={pkg.id}>
                              {translatePackageName(pkg.name, locale)} —{' '}
                              {formatCurrency(pkg.price, 'EGP', locale)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="intake-plan-sessions" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Total Sessions', 'عدد الجلسات')}
                        </label>
                        <input
                          id="intake-plan-sessions"
                          type="number"
                          dir="ltr"
                          min="1"
                          value={planTotalSessions}
                          onChange={(e) => setPlanTotalSessions(e.target.value)}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="intake-plan-title" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Plan Title', 'عنوان الخطة العلاجية')}
                        </label>
                        <input
                          id="intake-plan-title"
                          type="text"
                          value={planTitle}
                          onChange={(e) => setPlanTitle(e.target.value)}
                          placeholder={tx(
                            'Auto-derived from diagnosis if blank',
                            'يُشتق من التشخيص إذا تُرك فارغاً'
                          )}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>
                      <div>
                        <label htmlFor="intake-plan-freq" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Session Frequency', 'تكرار الجلسات')}
                        </label>
                        <input
                          id="intake-plan-freq"
                          type="text"
                          value={planFrequency}
                          onChange={(e) => setPlanFrequency(e.target.value)}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="intake-plan-goals" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Rehabilitation Goals', 'الأهداف التأهيلية')}
                        </label>
                        <input
                          id="intake-plan-goals"
                          type="text"
                          value={planGoals}
                          onChange={(e) => setPlanGoals(e.target.value)}
                          placeholder={tx(
                            'e.g. Pain-free sitting 60 min & core endurance',
                            'مثال: الجلوس بدون ألم وتقوية الجذع'
                          )}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>
                      <div>
                        <label htmlFor="intake-plan-interventions" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Planned Interventions', 'التدخلات العلاجية المخططة')}
                        </label>
                        <input
                          id="intake-plan-interventions"
                          type="text"
                          value={planInterventions}
                          onChange={(e) => setPlanInterventions(e.target.value)}
                          placeholder={tx(
                            'e.g. McKenzie extension, manual decompression',
                            'مثال: تمارين ماكنزي والعلاج اليدوي'
                          )}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Walk-In Queue Assignment */}
              <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                <label className="flex cursor-pointer items-center gap-2 typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  <input
                    type="checkbox"
                    checked={enableWalkIn}
                    onChange={(e) => setEnableWalkIn(e.target.checked)}
                    className="h-4 w-4 accent-[#168C83]"
                  />
                  <span>
                    {tx(
                      'Check-In Immediately as Today Walk-In Session',
                      'تأكيد حضور فوري في قائمة انتظار اليوم'
                    )}
                  </span>
                </label>

                {enableWalkIn && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="walkin-therapist" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Physiotherapist', 'أخصائي العلاج الطبيعي')}
                        </label>
                        <select
                          id="walkin-therapist"
                          value={walkInTherapistId}
                          onChange={(e) => {
                            setWalkInTherapistId(e.target.value);
                            setStepError(null);
                          }}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        >
                          {therapists.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} — {translateTherapistLiveStatus(t.status, locale)}
                            </option>
                          ))}
                        </select>
                        {selectedWalkInTherapist && (
                          <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                            {getTherapistStatusHelper(selectedWalkInTherapist.status, locale)}
                          </p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="walkin-slot" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Start Time', 'وقت البدء')}
                        </label>
                        <select
                          id="walkin-slot"
                          value={startHour}
                          onChange={(e) => {
                            setStartHour(e.target.value);
                            setStepError(null);
                          }}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        >
                          <option value="11.5">11:30</option>
                          <option value="12">12:00</option>
                          <option value="13">13:00</option>
                          <option value="14">14:00</option>
                          <option value="15">15:00</option>
                          <option value="16">16:00</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="walkin-type" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                          {tx('Visit Type', 'نوع الزيارة')}
                        </label>
                        <select
                          id="walkin-type"
                          value={visitType}
                          onChange={(e) => setVisitType(e.target.value as VisitType)}
                          className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                        >
                          <option value="In-Clinic">{translateVisitType('In-Clinic', locale)}</option>
                          <option value="Home Visit">{translateVisitType('Home Visit', locale)}</option>
                        </select>
                      </div>
                      {visitType === 'In-Clinic' && (
                        <div>
                          <label htmlFor="walkin-room" className="typo-label block text-[#101D31] dark:text-[#E2E9F2]">
                            {tx('Treatment Room', 'غرفة العلاج')}
                          </label>
                          <select
                            id="walkin-room"
                            value={room}
                            onChange={(e) => setRoom(e.target.value as TreatmentRoom)}
                            className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                          >
                            <option value="Room 1">{translateRoom('Room 1', locale)}</option>
                            <option value="Room 2">{translateRoom('Room 2', locale)}</option>
                          </select>
                        </div>
                      )}
                    </div>
                    {liveWalkInConflict?.hasConflict && (
                      <p role="alert" className="typo-label text-[#991B1B] dark:text-[#FCA5A5]">
                        {tx('Conflict detected:', 'تم رصد تعارض:')} {liveWalkInConflict.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 6: REVIEW & SAVE */}
          {step === 6 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label font-semibold text-[#176B67] dark:text-[#75C5B4]">
                    {tx('A. Personal Information', 'أ. البيانات الشخصية')}
                  </p>
                  <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">{fullName}</p>
                  <p className="typo-helper font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
                    {generatedCode} · {dob} ({calculatedAge}y) · {sex}
                    {heightCm ? ` · ${heightCm} cm` : ''}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Phone:', 'الهاتف:')} <span className="font-mono-data ltr-isolate">{phone}</span>
                    {altPhone ? ` / ${altPhone}` : ''}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Occupation:', 'المهنة:')} {occupation.trim() || notDocumentedText} ·{' '}
                    {tx('Marital:', 'الحالة:')} {maritalStatus || notDocumentedText}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Address:', 'العنوان:')} {address.trim() || notDocumentedText}
                  </p>
                </div>

                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label font-semibold text-[#176B67] dark:text-[#75C5B4]">
                    {tx('B. Medical History', 'ب. التاريخ الطبي')}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong className="text-[#101D31] dark:text-[#F4F6FA]">{tx('Chronic Conditions:', 'الأمراض المزمنة:')}</strong>{' '}
                    {chronicDiseases.length > 0 ? chronicDiseases.join(', ') : notDocumentedText}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong className="text-[#101D31] dark:text-[#F4F6FA]">{tx('Medications:', 'الأدوية:')}</strong>{' '}
                    {medications.trim() || notDocumentedText}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong className="text-[#101D31] dark:text-[#F4F6FA]">{tx('Allergies:', 'الحساسية:')}</strong>{' '}
                    {allergies.trim() || notDocumentedText}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong className="text-[#101D31] dark:text-[#F4F6FA]">{tx('Surgeries:', 'الجراحات:')}</strong>{' '}
                    {surgeries.trim() || notDocumentedText}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    <strong className="text-[#101D31] dark:text-[#F4F6FA]">{tx('Family History:', 'التاريخ العائلي:')}</strong>{' '}
                    {familyHistory.trim() || notDocumentedText}
                  </p>
                </div>

                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label font-semibold text-[#176B67] dark:text-[#75C5B4]">
                    {tx('C & D. Complaint & 3D Localization', 'ج ود. الشكوى والخريطة ثلاثية الأبعاد')}
                  </p>
                  <p className="typo-body text-[#101D31] dark:text-[#F4F6FA]">{complaint.trim() || notDocumentedText}</p>
                  <p className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Initial Pain VAS:', 'مؤشر الألم المبدئي:')} {painBaselineVas}/10
                  </p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {bodyAreas.length > 0 ? (
                      bodyAreas.map((rid) => (
                        <span
                          key={rid}
                          className="rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 text-[11px] font-medium text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
                        >
                          {getRegionLabel(rid, locale)}
                        </span>
                      ))
                    ) : (
                      <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">{notDocumentedText}</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-1.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                  <p className="typo-label font-semibold text-[#176B67] dark:text-[#75C5B4]">
                    {tx('E. Diagnosis & Plan v1', 'هـ. التشخيص والخطة العلاجية')}
                  </p>
                  <p className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">{diagnosis.trim()}</p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {tx('Treating PT:', 'الأخصائي المعالج:')}{' '}
                    {therapists.find((t) => t.id === treatingTherapistId)?.name}
                  </p>
                  <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                    {createInitialPlan
                      ? tx(
                          `Plan v1: ${planTitle.trim() || diagnosis.trim()} (${planTotalSessions} sessions · ${planFrequency})`,
                          `الخطة v1: ${planTitle.trim() || diagnosis.trim()} (${planTotalSessions} جلسات)`
                        )
                      : notDocumentedText}
                  </p>
                  {enableWalkIn && (
                    <p className="typo-helper font-semibold text-[#168C83] dark:text-[#75C5B4]">
                      {tx('Walk-in Check-In scheduled for today', 'سيتم تسجيل حضور فوري لليوم')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-[#DDE4EE] bg-white/90 px-5 py-4 dark:border-white/10 dark:bg-[#122036]/96">
          <button
            type="button"
            onClick={step === 1 ? onClose : handleBack}
            className="typo-btn inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-white px-4 typo-control text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
          >
            {step > 1 && <ChevronLeft className="h-4 w-4 rtl:rotate-180" />}
            <span>{step === 1 ? tx('Cancel', 'إلغاء') : tx('Back', 'السابق')}</span>
          </button>

          {step < 6 ? (
            <button
              type="button"
              onClick={handleNext}
              className="typo-btn inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#101D31] px-5 typo-control text-white shadow-xs transition-colors hover:bg-[#1B2F4D] dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
            >
              <span>{tx('Next Step', 'الخطوة التالية')}</span>
              <ChevronRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmitFinal}
              className="typo-btn inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#168C83] px-5 typo-control text-white shadow-xs transition-colors hover:bg-[#176B67]"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {enableWalkIn
                  ? tx('Save Patient & Check In', 'حفظ المريض وتأكيد الحضور')
                  : tx('Complete Patient Registration', 'إتمام تسجيل المريض')}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
