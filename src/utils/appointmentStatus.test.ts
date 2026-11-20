import test from 'node:test';
import assert from 'node:assert/strict';
import type { Appointment, AppointmentStatus } from '../types/clinic';
import {
  appointmentToneForPresentation,
  canManageAppointmentFlow,
  getAppointmentPresentation,
  getAppointmentPresentationLabel,
  getAppointmentTone,
  hasAppointmentStarted,
  isAppointmentMovable,
} from './appointmentStatus';

const NOON = new Date(2026, 10, 14, 12, 0, 0);

function appt(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'appt-test',
    patientId: 'patient-1',
    therapistId: 'therapist-1',
    date: '2026-11-14',
    startHour: 13,
    durationMinutes: 45,
    room: 'Room 1',
    visitType: 'In-Clinic',
    status: 'scheduled',
    reason: 'Test appointment',
    isWalkIn: false,
    ...overrides,
  };
}

test('getAppointmentPresentation derives presentation without mutating stored status', () => {
  const future = appt({ status: 'scheduled', startHour: 13 });
  assert.equal(getAppointmentPresentation(future, NOON), 'unconfirmed');
  assert.equal(future.status, 'scheduled', 'stored status must not be changed');

  assert.equal(
    getAppointmentPresentation(appt({ status: 'confirmed', startHour: 13 }), NOON),
    'confirmed'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'late' }), NOON),
    'late'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'checked-in' }), NOON),
    'arrived'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'waiting' }), NOON),
    'arrived'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'in-session' }), NOON),
    'in-session'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'completed' }), NOON),
    'completed'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'cancelled' }), NOON),
    'cancelled'
  );
});

test('a passed start time is shown as missed for unconfirmed and confirmed appointments', () => {
  const past = appt({ status: 'scheduled', startHour: 10 });
  assert.equal(getAppointmentPresentation(past, NOON), 'missed');
  assert.equal(past.status, 'scheduled', 'presentation is read-only');

  assert.equal(
    getAppointmentPresentation(appt({ status: 'confirmed', startHour: 10 }), NOON),
    'missed'
  );

  // Explicit late and arrival decisions are never overwritten by the clock.
  assert.equal(
    getAppointmentPresentation(appt({ status: 'late', startHour: 10 }), NOON),
    'late'
  );
  assert.equal(
    getAppointmentPresentation(appt({ status: 'checked-in', startHour: 10 }), NOON),
    'arrived'
  );
});

test('hasAppointmentStarted respects date and time', () => {
  assert.equal(hasAppointmentStarted(appt({ date: '2026-11-13' }), NOON), true);
  assert.equal(hasAppointmentStarted(appt({ date: '2026-11-15' }), NOON), false);
  assert.equal(hasAppointmentStarted(appt({ startHour: 11 }), NOON), true);
  assert.equal(
    hasAppointmentStarted(appt({ startHour: 12 }), NOON),
    false,
    'at exactly the start time the appointment has not passed yet'
  );
  assert.equal(
    hasAppointmentStarted(appt({ startHour: 11.5 }), NOON),
    true
  );
  assert.equal(hasAppointmentStarted(appt({ startHour: 13 }), NOON), false);
});

test('status tones follow the shared blue/green/yellow/red/gray palette', () => {
  assert.equal(appointmentToneForPresentation('unconfirmed'), 'blue');
  assert.equal(appointmentToneForPresentation('confirmed'), 'green');
  assert.equal(appointmentToneForPresentation('late'), 'yellow');
  assert.equal(appointmentToneForPresentation('missed'), 'red');
  assert.equal(appointmentToneForPresentation('cancelled'), 'gray');
  assert.equal(appointmentToneForPresentation('arrived'), 'teal');
  assert.equal(appointmentToneForPresentation('in-session'), 'teal');
  assert.equal(appointmentToneForPresentation('completed'), 'teal');

  assert.equal(getAppointmentTone(appt({ status: 'scheduled', startHour: 13 }), NOON), 'blue');
  assert.equal(getAppointmentTone(appt({ status: 'confirmed', startHour: 13 }), NOON), 'green');
  assert.equal(getAppointmentTone(appt({ status: 'late' }), NOON), 'yellow');
  assert.equal(getAppointmentTone(appt({ status: 'scheduled', startHour: 10 }), NOON), 'red');
  assert.equal(getAppointmentTone(appt({ status: 'cancelled' }), NOON), 'gray');
});

test('presentation labels are bilingual and never rely on colour alone', () => {
  assert.equal(
    getAppointmentPresentationLabel(appt({ status: 'scheduled', startHour: 13 }), NOON, 'en'),
    'Awaiting Confirmation'
  );
  assert.equal(
    getAppointmentPresentationLabel(appt({ status: 'scheduled', startHour: 13 }), NOON, 'ar'),
    'بانتظار التأكيد'
  );
  assert.equal(
    getAppointmentPresentationLabel(appt({ status: 'scheduled', startHour: 10 }), NOON, 'en'),
    'Not Arrived'
  );
  assert.equal(
    getAppointmentPresentationLabel(appt({ status: 'late' }), NOON, 'en'),
    'Running Late — Coming'
  );
});

test('movement and flow management respect lifecycle and roles', () => {
  const movable: AppointmentStatus[] = ['scheduled', 'confirmed', 'late', 'waiting', 'checked-in', 'in-session'];
  for (const status of movable) {
    assert.equal(isAppointmentMovable(status), true, `${status} should be movable`);
  }
  for (const status of ['completed', 'cancelled'] as AppointmentStatus[]) {
    assert.equal(isAppointmentMovable(status), false, `${status} should be locked`);
  }

  assert.equal(canManageAppointmentFlow('receptionist'), true);
  assert.equal(canManageAppointmentFlow('admin'), true);
  assert.equal(canManageAppointmentFlow('owner'), true);
  assert.equal(canManageAppointmentFlow('therapist'), false);
});
