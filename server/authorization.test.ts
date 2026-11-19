import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Appointment,
  AuthUser,
  Patient,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentSession,
} from '../src/types/clinic';
import {
  canAccessAttachment,
  canAccessBodyAnnotation,
  canAccessPlan,
  canAccessPlanVersion,
  canAccessSession,
  canEditPatientAssignment,
  canReadPatient,
  mergePatientUpdateForRole,
  projectAppointmentForRole,
  projectPatientForRole,
  projectSessionForRole,
} from './authorization';

const patient: Patient = {
  id: 'patient-a',
  patientCode: 'P-A',
  name: 'Patient A',
  age: 40,
  sex: 'F',
  phone: '5550100',
  dob: '1986-01-01',
  address: 'Clinic area',
  diagnosis: 'Clinical diagnosis',
  medicalHistory: 'Clinical history',
  initialAssessment: 'Initial clinical assessment',
  precautions: ['Clinical precaution'],
  branch: 'Main Physiotherapy Clinic',
  registeredAt: '2026-01-01',
  documents: [{
    id: 'doc-a',
    title: 'Clinical attachment',
    category: 'Referral',
    uploadedAt: '2026-01-01',
    fileSize: '1 KB',
    notes: 'Clinical note',
  }],
  clinicalNotes: [{
    id: 'note-a',
    date: '2026-01-01',
    author: 'PT A',
    noteType: 'Session Note',
    content: 'Clinical content',
  }],
  treatingTherapistId: 'ther-a',
};

const user = (role: AuthUser['role'], therapistId?: string): AuthUser => ({
  id: `user-${role}`,
  username: role,
  displayName: role,
  role,
  therapistId,
  title: role,
  initials: role.slice(0, 2).toUpperCase(),
});

test('owner and admin have clinic-wide patient and clinical access', () => {
  for (const role of ['owner', 'admin'] as const) {
    const actor = user(role);
    assert.equal(canReadPatient(patient, actor), true);
    assert.equal(canEditPatientAssignment(role), true);
    assert.deepEqual(projectPatientForRole(patient, actor), patient);
  }
});

test('receptionist receives demographic and operational projections only', () => {
  const receptionist = user('receptionist');
  const projection = projectPatientForRole(patient, receptionist);
  assert.ok(projection);
  assert.equal(projection.name, patient.name);
  assert.equal(projection.phone, patient.phone);
  assert.equal(projection.diagnosis, '');
  assert.equal(projection.medicalHistory, '');
  assert.equal(projection.initialAssessment, '');
  assert.equal(projection.documents.length, 0);
  assert.equal(projection.clinicalNotes.length, 0);
  assert.equal(projection.treatingTherapistId, undefined);
  assert.equal(canEditPatientAssignment('receptionist'), false);

  const appointment = {
    id: 'appt-a',
    patientId: patient.id,
    therapistId: 'ther-a',
    date: '2026-01-01',
    startHour: 10,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'scheduled',
    reason: 'Contains diagnosis',
  } as Appointment;
  const appointmentProjection = projectAppointmentForRole(
    appointment,
    receptionist,
    patient
  );
  assert.equal(appointmentProjection?.reason, 'Appointment');
  assert.equal(appointmentProjection?.treatmentPlanId, undefined);

  const session = {
    id: 'session-a',
    patientId: patient.id,
    therapistId: 'ther-a',
    appointmentId: 'appt-a',
    date: '2026-01-01',
    startTime: '10:00',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'scheduled',
    painScoreBefore: 6,
    treatmentDetails: 'Clinical treatment',
    therapistNotes: 'Private note',
    patientProgress: 'Clinical progress',
    followUpRecommendation: 'Clinical follow-up',
  } as TreatmentSession;
  const sessionProjection = projectSessionForRole(session, receptionist, patient);
  assert.equal(sessionProjection?.painScoreBefore, 0);
  assert.equal(sessionProjection?.therapistNotes, '');
  assert.equal(sessionProjection?.patientProgress, '');
});

test('therapist access follows current treatingTherapistId only', () => {
  const assignedTherapist = user('therapist', 'ther-a');
  const otherTherapist = user('therapist', 'ther-b');
  const unassignedPatient = { ...patient, treatingTherapistId: undefined };

  assert.equal(canReadPatient(patient, assignedTherapist), true);
  assert.equal(canReadPatient(patient, otherTherapist), false);
  assert.equal(canReadPatient(unassignedPatient, assignedTherapist), false);
});

test('receptionist updates demographics without changing clinical data or assignment', () => {
  const updated = mergePatientUpdateForRole(
    patient,
    {
      ...patient,
      name: 'Updated Name',
      phone: '5550101',
      diagnosis: 'Spoofed diagnosis',
      medicalHistory: 'Spoofed history',
      treatingTherapistId: 'ther-b',
    },
    user('receptionist')
  );
  assert.equal(updated?.name, 'Updated Name');
  assert.equal(updated?.phone, '5550101');
  assert.equal(updated?.diagnosis, patient.diagnosis);
  assert.equal(updated?.medicalHistory, patient.medicalHistory);
  assert.equal(updated?.treatingTherapistId, patient.treatingTherapistId);
});

test('therapist clinical update preserves demographics and cannot reassign patient', () => {
  const updated = mergePatientUpdateForRole(
    patient,
    {
      ...patient,
      name: 'Spoofed Name',
      phone: '5559999',
      diagnosis: 'Updated clinical diagnosis',
      treatingTherapistId: 'ther-b',
    },
    user('therapist', 'ther-a')
  );
  assert.equal(updated?.name, patient.name);
  assert.equal(updated?.phone, patient.phone);
  assert.equal(updated?.diagnosis, 'Updated clinical diagnosis');
  assert.equal(updated?.treatingTherapistId, 'ther-a');
  assert.equal(
    mergePatientUpdateForRole(
      patient,
      { ...patient, diagnosis: 'Should not save' },
      user('therapist', 'ther-b')
    ),
    null
  );
});

test('clinical records require matching patient, plan and assignment relationships', () => {
  const actor = user('therapist', 'ther-a');
  const patientsById = new Map([[patient.id, patient]]);
  const assignedPlan: TreatmentPlan = {
    id: 'plan-a',
    patientId: patient.id,
    therapistId: 'ther-a',
    title: 'Plan',
    diagnosis: patient.diagnosis,
    packageName: 'Package',
    totalSessions: 4,
    goals: 'Goals',
    status: 'Active',
    startDate: '2026-01-01',
  };
  const version: TreatmentPlanVersion = {
    id: 'version-a',
    planId: assignedPlan.id,
    patientId: patient.id,
    version: 1,
    title: assignedPlan.title,
    diagnosis: assignedPlan.diagnosis,
    packageName: assignedPlan.packageName,
    totalSessions: assignedPlan.totalSessions,
    frequency: 'weekly',
    goals: assignedPlan.goals,
    plannedInterventions: '',
    status: assignedPlan.status,
    changeSummary: 'Created',
    updatedBy: actor.displayName,
    updatedAt: '2026-01-01',
  };

  assert.equal(canAccessPlan(assignedPlan, patientsById, actor), true);
  assert.equal(
    canAccessPlanVersion(version, new Map([[assignedPlan.id, assignedPlan]]), patientsById, actor),
    true
  );
  assert.equal(
    canAccessPlanVersion(
      { ...version, patientId: 'patient-b' },
      new Map([[assignedPlan.id, assignedPlan]]),
      patientsById,
      actor
    ),
    false
  );
  assert.equal(
    canAccessSession({ patientId: patient.id, therapistId: 'spoofed-therapist' }, patientsById, actor),
    true
  );
  assert.equal(
    canAccessAttachment({ patientId: patient.id }, patientsById, actor),
    true
  );
  assert.equal(
    canAccessBodyAnnotation({ patientId: 'patient-b' }, patientsById, actor),
    false
  );
});