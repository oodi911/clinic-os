import type {
  Appointment,
  AuthUser,
  BodyAnnotationRecord,
  MedicalAttachmentRecord,
  Patient,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentSession,
  UserRole,
} from '../src/types/clinic.ts';

const CLINIC_WIDE_ROLES: UserRole[] = ['owner', 'admin'];

export function isClinicWideRole(role: UserRole): boolean {
  return CLINIC_WIDE_ROLES.includes(role);
}

export function isPatientAssignedToUser(
  patient: Pick<Patient, 'treatingTherapistId'>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return (
    user.role === 'therapist' &&
    Boolean(user.therapistId) &&
    patient.treatingTherapistId === user.therapistId
  );
}

export function canReadPatient(
  patient: Pick<Patient, 'treatingTherapistId'>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return isClinicWideRole(user.role) ||
    user.role === 'receptionist' ||
    isPatientAssignedToUser(patient, user);
}

export function canReadClinicalRecord(
  patient: Pick<Patient, 'treatingTherapistId'> | undefined,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  if (isClinicWideRole(user.role)) return true;
  return Boolean(patient && isPatientAssignedToUser(patient, user));
}

export function canEditPatientAssignment(role: UserRole): boolean {
  return isClinicWideRole(role);
}

export function projectPatientForRole(
  patient: Patient,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): Patient | null {
  if (!canReadPatient(patient, user)) return null;
  if (user.role !== 'receptionist') return patient;

  return {
    ...patient,
    diagnosis: '',
    medicalHistory: '',
    structuredMedicalHistory: undefined,
    chiefComplaint: undefined,
    lifestyleIntake: undefined,
    initialAssessment: '',
    clinicalEvaluationSummary: undefined,
    painBaselineVas: undefined,
    treatingTherapistId: undefined,
    referringDoctor: undefined,
    precautions: [],
    documents: [],
    clinicalNotes: [],
  };
}

export function mergePatientUpdateForRole(
  existing: Patient | undefined,
  incoming: Patient,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): Patient | null {
  if (isClinicWideRole(user.role)) return incoming;

  if (user.role === 'receptionist') {
    const demographics = {
      id: incoming.id,
      patientCode: incoming.patientCode,
      name: incoming.name,
      firstName: incoming.firstName,
      middleName: incoming.middleName,
      lastName: incoming.lastName,
      age: incoming.age,
      sex: incoming.sex,
      heightCm: incoming.heightCm,
      phone: incoming.phone,
      altPhone: incoming.altPhone,
      occupation: incoming.occupation,
      maritalStatus: incoming.maritalStatus,
      dob: incoming.dob,
      address: incoming.address,
      branch: incoming.branch,
      registeredAt: incoming.registeredAt,
    };

    if (!existing) {
      return {
        ...incoming,
        ...demographics,
        diagnosis: '',
        medicalHistory: '',
        structuredMedicalHistory: undefined,
        chiefComplaint: undefined,
        lifestyleIntake: undefined,
        initialAssessment: '',
        clinicalEvaluationSummary: undefined,
        painBaselineVas: undefined,
        referringDoctor: undefined,
        precautions: [],
        documents: [],
        clinicalNotes: [],
      };
    }

    return {
      ...existing,
      ...demographics,
    };
  }

  if (!existing || !isPatientAssignedToUser(existing, user)) return null;

  return {
    ...existing,
    diagnosis: incoming.diagnosis,
    medicalHistory: incoming.medicalHistory,
    structuredMedicalHistory: incoming.structuredMedicalHistory,
    chiefComplaint: incoming.chiefComplaint,
    lifestyleIntake: incoming.lifestyleIntake,
    initialAssessment: incoming.initialAssessment,
    clinicalEvaluationSummary: incoming.clinicalEvaluationSummary,
    painBaselineVas: incoming.painBaselineVas,
    referringDoctor: incoming.referringDoctor,
    precautions: incoming.precautions,
    documents: incoming.documents,
    clinicalNotes: incoming.clinicalNotes,
  };
}

export function projectAppointmentForRole(
  appointment: Appointment,
  user: Pick<AuthUser, 'role' | 'therapistId'>,
  patient: Patient | undefined
): Appointment | null {
  if (!patient || !canReadPatient(patient, user)) return null;
  if (user.role !== 'receptionist') return appointment;

  return {
    ...appointment,
    treatmentPlanId: undefined,
    reason: 'Appointment',
  };
}

export function projectSessionForRole(
  session: TreatmentSession,
  user: Pick<AuthUser, 'role' | 'therapistId'>,
  patient: Patient | undefined
): TreatmentSession | null {
  if (!patient || !canReadPatient(patient, user)) return null;
  if (user.role !== 'receptionist') return session;

  return {
    ...session,
    treatmentPlanId: undefined,
    painScoreBefore: 0,
    painScoreAfter: undefined,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    progressStatus: undefined,
    progressNote: undefined,
    followUpRecommendation: '',
    bodyAnnotations: undefined,
  };
}

export function canAccessPatientId(
  patientId: string,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  const patient = patientsById.get(patientId);
  return Boolean(patient && canReadPatient(patient, user));
}

export function canAccessPlan(
  plan: Pick<TreatmentPlan, 'patientId'>,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return canReadClinicalRecord(patientsById.get(plan.patientId), user);
}

export function canAccessPlanVersion(
  version: Pick<TreatmentPlanVersion, 'patientId' | 'planId'>,
  plansById: ReadonlyMap<string, TreatmentPlan>,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  const plan = plansById.get(version.planId);
  return Boolean(
    plan &&
      plan.patientId === version.patientId &&
      canAccessPlan(plan, patientsById, user)
  );
}

export function canAccessSession(
  session: Pick<TreatmentSession, 'patientId' | 'therapistId'>,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return canReadClinicalRecord(patientsById.get(session.patientId), user);
}

export function canAccessAttachment(
  attachment: Pick<MedicalAttachmentRecord, 'patientId'>,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return canReadClinicalRecord(patientsById.get(attachment.patientId), user);
}

export function canAccessBodyAnnotation(
  annotation: Pick<BodyAnnotationRecord, 'patientId'>,
  patientsById: ReadonlyMap<string, Patient>,
  user: Pick<AuthUser, 'role' | 'therapistId'>
): boolean {
  return canReadClinicalRecord(patientsById.get(annotation.patientId), user);
}

export function receptionistMayEditOperationalAppointment(
  user: Pick<AuthUser, 'role'>
): boolean {
  return user.role === 'receptionist';
}