import test, { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AuthUser, Patient, UserRole } from '../src/types/clinic';
import { createClinicApp } from '../server';
import { ClinicDatabase } from './database';

const patientRecord = (id: string, therapistId: string): Patient => ({
  id,
  patientCode: `CODE-${id}`,
  name: `Patient ${id}`,
  age: 35,
  sex: 'F',
  phone: '5550100',
  dob: '1991-01-01',
  address: 'Clinic area',
  diagnosis: `Diagnosis ${id}`,
  medicalHistory: `History ${id}`,
  initialAssessment: `Assessment ${id}`,
  precautions: ['Clinical precaution'],
  branch: 'Main Physiotherapy Clinic',
  registeredAt: '2026-01-01',
  documents: [],
  clinicalNotes: [],
  treatingTherapistId: therapistId,
});

interface Fixture {
  db: ClinicDatabase;
  baseUrl: string;
  sessions: Record<UserRole, string> & { therapistB: string };
}

async function createFixture(t: TestContext): Promise<Fixture> {
  const db = new ClinicDatabase(':memory:', false);
  const userRows: Array<{
    id: string;
    username: string;
    role: UserRole;
    therapistId: string | null;
    employeeId: string | null;
  }> = [
    { id: 'u-owner', username: 'owner-test', role: 'owner', therapistId: 'ther-a', employeeId: 'emp-owner' },
    { id: 'u-admin', username: 'admin-test', role: 'admin', therapistId: null, employeeId: 'emp-admin' },
    { id: 'u-reception', username: 'reception-test', role: 'receptionist', therapistId: null, employeeId: 'emp-reception' },
    { id: 'u-ther-a', username: 'ther-a-test', role: 'therapist', therapistId: 'ther-a', employeeId: null },
    { id: 'u-ther-b', username: 'ther-b-test', role: 'therapist', therapistId: 'ther-b', employeeId: null },
  ];
  const insertUser = db.db.prepare(
    `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const sessions: Record<string, string> = {};
  for (const row of userRows) {
    insertUser.run(row.id, row.username, 'test-hash', row.role, row.username, row.employeeId, row.therapistId, row.role, row.username.slice(0, 2).toUpperCase(), null);
    sessions[row.username] = db.createSession(row.id).sessionId;
  }

  const patients = [patientRecord('patient-a', 'ther-a'), patientRecord('patient-b', 'ther-b')];
  for (const patient of patients) {
    db.db.prepare('INSERT INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
      .run(patient.id, JSON.stringify(patient), new Date().toISOString());
  }
  for (const therapistId of ['ther-a', 'ther-b']) {
    db.db.prepare('INSERT INTO therapists (id, json, updated_at) VALUES (?, ?, ?)')
      .run(
        therapistId,
        JSON.stringify({
          id: therapistId,
          name: therapistId,
          credentials: 'PT',
          specialty: 'Test',
          role: 'therapist',
          branch: 'Main Physiotherapy Clinic',
          status: 'available',
          assignedRoom: 'Room 1',
          initials: 'PT',
        }),
        new Date().toISOString()
      );
  }

  const appointment = {
    id: 'appt-a', patientId: 'patient-a', therapistId: 'ther-a', sessionId: 'session-a',
    date: '2026-11-19', startHour: 10, durationMinutes: 45, visitType: 'In-Clinic',
    room: 'Room 1', status: 'scheduled', reason: 'Diagnosis-specific appointment',
  };
  db.db.prepare('INSERT INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(appointment.id, 'test-device', JSON.stringify(appointment), new Date().toISOString());
  const session = {
    id: 'session-a', appointmentId: 'appt-a', patientId: 'patient-a', therapistId: 'ther-a',
    date: '2026-11-19', startTime: '10:00', visitType: 'In-Clinic', room: 'Room 1',
    status: 'scheduled', painScoreBefore: 5, treatmentDetails: 'Clinical details',
    therapistNotes: 'Private clinical note', patientProgress: 'Progress',
    followUpRecommendation: 'Follow-up',
  };
  db.db.prepare('INSERT INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)')
    .run(session.id, JSON.stringify(session), new Date().toISOString());

  const server = http.createServer(createClinicApp(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.db.close();
  });

  return {
    db,
    baseUrl: `http://127.0.0.1:${address.port}`,
    sessions: {
      owner: sessions['owner-test'],
      admin: sessions['admin-test'],
      cashier: sessions['reception-test'],
      receptionist: sessions['reception-test'],
      therapist: sessions['ther-a-test'],
      therapistB: sessions['ther-b-test'],
      hr: sessions['admin-test'],
      it_support: sessions['admin-test'],
      doctor: sessions['ther-a-test'],
      doctor_assistant: sessions['ther-a-test'],
      accountant: sessions['admin-test'],
    },
  };
}

async function request(
  fixture: Fixture,
  path: string,
  role?: UserRole,
  init: RequestInit = {},
  sessionKey: keyof Fixture['sessions'] = role ?? 'therapist'
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (role) headers.set('Cookie', `clinic_os_session=${fixture.sessions[sessionKey]}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${fixture.baseUrl}${path}`, { ...init, headers });
}

const jsonBody = (body: unknown): string => JSON.stringify(body);

const financialSyncOp = (
  operationId: string,
  entityType: string,
  entityId: string,
  operationType: string,
  payload: unknown,
  actorUserId = 'u-owner'
) => ({
  operationId,
  actorUserId,
  idempotencyKey: `idem-${operationId}`,
  entityType,
  entityId,
  operationType,
  createdAt: new Date().toISOString(),
  status: 'pending',
  retryCount: 0,
  deviceId: 'test-device',
  payload,
});

test('unauthenticated clinical snapshot and patient writes are rejected', async (t) => {
  const fixture = await createFixture(t);
  const stateResponse = await request(fixture, '/api/sync/state');
  assert.equal(stateResponse.status, 401);
  await stateResponse.text();
  const patientResponse = await request(fixture, '/api/patients/patient-a', undefined, {
    method: 'PUT', body: jsonBody({ patient: patientRecord('patient-a', 'ther-a') }),
  });
  assert.equal(patientResponse.status, 401);
  await patientResponse.text();
});

test('snapshots enforce owner/admin, receptionist redaction, and current therapist assignment', async (t) => {
  const fixture = await createFixture(t);
  for (const role of ['owner', 'admin'] as const) {
    const response = await request(fixture, '/api/sync/state', role);
    assert.equal(response.status, 200);
    const state = await response.json() as { patients: Patient[]; plans: unknown[] };
    assert.equal(state.patients.length, 2);
  }

  const receptionResponse = await request(fixture, '/api/sync/state', 'receptionist');
  const reception = await receptionResponse.json() as {
    patients: Patient[];
    sessions: Array<Record<string, unknown>>;
    plans: unknown[];
    attachments: unknown[];
    bodyAnnotations: unknown[];
  };
  assert.equal(reception.patients.length, 2);
  assert.equal(reception.patients[0].diagnosis, '');
  assert.equal(reception.patients[0].medicalHistory, '');
  assert.deepEqual(reception.patients[0].clinicalNotes, []);
  assert.equal(reception.sessions[0].therapistNotes, '');
  assert.deepEqual(reception.plans, []);
  assert.deepEqual(reception.attachments, []);
  assert.deepEqual(reception.bodyAnnotations, []);

  const therapistResponse = await request(fixture, '/api/sync/state', 'therapist');
  const therapist = await therapistResponse.json() as { patients: Patient[]; sessions: Array<{ patientId: string }> };
  assert.deepEqual(therapist.patients.map((patient) => patient.id), ['patient-a']);
  assert.ok(therapist.sessions.every((session) => session.patientId === 'patient-a'));
});

test('ID changes cannot let a therapist read or write an unassigned patient', async (t) => {
  const fixture = await createFixture(t);
  const response = await request(fixture, '/api/patients/patient-b', 'therapist', {
    method: 'PUT',
    body: jsonBody({ patient: { ...patientRecord('patient-b', 'ther-b'), diagnosis: 'Changed' } }),
  });
  assert.equal(response.status, 403);
  await response.text();
  const stored = fixture.db.getPatientById('patient-b');
  assert.equal(stored?.diagnosis, 'Diagnosis patient-b');
});

test('receptionist patient edits are limited to demographics and assigned therapist fields are protected', async (t) => {
  const fixture = await createFixture(t);
  const response = await request(fixture, '/api/patients/patient-a', 'receptionist', {
    method: 'PUT',
    body: jsonBody({
      patient: { ...patientRecord('patient-a', 'ther-b'), name: 'Updated Name', diagnosis: 'Spoofed', treatingTherapistId: 'ther-b' },
    }),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { patient: Patient };
  assert.equal(body.patient.name, 'Updated Name');
  assert.equal(body.patient.diagnosis, '');
  const stored = fixture.db.getPatientById('patient-a');
  assert.equal(stored?.diagnosis, 'Diagnosis patient-a');
  assert.equal(stored?.treatingTherapistId, 'ther-a');
});

test('receptionists cannot create plans and therapists cannot update unassigned plans', async (t) => {
  const fixture = await createFixture(t);
  const plan = {
    id: 'plan-b', patientId: 'patient-b', therapistId: 'ther-b', title: 'Plan',
    diagnosis: 'Diagnosis', packageName: 'Package', totalSessions: 4, goals: 'Goals',
    status: 'Active', startDate: '2026-11-19',
  };
  const reception = await request(fixture, '/api/plans', 'receptionist', {
    method: 'POST', body: jsonBody({ plan }),
  });
  assert.equal(reception.status, 403);
  await reception.text();
  const therapist = await request(fixture, '/api/plans/plan-b', 'therapist', {
    method: 'PUT', body: jsonBody({ plan, changeSummary: 'Edit unassigned plan' }),
  });
  assert.equal(therapist.status, 403);
  await therapist.text();
});

test('sync rejects unassigned patient operations and mismatched session relationships', async (t) => {
  const fixture = await createFixture(t);
  const patientOp = {
    operationId: 'op-patient-b', actorUserId: 'u-ther-a', idempotencyKey: 'idem-patient-b', entityType: 'patient',
    entityId: 'patient-b', operationType: 'update', createdAt: new Date().toISOString(),
    status: 'pending', retryCount: 0, deviceId: 'test-device',
    payload: { patient: { ...patientRecord('patient-b', 'ther-b'), diagnosis: 'Spoof' } },
  };
  const sessionOp = {
    operationId: 'op-session-spoof', actorUserId: 'u-ther-a', idempotencyKey: 'idem-session-spoof', entityType: 'treatment_session',
    entityId: 'session-spoof', operationType: 'create', createdAt: new Date().toISOString(),
    status: 'pending', retryCount: 0, deviceId: 'test-device',
    payload: { session: {
      id: 'session-spoof', appointmentId: 'appt-a', patientId: 'patient-b', therapistId: 'ther-a',
      date: '2026-11-19', startTime: '10:00', visitType: 'In-Clinic', room: 'Room 1', status: 'scheduled',
      painScoreBefore: 4, treatmentDetails: '', therapistNotes: '', patientProgress: '', followUpRecommendation: '',
    } },
  };
  const replayedByOtherUser = {
    ...patientOp,
    operationId: 'op-origin-mismatch',
    idempotencyKey: 'idem-origin-mismatch',
    entityId: 'patient-a',
    actorUserId: 'u-ther-b',
    payload: { patient: { ...patientRecord('patient-a', 'ther-a'), diagnosis: 'Cross-account replay' } },
  };
  const response = await request(fixture, '/api/sync/push', 'therapist', {
    method: 'POST', body: jsonBody({ deviceId: 'test-device', operations: [patientOp, sessionOp, replayedByOtherUser] }),
  });
  const result = await response.json() as { results: Array<{ status: string; error?: string }> };
  assert.deepEqual(result.results.map((item) => item.status), ['rejected', 'rejected', 'rejected']);
  assert.equal(result.results[2].error, 'ERR_SYNC_ORIGIN_MISMATCH');
  assert.equal(fixture.db.getPatientById('patient-b')?.diagnosis, 'Diagnosis patient-b');
});

test('same-batch dependent patient, appointment and session creates all sync', async (t) => {
  const fixture = await createFixture(t);
  const patient = patientRecord('patient-new', 'ther-b');
  const appointment = {
    id: 'appt-new',
    patientId: patient.id,
    therapistId: 'ther-b',
    date: '2026-11-20',
    startHour: 11,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'scheduled',
    reason: 'New patient booking',
  };
  const session = {
    id: 'session-new',
    appointmentId: appointment.id,
    patientId: patient.id,
    therapistId: 'ther-b',
    date: appointment.date,
    startTime: '11:00',
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'scheduled',
    painScoreBefore: 4,
    treatmentDetails: 'Initial evaluation',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: 'Review after evaluation',
  };
  const operation = (
    operationId: string,
    entityType: string,
    entityId: string,
    operationType: string,
    payload: unknown
  ) => ({
    operationId,
    actorUserId: 'u-owner',
    idempotencyKey: `idem-${operationId}`,
    entityType,
    entityId,
    operationType,
    createdAt: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    deviceId: 'test-device',
    payload,
  });

  const response = await request(fixture, '/api/sync/push', 'owner', {
    method: 'POST',
    body: jsonBody({
      deviceId: 'test-device',
      operations: [
        operation('op-patient-new', 'patient', patient.id, 'create', { patient }),
        operation('op-appt-new', 'appointment', appointment.id, 'create', { appointment }),
        operation('op-session-new', 'treatment_session', session.id, 'create', { session }),
      ],
    }),
  });
  const result = await response.json() as { results: Array<{ status: string; error?: string }> };

  assert.deepEqual(result.results.map((item) => item.status), ['synced', 'synced', 'synced']);
  assert.ok(fixture.db.getPatientById(patient.id));
  assert.ok(
    fixture.db.db.prepare('SELECT id FROM appointments WHERE id = ?').get(appointment.id)
  );
  assert.ok(
    fixture.db.db.prepare('SELECT id FROM treatment_sessions WHERE id = ?').get(session.id)
  );
});

test('conflict overrides require owner/admin independently of client UI', async (t) => {
  const fixture = await createFixture(t);
  const operation = (operationId: string, actorUserId: string) => ({
    operationId,
    actorUserId,
    idempotencyKey: `idem-${operationId}`,
    entityType: 'appointment',
    entityId: operationId,
    operationType: 'create',
    createdAt: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    deviceId: 'test-device',
    payload: {
      forceOverride: true,
      appointment: {
        id: operationId,
        patientId: 'patient-a',
        therapistId: 'ther-a',
        date: '2026-11-19',
        startHour: 10,
        durationMinutes: 45,
        visitType: 'In-Clinic',
        room: 'Room 1',
        status: 'scheduled',
        reason: 'Conflict test',
      },
    },
  });
  const therapistResponse = await request(fixture, '/api/sync/push', 'therapist', {
    method: 'POST',
    body: jsonBody({ deviceId: 'test-device', operations: [operation('appt-override-pt', 'u-ther-a')] }),
  });
  const therapistResult = await therapistResponse.json() as { results: Array<{ status: string; error?: string }> };
  assert.equal(therapistResult.results[0].status, 'rejected');
  assert.equal(therapistResult.results[0].error, 'ERR_FORBIDDEN_CONFLICT_OVERRIDE');

  const ownerResponse = await request(fixture, '/api/sync/push', 'owner', {
    method: 'POST',
    body: jsonBody({ deviceId: 'test-device', operations: [operation('appt-override-owner', 'u-owner')] }),
  });
  const ownerResult = await ownerResponse.json() as { results: Array<{ status: string }> };
  assert.equal(ownerResult.results[0].status, 'synced');
});

test('assignment changes preserve history and move therapist snapshot access to the current assignment', async (t) => {
  const fixture = await createFixture(t);
  const before = await request(fixture, '/api/sync/state', 'therapist');
  assert.deepEqual((await before.json() as { patients: Patient[] }).patients.map((p) => p.id), ['patient-a']);

  const ownerUpdate = await request(fixture, '/api/patients/patient-a', 'owner', {
    method: 'PUT',
    body: jsonBody({ patient: { ...patientRecord('patient-a', 'ther-b'), diagnosis: 'Reassigned diagnosis' } }),
  });
  assert.equal(ownerUpdate.status, 200);

  const oldTherapist = await request(fixture, '/api/sync/state', 'therapist');
  assert.deepEqual((await oldTherapist.json() as { patients: Patient[] }).patients, []);
  const newTherapist = await request(fixture, '/api/sync/state', 'therapist', {}, 'therapistB');
  assert.ok((await newTherapist.json() as { patients: Patient[] }).patients.some((p) => p.id === 'patient-a'));
  assert.ok(fixture.db.getPatientById('patient-a'));
  assert.ok(fixture.db.db.prepare('SELECT id FROM treatment_sessions WHERE id = ?').get('session-a'));
});

test('logout invalidates the session used for subsequent clinical requests', async (t) => {
  const fixture = await createFixture(t);
  const logout = await request(fixture, '/api/auth/logout', 'therapist', { method: 'POST' });
  assert.equal(logout.status, 200);
  await logout.text();
  const afterLogout = await request(fixture, '/api/sync/state', 'therapist');
  assert.equal(afterLogout.status, 401);
  await afterLogout.text();
});

test('offline custody open replays with one legacy currency policy and an audit trail', async (t) => {
  const fixture = await createFixture(t);
  // Currency is intentionally omitted: legacy drawers must resolve to EGP on
  // every path (open, handover, summary) instead of splitting EGP/USD.
  const account = {
    id: 'cust-offline-1',
    employeeId: 'emp-owner',
    employeeName: 'owner-test',
    role: 'owner',
    openingBalance: 500,
    cashCollections: 0,
    cashRefunds: 0,
    cashHandedOver: 0,
    status: 'Open',
    date: '2026-11-14',
  };
  const response = await request(fixture, '/api/sync/push', 'owner', {
    method: 'POST',
    body: jsonBody({
      deviceId: 'test-device',
      operations: [
        financialSyncOp('op-cust-offline-open', 'cash_custody', account.id, 'create', { account }),
      ],
    }),
  });
  const result = await response.json() as { results: Array<{ status: string; error?: string }> };
  assert.deepEqual(result.results.map((item) => item.status), ['synced']);

  const row = fixture.db.db
    .prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get(account.id) as { json: string } | undefined;
  assert.ok(row);
  assert.equal(JSON.parse(row!.json).currency, 'EGP');
  const audits = (fixture.db.db
    .prepare('SELECT json FROM audit_logs')
    .all() as Array<{ json: string }>).map((row) => JSON.parse(row.json) as { summary: string });
  assert.ok(audits.some((entry) => entry.summary.includes('offline replay')));
});

test('offline invoice discount replays through the policy-enforcing atomic path', async (t) => {
  const fixture = await createFixture(t);
  const baseInvoice = {
    id: 'inv-offline-1',
    invoiceNumber: 'INV-OFFLINE-1',
    patientId: 'patient-a',
    description: 'Offline discount invoice',
    currency: 'EGP',
    subtotalAmount: 1000,
    totalAmount: 1000,
    paidAmount: 0,
    status: 'Unpaid',
    issuedDate: '2026-11-14',
  };
  fixture.db.db
    .prepare('INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(baseInvoice.id, baseInvoice.invoiceNumber, JSON.stringify(baseInvoice), new Date().toISOString());
  const discounted = {
    ...baseInvoice,
    discountType: 'fixed',
    discountValue: 100,
    discountAmount: 100,
    discountReason: 'Loyalty adjustment',
    discountAppliedBy: 'owner-test',
    discountAppliedAt: new Date().toISOString(),
    totalAmount: 900,
  };
  const response = await request(fixture, '/api/sync/push', 'owner', {
    method: 'POST',
    body: jsonBody({
      deviceId: 'test-device',
      operations: [
        financialSyncOp('op-inv-offline-discount', 'invoice', discounted.id, 'update', { invoice: discounted }),
      ],
    }),
  });
  const result = await response.json() as { results: Array<{ status: string; error?: string }> };
  assert.deepEqual(result.results.map((item) => item.status), ['synced']);
  const row = fixture.db.db
    .prepare('SELECT json FROM invoices WHERE id = ?')
    .get(discounted.id) as { json: string };
  const stored = JSON.parse(row.json);
  assert.equal(stored.discountAmount, 100);
  assert.equal(stored.totalAmount, 900);
  assert.equal(stored.discountReason, 'Loyalty adjustment');
});

test('collection request fulfilment via replay verifies a real linked payment', async (t) => {
  const fixture = await createFixture(t);
  const invoice = {
    id: 'inv-session-a',
    invoiceNumber: 'INV-SESSION-A',
    patientId: 'patient-a',
    sessionId: 'session-a',
    description: 'Session invoice',
    currency: 'EGP',
    totalAmount: 200,
    paidAmount: 0,
    status: 'Unpaid',
    issuedDate: '2026-11-19',
  };
  fixture.db.db
    .prepare('INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(invoice.id, invoice.invoiceNumber, JSON.stringify(invoice), new Date().toISOString());
  const pendingRequest = {
    id: 'cr-offline-1',
    sessionId: 'session-a',
    patientId: 'patient-a',
    therapistId: 'ther-a',
    amountDue: 200,
    note: 'Hand-off',
    status: 'pending',
    requestedByName: 'ther-a-test',
    requestedAt: new Date().toISOString(),
  };
  fixture.db.db
    .prepare('INSERT INTO collection_requests (id, session_id, status, json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(pendingRequest.id, pendingRequest.sessionId, 'pending', JSON.stringify(pendingRequest), new Date().toISOString());

  const fulfilOp = (
    operationId: string,
    paymentTransactionId: string | undefined,
    actorUserId = 'u-owner'
  ) => financialSyncOp(
    operationId,
    'collection_request',
    pendingRequest.id,
    'status_change',
    {
      request: { ...pendingRequest, status: 'fulfilled', linkedPaymentId: paymentTransactionId },
      paymentTransactionId,
    },
    actorUserId
  );

  // No real payment on the invoice yet -> the server must refuse to link it.
  const unbacked = await request(fixture, '/api/sync/push', 'owner', {
    method: 'POST',
    body: jsonBody({
      deviceId: 'test-device',
      operations: [fulfilOp('op-cr-fulfil-unbacked', 'tx-missing')],
    }),
  });
  const unbackedResult = await unbacked.json() as { results: Array<{ status: string; error?: string }> };
  assert.equal(unbackedResult.results[0].status, 'rejected');
  assert.equal(unbackedResult.results[0].error, 'ERR_NO_LINKED_PAYMENT');

  // A therapist must never be able to confirm a hand-off note via replay.
  const therapistAttempt = await request(fixture, '/api/sync/push', 'therapist', {
    method: 'POST',
    body: jsonBody({
      deviceId: 'test-device',
      operations: [fulfilOp('op-cr-fulfil-therapist', 'tx-missing', 'u-ther-a')],
    }),
  });
  const therapistResult = await therapistAttempt.json() as { results: Array<{ status: string }> };
  assert.equal(therapistResult.results[0].status, 'rejected');
});