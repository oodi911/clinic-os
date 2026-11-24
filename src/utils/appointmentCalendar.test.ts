import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_RESCHEDULE_DURATIONS,
  appointmentMoveUpdates,
  buildAppointmentMovePayload,
  summarizeMoveFeedback,
  validateAppointmentMove,
  type AppointmentMoveTarget,
} from './appointmentCalendar';
import {
  INITIAL_APPOINTMENTS,
  INITIAL_THERAPISTS,
  TODAY_DATE,
} from '../data/clinicSeed';
import type { Appointment, AuthUser, UserRole } from '../types/clinic';

const appt1 = INITIAL_APPOINTMENTS.find((a) => a.id === 'appt-1')!;
const appt2 = INITIAL_APPOINTMENTS.find((a) => a.id === 'appt-2')!;

function user(role: UserRole, therapistId?: string): AuthUser {
  return {
    id: 'user-1',
    username: 'tester',
    displayName: 'Tester',
    role,
    therapistId,
    title: 'Tester',
    initials: 'TE',
  };
}

function baseTarget(overrides: Partial<AppointmentMoveTarget> = {}): AppointmentMoveTarget {
  return {
    date: TODAY_DATE,
    startHour: 12,
    durationMinutes: 45,
    therapistId: appt1.therapistId,
    room: 'Room 1',
    visitType: 'In-Clinic',
    ...overrides,
  };
}

test('owner can move an appointment to a free day/time', () => {
  const validation = validateAppointmentMove({
    appointmentId: appt1.id,
    role: 'owner',
    currentUser: user('owner'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget(),
    locale: 'en',
  });

  assert.equal(validation.ok, true);
  assert.equal(validation.reason, null);
  assert.equal(validation.target?.date, TODAY_DATE);
  assert.equal(validation.target?.startHour, 12);
});

test('therapist cannot move an appointment assigned to another therapist', () => {
  const validation = validateAppointmentMove({
    appointmentId: appt2.id,
    role: 'therapist',
    currentUser: user('therapist', 'ther-1'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget({ therapistId: appt2.therapistId }),
    locale: 'en',
  });

  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'FORBIDDEN_THERAPIST_SCOPE');
});

test('therapist without a linked profile cannot move any appointment', () => {
  const validation = validateAppointmentMove({
    appointmentId: appt1.id,
    role: 'therapist',
    currentUser: user('therapist'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget(),
    locale: 'en',
  });

  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'FORBIDDEN_THERAPIST_SCOPE');
});

test('room conflict is rejected when moving into an occupied room slot', () => {
  // appt-3 occupies Room 1 at 10:30–11:15 on the same date.
  const validation = validateAppointmentMove({
    appointmentId: appt1.id,
    role: 'owner',
    currentUser: user('owner'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget({ startHour: 10.5 }),
    locale: 'en',
  });

  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'CONFLICT');
  assert.equal(validation.conflict?.roomConflict !== null, true);
});

test('therapist conflict is rejected when the target therapist is double booked', () => {
  // appt-2 (ther-2) occupies 09:30–10:15; move appt-1 onto ther-2 in Room 1.
  const validation = validateAppointmentMove({
    appointmentId: appt1.id,
    role: 'owner',
    currentUser: user('owner'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget({ startHour: 9.5, therapistId: 'ther-2', room: 'Room 1' }),
    locale: 'en',
  });

  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'CONFLICT');
  assert.equal(validation.conflict?.therapistConflict !== null, true);
});

test('completed and cancelled appointments cannot be moved', () => {
  const completed = INITIAL_APPOINTMENTS.find((a) => a.status === 'completed')!;
  const cancelled: Appointment = { ...appt1, id: 'appt-cancelled', status: 'cancelled' };

  for (const target of [completed, cancelled]) {
    const validation = validateAppointmentMove({
      appointmentId: target.id,
      role: 'owner',
      currentUser: user('owner'),
      appointments: [...INITIAL_APPOINTMENTS, cancelled],
      therapists: INITIAL_THERAPISTS,
      target: baseTarget(),
      locale: 'en',
    });
    assert.equal(validation.ok, false);
    assert.equal(validation.reason, 'LOCKED_STATUS');
  }
});

test('invalid date, time, duration, and therapist targets are rejected', () => {
  const cases: Array<{ target: AppointmentMoveTarget; reason: string }> = [
    { target: baseTarget({ date: 'not-a-date' }), reason: 'INVALID_DATE' },
    { target: baseTarget({ startHour: 7 }), reason: 'INVALID_TIME' },
    { target: baseTarget({ startHour: 9.1 }), reason: 'INVALID_TIME' },
    { target: baseTarget({ startHour: 9.25 }), reason: 'INVALID_TIME' },
    { target: baseTarget({ durationMinutes: 15 }), reason: 'INVALID_DURATION' },
    { target: baseTarget({ therapistId: 'missing' }), reason: 'INVALID_THERAPIST' },
  ];

  for (const { target, reason } of cases) {
    const validation = validateAppointmentMove({
      appointmentId: appt1.id,
      role: 'owner',
      currentUser: user('owner'),
      appointments: INITIAL_APPOINTMENTS,
      therapists: INITIAL_THERAPISTS,
      target,
      locale: 'en',
    });
    assert.equal(validation.ok, false);
    assert.equal(validation.reason, reason);
  }
});

test('home visit targets normalize their room and avoid in-clinic room clashes', () => {
  const validation = validateAppointmentMove({
    appointmentId: appt1.id,
    role: 'owner',
    currentUser: user('owner'),
    appointments: INITIAL_APPOINTMENTS,
    therapists: INITIAL_THERAPISTS,
    target: baseTarget({
      visitType: 'Home Visit',
      room: 'Room 1',
      therapistId: 'ther-2',
      startHour: 9.5,
    }),
    locale: 'en',
  });

  // appt-2 (ther-2) is at 09:30 in Room 2; a Home Visit does not clash on room,
  // but it still clashes on therapist, so the move is rejected for that reason.
  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'CONFLICT');
  assert.equal(validation.conflict?.therapistConflict !== null, true);
  assert.equal(validation.conflict?.roomConflict, null);
});

test('move payload retains the existing shape and never adds an override flag', () => {
  const target = baseTarget();
  const payload = buildAppointmentMovePayload(appt1, target);

  assert.equal(payload.entityType, 'appointment');
  assert.equal(payload.entityId, appt1.id);
  assert.equal(payload.operationType, 'update');
  assert.equal(payload.payload.appointment.date, target.date);
  assert.equal(payload.payload.appointment.startHour, target.startHour);
  assert.equal(
    Object.prototype.hasOwnProperty.call(payload.payload, 'forceOverride'),
    false
  );
  assert.deepEqual(appointmentMoveUpdates(target), {
    date: target.date,
    startHour: target.startHour,
    durationMinutes: target.durationMinutes,
    therapistId: target.therapistId,
    room: target.room,
    visitType: target.visitType,
  });
  assert.ok(ALLOWED_RESCHEDULE_DURATIONS.includes(45));
});

test('server feedback summaries report conflicts, queueing, and outright rejection', () => {
  const conflict = summarizeMoveFeedback([{ status: 'conflict' }], 'en');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 'conflict');

  const queued = summarizeMoveFeedback([{ status: 'queued' }], 'en');
  assert.equal(queued.ok, true);
  assert.equal(queued.status, 'queued');

  const rejected = summarizeMoveFeedback([{ status: 'rejected' }], 'en');
  assert.equal(rejected.ok, false);
  assert.equal(rejected.status, 'rejected');

  const confirmed = summarizeMoveFeedback([{ status: 'synced' }], 'en');
  assert.equal(confirmed.ok, true);
});
