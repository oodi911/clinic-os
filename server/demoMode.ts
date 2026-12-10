import fs from 'node:fs';
import path from 'node:path';
import type {
  AuthUser,
  FinancialMovement,
  PayrollRecord,
  PaymentSettlement,
  RefundRequest,
} from '../src/types/clinic.ts';
import { ClinicDatabase, hashPassword } from './database.ts';
import {
  buildProfessionalDemoDataset,
  DEMO_DATASET_VERSION,
  DemoDatasetBundle,
  validateDemoDatasetIntegrity,
} from './demoDataset.ts';
import { TODAY_DATE } from '../src/data/clinicSeed.ts';

const DEMO_DATE_ANCHOR = '2026-11-14';
const DEMO_DATE_FIELDS = new Set([
  'date', 'referenceDate', 'registeredAt', 'onsetDate', 'startDate', 'endDate', 'periodStart', 'periodEnd',
  'uploadedAt', 'issuedDate', 'timestamp', 'createdAt', 'updatedAt',
  'requestedAt', 'recordedAt', 'preparedAt', 'approvedAt', 'reviewedAt',
  'paidAt', 'receivedAt', 'settlementDate', 'resolutionTimestamp', 'lastTestedAt',
]);

function shiftDemoDates<T>(value: T, offsetDays: number, key = ''): T {
  if (Array.isArray(value)) {
    return value.map((item) => shiftDemoDates(item, offsetDays)) as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      result[childKey] = shiftDemoDates(childValue, offsetDays, childKey);
    }
    return result as T;
  }
  if (typeof value === 'string' && DEMO_DATE_FIELDS.has(key)) {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})(.*)$/);
    if (match && match[1] !== TODAY_DATE) {
      const date = new Date(`${match[1]}T12:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + offsetDays);
      return `${date.toISOString().slice(0, 10)}${match[2]}` as T;
    }
  }
  return value;
}

export interface DemoModeEnv {
  NODE_ENV?: string;
  CLINIC_ALLOW_DEMO_MODE?: string;
  CLINIC_DEMO_MODE?: string;
  DEMO_MODE?: string;
  CLINIC_DEMO_PRESENTATION?: string;
  CLINIC_DEMO_DB_PATH?: string;
}

export interface DemoDatasetCounts {
  patients: number;
  therapists: number;
  staffUsers: number;
  appointments: number;
  sessions: number;
  plans: number;
  invoices: number;
  transactions: number;
  custodyAccounts: number;
  handovers: number;
  financialMovements: number;
  payrollRecords: number;
  paymentSettlements: number;
  refundRequests: number;
}

export interface DemoStatusPayload {
  demoMode: boolean;
  demoAllowed: boolean;
  datasetVersion: string;
  seededAt?: string;
  counts?: DemoDatasetCounts;
}

export interface DemoResetSummary {
  datasetVersion: string;
  resetAt: string;
  counts: DemoDatasetCounts;
}

export interface DemoSeedResult {
  seededNow: boolean;
  switchedMode: boolean;
  status: DemoStatusPayload;
}

const DEMO_TABLES_TO_CLEAR = [
  'sessions',
  'login_rate_limits',
  'idempotency_records',
  'financial_movements',
  'payroll_records',
  'payment_settlements',
  'refund_requests',
  'collection_requests',
  'body_annotations',
  'medical_attachments',
  'cash_handovers',
  'cash_custody_accounts',
  'payments',
  'invoices',
  'treatment_sessions',
  'appointments',
  'treatment_plan_versions',
  'treatment_plans',
  'patients',
  'therapists',
  'treatment_rooms',
  'payment_methods',
  'audit_logs',
  'technical_issues',
  'clinic_settings',
  'receipt_sequences',
  'users',
  'schema_meta',
] as const;

const DEMO_FINANCIAL_MOVEMENTS: FinancialMovement[] = [
  {
    id: 'fin-demo-expense-paid',
    movementType: 'expense',
    amount: 1850,
    currency: 'EGP',
    method: 'Cash',
    category: 'Utilities',
    description: 'Electricity bill — November',
    status: 'paid',
    requestedByUserId: 'usr-secretary',
    requestedByName: 'Dina Samir',
    requestedAt: '2026-11-12T09:10:00.000Z',
    reviewedByUserId: 'usr-owner',
    reviewedByName: 'Dr. Clara Chen',
    reviewedAt: '2026-11-12T09:20:00.000Z',
    paidAt: '2026-11-12T10:00:00.000Z',
    paidByUserId: 'usr-cashier',
    paidByName: 'Karim Nabil',
    custodyAccountId: 'cus-demo-01',
    recipientName: 'Electricity Company',
    referenceNumber: 'ELEC-NOV-2026',
    evidence: [],
    notes: 'Paid after owner approval.',
  },
  {
    id: 'fin-demo-withdrawal-pending',
    movementType: 'withdrawal',
    amount: 650,
    currency: 'EGP',
    method: 'Cash',
    category: 'Petty Cash',
    description: 'Emergency clinic supplies',
    status: 'pending',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    custodyAccountId: 'cus-demo-01',
    requestedAt: '2026-11-14T10:30:00.000Z',
    evidence: [],
    notes: 'Awaiting doctor approval.',
  },
  {
    id: 'fin-demo-deposit-approved',
    movementType: 'bank_deposit',
    amount: 500,
    currency: 'EGP',
    method: 'Bank Deposit',
    category: 'Cash Deposit',
    description: 'Daily cash safe deposit',
    status: 'approved',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedAt: '2026-11-13T17:40:00.000Z',
    reviewedByUserId: 'usr-owner',
    reviewedByName: 'Dr. Clara Chen',
    reviewedAt: '2026-11-13T17:50:00.000Z',
    recipientName: 'Clinic bank account',
    referenceNumber: 'DEP-131126-01',
    custodyAccountId: 'cus-demo-01',
    evidence: [],
    notes: 'Approved; deposit confirmation pending.',
  },
];

const DEMO_PAYROLL_RECORDS: PayrollRecord[] = [
  {
    id: 'payroll-demo-paid',
    employeeId: 'emp-1',
    employeeName: 'Layla Hassan',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    baseSalary: 9000,
    allowances: 750,
    deductions: 250,
    netPay: 9500,
    currency: 'EGP',
    status: 'paid',
    preparedByUserId: 'usr-hr',
    preparedByName: 'Mariam Adel',
    preparedAt: '2026-11-25T10:00:00.000Z',
    approvedByUserId: 'usr-owner',
    approvedByName: 'Dr. Clara Chen',
    approvedAt: '2026-11-26T09:00:00.000Z',
    paidByUserId: 'usr-owner',
    paidByName: 'Dr. Clara Chen',
    paidAt: '2026-11-27T12:00:00.000Z',
    paymentMethod: 'Bank Transfer',
    paymentReference: 'PAYROLL-NOV-LH',
    evidence: [],
    notes: 'Demo payroll: approved and paid.',
  },
  {
    id: 'payroll-demo-approved',
    employeeId: 'emp-5',
    employeeName: 'Karim Nabil',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    baseSalary: 8000,
    allowances: 500,
    deductions: 0,
    netPay: 8500,
    currency: 'EGP',
    status: 'approved',
    preparedByUserId: 'usr-hr',
    preparedByName: 'Mariam Adel',
    preparedAt: '2026-12-05T10:00:00.000Z',
    approvedByUserId: 'usr-owner',
    approvedByName: 'Dr. Clara Chen',
    approvedAt: '2026-12-06T09:00:00.000Z',
    evidence: [],
    notes: 'Approved; awaiting payout.',
  },
  {
    id: 'payroll-demo-pending',
    employeeId: 'emp-2',
    employeeName: 'Omar Al-Mansoor',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    baseSalary: 7800,
    allowances: 400,
    deductions: 150,
    netPay: 8050,
    currency: 'EGP',
    status: 'pending',
    preparedByUserId: 'usr-hr',
    preparedByName: 'Mariam Adel',
    preparedAt: '2026-12-08T10:00:00.000Z',
    evidence: [],
    notes: 'Pending owner review.',
  },
];

const DEMO_PAYMENT_SETTLEMENTS: PaymentSettlement[] = [
  {
    id: 'stl-demo-instapay-settled',
    currency: 'EGP',
    method: 'InstaPay',
    sourceTransactionIds: ['pay-demo-03'],
    sourceAllocationRefs: [],
    grossAmount: 6800,
    fees: 0,
    netAmount: 6800,
    receivedAmount: 6800,
    status: 'settled',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedAt: '2026-10-22T12:00:00.000Z',
    recordedAt: '2026-10-22T12:05:00.000Z',
    referenceNumber: 'IP-77319',
    settlementDate: '2026-10-22',
    receivedByEmployeeId: 'usr-owner',
    receivedByName: 'Dr. Clara Chen',
    receivedAt: '2026-10-23T09:00:00.000Z',
    bankReference: 'BANK-IP-77319',
    evidence: [],
    notes: 'Fully reconciled InstaPay transfer.',
  },
  {
    id: 'stl-demo-card-discrepancy',
    currency: 'EGP',
    method: 'Card',
    sourceTransactionIds: ['pay-demo-02'],
    sourceAllocationRefs: [],
    grossAmount: 6800,
    fees: 102,
    netAmount: 6698,
    receivedAmount: 6678,
    status: 'discrepancy',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedAt: '2026-10-20T11:00:00.000Z',
    recordedAt: '2026-10-20T11:05:00.000Z',
    batchNumber: 'POS-BATCH-449',
    settlementDate: '2026-10-21',
    receivedByEmployeeId: 'usr-owner',
    receivedByName: 'Dr. Clara Chen',
    receivedAt: '2026-10-22T09:00:00.000Z',
    evidence: [],
    notes: 'Demo discrepancy: received amount is 20 EGP below expected net.',
  },
  {
    id: 'stl-demo-instapay-pending-split',
    currency: 'EGP',
    method: 'InstaPay',
    sourceTransactionIds: [],
    sourceAllocationRefs: [{ transactionId: 'pay-demo-08', method: 'InstaPay', amount: 4000 }],
    grossAmount: 4000,
    fees: 0,
    netAmount: 4000,
    status: 'pending',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedAt: '2026-11-02T12:00:00.000Z',
    referenceNumber: 'IP-80991',
    settlementDate: '2026-11-03',
    evidence: [],
    notes: 'Split payment allocation awaiting settlement.',
  },
  {
    id: 'stl-demo-card-pending-split',
    currency: 'EGP',
    method: 'Card',
    sourceTransactionIds: [],
    sourceAllocationRefs: [{ transactionId: 'pay-demo-13', method: 'Card', amount: 4000 }],
    grossAmount: 4000,
    fees: 60,
    netAmount: 3940,
    status: 'pending',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedAt: '2026-11-07T12:00:00.000Z',
    batchNumber: 'POS-BATCH-772',
    settlementDate: '2026-11-08',
    evidence: [],
    notes: 'Card split allocation awaiting POS settlement.',
  },
];

const DEMO_REFUND_REQUESTS: RefundRequest[] = [
  {
    id: 'rfdreq-demo-pending-01',
    invoiceId: 'inv-demo-24',
    patientId: 'pat-demo-11',
    amount: 250,
    currency: 'EGP',
    refundChannel: 'Cash',
    linkedPaymentId: 'pay-demo-24',
    notes: 'Patient cancelled one add-on service before treatment; partial refund requested.',
    idempotencyKey: 'demo-refund-request-001',
    status: 'pending',
    requestedByUserId: 'usr-cashier',
    requestedByName: 'Karim Nabil',
    requestedByEmployeeId: 'emp-5',
    requestedByRole: 'cashier',
    requestedAt: '2026-11-14T11:35:00.000Z',
  },
];

function isTruthyFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function isFalsyFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'false' || normalized === '0' || normalized === 'no';
}

/**
 * Production safety gate:
 * Demo mode is hard-disabled in production unless explicitly opted-in via
 * CLINIC_ALLOW_DEMO_MODE=true, CLINIC_DEMO_MODE=true, or DEMO_MODE=true on the server.
 */
export function isDemoModeAllowed(env: DemoModeEnv = process.env): boolean {
  if (env.NODE_ENV === 'production') {
    return (
      isTruthyFlag(env.CLINIC_ALLOW_DEMO_MODE) ||
      isTruthyFlag(env.CLINIC_DEMO_MODE) ||
      isTruthyFlag(env.DEMO_MODE)
    );
  }
  return true;
}

export function resolveIsolatedDemoDbPath(
  realDbPath: string,
  env: DemoModeEnv = process.env
): string {
  if (env.CLINIC_DEMO_DB_PATH?.trim()) {
    const candidate = path.resolve(env.CLINIC_DEMO_DB_PATH.trim());
    if (realDbPath !== ':memory:' && path.resolve(realDbPath) === candidate) {
      throw new Error('ERR_DEMO_REAL_DB_PROTECTED');
    }
    return candidate;
  }
  if (realDbPath === ':memory:') {
    return ':memory:';
  }
  return path.resolve(path.dirname(realDbPath), 'demo', 'clinic-os-demo.sqlite');
}

function resolveModeStateFile(demoDbPath: string): string | null {
  if (!demoDbPath || demoDbPath === ':memory:') return null;
  return path.resolve(path.dirname(demoDbPath), 'demo-mode-state.json');
}

function readPersistedDemoPreference(
  stateFile: string | null,
  defaultEnabled: boolean
): boolean {
  if (!stateFile) return defaultEnabled;
  try {
    if (!fs.existsSync(stateFile)) return defaultEnabled;
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      enabled?: boolean;
    };
    return typeof raw.enabled === 'boolean' ? raw.enabled : defaultEnabled;
  } catch {
    return defaultEnabled;
  }
}

function writePersistedDemoPreference(
  stateFile: string | null,
  enabled: boolean
): void {
  if (!stateFile) return;
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(
    stateFile,
    JSON.stringify({ enabled, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
}

/**
 * Atomically clears and seeds ONLY an isolated demo ClinicDatabase instance.
 * Hard-guards against ever touching the real clinic SQLite database file.
 */
export function seedIsolatedDemoDatabase(params: {
  demoDb: ClinicDatabase;
  protectedRealDbPath?: string;
  dataset?: DemoDatasetBundle;
  preserveSession?: {
    sessionId: string;
    userId: string;
    expiresAt: string;
    createdAt: string;
  } | null;
  auditActor?: AuthUser | null;
  deviceId?: string;
}): DemoResetSummary {
  const { demoDb, protectedRealDbPath, preserveSession, auditActor, deviceId } = params;

  if (
    protectedRealDbPath &&
    protectedRealDbPath !== ':memory:' &&
    demoDb.getDatabaseFilePath() !== ':memory:' &&
    path.resolve(demoDb.getDatabaseFilePath()) === path.resolve(protectedRealDbPath)
  ) {
    throw new Error('ERR_DEMO_REAL_DB_PROTECTED');
  }

  const dataset = params.dataset ?? buildProfessionalDemoDataset();
  const anchorDate = new Date(`${DEMO_DATE_ANCHOR}T12:00:00.000Z`);
  const currentDate = new Date(`${dataset.referenceDate || TODAY_DATE}T12:00:00.000Z`);
  const demoDateOffsetDays = Math.round((currentDate.getTime() - anchorDate.getTime()) / 86_400_000);
  const financialMovements = shiftDemoDates(DEMO_FINANCIAL_MOVEMENTS, demoDateOffsetDays);
  const payrollRecords = shiftDemoDates(DEMO_PAYROLL_RECORDS, demoDateOffsetDays);
  const paymentSettlements = shiftDemoDates(DEMO_PAYMENT_SETTLEMENTS, demoDateOffsetDays);
  const refundRequests = shiftDemoDates(DEMO_REFUND_REQUESTS, demoDateOffsetDays);
  const integrity = validateDemoDatasetIntegrity(dataset);
  if (!integrity.valid) {
    throw new Error(`ERR_DEMO_DATASET_INVALID: ${integrity.errors[0]}`);
  }

  const now = new Date().toISOString();
  const rawDb = demoDb.db;

  rawDb.exec('PRAGMA foreign_keys = OFF;');
  try {
    rawDb.exec('BEGIN IMMEDIATE;');
    try {
      for (const table of DEMO_TABLES_TO_CLEAR) {
        rawDb.exec(`DELETE FROM ${table};`);
      }

      // 1. Staff Users (passwords hashed via server scrypt; never exposed in responses)
      const insertUser = rawDb.prepare(
        `INSERT INTO users
          (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url, is_active, must_change_password, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      );
      for (const u of dataset.staffUsers) {
        insertUser.run(
          u.id,
          u.username,
          hashPassword(u.password),
          u.role,
          u.displayName,
          u.employeeId,
          u.therapistId,
          u.title,
          u.initials,
          u.avatarUrl,
          u.isActive ? 1 : 0,
          now,
          now
        );
      }

      // 2. Therapists & Treatment Rooms
      const insertTherapist = rawDb.prepare(
        'INSERT INTO therapists (id, json, updated_at) VALUES (?, ?, ?)'
      );
      for (const t of dataset.therapists) {
        insertTherapist.run(t.id, JSON.stringify(t), now);
      }

      const insertRoom = rawDb.prepare(
        'INSERT INTO treatment_rooms (id, json, updated_at) VALUES (?, ?, ?)'
      );
      for (const r of dataset.treatmentRooms) {
        insertRoom.run(r.id, JSON.stringify(r), now);
      }

      // 3. Patients
      const insertPatient = rawDb.prepare(
        'INSERT INTO patients (id, json, updated_at) VALUES (?, ?, ?)'
      );
      for (const p of dataset.patients) {
        insertPatient.run(p.id, JSON.stringify(p), now);
      }

      // 4. Treatment Plans & Plan Versions
      const insertPlan = rawDb.prepare(
        'INSERT INTO treatment_plans (id, json, updated_at) VALUES (?, ?, ?)'
      );
      for (const p of dataset.plans) {
        insertPlan.run(p.id, JSON.stringify(p), now);
      }

      const insertPlanVersion = rawDb.prepare(
        `INSERT INTO treatment_plan_versions (id, plan_id, patient_id, version, json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const pv of dataset.planVersions) {
        insertPlanVersion.run(
          pv.id,
          pv.planId,
          pv.patientId,
          pv.version,
          JSON.stringify(pv),
          pv.updatedAt
        );
      }

      // 5. Appointments & Treatment Sessions
      const insertAppointment = rawDb.prepare(
        `INSERT INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)`
      );
      for (const a of dataset.appointments) {
        insertAppointment.run(a.id, 'demo-seed', JSON.stringify(a), now);
      }

      const insertSession = rawDb.prepare(
        `INSERT INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)`
      );
      for (const s of dataset.sessions) {
        insertSession.run(s.id, JSON.stringify(s), s.documentedAt ?? now);
      }

      // 6. Invoices, Payments, Payment Methods
      const insertInvoice = rawDb.prepare(
        `INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)`
      );
      for (const inv of dataset.invoices) {
        insertInvoice.run(inv.id, inv.invoiceNumber, JSON.stringify(inv), now);
      }

      const insertPayment = rawDb.prepare(
        `INSERT INTO payments (id, receipt_number, invoice_id, idempotency_key, json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const tx of dataset.transactions) {
        insertPayment.run(
          tx.id,
          tx.receiptNumber,
          tx.invoiceId,
          tx.idempotencyKey ?? null,
          JSON.stringify(tx),
          tx.timestamp
        );
      }

      const insertPaymentMethod = rawDb.prepare(
        `INSERT INTO payment_methods (id, code, json, updated_at) VALUES (?, ?, ?, ?)`
      );
      for (const pm of dataset.paymentMethods) {
        insertPaymentMethod.run(pm.id, pm.code, JSON.stringify(pm), pm.updatedAt);
      }

      // 7. Cash Custody & Handovers
      const insertCustody = rawDb.prepare(
        `INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)`
      );
      for (const c of dataset.custodyAccounts) {
        insertCustody.run(c.id, JSON.stringify(c), c.closedAt ?? now);
      }

      const insertHandover = rawDb.prepare(
        `INSERT INTO cash_handovers (id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?)`
      );
      for (const h of dataset.handovers) {
        insertHandover.run(h.id, `demo-hnd-${h.id}`, JSON.stringify(h), h.timestamp);
      }

      // 7a. Financial operations: expenses, withdrawals, payroll and manual settlements
      const insertMovement = rawDb.prepare(
        `INSERT INTO financial_movements (id, status, movement_type, json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const movement of financialMovements) {
        insertMovement.run(
          movement.id,
          movement.status,
          movement.movementType,
          JSON.stringify(movement),
          movement.requestedAt,
          movement.reviewedAt ?? movement.requestedAt
        );
      }

      const insertPayroll = rawDb.prepare(
        `INSERT INTO payroll_records (id, employee_id, period_start, period_end, status, json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const payroll of payrollRecords) {
        insertPayroll.run(
          payroll.id,
          payroll.employeeId,
          payroll.periodStart,
          payroll.periodEnd,
          payroll.status,
          JSON.stringify(payroll),
          payroll.preparedAt,
          payroll.paidAt ?? payroll.approvedAt ?? payroll.preparedAt
        );
      }

      const insertSettlement = rawDb.prepare(
        `INSERT INTO payment_settlements (id, method, status, settlement_date, json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const settlement of paymentSettlements) {
        insertSettlement.run(
          settlement.id,
          settlement.method,
          settlement.status,
          settlement.settlementDate ?? settlement.requestedAt.slice(0, 10),
          JSON.stringify(settlement),
          settlement.requestedAt,
          settlement.receivedAt ?? settlement.recordedAt ?? settlement.requestedAt
        );
      }

      const insertRefundRequest = rawDb.prepare(
        `INSERT INTO refund_requests (id, status, idempotency_key, json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const refundRequest of refundRequests) {
        insertRefundRequest.run(
          refundRequest.id,
          refundRequest.status,
          refundRequest.idempotencyKey,
          JSON.stringify(refundRequest),
          refundRequest.requestedAt,
          refundRequest.requestedAt
        );
      }

      // 8. Collection Requests
      const insertCollectionReq = rawDb.prepare(
        `INSERT INTO collection_requests (id, session_id, status, json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const req of dataset.collectionRequests) {
        insertCollectionReq.run(
          req.id,
          req.sessionId,
          req.status,
          JSON.stringify(req),
          req.requestedAt
        );
      }

      // 9. Medical Attachments & Body Annotations
      const insertAttachment = rawDb.prepare(
        `INSERT INTO medical_attachments (id, patient_id, json, created_at)
         VALUES (?, ?, ?, ?)`
      );
      for (const att of dataset.attachments) {
        insertAttachment.run(att.id, att.patientId, JSON.stringify(att), att.uploadedAt);
      }

      const insertAnnotation = rawDb.prepare(
        `INSERT INTO body_annotations (id, patient_id, session_id, json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const ba of dataset.bodyAnnotations) {
        insertAnnotation.run(
          ba.id,
          ba.patientId,
          ba.sessionId ?? null,
          JSON.stringify(ba),
          ba.timestamp
        );
      }

      // 10. Audit Logs & Technical Issues
      const insertAudit = rawDb.prepare(
        `INSERT INTO audit_logs (id, timestamp, json) VALUES (?, ?, ?)`
      );
      for (const log of dataset.auditLogs) {
        insertAudit.run(log.id, log.timestamp, JSON.stringify(log));
      }

      if (auditActor) {
        const resetAuditId = `aud-demo-reset-${Date.now()}`;
        insertAudit.run(
          resetAuditId,
          now,
          JSON.stringify({
            id: resetAuditId,
            timestamp: now,
            actor: auditActor.displayName,
            actorRole: auditActor.role,
            deviceId: deviceId || 'web-client',
            entityType: 'settings',
            entityId: 'demo_environment',
            action: 'update',
            summary: `Reset and reseeded isolated DEMO database (${dataset.version}).`,
            result: 'Success',
          })
        );
      }

      const insertIssue = rawDb.prepare(
        `INSERT INTO technical_issues (id, timestamp, status, severity, json)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const iss of dataset.technicalIssues) {
        insertIssue.run(
          iss.id,
          iss.timestamp,
          iss.status,
          iss.severity,
          JSON.stringify(iss)
        );
      }

      // 11. Clinic Settings & Receipt Sequences
      rawDb
        .prepare('INSERT INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
        .run(dataset.settings.id, JSON.stringify(dataset.settings), now);

      const insertSeq = rawDb.prepare(
        'INSERT INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)'
      );
      for (const [key, val] of Object.entries(dataset.receiptSequences)) {
        insertSeq.run(key, val);
      }

      // 12. Schema metadata
      const insertMeta = rawDb.prepare(
        'INSERT INTO schema_meta (key, value) VALUES (?, ?)'
      );
      insertMeta.run('seeded_v1', '1');
      insertMeta.run('demo_environment', 'true');
      insertMeta.run('demo_dataset_version', dataset.version);
      insertMeta.run('demo_seeded_at', now);

      // Preserve the requesting Owner's active session if resetting while logged in
      if (preserveSession) {
        const userExists = rawDb
          .prepare('SELECT id FROM users WHERE id = ?')
          .get(preserveSession.userId) as { id: string } | undefined;
        if (userExists) {
          rawDb
            .prepare(
              `INSERT INTO sessions (session_id, user_id, expires_at, created_at)
               VALUES (?, ?, ?, ?)`
            )
            .run(
              preserveSession.sessionId,
              preserveSession.userId,
              preserveSession.expiresAt,
              preserveSession.createdAt
            );
        }
      }

      rawDb.exec('COMMIT;');
    } catch (err) {
      rawDb.exec('ROLLBACK;');
      throw err;
    }
  } finally {
    rawDb.exec('PRAGMA foreign_keys = ON;');
  }

  return {
    datasetVersion: dataset.version,
    resetAt: now,
    counts: {
      patients: dataset.patients.length,
      therapists: dataset.therapists.length,
      staffUsers: dataset.staffUsers.length,
      appointments: dataset.appointments.length,
      sessions: dataset.sessions.length,
      plans: dataset.plans.length,
      invoices: dataset.invoices.length,
      transactions: dataset.transactions.length,
      custodyAccounts: dataset.custodyAccounts.length,
      handovers: dataset.handovers.length,
      financialMovements: DEMO_FINANCIAL_MOVEMENTS.length,
      payrollRecords: DEMO_PAYROLL_RECORDS.length,
      paymentSettlements: DEMO_PAYMENT_SETTLEMENTS.length,
      refundRequests: DEMO_REFUND_REQUESTS.length,
    },
  };
}

export class DemoModeController {
  private readonly realDb: ClinicDatabase;
  private readonly env: DemoModeEnv;
  private readonly demoAllowed: boolean;
  private readonly demoDbPath: string;
  private readonly stateFile: string | null;
  private demoDb: ClinicDatabase | null = null;
  private demoActive: boolean;

  constructor(options: {
    realDb: ClinicDatabase;
    env?: DemoModeEnv;
    demoDb?: ClinicDatabase;
    initialEnabled?: boolean;
  }) {
    this.realDb = options.realDb;
    this.env = options.env ?? process.env;
    this.demoAllowed = isDemoModeAllowed(this.env);
    this.demoDbPath = options.demoDb
      ? options.demoDb.getDatabaseFilePath()
      : resolveIsolatedDemoDbPath(this.realDb.getDatabaseFilePath(), this.env);
    this.stateFile = options.demoDb ? null : resolveModeStateFile(this.demoDbPath);

    if (!this.demoAllowed) {
      this.demoActive = false;
      return;
    }

    if (options.demoDb) {
      this.demoDb = options.demoDb;
    }

    const explicitDisable =
      isFalsyFlag(this.env.CLINIC_DEMO_PRESENTATION) ||
      isFalsyFlag(this.env.CLINIC_DEMO_MODE) ||
      isFalsyFlag(this.env.DEMO_MODE);

    const defaultEnabled =
      options.initialEnabled !== undefined
        ? options.initialEnabled
        : !explicitDisable;

    this.demoActive = readPersistedDemoPreference(this.stateFile, defaultEnabled);
    if (this.demoActive) {
      this.ensureDemoDatabaseReady();
    }
  }

  public isDemoAllowed(): boolean {
    return this.demoAllowed;
  }

  public isDemoActive(): boolean {
    return this.demoAllowed && this.demoActive;
  }

  private readCounts(db: ClinicDatabase): DemoDatasetCounts {
    const countOf = (table: string): number => {
      const row = db.db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${table}`)
        .get() as { cnt: number } | undefined;
      return Number(row?.cnt ?? 0);
    };
    return {
      patients: countOf('patients'),
      therapists: countOf('therapists'),
      staffUsers: countOf('users'),
      appointments: countOf('appointments'),
      sessions: countOf('treatment_sessions'),
      plans: countOf('treatment_plans'),
      invoices: countOf('invoices'),
      transactions: countOf('payments'),
      custodyAccounts: countOf('cash_custody_accounts'),
      handovers: countOf('cash_handovers'),
      financialMovements: countOf('financial_movements'),
      payrollRecords: countOf('payroll_records'),
      paymentSettlements: countOf('payment_settlements'),
      refundRequests: countOf('refund_requests'),
    };
  }

  public getStatus(): DemoStatusPayload {
    const active = this.isDemoActive();
    let seededAt: string | undefined;
    let counts: DemoDatasetCounts | undefined;
    if (active && this.demoDb) {
      const row = this.demoDb.db
        .prepare('SELECT value FROM schema_meta WHERE key = ?')
        .get('demo_seeded_at') as { value: string } | undefined;
      seededAt = row?.value;
      counts = this.readCounts(this.demoDb);
    }
    return {
      demoMode: active,
      demoAllowed: this.demoAllowed,
      datasetVersion: DEMO_DATASET_VERSION,
      seededAt,
      counts,
    };
  }

  public getActiveDb(): ClinicDatabase {
    if (this.isDemoActive()) {
      return this.ensureDemoDatabaseReady();
    }
    return this.realDb;
  }

  private isDemoDatabaseSeeded(db: ClinicDatabase): boolean {
    const versionRow = db.db
      .prepare('SELECT value FROM schema_meta WHERE key = ?')
      .get('demo_dataset_version') as { value: string } | undefined;
    if (!versionRow || versionRow.value !== DEMO_DATASET_VERSION) {
      return false;
    }
    const patientRow = db.db
      .prepare('SELECT COUNT(*) AS cnt FROM patients')
      .get() as { cnt: number } | undefined;
    return Number(patientRow?.cnt ?? 0) > 0;
  }

  public ensureDemoDatabaseReady(): ClinicDatabase {
    if (!this.demoAllowed) {
      throw new Error('ERR_DEMO_DISABLED_IN_PRODUCTION');
    }
    if (!this.demoDb) {
      this.demoDb = new ClinicDatabase(this.demoDbPath, false);
    }
    if (!this.isDemoDatabaseSeeded(this.demoDb)) {
      seedIsolatedDemoDatabase({
        demoDb: this.demoDb,
        protectedRealDbPath: this.realDb.getDatabaseFilePath(),
      });
    }
    return this.demoDb;
  }

  public ensureDemoSeededIdempotent(params: {
    actor: AuthUser;
    deviceId?: string;
    enableDemoMode?: boolean;
    activeSessionId?: string;
  }): DemoSeedResult {
    if (!this.demoAllowed) {
      throw new Error('ERR_DEMO_DISABLED_IN_PRODUCTION');
    }
    if (!this.demoDb) {
      this.demoDb = new ClinicDatabase(this.demoDbPath, false);
    }

    let seededNow = false;
    if (!this.isDemoDatabaseSeeded(this.demoDb)) {
      let preserveSession:
        | {
            sessionId: string;
            userId: string;
            expiresAt: string;
            createdAt: string;
          }
        | null = null;
      if (params.activeSessionId && this.isDemoActive()) {
        const row = this.demoDb.db
          .prepare(
            'SELECT session_id, user_id, expires_at, created_at FROM sessions WHERE session_id = ?'
          )
          .get(params.activeSessionId) as
          | {
              session_id: string;
              user_id: string;
              expires_at: string;
              created_at: string;
            }
          | undefined;
        if (row) {
          preserveSession = {
            sessionId: row.session_id,
            userId: row.user_id,
            expiresAt: row.expires_at,
            createdAt: row.created_at,
          };
        }
      }
      seedIsolatedDemoDatabase({
        demoDb: this.demoDb,
        protectedRealDbPath: this.realDb.getDatabaseFilePath(),
        preserveSession,
        auditActor: params.actor,
        deviceId: params.deviceId,
      });
      seededNow = true;
    }

    const shouldEnable = params.enableDemoMode ?? true;
    let switchedMode = false;
    if (shouldEnable && !this.demoActive) {
      this.demoActive = true;
      writePersistedDemoPreference(this.stateFile, true);
      switchedMode = true;
      this.demoDb.appendAuditLog({
        id: `aud-demo-seed-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId || 'web-client',
        entityType: 'settings',
        entityId: 'demo_environment',
        action: 'update',
        summary: seededNow
          ? `Generated and enabled isolated DEMO dataset (${DEMO_DATASET_VERSION}).`
          : `Verified idempotent DEMO dataset (${DEMO_DATASET_VERSION}) and switched workspace to DEMO mode.`,
        result: 'Success',
      });
    }

    return {
      seededNow,
      switchedMode,
      status: this.getStatus(),
    };
  }

  public resetDemoDatabase(params: {
    confirmPhrase: string;
    actor: AuthUser;
    activeSessionId?: string;
    deviceId?: string;
  }): DemoResetSummary {
    if (!this.demoAllowed) {
      throw new Error('ERR_DEMO_DISABLED_IN_PRODUCTION');
    }
    if (params.confirmPhrase.trim() !== 'RESET DEMO') {
      throw new Error('ERR_DEMO_RESET_CONFIRMATION_REQUIRED');
    }
    const demoDb = this.ensureDemoDatabaseReady();

    let preserveSession:
      | {
          sessionId: string;
          userId: string;
          expiresAt: string;
          createdAt: string;
        }
      | null = null;

    if (params.activeSessionId && this.isDemoActive()) {
      const row = demoDb.db
        .prepare(
          'SELECT session_id, user_id, expires_at, created_at FROM sessions WHERE session_id = ?'
        )
        .get(params.activeSessionId) as
        | {
            session_id: string;
            user_id: string;
            expires_at: string;
            created_at: string;
          }
        | undefined;
      if (row) {
        preserveSession = {
          sessionId: row.session_id,
          userId: row.user_id,
          expiresAt: row.expires_at,
          createdAt: row.created_at,
        };
      }
    }

    return seedIsolatedDemoDatabase({
      demoDb,
      protectedRealDbPath: this.realDb.getDatabaseFilePath(),
      preserveSession,
      auditActor: params.actor,
      deviceId: params.deviceId,
    });
  }

  public setDemoMode(params: {
    enabled: boolean;
    actor: AuthUser;
    deviceId?: string;
  }): DemoStatusPayload {
    if (!this.demoAllowed) {
      throw new Error('ERR_DEMO_DISABLED_IN_PRODUCTION');
    }
    if (params.enabled) {
      this.ensureDemoDatabaseReady();
    }
    this.demoActive = Boolean(params.enabled);
    writePersistedDemoPreference(this.stateFile, this.demoActive);

    const targetDb = this.getActiveDb();
    targetDb.appendAuditLog({
      id: `aud-demo-mode-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId || 'web-client',
      entityType: 'settings',
      entityId: 'demo_environment',
      action: 'update',
      summary: this.demoActive
        ? 'Switched workspace to isolated DEMO environment.'
        : 'Switched workspace back to Live Clinic Database.',
      result: 'Success',
    });

    return this.getStatus();
  }
}

export function createSwitchableClinicDatabase(
  getActiveDb: () => ClinicDatabase
): ClinicDatabase {
  return new Proxy({} as ClinicDatabase, {
    get(_target, prop) {
      const current = getActiveDb();
      const value = Reflect.get(current, prop, current);
      return typeof value === 'function' ? value.bind(current) : value;
    },
  });
}
