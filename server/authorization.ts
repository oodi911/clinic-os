import { hasPermission } from '../src/utils/permissions.ts';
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

const CLINIC_WIDE_ROLES: UserRole[] = [
  'owner',
  'admin',
  'doctor',
  'doctor_assistant',
];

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
    currentComplaint: undefined,
    initialObservations: undefined,
    functionalLimitations: undefined,
    treatmentEntries: undefined,
    treatmentDetails: '',
    therapistNotes: '',
    patientTolerance: undefined,
    patientProgress: '',
    progressStatus: undefined,
    progressNote: undefined,
    adverseResponse: undefined,
    responseObservations: undefined,
    homeExercises: undefined,
    followUpRecommendation: '',
    nextSessionPlan: undefined,
    additionalRecommendations: undefined,
    documentationStatus: undefined,
    documentedByUserId: undefined,
    documentedBy: undefined,
    documentedAt: undefined,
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

/** Roles that can be assigned through staff administration. Owner is immutable. */
export const ASSIGNABLE_ROLES: UserRole[] = [
  'admin',
  'cashier',
  'receptionist',
  'therapist',
  'hr',
  'it_support',
  'doctor',
  'doctor_assistant',
  'accountant',
];

/** Only the Owner or an explicitly delegated actor may manage permissions. */
export function canDelegatePermissions(
  user: Pick<AuthUser, 'role' | 'permissions'>
): boolean {
  return (
    user.role === 'owner' ||
    hasPermission(user.role, user.permissions, 'rolesPermissions', 'manage')
  );
}

export type UserManagementError =
  | 'ERR_FORBIDDEN_ROLE'
  | 'ERR_SELF_ROLE_CHANGE'
  | 'ERR_OWNER_PROTECTED'
  | 'ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN'
  | 'ERR_INVALID_ROLE'
  | null;

export function validateUserCreation(
  actor: Pick<AuthUser, 'role'>,
  nextRole: UserRole
): UserManagementError {
  if (actor.role !== 'owner') return 'ERR_FORBIDDEN_ROLE';
  if (nextRole === 'owner') return 'ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN';
  if (!ASSIGNABLE_ROLES.includes(nextRole)) return 'ERR_INVALID_ROLE';
  return null;
}

/**
 * Guards every role change. The current actor cannot change their own role,
 * an existing Owner is immutable, and no API can create a new Owner — these
 * together prevent self-escalation and protect the last Owner.
 */
export function validateUserRoleChange(
  actor: Pick<AuthUser, 'id' | 'role'>,
  target: Pick<AuthUser, 'id' | 'role'>,
  nextRole: UserRole
): UserManagementError {
  if (actor.role !== 'owner') return 'ERR_FORBIDDEN_ROLE';
  if (target.id === actor.id) return 'ERR_SELF_ROLE_CHANGE';
  if (target.role === 'owner') return 'ERR_OWNER_PROTECTED';
  if (nextRole === 'owner') return 'ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN';
  if (!ASSIGNABLE_ROLES.includes(nextRole)) return 'ERR_INVALID_ROLE';
  return null;
}