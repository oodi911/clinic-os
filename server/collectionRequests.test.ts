import test, { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CollectionRequest, UserRole } from '../src/types/clinic';
import { createClinicApp } from '../server';
import { ClinicDatabase } from './database';

interface Fixture {
  db: ClinicDatabase;
  baseUrl: string;
  sessions: Record<UserRole, string> & { therapistB: string };
}

const now = () => new Date().toISOString();

async function createFixture(t: TestContext): Promise<Fixture> {
  const db = new ClinicDatabase(':memory:', false);
  const users: Array<{
    id: string;
    role: UserRole;
    employeeId: string | null;
    therapistId: string | null;
  }> = [
    { id: 'u-owner', role: 'owner', employeeId: 'emp-owner', therapistId: null },
    { id: 'u-admin', role: 'admin', employeeId: 'emp-admin', therapistId: null },
    { id: 'u-reception', role: 'receptionist', employeeId: 'emp-reception', therapistId: null },
    { id: 'u-ther-a', role: 'therapist', employeeId: null, therapistId: 'ther-a' },
    { id: 'u-ther-b', role: 'therapist', employeeId: null, therapistId: 'ther-b' },
  ];
  const insertUser = db.db.prepare(
    `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const sessions: Record<string, string> = {};
  for (const user of users) {
    insertUser.run(
      user.id,
      user.id,
      'test-hash',
      user.role,
      user.id,
      user.employeeId,
      user.therapistId,
      user.role,
      user.id.slice(0, 2).toUpperCase(),
      null
    );
    sessions[user.role === 'therapist' && user.therapistId === 'ther-b' ? 'therapistB' : user.role] =
      db.createSession(user.id).sessionId;
  }

  const patient = {
    id: 'patient-a',
    patientCode: 'CODE-A',
    name: 'Patient A',
    age: 35,
    sex: 'F' as const,
    phone: '5550100',
    dob: '1991-01-01',
    address: 'Clinic area',
    diagnosis: 'Diagnosis A',
    medicalHistory: 'History A',
    initialAssessment: 'Assessment A',
    precautions: ['Precaution'],
    branch: 'Main Physiotherapy Clinic' as const,
    registeredAt: '2026-01-01',
    documents: [],
    clinicalNotes: [],
    treatingTherapistId: 'ther-a',
  };
  db.db
    .prepare('INSERT INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
    .run(patient.id, JSON.stringify(patient), now());

  for (const therapistId of ['ther-a', 'ther-b']) {
    db.db
      .prepare('INSERT INTO therapists (id, json, updated_at) VALUES (?, ?, ?)')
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
        now()
      );
  }

  const appointments = [
    { id: 'appt-a', patientId: 'patient-a', therapistId: 'ther-a', sessionId: 'session-a' },
    { id: 'appt-b', patientId: 'patient-a', therapistId: 'ther-b', sessionId: 'session-b' },
  ];
  for (const appointment of appointments) {
    db.db
      .prepare('INSERT INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)')
      .run(
        appointment.id,
        'test-device',
        JSON.stringify({
          ...appointment,
          date: '2026-11-19',
          startHour: 10,
          durationMinutes: 45,
          visitType: 'In-Clinic',
          room: 'Room 1',
          status: 'completed',
          reason: 'Test appointment',
        }),
        now()
      );
  }

  const sessionsData = [
    { id: 'session-a', therapistId: 'ther-a', status: 'completed' },
    { id: 'session-b', therapistId: 'ther-b', status: 'completed' },
    { id: 'session-c', therapistId: 'ther-a', status: 'in-session' },
  ];
  for (const session of sessionsData) {
    db.db
      .prepare('INSERT INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)')
      .run(
        session.id,
        JSON.stringify({
          ...session,
          appointmentId: session.id === 'session-c' ? 'appt-a' : `appt-${session.id.slice(-1)}`,
          patientId: 'patient-a',
          date: '2026-11-19',
          startTime: '10:00',
          visitType: 'In-Clinic',
          room: 'Room 1',
          painScoreBefore: 5,
          treatmentDetails: 'Details',
          therapistNotes: 'Notes',
          patientProgress: 'Progress',
          followUpRecommendation: 'Follow-up',
        }),
        now()
      );
  }

  const invoice = {
    id: 'inv-a',
    invoiceNumber: 'INV-TEST-0001',
    patientId: 'patient-a',
    sessionId: 'session-a',
    description: 'Test invoice',
    currency: 'EGP' as const,
    totalAmount: 200,
    paidAmount: 0,
    status: 'Unpaid' as const,
    issuedDate: '2026-11-19',
  };
  db.db
    .prepare('INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(invoice.id, invoice.invoiceNumber, JSON.stringify(invoice), now());

  const server = http.createServer(createClinicApp(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    db.db.close();
  });

  return {
    db,
    baseUrl: `http://127.0.0.1:${address.port}`,
    sessions: {
      owner: sessions.owner,
      admin: sessions.admin,
      cashier: sessions.receptionist,
      receptionist: sessions.receptionist,
      therapist: sessions.therapist,
      therapistB: sessions.therapistB,
      hr: sessions.admin,
      it_support: sessions.admin,
      doctor: sessions.therapist,
      doctor_assistant: sessions.therapist,
      accountant: sessions.admin,
    },
  };
}

async function request(
  fixture: Fixture,
  path: string,
  role: UserRole | 'therapistB',
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Cookie', `clinic_os_session=${fixture.sessions[role]}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${fixture.baseUrl}${path}`, { ...init, headers });
}

const jsonBody = (body: unknown): string => JSON.stringify(body);

test('assigned therapist submits a collection request for a completed session', async (t) => {
  const fixture = await createFixture(t);
  const response = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({
      sessionId: 'session-a',
      amountDue: 200,
      note: 'Please collect the remaining session fee.',
    }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    ok: boolean;
    request: CollectionRequest;
    duplicate: boolean;
  };
  assert.equal(body.ok, true);
  assert.equal(body.duplicate, false);
  assert.equal(body.request.sessionId, 'session-a');
  assert.equal(body.request.patientId, 'patient-a');
  assert.equal(body.request.therapistId, 'ther-a');
  assert.equal(body.request.status, 'pending');
  assert.equal(body.request.amountDue, 200);
  assert.equal(body.request.note, 'Please collect the remaining session fee.');

  const list = await request(fixture, '/api/collection-requests', 'receptionist');
  assert.equal(list.status, 200);
  const listed = (await list.json()) as { requests: CollectionRequest[] };
  assert.equal(listed.requests.length, 1);
  assert.equal(listed.requests[0].id, body.request.id);
});

test('collection requests reject duplicates, incomplete sessions and other therapists sessions', async (t) => {
  const fixture = await createFixture(t);
  const payload = {
    sessionId: 'session-a',
    amountDue: 200,
    note: 'Please collect the remaining session fee.',
  };
  const first = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody(payload),
  });
  assert.equal(first.status, 200);

  const duplicate = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody(payload),
  });
  assert.equal(duplicate.status, 400);
  const duplicateBody = (await duplicate.json()) as { errorCode: string };
  assert.equal(duplicateBody.errorCode, 'ERR_DUPLICATE_COLLECTION_REQUEST');

  const incomplete = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({ ...payload, sessionId: 'session-c' }),
  });
  assert.equal(incomplete.status, 400);
  assert.equal((await incomplete.json()).errorCode, 'ERR_SESSION_NOT_COMPLETED');

  const unassigned = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({ ...payload, sessionId: 'session-b' }),
  });
  assert.equal(unassigned.status, 403);
  assert.equal((await unassigned.json()).errorCode, 'ERR_FORBIDDEN_THERAPIST_ASSIGNMENT');
});

test('therapists cannot record or confirm payments', async (t) => {
  const fixture = await createFixture(t);
  const created = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({
      sessionId: 'session-a',
      amountDue: 200,
      note: 'Please collect the remaining session fee.',
    }),
  });
  assert.equal(created.status, 200);
  const { request: collectionRequest } = (await created.json()) as {
    request: CollectionRequest;
  };

  const endpoints = [
    ['/api/payments', { invoiceId: 'inv-a', patientId: 'patient-a', amount: 100, method: 'Card' }],
    ['/api/payments/split', { invoiceId: 'inv-a', patientId: 'patient-a', allocations: [] }],
    ['/api/refunds', { invoiceId: 'inv-a', patientId: 'patient-a', amount: 10 }],
    [`/api/collection-requests/${collectionRequest.id}/fulfil`, {}],
  ] as const;
  for (const [path, body] of endpoints) {
    const response = await request(fixture, path, 'therapist', {
      method: 'POST',
      body: jsonBody(body),
    });
    assert.equal(response.status, 403, `${path} must deny therapist`);
    await response.text();
  }
});

test('receptionist reviews collection requests and uses the existing payment endpoint', async (t) => {
  const fixture = await createFixture(t);
  const submitted = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({
      sessionId: 'session-a',
      amountDue: 200,
      note: 'Patient asked to pay by card.',
    }),
  });
  assert.equal(submitted.status, 200);
  const { request: collectionRequest } = (await submitted.json()) as {
    request: CollectionRequest;
  };

  const list = await request(fixture, '/api/collection-requests', 'receptionist');
  assert.equal(list.status, 200);
  const listed = (await list.json()) as { requests: CollectionRequest[] };
  assert.equal(listed.requests[0].note, 'Patient asked to pay by card.');

  const payment = await request(fixture, '/api/payments', 'receptionist', {
    method: 'POST',
    body: jsonBody({
      invoiceId: 'inv-a',
      patientId: 'patient-a',
      amount: 100,
      method: 'Card',
      notes: 'Reception collection',
      idempotencyKey: 'test-reception-payment-1',
    }),
  });
  assert.equal(payment.status, 200);
  const paymentBody = (await payment.json()) as { transaction: { id: string } };
  assert.ok(paymentBody.transaction.id);

  const fulfil = await request(
    fixture,
    `/api/collection-requests/${collectionRequest.id}/fulfil`,
    'receptionist',
    {
      method: 'POST',
      body: jsonBody({ paymentTransactionId: paymentBody.transaction.id }),
    }
  );
  assert.equal(fulfil.status, 200);
  const fulfilled = (await fulfil.json()) as { request: CollectionRequest };
  assert.equal(fulfilled.request.status, 'fulfilled');
  assert.equal(fulfilled.request.linkedPaymentId, paymentBody.transaction.id);
});

test('admin collection requires an explicit canCollectPayments grant', async (t) => {
  const fixture = await createFixture(t);
  const paymentBody = {
    invoiceId: 'inv-a',
    patientId: 'patient-a',
    amount: 50,
    method: 'Card',
    notes: 'Admin attempt',
  };

  const denied = await request(fixture, '/api/payments', 'admin', {
    method: 'POST',
    body: jsonBody({ ...paymentBody, idempotencyKey: 'admin-denied-1' }),
  });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).errorCode, 'ERR_FORBIDDEN_PAYMENT_PERMISSION');

  const adminSettingsAttempt = await request(fixture, '/api/settings', 'admin', {
    method: 'PUT',
    body: jsonBody({ paymentPermissions: { adminPaymentCollectorUserIds: ['u-admin'] } }),
  });
  assert.equal(adminSettingsAttempt.status, 403);
  assert.equal((await adminSettingsAttempt.json()).errorCode, 'ERR_FORBIDDEN_OWNER_ONLY');

  const grant = await request(fixture, '/api/settings', 'owner', {
    method: 'PUT',
    body: jsonBody({ paymentPermissions: { adminPaymentCollectorUserIds: ['u-admin'] } }),
  });
  assert.equal(grant.status, 200);

  const allowed = await request(fixture, '/api/payments', 'admin', {
    method: 'POST',
    body: jsonBody({ ...paymentBody, idempotencyKey: 'admin-allowed-1' }),
  });
  assert.equal(allowed.status, 200);

  const revoke = await request(fixture, '/api/settings', 'owner', {
    method: 'PUT',
    body: jsonBody({ paymentPermissions: { adminPaymentCollectorUserIds: [] } }),
  });
  assert.equal(revoke.status, 200);

  const deniedAgain = await request(fixture, '/api/payments', 'admin', {
    method: 'POST',
    body: jsonBody({ ...paymentBody, idempotencyKey: 'admin-denied-2' }),
  });
  assert.equal(deniedAgain.status, 403);
});

test('submitting a collection request never changes received revenue', async (t) => {
  const fixture = await createFixture(t);
  const countPayments = () =>
    (fixture.db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number })
      .count;
  const invoicePaidAmount = () =>
    (
      fixture.db.db
        .prepare('SELECT json FROM invoices WHERE id = ?')
        .get('inv-a') as { json: string }
    ).json;

  const beforeCount = countPayments();
  const beforeInvoice = JSON.parse(invoicePaidAmount()) as { paidAmount: number; status: string };
  const beforeState = await request(fixture, '/api/sync/state', 'receptionist');
  const beforeSnapshot = (await beforeState.json()) as {
    transactions: unknown[];
    invoices: Array<{ paidAmount: number }>;
  };

  const submitted = await request(fixture, '/api/collection-requests', 'therapist', {
    method: 'POST',
    body: jsonBody({
      sessionId: 'session-a',
      amountDue: 200,
      note: 'Please collect at the front desk.',
    }),
  });
  assert.equal(submitted.status, 200);

  assert.equal(countPayments(), beforeCount);
  const afterInvoice = JSON.parse(invoicePaidAmount()) as {
    paidAmount: number;
    status: string;
  };
  assert.equal(afterInvoice.paidAmount, beforeInvoice.paidAmount);
  assert.equal(afterInvoice.status, beforeInvoice.status);

  const afterState = await request(fixture, '/api/sync/state', 'receptionist');
  const afterSnapshot = (await afterState.json()) as {
    transactions: unknown[];
    invoices: Array<{ paidAmount: number }>;
  };
  assert.deepEqual(afterSnapshot.transactions, beforeSnapshot.transactions);
  assert.deepEqual(afterSnapshot.invoices, beforeSnapshot.invoices);
});
