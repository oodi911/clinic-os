import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardModel, type DashboardSource } from './dashboardData';
import {
  INITIAL_APPOINTMENTS,
  INITIAL_CUSTODY_ACCOUNTS,
  INITIAL_HANDOVERS,
  INITIAL_INVOICES,
  INITIAL_PATIENTS,
  INITIAL_PLANS,
  INITIAL_SESSIONS,
  INITIAL_THERAPISTS,
  INITIAL_TRANSACTIONS,
  TODAY_DATE,
} from '../data/clinicSeed';
import type { AuthUser } from '../types/clinic';

function user(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    username: 'tester',
    displayName: 'Tester',
    role: 'owner',
    title: 'Tester',
    initials: 'TE',
    ...overrides,
  };
}

function source(overrides: Partial<DashboardSource> = {}): DashboardSource {
  return {
    todayDate: TODAY_DATE,
    currentUser: user(),
    patients: INITIAL_PATIENTS,
    therapists: INITIAL_THERAPISTS,
    plans: INITIAL_PLANS,
    sessions: INITIAL_SESSIONS,
    appointments: INITIAL_APPOINTMENTS,
    invoices: INITIAL_INVOICES,
    transactions: INITIAL_TRANSACTIONS,
    custodyAccounts: INITIAL_CUSTODY_ACCOUNTS,
    handovers: INITIAL_HANDOVERS,
    auditLogs: [],
    technicalIssues: [],
    pendingSyncCount: 2,
    conflictCount: 1,
    ...overrides,
  };
}

test('owner dashboard aggregates clinic-wide data and reliable financials only', () => {
  const model = buildDashboardModel('owner', source());

  assert.equal(model.scope.therapistId, null);
  assert.equal(model.patients.total, INITIAL_PATIENTS.length);
  assert.equal(model.appointments.today.length, 5);
  assert.ok(model.financial);
  assert.ok(model.financial.dailyCollections.length === 5);
  assert.equal(model.custody?.openAccounts !== undefined, true);
  assert.equal(model.operations.pendingSyncCount, 2);
  assert.equal(model.operations.conflictCount, 1);
  assert.equal(model.planProgress.length, 0);
  assert.equal(model.documentationPending.length, 0);
});

test('therapist dashboard is scoped to the linked therapist only', () => {
  const therapistUser = user({ role: 'therapist', therapistId: 'ther-1' });
  const model = buildDashboardModel('therapist', source({ currentUser: therapistUser }));

  assert.equal(model.scope.therapistId, 'ther-1');
  assert.ok(model.appointments.today.every((a) => a.therapistId === 'ther-1'));
  assert.ok(model.sessions.today.every((s) => s.therapistId === 'ther-1'));
  assert.ok(
    model.therapists.every((item) => item.therapist.id === 'ther-1')
  );

  // Appointments belonging to other therapists must never appear.
  assert.equal(
    model.appointments.today.some((a) => a.therapistId === 'ther-2'),
    false
  );
  assert.equal(model.patients.total > 0, true);
  assert.ok(
    [...model.scope.patientIds].every((patientId) => {
      const patient = INITIAL_PATIENTS.find((p) => p.id === patientId);
      const plan = INITIAL_PLANS.find((p) => p.patientId === patientId);
      return (
        patient?.treatingTherapistId === 'ther-1' ||
        plan?.therapistId === 'ther-1' ||
        INITIAL_APPOINTMENTS.some(
          (a) => a.patientId === patientId && a.therapistId === 'ther-1'
        )
      );
    })
  );
});

test('therapist without a linked profile sees no scoped clinical data', () => {
  const therapistUser = user({ role: 'therapist' });
  const model = buildDashboardModel('therapist', source({ currentUser: therapistUser }));

  assert.equal(model.scope.therapistId, null);
  assert.equal(model.scope.patientIds.size, 0);
  assert.equal(model.appointments.today.length, 0);
  assert.equal(model.sessions.today.length, 0);
  assert.equal(model.planProgress.length, 0);
  assert.equal(model.financial, null);
});

test('therapist dashboard never exposes financial, custody, or monitoring data', () => {
  const therapistUser = user({ role: 'therapist', therapistId: 'ther-1' });
  const model = buildDashboardModel('therapist', source({ currentUser: therapistUser }));

  assert.equal(model.financial, null);
  assert.equal(model.custody, null);
  assert.equal(model.operations.openIssues, 0);
  assert.equal(model.operations.pendingSyncCount, 0);
  assert.equal(model.operations.conflictCount, 0);
  assert.equal(model.auditLogs.length, 0);
});

test('receptionist dashboard sees operational counts but not monitoring counts', () => {
  const receptionist = user({ role: 'receptionist' });
  const model = buildDashboardModel(
    'receptionist',
    source({
      currentUser: receptionist,
      technicalIssues: [
        {
          id: 'issue-1',
          timestamp: TODAY_DATE,
          category: 'Sync',
          severity: 'High',
          module: 'sync',
          description: 'test',
          status: 'Open',
          errorCode: 'ERR_TEST',
          assignee: '',
          resolutionNotes: '',
        },
      ],
    })
  );

  assert.equal(model.appointments.today.length, 5);
  assert.equal(model.operations.openIssues, 0);
  assert.equal(model.financial !== null, true);
  assert.equal(model.custody !== null, true);
});

test('waiting and upcoming appointment buckets exclude finished work', () => {
  const model = buildDashboardModel('admin', source());

  assert.equal(model.appointments.waiting.length, 2);
  assert.equal(
    model.appointments.waiting.every(
      (a) => a.status === 'waiting' || a.status === 'checked-in'
    ),
    true
  );
  assert.equal(model.appointments.upcoming.length, 2);
  assert.equal(
    model.appointments.upcoming.every(
      (a) => a.date > TODAY_DATE && a.status !== 'cancelled'
    ),
    true
  );
});

test('reception workflow buckets reflect the derived appointment presentation', () => {
  const morning = new Date(2026, 10, 14, 10, 0, 0);
  const receptionist = user({ role: 'receptionist' });
  const model = buildDashboardModel(
    'receptionist',
    source({ currentUser: receptionist, now: morning })
  );

  // appt-4 is scheduled for 11:00, so at 10:00 it is awaiting confirmation.
  assert.deepEqual(
    model.appointments.awaitingConfirmation.map((a) => a.id),
    ['appt-4']
  );
  assert.equal(model.appointments.confirmed.length, 0);
  assert.equal(model.appointments.late.length, 0);
  assert.equal(model.appointments.notArrived.length, 0);
  assert.equal(model.appointments.checkedIn.length, 2);
  assert.deepEqual(
    model.appointments.checkedIn.map((a) => a.id).sort(),
    ['appt-2', 'appt-3']
  );
  assert.deepEqual(
    model.appointments.inSession.map((a) => a.id),
    ['appt-1']
  );
  assert.equal(
    model.appointments.byPresentation.unconfirmed,
    model.appointments.awaitingConfirmation.length
  );
  assert.equal(
    model.appointments.byPresentation['in-session'],
    model.appointments.inSession.length
  );
  assert.equal(
    Object.values(model.appointments.byPresentation).reduce((a, b) => a + b, 0),
    model.appointments.today.length,
    'every today appointment has exactly one presentation bucket'
  );
});

test('a passed start time moves unconfirmed appointments into not-arrived without changing their status', () => {
  const afternoon = new Date(2026, 10, 14, 15, 0, 0);
  const model = buildDashboardModel(
    'receptionist',
    source({ now: afternoon })
  );

  assert.deepEqual(
    model.appointments.notArrived.map((a) => a.id),
    ['appt-4']
  );
  assert.equal(
    INITIAL_APPOINTMENTS.find((a) => a.id === 'appt-4')?.status,
    'scheduled',
    'presentation must not rewrite the stored appointment'
  );
});

test('completed appointments awaiting payment are linked through authorized invoice session ids', () => {
  const unpaid = {
    ...INITIAL_INVOICES[0],
    id: 'inv-test',
    sessionId: 'sess-7',
    status: 'Unpaid' as const,
    paidAmount: 0,
  };
  const receptionist = buildDashboardModel(
    'receptionist',
    source({
      currentUser: user({ role: 'receptionist' }),
      invoices: [unpaid],
    })
  );
  assert.deepEqual(
    receptionist.appointments.completedAwaitingPayment.map((a) => a.id),
    ['appt-5']
  );

  const therapist = buildDashboardModel(
    'therapist',
    source({
      currentUser: user({ role: 'therapist', therapistId: 'ther-4' }),
      invoices: [unpaid],
    })
  );
  assert.equal(therapist.appointments.completedAwaitingPayment.length, 0);
});
