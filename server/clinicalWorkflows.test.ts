import test, { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  Appointment,
  Invoice,
  Patient,
  TreatmentPlan,
  TreatmentSession,
  UserRole,
  WeightMeasurement,
} from '../src/types/clinic';
import { createClinicApp } from '../server';
import { ClinicDatabase } from './database';

interface TestFixture {
  db: ClinicDatabase;
  baseUrl: string;
  tokens: Record<string, string>;
}

function makePatient(id: string, therapistId: string, legacyMaritalStatus?: string): Patient {
  return {
    id,
    patientCode: `PT-${id}`,
    name: `Patient ${id}`,
    age: 40,
    sex: 'M',
    phone: '01012345678',
    dob: '1986-05-12',
    address: 'Cairo',
    diagnosis: 'Lumbar disc bulge',
    medicalHistory: 'No surgeries',
    initialAssessment: 'Initial flexion pain',
    precautions: ['Avoid deep loaded flexion'],
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-01',
    documents: [],
    clinicalNotes: [],
    treatingTherapistId: therapistId,
    ...(legacyMaritalStatus ? { maritalStatus: legacyMaritalStatus } : {}),
  };
}

async function setupFixture(t: TestContext): Promise<TestFixture> {
  const db = new ClinicDatabase(':memory:', false);
  const users: Array<{
    id: string;
    username: string;
    role: UserRole;
    therapistId: string | null;
    employeeId: string | null;
  }> = [
    { id: 'u-owner', username: 'owner1', role: 'owner', therapistId: 'ther-a', employeeId: 'emp-owner' },
    { id: 'u-ther-a', username: 'thera', role: 'therapist', therapistId: 'ther-a', employeeId: null },
    { id: 'u-ther-b', username: 'therb', role: 'therapist', therapistId: 'ther-b', employeeId: null },
    { id: 'u-reception', username: 'recep1', role: 'receptionist', therapistId: null, employeeId: 'emp-recep' },
    { id: 'u-cashier', username: 'cashier1', role: 'cashier', therapistId: null, employeeId: 'emp-cashier' },
  ];

  const insertUser = db.db.prepare(
    `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const tokens: Record<string, string> = {};
  for (const u of users) {
    insertUser.run(
      u.id,
      u.username,
      'hash',
      u.role,
      u.username,
      u.employeeId,
      u.therapistId,
      u.role,
      u.username.slice(0, 2).toUpperCase(),
      null
    );
    tokens[u.username] = db.createSession(u.id).sessionId;
  }

  const now = new Date().toISOString();
  const patA = makePatient('pat-a', 'ther-a', 'Married'); // includes legacy maritalStatus
  const patB = makePatient('pat-b', 'ther-b');
  for (const pat of [patA, patB]) {
    db.db
      .prepare('INSERT INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
      .run(pat.id, JSON.stringify(pat), now);
  }

  const planA: TreatmentPlan = {
    id: 'plan-a',
    patientId: 'pat-a',
    therapistId: 'ther-a',
    title: 'Lumbar Rehab 6 Sessions',
    diagnosis: 'Lumbar disc bulge',
    packageName: '6 Sessions Rehab',
    totalSessions: 6,
    startDate: '2026-11-01',
    status: 'Active',
    goals: 'Reduce VAS pain to <= 2',
  };
  db.db
    .prepare('INSERT INTO treatment_plans (id, json, updated_at) VALUES (?, ?, ?)')
    .run(planA.id, JSON.stringify(planA), now);

  const apptA: Appointment = {
    id: 'appt-a',
    patientId: 'pat-a',
    therapistId: 'ther-a',
    treatmentPlanId: 'plan-a',
    sessionId: 'sess-a',
    date: '2026-11-14',
    startHour: 10,
    durationMinutes: 45,
    room: 'Room 1',
    visitType: 'In-Clinic',
    status: 'in-session',
    reason: 'Follow-up lumbar rehab',
  };
  db.db
    .prepare('INSERT INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(apptA.id, 'test-device', JSON.stringify(apptA), now);

  const sessA: TreatmentSession = {
    id: 'sess-a',
    appointmentId: 'appt-a',
    patientId: 'pat-a',
    therapistId: 'ther-a',
    treatmentPlanId: 'plan-a',
    date: '2026-11-14',
    startTime: '10:00',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'in-session',
    painScoreBefore: 6,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  };
  db.db
    .prepare('INSERT INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)')
    .run(sessA.id, JSON.stringify(sessA), now);

  const openInvoice: Invoice = {
    id: 'inv-a',
    invoiceNumber: 'INV-2026-0001',
    patientId: 'pat-a',
    sessionId: 'sess-a',
    description: 'Follow-up Physiotherapy Session',
    issuedDate: '2026-11-14',
    status: 'Unpaid',
    currency: 'EGP',
    subtotalAmount: 450,
    discountAmount: 0,
    totalAmount: 450,
    paidAmount: 0,
  };
  db.db
    .prepare('INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(openInvoice.id, openInvoice.invoiceNumber, JSON.stringify(openInvoice), now);

  const app = createClinicApp(db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;

  t.after(() => {
    server.close();
    db.db.close();
  });

  return {
    db,
    baseUrl: `http://127.0.0.1:${address.port}`,
    tokens,
  };
}

async function apiRequest(
  baseUrl: string,
  token: string,
  method: string,
  endpoint: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, any> }> {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, json };
}

test('patient weight tracking enforces clinical RBAC, scoping, factual persistence, and audited corrections', async (t) => {
  const { baseUrl, tokens, db } = await setupFixture(t);

  // Cashier & Receptionist MUST receive 403 on clinical weight routes
  const cashierGet = await apiRequest(baseUrl, tokens.cashier1, 'GET', '/api/patients/pat-a/weights');
  assert.equal(cashierGet.status, 403);

  const recepPost = await apiRequest(baseUrl, tokens.recep1, 'POST', '/api/patients/pat-a/weights', {
    weightKg: 80,
    recordedDate: '2026-11-10',
  });
  assert.equal(recepPost.status, 403);

  // Therapist B cannot read/write Therapist A's patient weights
  const therBGet = await apiRequest(baseUrl, tokens.therb, 'GET', '/api/patients/pat-a/weights');
  assert.equal(therBGet.status, 403);

  // Therapist A records two measurements for assigned patient A
  const create1 = await apiRequest(baseUrl, tokens.thera, 'POST', '/api/patients/pat-a/weights', {
    weightKg: 84.5,
    recordedDate: '2026-10-20',
    notes: 'Baseline intake scale',
  });
  assert.equal(create1.status, 201);
  const w1 = create1.json.measurement as WeightMeasurement;
  assert.equal(w1.weightKg, 84.5);
  assert.ok(!w1.isSuperseded);

  const create2 = await apiRequest(baseUrl, tokens.thera, 'POST', '/api/patients/pat-a/weights', {
    weightKg: 83.1,
    recordedDate: '2026-11-14',
  });
  assert.equal(create2.status, 201);
  const w2 = create2.json.measurement as WeightMeasurement;

  // Correction without reason MUST fail with 400
  const badCorrection = await apiRequest(
    baseUrl,
    tokens.thera,
    'POST',
    `/api/patients/pat-a/weights/${w2.id}/correct`,
    {
      weightKg: 82.9,
      recordedDate: '2026-11-14',
      reason: '   ',
    }
  );
  assert.equal(badCorrection.status, 400);

  // Valid audited correction marks original superseded and appends corrected entry
  const goodCorrection = await apiRequest(
    baseUrl,
    tokens.thera,
    'POST',
    `/api/patients/pat-a/weights/${w2.id}/correct`,
    {
      weightKg: 82.9,
      recordedDate: '2026-11-14',
      reason: 'Entered 83.1 instead of 82.9 on scale',
    }
  );
  assert.equal(goodCorrection.status, 201);
  assert.equal(goodCorrection.json.superseded.isSuperseded, true);
  assert.equal(goodCorrection.json.corrected.correctedFromId, w2.id);
  assert.equal(goodCorrection.json.corrected.weightKg, 82.9);

  // GET returns full chain including superseded history (never silently deleted)
  const listRes = await apiRequest(baseUrl, tokens.thera, 'GET', '/api/patients/pat-a/weights');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.json.weights.length, 3);

  // Audit log captured both creation and correction
  const auditRows = db.db
    .prepare("SELECT json FROM audit_logs WHERE json LIKE '%weight_measurement%'")
    .all() as Array<{ json: string }>;
  assert.ok(auditRows.length >= 3);
});

test('shared session documentation endpoint saves draft without auto-completing and completes only when requested', async (t) => {
  const { baseUrl, tokens } = await setupFixture(t);

  // Cashier & Receptionist blocked from clinical documentation writes
  const cashierWrite = await apiRequest(
    baseUrl,
    tokens.cashier1,
    'PUT',
    '/api/sessions/sess-a/documentation',
    {
      documentation: {
        painScoreBefore: 6,
        treatmentEntries: [],
        treatmentDetails: '',
        therapistNotes: '',
        patientProgress: '',
        followUpRecommendation: '',
        completeSession: false,
      },
    }
  );
  assert.equal(cashierWrite.status, 403);

  // Therapist saves draft — status MUST stay 'in-session' (never auto-complete)
  const draftRes = await apiRequest(
    baseUrl,
    tokens.thera,
    'PUT',
    '/api/sessions/sess-a/documentation',
    {
      documentation: {
        currentComplaint: 'Right-sided lumbar tightness',
        painScoreBefore: 6,
        treatmentEntries: [
          {
            id: 'te-1',
            procedure: 'Manual soft tissue release',
            durationMinutes: 15,
          },
          {
            id: 'te-2',
            procedure: 'McKenzie extension exercises',
            sets: 3,
            reps: 10,
          },
        ],
        treatmentDetails: '',
        therapistNotes: 'Good tolerance',
        patientProgress: 'Flexion improved slightly',
        followUpRecommendation: 'Continue 2x/week',
        completeSession: false,
      },
    }
  );
  assert.equal(draftRes.status, 200);
  assert.equal(draftRes.json.session.status, 'in-session');
  assert.equal(draftRes.json.session.documentationStatus, 'draft');
  assert.equal(draftRes.json.session.treatmentEntries.length, 2);

  // Explicit Save & Complete transitions session + appointment + plan
  const completeRes = await apiRequest(
    baseUrl,
    tokens.thera,
    'PUT',
    '/api/sessions/sess-a/documentation',
    {
      documentation: {
        currentComplaint: 'Right-sided lumbar tightness',
        painScoreBefore: 6,
        painScoreAfter: 3,
        patientTolerance: 'well_tolerated',
        treatmentEntries: [
          {
            id: 'te-1',
            procedure: 'Manual soft tissue release',
            durationMinutes: 15,
          },
        ],
        treatmentDetails: 'Manual soft tissue release — (15 min)',
        therapistNotes: 'Completed smoothly',
        patientProgress: 'Pain reduced from 6 to 3',
        followUpRecommendation: 'Return in 3 days',
        completeSession: true,
      },
    }
  );
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.json.session.status, 'completed');
  assert.equal(completeRes.json.session.documentationStatus, 'finalized');
  assert.equal(completeRes.json.appointment.status, 'completed');
  assert.equal(completeRes.json.plan.status, 'Active');
});

test('legacy patient with maritalStatus loads cleanly and Cashier receives invoices with sessions stripped', async (t) => {
  const { baseUrl, tokens } = await setupFixture(t);

  // Legacy patient with maritalStatus loads without error for owner
  const ownerState = await apiRequest(baseUrl, tokens.owner1, 'GET', '/api/sync/state');
  assert.equal(ownerState.status, 200);
  const patA = (ownerState.json.patients as Patient[]).find((p) => p.id === 'pat-a');
  assert.ok(patA);
  assert.equal(patA.maritalStatus, 'Married');

  // Cashier state strips clinical sessions & weights, but delivers open invoices for CashierView!
  const cashierState = await apiRequest(baseUrl, tokens.cashier1, 'GET', '/api/sync/state');
  assert.equal(cashierState.status, 200);
  assert.deepEqual(cashierState.json.sessions, []);
  assert.deepEqual(cashierState.json.weightMeasurements, []);
  assert.equal((cashierState.json.invoices as Invoice[]).length, 1);
  assert.equal((cashierState.json.invoices as Invoice[])[0].id, 'inv-a');
});
